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
  if (e.defaultPrevented) return;
  if (typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches) return;
  e.preventDefault();
  (e.currentTarget as HTMLElement | null)?.focus?.({ preventScroll: true });
}

const CAN_FOCUS = 'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]';
const TYPED_IN = 'textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])';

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
  const first = popup?.querySelector<HTMLInputElement>(CAN_FOCUS);
  if (first?.matches(TYPED_IN) && !first.value) return;
  e.preventDefault();
  popup?.focus?.({ preventScroll: true });
}

/**
 * For `onCloseAutoFocus`. On a touch screen, don't hand the focus back to the
 * button that opened the pop-up: nobody is tabbing, and it leaves a focus halo
 * round the "+" after its sheet closes.
 */
export function leaveOpenerAloneOnTouch(e: Event): void {
  if (e.defaultPrevented) return;
  if (typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches) return;
  e.preventDefault();
}
