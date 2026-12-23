// The part of the screen you can actually see (Nov 2026, council phone polish).
// When a phone's keyboard opens, the browser keeps the page the same size and
// just covers the bottom of it, so a dialog centred on the page ends up with
// its text boxes and buttons under the keyboard. This keeps two CSS variables
// up to date — --vvh (visible height) and --vvt (how far the visible part is
// scrolled down) — that dialogs use to stay centred in, and no taller than,
// what's visible. It also keeps the box being typed in, inside a dialog, on
// show once the keyboard has opened.

/** A pop-up glides clear of the keyboard in 300 ms (components/ui/dialog.tsx). */
const SETTLED = 350;

export function watchVisualViewport(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const update = () => {
    root.style.setProperty("--vvh", `${vv.height}px`);
    root.style.setProperty("--vvt", `${vv.offsetTop}px`);
    // The keyboard is up: index.css caps every dialog to what's visible,
    // overriding a dialog's own height (85vh and the like).
    root.toggleAttribute("data-keyboard", window.innerHeight - vv.height > 120);
  };
  update();
  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);

  // The box being typed in stays on show. An iPhone only says the keyboard is
  // up once it is, and the pop-up starts moving then, so this waits from
  // whichever comes last: any sooner and the pop-up is still tall enough to
  // hold the box, which then ends up behind its buttons (Dec 2026).
  let later: ReturnType<typeof setTimeout> | undefined;
  const showBox = () => {
    clearTimeout(later);
    later = setTimeout(() => {
      const box = document.activeElement as HTMLElement | null;
      if (!box?.matches("input, textarea, select, [contenteditable='true']") || !box.closest("[role='dialog'], .vv-fit")) return;
      box.scrollIntoView({ block: "nearest" });
    }, SETTLED);
  };
  document.addEventListener("focusin", showBox);
  vv.addEventListener("resize", showBox);
}
