import { AnalyticsSkeleton } from "@/components/ui/skeletons";

export default function AnalyticsLoading() {
  return (
    <div className="min-h-dvh bg-frame text-foreground">
      <AnalyticsSkeleton />
    </div>
  );
}
