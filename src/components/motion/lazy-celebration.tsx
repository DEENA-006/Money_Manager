"use client";

import * as React from "react";
import type { MilestoneCelebration } from "@/components/motion/milestone-celebration";
import type { HonestProgressBar } from "@/components/motion/honest-progress";

const MilestoneCelebrationLazy = React.lazy(() =>
  import("@/components/motion/milestone-celebration").then((mod) => ({
    default: mod.MilestoneCelebration,
  }))
);

const HonestProgressBarLazy = React.lazy(() =>
  import("@/components/motion/honest-progress").then((mod) => ({
    default: mod.HonestProgressBar,
  }))
);

export function LazyMilestoneCelebration(
  props: React.ComponentProps<typeof MilestoneCelebration>
) {
  return (
    <React.Suspense fallback={null}>
      <MilestoneCelebrationLazy {...props} />
    </React.Suspense>
  );
}

export function LazyHonestProgressBar(
  props: React.ComponentProps<typeof HonestProgressBar>
) {
  return (
    <React.Suspense fallback={null}>
      <HonestProgressBarLazy {...props} />
    </React.Suspense>
  );
}
