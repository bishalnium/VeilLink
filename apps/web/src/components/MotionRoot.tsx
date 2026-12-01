"use client";

import { MotionConfig } from "motion/react";

/**
 * Ensures smooth spring & cubic-bezier UI animations run consistently
 * even when Windows power/performance profiles toggle prefers-reduced-motion.
 */
export function MotionRoot({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig
      reducedMotion="never"
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </MotionConfig>
  );
}
