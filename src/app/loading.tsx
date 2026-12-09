import { DashboardSkeleton } from "@/components/ui/skeletons";

export default function AppLoading() {
  return (
    <div className="min-h-dvh bg-frame text-foreground">
      <DashboardSkeleton />
    </div>
  );
}
