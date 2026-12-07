import { NextResponse } from "next/server";
import { requireAuthenticatedApi } from "@/lib/api/auth";
import { attachRateChangesToLoans } from "@/lib/decisions/server-data";
import type { LoanRateChangeRecord, LoanRecord } from "@/lib/decisions/types";
import { loanCreateSchema } from "@/lib/validation/phase4";

export async function GET() {
  const { errorResponse, supabase, user } = await requireAuthenticatedApi();
  if (errorResponse) return errorResponse;

  const [loansRes, rateRes] = await Promise.all([
    supabase
      .from("loans")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("loan_rate_changes")
      .select("*")
      .eq("user_id", user.id)
      .order("effective_date", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  if (loansRes.error) {
    return NextResponse.json({ error: "Unable to load loans" }, { status: 500 });
  }

  return NextResponse.json({
    loans: attachRateChangesToLoans(
      (loansRes.data ?? []) as LoanRecord[],
      (rateRes.data ?? []) as LoanRateChangeRecord[]
    ),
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

  const parsed = loanCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid loan input",
        issues: parsed.error.issues.map((i) => i.message),
      },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("loans")
    .insert({
      user_id: user.id,
      ...parsed.data,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: "Unable to create loan" }, { status: 500 });
  }

  return NextResponse.json(
    { loan: { ...(data as LoanRecord), rate_changes: [] } },
    { status: 201 }
  );
}
