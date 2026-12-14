"use client";

import * as React from "react";
import { QuickAddSheet } from "@/components/transactions/quick-add-sheet";
import type { EditTransactionModal } from "@/components/transactions/edit-transaction-modal";

const EditTransactionModalLazy = React.lazy(() =>
  import("@/components/transactions/edit-transaction-modal").then((mod) => ({
    default: mod.EditTransactionModal,
  }))
);

export function LazyQuickAddSheet(props: React.ComponentProps<typeof QuickAddSheet>) {
  return <QuickAddSheet {...props} />;
}

export function LazyEditTransactionModal(
  props: React.ComponentProps<typeof EditTransactionModal>
) {
  return (
    <React.Suspense fallback={null}>
      <EditTransactionModalLazy {...props} />
    </React.Suspense>
  );
}
