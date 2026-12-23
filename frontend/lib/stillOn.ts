/**
 * Is `pathname` (from useLocation) still where they are? For a page that changes
 * its own address without a press, as filters settle or a list comes in: someone
 * may have pressed a link to another page that's still opening, and a change
 * then would bring them straight back.
 */
export const stillOn = (pathname: string) => window.location.pathname === pathname;
