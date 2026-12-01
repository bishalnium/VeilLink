"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

interface RollingPhraseProps {
  phrases: string[];
  intervalMs?: number;
  className?: string;
}

/**
 * Silky-smooth overlapping phrase rotator that NEVER collapses to an empty box.
 * Uses crossfaded vertical slide + subtle blur with popLayout so the outgoing
 * phrase glides smoothly upward while the incoming phrase rises from below.
 */
export function RollingPhrase({
  phrases,
  intervalMs = 2800,
  className = "",
}: RollingPhraseProps) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (phrases.length <= 1) return;
    const id = setInterval(() => {
      setIndex((prev) => (prev + 1) % phrases.length);
    }, intervalMs);
    return () => clearInterval(id);
  }, [phrases.length, intervalMs]);

  const current = phrases[index] ?? phrases[0] ?? "";

  return (
    <span
      className={`relative inline-grid items-center overflow-hidden rounded-lg border border-[#f7931a]/45 bg-gradient-to-b from-[#f7931a]/18 to-[#f7931a]/6 px-3.5 py-1 text-[#f7931a] shadow-[0_0_28px_rgba(247,147,26,0.16)] ${className}`}
    >
      {/* Hidden sizer ensures stable line height and zero sudden layout jump */}
      <span className="invisible col-start-1 row-start-1 select-none whitespace-nowrap">
        {current}
      </span>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={current}
          initial={{ y: "85%", opacity: 0, filter: "blur(6px)" }}
          animate={{ y: "0%", opacity: 1, filter: "blur(0px)" }}
          exit={{ y: "-85%", opacity: 0, filter: "blur(6px)" }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="col-start-1 row-start-1 whitespace-nowrap"
        >
          {current}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
