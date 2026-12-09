import { formatCurrency, type NumberFormatMode } from "@/lib/format/currency";
import type { AppLocale } from "@/config/app";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  hashShareToken,
  isShareLinkExpired,
  verifySignedShareToken,
} from "@/lib/reports/share";

export const dynamic = "force-dynamic";

interface SharedSnapshot {
  tab: "day" | "week" | "month";
  dateFrom: string;
  dateTo: string;
  currency: string;
  numberFormat: NumberFormatMode;
  locale: AppLocale;
  totals: {
    totalIn: string;
    totalOut: string;
    goalTransfers: string;
    balance: string;
    savingsRatePercent: number | null;
    count: number;
  };
  categories: Array<{
    label: string;
    totalOut: string;
    percentage: number;
    count: number;
  }>;
  asOfIso: string;
}

export default async function SharedReportPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!token || !verifySignedShareToken(token)) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="card-soft-surface w-full rounded-3xl bg-card p-6 text-center">
          <h1 className="font-display text-xl font-bold text-foreground">
            Report Link Unavailable
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This shared report link is invalid or could not be verified.
          </p>
        </div>
      </main>
    );
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="card-soft-surface w-full rounded-3xl bg-card p-6 text-center">
          <h1 className="font-display text-xl font-bold text-foreground">
            Shared Reports Unavailable
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Server configuration is incomplete for viewing temporary report links.
          </p>
        </div>
      </main>
    );
  }

  const tokenHash = hashShareToken(token);
  const { data } = await admin
    .from("report_share_links")
    .select("title, snapshot, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!data || data.revoked_at || isShareLinkExpired(String(data.expires_at))) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="card-soft-surface w-full rounded-3xl bg-card p-6 text-center">
          <h1 className="font-display text-xl font-bold text-foreground">
            {data?.revoked_at ? "Share Link Revoked" : "Share Link Expired"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Temporary report links expire after 24 hours or when revoked by the owner.
          </p>
        </div>
      </main>
    );
  }

  const snap = data.snapshot as SharedSnapshot;

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 py-8 sm:p-6">
      <header className="card-soft-surface rounded-3xl bg-card p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
          Shared Read-Only Snapshot
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-foreground">
          {data.title}
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Period: {snap.dateFrom} to {snap.dateTo} | As of:{" "}
          {snap.asOfIso.slice(0, 16).replace("T", " ")} UTC
        </p>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-soft-surface rounded-2xl bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Income</p>
          <p className="mt-1 font-display text-xl font-bold text-income tabular-nums">
            {formatCurrency(snap.totals.totalIn, {
              currency: snap.currency,
              numberFormat: snap.numberFormat,
              locale: snap.locale,
            })}
          </p>
        </div>
        <div className="card-soft-surface rounded-2xl bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Expenses</p>
          <p className="mt-1 font-display text-xl font-bold text-expense tabular-nums">
            {formatCurrency(snap.totals.totalOut, {
              currency: snap.currency,
              numberFormat: snap.numberFormat,
              locale: snap.locale,
            })}
          </p>
        </div>
        <div className="card-soft-surface rounded-2xl bg-card p-4">
          <p className="text-xs text-muted-foreground">Net Balance</p>
          <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
            {formatCurrency(snap.totals.balance, {
              currency: snap.currency,
              numberFormat: snap.numberFormat,
              locale: snap.locale,
            })}
          </p>
        </div>
        <div className="card-soft-surface rounded-2xl bg-card p-4">
          <p className="text-xs text-muted-foreground">Savings Rate</p>
          <p className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
            {snap.totals.savingsRatePercent !== null
              ? `${snap.totals.savingsRatePercent}%`
              : "-"}
          </p>
        </div>
      </section>

      <section className="card-soft-surface rounded-3xl bg-card p-6">
        <h2 className="text-base font-semibold text-foreground">Category Breakdown</h2>
        {snap.categories.length === 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">No expenses in period.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {snap.categories.map((cat) => (
              <li
                key={cat.label}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
              >
                <span className="font-medium text-foreground">{cat.label}</span>
                <span className="font-mono font-semibold tabular-nums">
                  {formatCurrency(cat.totalOut, {
                    currency: snap.currency,
                    numberFormat: snap.numberFormat,
                    locale: snap.locale,
                  })}{" "}
                  ({cat.percentage}%)
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
