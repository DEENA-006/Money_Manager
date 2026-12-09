"use client";

import dynamic from "next/dynamic";

export const LazyQuickAddSheet = dynamic(
  () =>
    import("@/components/transactions/quick-add-sheet").then(
      (mod) => mod.QuickAddSheet
    ),
  { ssr: false }
);

export const LazyEditTransactionModal = dynamic(
  () =>
    import("@/components/transactions/edit-transaction-modal").then(
      (mod) => mod.EditTransactionModal
    ),
  { ssr: false }
);
