import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

// Jump buttons for a page that's one long column on a phone (Dec 2026: first
// the Targets page, about 15 screens; then a shift opened in full). They stick
// under the top bar and light up the section you're in. Each section needs its
// id and a scroll margin (scroll-mt-32) to clear the two bars.

export interface JumpSection {
  id: string;
  label: string;
  count?: number;
}

export function SectionJumps({ label, sections, className }: { label: string; sections: readonly JumpSection[]; className?: string }) {
  const [active, setActive] = useState<string | null>(null);
  const ids = sections.map((s) => s.id).join(" ");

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
    for (const id of ids.split(" ")) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [ids]);

  const jump = (id: string) => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    setActive(id);
  };

  return (
    <nav
      aria-label={label}
      className={cn("sticky top-[calc(3.75rem+env(safe-area-inset-top))] z-20 border-b border-border/60 bg-background/95 py-1 backdrop-blur-md print:hidden", className)}
    >
      <ul className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {sections.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              aria-current={active === s.id ? "location" : undefined}
              onClick={(e) => { e.preventDefault(); jump(s.id); }}
              className="group flex h-11 items-center rounded-full"
            >
              {/* The button looks 36px high; the 44px round it takes the tap. */}
              <span
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors",
                  active === s.id
                    ? "border-brand bg-brand text-brand-foreground"
                    : "border-border bg-card text-foreground group-hover:bg-muted",
                )}
              >
                {s.label}
                {s.count !== undefined && <span className="tabular-nums">{s.count}</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
