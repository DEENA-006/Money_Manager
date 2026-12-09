import { BudgetSkeleton } from "@/components/ui/skeletons";

export default function BudgetLoading() {
  return (
    <div className="mx-auto min-h-dvh w-full max-w-4xl bg-frame px-3 py-4 sm:px-6 sm:py-6">
      <BudgetSkeleton />
    </div>
  );
}
