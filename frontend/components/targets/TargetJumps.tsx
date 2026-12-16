import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

// Jump buttons for the Targets page on a phone or tablet (Dec 2026: one
// column of cards ran to about 15 screens). They stick under the top bar and
// light up the section you're in.

export const TARGET_SECTIONS = [
  { id: "t-hfsv", label: "HFSV" },
  { id: "t-community", label: "Community" },
  { id: "t-multistory", label: "Multi-story" },
  { id: "t-hydrants", label: "Hydrants" },
  { id: "t-annual", label: "Inspections" },
] as const;

export function TargetJumps() {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    // A section counts as "here" when it crosses a band just under the bars.
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    for (const s of TARGET_SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const jump = (id: string) => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    setActive(id);
  };

  return (
    <nav
      aria-label="Jump to a target"
      className="sticky top-[calc(3.75rem+env(safe-area-inset-top))] z-20 -mx-4 -my-2 border-b border-border/60 bg-background/95 px-4 py-2 backdrop-blur-md md:-mx-8 md:px-8 lg:hidden print:hidden"
    >
      <ul className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {TARGET_SECTIONS.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              aria-current={active === s.id ? "location" : undefined}
              onClick={(e) => { e.preventDefault(); jump(s.id); }}
              className={cn(
                "inline-flex h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors",
                active === s.id
                  ? "border-brand bg-brand text-brand-foreground"
                  : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
