import { ReportsSkeleton } from "@/components/ui/skeletons";

export default function ReportsLoading() {
  return (
    <div className="min-h-dvh bg-frame text-foreground">
      <ReportsSkeleton />
    </div>
  );
}
