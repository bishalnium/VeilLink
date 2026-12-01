"use client";

import { motion, useScroll, useSpring } from "motion/react";

/**
 * Spring-damped top scroll progress indicator glued to the bottom edge
 * of the sticky Navbar. Uses GPU-composited scaleX with luminous amber-cyan-emerald gradient.
 */
export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 140,
    damping: 24,
    restDelta: 0.0005,
  });

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 left-0 right-0 h-[3px] bg-white/[0.05] overflow-hidden"
    >
      <motion.div
        style={{ scaleX, transformOrigin: "0% 50%" }}
        className="h-full w-full bg-gradient-to-r from-[#f7931a] via-[#38bdf8] to-[#10b981] shadow-[0_0_16px_rgba(247,147,26,0.85)]"
      />
    </div>
  );
}
