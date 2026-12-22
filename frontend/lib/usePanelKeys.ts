import { useEffect, useRef, type RefObject } from "react";
import { onTouchScreen } from "@/lib/touchPopupFocus";

const STOPS =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]';

/** What Tab would stop at inside a panel, in order: only what's on show. */
const stopsIn = (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLElement>(STOPS)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"]'));

/** What to go back to. From a menu that's the button it belongs to: the menu will have gone. */
const openerOf = (at: Element | null) => {
  const menu = at?.closest('[role="menu"]');
  return (menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : at) as HTMLElement | null;
};

/**
 * The keyboard, for the pop-ups that aren't built on `ui/dialog` (a task, the
 * weekly routine, other checks, the calendar's cards). It goes into the panel when
 * that opens, Tab stays inside, Escape closes it, and it goes back to whatever
 * opened it. A menu or a question open on top looks after its own keys.
 *
 * Give the panel `tabIndex={-1}`, and call this before any early return.
 */
export function usePanelKeys(panel: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;

  // Noted as it opens, before a form inside can take the keyboard for its first box.
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = openerOf(document.activeElement);
  wasOpen.current = open;

  useEffect(() => {
    if (!open) return;
    if (panel.current && !panel.current.contains(document.activeElement)) panel.current.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") { close.current(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const at = document.activeElement;
      const within = panel.current.contains(at);
      if (!within && at?.closest('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]')) return;
      const lost = !within;
      const stops = stopsIn(panel.current);
      if (stops.length === 0) { e.preventDefault(); return; }
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (e.shiftKey ? lost || at === first || at === panel.current : lost || at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      // With fingers nobody is tabbing, and it would only draw a ring round the button.
      if (!onTouchScreen()) opener.current?.focus?.({ preventScroll: true });
    };
  }, [open, panel]);
}
