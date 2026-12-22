/**
 * A table that scrolls sideways says when there's more that way: it carries
 * data-more-left / data-more-right, and its fixed column (.stays-left or
 * .stays-right in index.css) casts a soft shadow on that side.
 *
 * Give it as the scrolling box's `ref`, or call it from an effect.
 */
export function sideScroll(el: HTMLElement | null) {
  if (!el) return;
  const look = () => {
    el.toggleAttribute("data-more-left", el.scrollLeft > 1);
    el.toggleAttribute("data-more-right", el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  look();
  el.addEventListener("scroll", look, { passive: true });
  const sizes = new ResizeObserver(look);
  sizes.observe(el);
  if (el.firstElementChild) sizes.observe(el.firstElementChild);
  return () => {
    el.removeEventListener("scroll", look);
    sizes.disconnect();
  };
}
