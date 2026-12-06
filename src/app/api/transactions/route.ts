import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { localDateTimeToUtcIso } from "@/lib/datetime/timezone";
import { parseDecimalMoneyToMinor } from "@/lib/money/amount";
import { normalizeDuplicateItem } from "@/lib/offline/sync";
import {
  historyQuerySchema,
  isoDateSchema,
  transactionCreateSchema,
} from "@/lib/validation/phase1";
import { APP_CONFIG } from "@/config/app";

export async function GET(request: Request) {
  const { errorResponse, supabase } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(request.url);
  const txDate = searchParams.get("txDate");

  if (txDate) {
    if (!isoDateSchema.safeParse(txDate).success) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("transactions")
      .select("*")
      .is("deleted_at", null)
      .eq("tx_date", txDate)
      .order("tx_at", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json(
        { error: "Unable to load transactions" },
        { status: 500 }
      );
    }

    return NextResponse.json({ transactions: data ?? [], hasMore: false });
  }

  const parsed = historyQuerySchema.safeParse({
    q: searchParams.get("q") ?? undefined,
    startDate: searchParams.get("startDate") ?? undefined,
    endDate: searchParams.get("endDate") ?? undefined,
    categoryId: searchParams.get("categoryId") ?? undefined,
    type: searchParams.get("type") ?? undefined,
    needWant: searchParams.get("needWant") ?? undefined,
    offset: searchParams.get("offset") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid history filters" }, { status: 400 });
  }

  const { q, startDate, endDate, categoryId, type, needWant, offset, limit } =
    parsed.data;

  let query = supabase
    .from("transactions")
    .select("*")
    .is("deleted_at", null)
    .order("tx_date", { ascending: false })
    .order("tx_at", { ascending: false })
    .range(offset, offset + limit);

  if (startDate) query = query.gte("tx_date", startDate);
  if (endDate) query = query.lte("tx_date", endDate);
  if (categoryId) query = query.eq("category_id", categoryId);
  if (type) query = query.eq("type", type);
  if (needWant) query = query.eq("need_want", needWant);
  if (q) {
    const safeTerm = q.replace(/[%_,]/g, "");
    if (safeTerm) {
      query = query.or(`item.ilike.%${safeTerm}%,note.ilike.%${safeTerm}%`);
    }
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: "Unable to load history" }, { status: 500 });
  }

  const rows = data ?? [];
  const hasMore = rows.length > limit;
  return NextResponse.json({
    transactions: hasMore ? rows.slice(0, limit) : rows,
    hasMore,
  });
}

export async function POST(request: Request) {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const parsed = transactionCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid transaction data",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const clientTxId = input.client_tx_id ?? crypto.randomUUID();

  // Idempotency check: prevent duplicate creation on retry
  const { data: existingByClient } = await supabase
    .from("transactions")
    .select("*")
    .eq("user_id", user.id)
    .eq("client_tx_id", clientTxId)
    .maybeSingle();

  if (existingByClient) {
    return NextResponse.json({ transaction: existingByClient });
  }

  const { data: userSettings } = await supabase
    .from("settings")
    .select("currency, timezone")
    .eq("user_id", user.id)
    .maybeSingle();

  const currency =
    input.currency ?? userSettings?.currency ?? APP_CONFIG.defaultCurrency;
  const timezone = userSettings?.timezone ?? APP_CONFIG.defaultTimezone;

  if (!input.confirm_duplicate) {
    const { data: sameDayRows } = await supabase
      .from("transactions")
      .select("id, tx_date, amount, currency, item")
      .eq("user_id", user.id)
      .eq("tx_date", input.tx_date)
      .is("deleted_at", null);

    const targetMinor = parseDecimalMoneyToMinor(input.amount, currency);
    const targetItem = normalizeDuplicateItem(input.item);

    const dup = (sameDayRows ?? []).find((row) => {
      try {
        return (
          parseDecimalMoneyToMinor(String(row.amount), row.currency) === targetMinor &&
          normalizeDuplicateItem(row.item) === targetItem
        );
      } catch {
        return false;
      }
    });

    if (dup) {
      return NextResponse.json(
        {
          code: "DUPLICATE_CANDIDATE",
          error: "Possible duplicate entry",
          duplicate: {
            id: dup.id,
            tx_date: dup.tx_date,
            amount: String(dup.amount),
            item: dup.item,
          },
        },
        { status: 409 }
      );
    }
  }

  const txAt = input.tx_at ?? localDateTimeToUtcIso(input.tx_date, "12:00", timezone);

  const { data, error } = await supabase
    .from("transactions")
    .insert({
      id: input.id,
      user_id: user.id,
      household_id: input.household_id ?? null,
      category_id: input.category_id ?? null,
      type: input.type,
      amount: input.amount,
      currency,
      item: input.item,
      note: input.note,
      tx_date: input.tx_date,
      tx_at: txAt,
      need_want: input.type === "expense" ? (input.need_want ?? null) : null,
      is_private: input.is_private,
      source: input.source,
      client_tx_id: clientTxId,
      updated_at: input.updated_at ?? new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to save transaction" }, { status: 500 });
  }

  return NextResponse.json({ transaction: data }, { status: 201 });
}
