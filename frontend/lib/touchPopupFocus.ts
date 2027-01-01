/** Fingers, not a mouse. */
export const onTouchScreen = () => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;

/**
 * What has the keyboard now, for a pop-up to give it back to when it closes.
 * From a menu that's the button the menu belongs to: its lines will have gone.
 */
export function openerNow(): HTMLElement | null {
  const at = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const menu = at?.closest('[role="menu"]');
  return menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : at;
}

/**
 * For a pop-up or bottom sheet's `onOpenAutoFocus`.
 *
 * On a touch screen a pop-up opens with nothing picked: putting the cursor in
 * its first box throws up the keyboard — or, for a date box on an iPhone, the
 * whole date picker — over the form before it's been read, and on a sheet
 * whose first control is the X it draws a blue box round the X (both seen on
 * an iPhone screen, 22 Nov 2026). The pop-up itself takes the focus instead,
 * so a screen reader still lands in it. A mouse-and-keyboard computer is
 * unchanged: the first control is focused, ready to use.
 */
export function focusPopupItselfOnTouch(e: Event): void {
  if (e.defaultPrevented || !onTouchScreen()) return;
  e.preventDefault();
  (e.currentTarget as HTMLElement | null)?.focus?.({ preventScroll: true });
}

const CAN_FOCUS = 'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]';
const TYPED_IN = 'textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])';

/** The first thing in here to use, if that's an empty box to type in and there's a keyboard to do it with. */
export function emptyFirstBox(within: HTMLElement | null): HTMLElement | null {
  const first = onTouchScreen() ? null : within?.querySelector<HTMLInputElement>(CAN_FOCUS);
  return first?.matches(TYPED_IN) && !first.value ? first : null;
}

/**
 * The same, for the shared pop-up on a computer too: one that starts with an
 * empty box is ready to type in, but any other takes the focus itself. A ring
 * round the first button as it opens looks like something has been picked, and
 * a filled-in box opens with all its words selected, one key from being wiped
 * (Dec 2026). The first Tab still goes to it.
 */
export function focusBoxOrPopupItself(e: Event): void {
  focusPopupItselfOnTouch(e);
  if (e.defaultPrevented) return;
  const popup = e.currentTarget as HTMLElement | null;
  if (emptyFirstBox(popup)) return;
  e.preventDefault();
  popup?.focus?.({ preventScroll: true });
}

/**
 * For `onCloseAutoFocus`. On a touch screen, don't hand the focus back to the
 * button that opened the pop-up: nobody is tabbing, and it leaves a focus halo
 * round the "+" after its sheet closes.
 */
export function leaveOpenerAloneOnTouch(e: Event): void {
  if (e.defaultPrevented || !onTouchScreen()) return;
  e.preventDefault();
}

/** Nothing else has the keyboard: it's nowhere, or in a pop-up on its way out. */
const isLost = (at: Element | null, closing: EventTarget | null) =>
  !at || at === document.body || (closing instanceof Node && closing.contains(at)) || !!at.closest('[role="dialog"][data-state="closed"],[role="alertdialog"][data-state="closed"]');

/** What opened it or, if what was done in it drew that again as something else, whatever has the same `data-opener` now. */
function openerStill(opener: HTMLElement | null): HTMLElement | null {
  if (!opener || opener.isConnected) return opener;
  const { opener: name } = opener.dataset;
  return name ? document.querySelector<HTMLElement>(`[data-opener="${CSS.escape(name)}"]`) : null;
}

/**
 * For `onCloseAutoFocus` on a computer: the keyboard goes back to whatever
 * opened the pop-up (`openerNow`, noted as it opened), unless something that
 * opened since has it. Radix only does that for a DialogTrigger, and most of
 * ours open without one, so closing them left the keyboard at the top of the
 * page (Dec 2026).
 */
export function giveKeyboardBack(e: Event, opener: HTMLElement | null): void {
  leaveOpenerAloneOnTouch(e);
  if (e.defaultPrevented || !isLost(document.activeElement, e.currentTarget)) return;
  const to = openerStill(opener);
  if (!to) return;
  e.preventDefault();
  to.focus({ preventScroll: true });
}
