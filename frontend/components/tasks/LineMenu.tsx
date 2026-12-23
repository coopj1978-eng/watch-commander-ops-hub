import { useRef } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, ChevronUp, Link2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { linkHost } from "@/lib/taskLinks";

/**
 * A checklist line's options behind one ⋯: reword, link, move, remove.
 *
 * Used where a line has no room for a button each: in the weekly routine's
 * week grid, and wherever there are fingers (Dec 2026: on a phone the four
 * buttons were 22 to 30px and touching, so "remove" was easy to press by
 * mistake, and they left the wording half the line).
 */
export function LineMenu({ label, url, first = true, last = true, size = 40, onReword, onLink, onMove, onRemove, removeWord = "Remove" }: {
  label: string;
  url?: string;
  first?: boolean;
  last?: boolean;
  /** How big the ⋯ is to press. */
  size?: number;
  onReword: () => void;
  onLink?: () => void;
  onMove?: (to: "up" | "down") => void;
  onRemove: () => void;
  removeWord?: "Remove" | "Delete";
}) {
  // Reword and the link open a box on the line itself: the focus stays in
  // that box, not back on this ⋯ (which has gone by then).
  const toBox = useRef(false);
  const item = (onSelect: () => void, opensBox = false) => () => { toBox.current = opensBox; onSelect(); };
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button
          type="button"
          aria-label={`Options for "${label}"`}
          title="Reword, link, move or remove"
          className="rp-line-more cal-focus"
          style={{ width: size, height: size, borderRadius: size > 30 ? 10 : 6, border: "none", color: "var(--cal-muted)", display: "grid", placeItems: "center", cursor: "pointer", padding: 0, flex: "none" }}
        >
          <MoreHorizontal className={size > 30 ? "h-[18px] w-[18px]" : "h-3.5 w-3.5"} aria-hidden="true" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={4}
          collisionPadding={12}
          className="cal-menu"
          style={{ zIndex: 70, minWidth: 210 }}
          onCloseAutoFocus={(e) => { if (toBox.current) { e.preventDefault(); toBox.current = false; } }}
        >
          <Menu.Item className="cal-menu-item" onSelect={item(onReword, true)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Reword
          </Menu.Item>
          {onLink && (
            <Menu.Item className="cal-menu-item" onSelect={item(onLink, true)}>
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {url ? `Change link · ${linkHost(url)}` : "Add a link"}
              </span>
            </Menu.Item>
          )}
          {onMove && !(first && last) && (
            <>
              <Menu.Item className="cal-menu-item" disabled={first} onSelect={item(() => onMove("up"))}>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> Move up
              </Menu.Item>
              <Menu.Item className="cal-menu-item" disabled={last} onSelect={item(() => onMove("down"))}>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> Move down
              </Menu.Item>
            </>
          )}
          <Menu.Separator className="cal-menu-sep" />
          <Menu.Item className="cal-menu-item cal-menu-danger" onSelect={item(onRemove)}>
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> {removeWord}
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
