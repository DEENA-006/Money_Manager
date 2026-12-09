import { CalendarSkeleton } from "@/components/ui/skeletons";

export default function CalendarLoading() {
  return (
    <div className="mx-auto min-h-dvh w-full max-w-4xl bg-frame px-3 py-4 sm:px-6 sm:py-6">
      <CalendarSkeleton />
    </div>
  );
}
