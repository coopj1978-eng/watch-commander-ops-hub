import { useLayoutEffect, type RefObject } from "react";

/** The browser does it by itself where it can (`field-sizing: content`); older iPhones can't. */
const growsItself = typeof CSS !== "undefined" && !!CSS.supports?.("field-sizing", "content");

/** A text box as tall as what's in it: one line until it wraps. The box needs the class `field-sizing-content`. */
export function useGrowing(box: RefObject<HTMLTextAreaElement | null>) {
  // After every render: its words may have changed, or the box itself be a new one.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || growsItself) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
  });
}
