import type { WatchUnit } from "~backend/profile/types";
import { cn } from "@/lib/utils";

/**
 * Which watch someone or something belongs to: the watch's dot and its name.
 * It was a solid block of colour, the loudest thing on a list where it's the
 * same on every line (Dec 2026).
 */
export function WatchBadge({ watch, className }: { watch: WatchUnit | string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <WatchDot watch={watch} size="sm" />
      {watch}
    </span>
  );
}

interface WatchDotProps {
  watch: WatchUnit | string;
  size?: "sm" | "md" | "lg";
}

const dotSizes = {
  sm: "h-2 w-2",
  md: "h-3 w-3",
  lg: "h-4 w-4",
};

const dotColors: Record<string, string> = {
  Green: "bg-green-600",
  Red: "bg-red-600",
  White: "bg-gray-300 border border-gray-400 dark:bg-gray-500 dark:border-gray-400",
  Blue: "bg-blue-600",
  Amber: "bg-amber-500",
};

export function WatchDot({ watch, size = "md" }: WatchDotProps) {
  const colorClass = dotColors[watch] || "bg-gray-500";
  const sizeClass = dotSizes[size];
  
  return (
    <span aria-hidden="true" className={`inline-block shrink-0 rounded-full ${colorClass} ${sizeClass}`} />
  );
}
