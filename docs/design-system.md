# The Station Hub — design record

Written from the code on 4 Dec 2026 with the `web-design` skill (`.claude/skills/web-design/`).
It records what IS; the "Open" list records where the code does not yet follow it. Read this
before changing any screen.

**How this first review was done:** from the code only. The app needs a Clerk sign-in and the
Encore backend, neither of which the cloud session can run, so there are no screenshots yet and
the five-area scores below are provisional. Every finding was confirmed by opening the file at
the line given, not just taken from the script. The next review should start on John's phone,
from the home screen.

## The app in one line
Watch managers and crews at a fire station use it on the station PC and on their own phones
(installed to the home screen) to run the shift: crewing, calendar, tasks, handover, equipment
checks, hydrants, training and reports.

## Platforms
React 19 + Vite, Tailwind v4 (`frontend/index.css`), shadcn / Radix building blocks in
`frontend/components/ui`, Encore backend, Clerk sign-in. 29 pages, routes in `frontend/App.tsx`.
Installable: `public/manifest.json` ("The Station Hub", standalone, 192 / 512 / maskable icons),
`index.html` has `viewport-fit=cover`, a black-translucent iPhone status bar, `theme-color`
`#4f46e5` and `lang="en"`. Light and dark mode (`.dark` class).

## Theme (roles, not swatches)
| Role | Variable | Light | Dark | Use for |
|---|---|---|---|---|
| Page | --background | oklch(1 0 0) white | oklch(0.145 0 0) | page |
| Raised | --card / --popover | white | 0.205 / 0.269 | cards, menus |
| Text | --foreground | 0.145 | 0.985 | all body text |
| Quiet text | --muted-foreground | 0.52 | 0.708 | secondary text |
| Action / selected | --brand | indigo 0.48 0.16 268 | 0.62 0.16 268 | the one "act here" colour |
| Text on action | --brand-foreground | 0.98 (white) | 0.145 (dark ink) | words on a brand button |
| Bright action | --brand-bright | 0.68 0.16 268 | same | only on the always-dark sidebar chrome |
| Neutral button | --primary | near-black | near-white | shadcn default button |
| Danger | --destructive | 0.577 0.245 27 | 0.704 0.191 22 | delete, errors |
| Focus | --ring | brand indigo 0.48 | brand indigo 0.62 | focus ring, solid, 2 px |
| Field border | --input | 0.62 | 0.5 | input borders (3 : 1 needed) |

There is **no theme role for warning, success or info**: those are written as Tailwind palette
classes (`text-amber-600`, `bg-green-100` …) screen by screen, which is where most of the
contrast and drift findings come from.

Contrast (`contrast.cjs --theme frontend/index.css`): 4 Dec 2026 36 pairs, 6 fail; after the
5 Dec fixes **38 pairs, all pass**.

## Type
IBM Plex Sans for everything, IBM Plex Mono for codes, times and small group labels. Tailwind's
scale is used (`text-xs` 582 times, `text-sm` 509), but hand-typed sizes are common:
`text-[10px]` 102, `text-[11px]` 74, `text-[9px]` 31, `text-[15px]` 13, `text-[13px]` 12,
`text-[10.5px]` 8, `text-[8px]` 1. Allowed from now on: `text-xs` (12 px) as the smallest,
`text-[11px]` only for badges and table headings; nothing under 11 px.

## Spacing, radius, depth
Tailwind 4-px steps, plus three app variables: `--pad-block` 12 px, `--pad-row` 8 px,
`--gap-section` 32 px. One radius, `--radius` 6 px (sm 2, md 4, lg 6, xl 10). Shadows are the
shadcn `shadow-xs` / `shadow-sm` / `shadow-lg` for dialogs.

## Building blocks
- **Button** (`components/ui/button.tsx`): variants default / destructive / outline / secondary
  / ghost / link; sizes default 36 px, `sm` 32 px (used 101 times), `lg` 40 px, `icon` 36 px,
  `icon-sm` 32 px. **None reaches 44 px on a phone** (W-07).
- **Input**: 36 px high, `text-base md:text-sm`. Since 5 Dec an unlayered rule at the end of
  `index.css` (marked `web-design: inputs-16px`) makes every typing field 16 px on touch screens,
  whatever size a screen asked for, so iPhone never zooms; mouse screens keep the small sizes.
- **Focus**: every building block shows a solid 2 px `ring-ring` on keyboard focus (was a
  half-strength 3 px grey ring). Hand-made fields add `focus-visible:ring-2 focus-visible:ring-ring`.
- **Dialog**: sized to the visible viewport (`--vvh`), safe-area aware, scrolls inside itself.
- **Sheet**: the More sheet and the TopBar side panel are safe-area aware.
- **Toast**: Radix toast, top on phones with safe-area padding, a live region.
- Table, Card, Badge, Select, Popover: shadcn defaults.

## Navigation
- **Desktop:** `SidebarNav` (grouped, dark chrome) + `TopBar` (sticky, blurred, safe-area aware).
- **Phone:** `MobileBottomNav` (below `md`): four tabs for the pages used every shift — Home,
  Calendar, Tasks, Handover — and **More**, a sheet with every other page, search and the
  account. John's choice, Nov 2026; People lives under More. Tabs are 64 px tall with safe-area
  padding; the sheet's Close button is 44 px.
- Pages reached from inside another page need their own Back (there is no browser Back from the
  home screen) — not yet checked screen by screen.

## Phone and home screen
- Safe areas: handled on TopBar, bottom nav, More sheet, dialogs, toasts and the TopBar panel.
  One sticky element without it: `components/SidebarNav.tsx:81` (desktop-only, so probably fine).
- Inputs: 16 px on touch screens, enforced in `index.css` (fixed 5 Dec, W-01).
- Tap size: see W-07 / W-09.
- Service worker (`public/sw.js`): network-first for the app's own files, never caches API
  calls, deletes old caches on activate. Good: crewing is never served from yesterday's cache.
- Offline: nothing tells the person they are offline (W-12).
- Pinch-zoom is allowed; Reduced Motion is honoured in 4 places.
- `frontend/a11y.css` (a global focus outline and `sr-only`) is **not imported anywhere**, so it
  does nothing. Focus rings come from the building blocks. Keep it unloaded or delete it — loading
  it now would draw an outline AND a ring on every control.

## Words
Sentence case. The crew's words: watch, appliance, rider, crewing, handover, hydrant, TOIL.
Dates should be UK format on purpose (`toLocaleDateString('en-GB', …)`) — 17 places don't say
(W-14).

## Scores (provisional, from code — redo on the phone)
| Area | Score | Why |
|---|---|---|
| Accessibility | 2→3 | 5 Dec: icon names and focus ring fixed; 2 clickable divs and 67 unlabelled fields left |
| Phone fit | 2→3 | 5 Dec: no more zooming fields; small buttons and no offline notice left |
| Consistency | 2 | Drift 1.0: hand-typed colours and sizes; no warning / success / info roles |
| States | ? | Needs eyes on the screens |
| Words | 3 | Crew vocabulary used; a few "An error occurred" and "Loading..." |

## Open (most serious first; delete each line when fixed)
- **W-05 [P1 · type]** 150 pieces of text under 11 px (`text-[9px]`, `text-[10px]`, 10.5 px in
  `index.css`, one 8 px). Fix: raise to the scale, screen by screen, starting with the crewing
  board and the bottom nav badges.
- **W-06 [P2 · a11y]** 2 clickable `div`s that a keyboard cannot reach:
  `pages/Reports.tsx:208` (a report row that navigates — should be a `Link`) and
  `components/CalendarWidget.tsx:695` (tap an empty slot to add; needs a keyboard route, e.g. the
  existing "New" button is enough if it is said to be the alternative).
- **W-07 [P2 · phone]** Buttons are 32-36 px; 44 px is the gloved-thumb size. 149 controls are
  32 px or smaller. Fix once in `components/ui/button.tsx`: `pointer-coarse:` sizes (default →
  44, sm → 40, icon → 44) so the desk layout does not change.
- **W-09 [P2 · a11y]** 3 buttons only 20 px across (WCAG minimum is 24):
  `InspectionPlans.tsx:108` and `:117` (move up / down), `targets/CommunityCard.tsx:100`.
- **W-11 [P2 · consistency]** No warning / success / info colours in the theme, so 146 colours
  are typed by hand and 89 light shades (e.g. `text-red-500` error text in `AddPersonModal`) sit
  on white below 4.5 : 1. Fix: add `--warning`, `--success`, `--info` (+ "on" colours) and move
  screens to them over time.
- **W-12 [P2 · phone]** Nothing says when the phone is offline; a request just fails. Fix: a
  small "Offline — showing what was loaded at 06:58" bar.
- **W-13 [P2 · a11y]** 67 fields with no label a screen reader can read (placeholder only), and
  14 drag interactions to check for a tap alternative (WCAG 2.5.7).
- **W-14 [P3 · words]** 13 "An error occurred"-style messages, 22 "..." instead of "…", 17 dates
  with no `en-GB`.
- **W-15 [P3 · look]** Purple gradient avatars (`CrewingBoard`, 13 places) and 37 small
  uppercase "eyebrow" labels — the generated look; solid watch colours would carry meaning.

## Good — keep these
- The phone bottom nav: four shift tabs + More, safe areas right, 44 px Close.
- Dialogs and sheets sized to the visible screen, safe-area aware, scrolling inside themselves.
- A visible keyboard focus ring on every building block (brand indigo since 5 Dec).
- The service worker never caches API data and clears old caches.
- Complete home-screen install files; pinch-zoom left on; `lang="en"`.
- Inputs default to 16 px on phones (the overrides are the problem, not the block).
- No gradient text, no blocked paste, no positive tabIndex, every dialog has a title.

## Fixed
- **W-01** (5 Dec) 51 fields zoomed the page on iPhone → one rule in `index.css`: typing fields
  are 16 px on touch screens. Confirmed in the built CSS; still to try on a phone.
- **W-02** (5 Dec) 38 icon-only buttons had no name → each has an `aria-label` saying what it
  does ("Save changes", "Delete address", "Copy invite link" …); the Policies view switch also
  says which view is on (`aria-pressed`), the missed-target button whether it is open.
- **W-03** (5 Dec) Dark-mode brand buttons 3.53 : 1 → dark ink on the indigo, 5.29 : 1. The
  indigo itself is unchanged, so the 83 places it is used as text still pass.
- **W-04** (5 Dec) Focus ring 2.59 : 1 and drawn at half strength → the brand indigo, solid,
  6.79 : 1 light / 5.29 : 1 dark, in the 7 building blocks. 4 hand-made fields that removed the
  outline got the ring back; 2 places are accepted with a reason (the search palette's only
  field; Radix menu items, which highlight the focused row).
- **W-08** (5 Dec) Field borders 1.26 / 1.47 : 1 → 3.64 / 3.30 : 1.
- **W-10** (5 Dec) Quiet text on grey panels 4.34 : 1 → 5.05 : 1.
- Also (5 Dec): the TOIL row's edit / delete and the toast's close button were hover-only → they
  show on touch screens and on keyboard focus.

## How to check
```
node .claude/skills/web-design/scripts/audit.cjs --root frontend --ignore client.ts
node .claude/skills/web-design/scripts/contrast.cjs --theme frontend/index.css --pair brand:background --pair brand-foreground:brand
```
4 Dec 2026: 216 files, **391 to fix, 912 to look at, DRIFT 1.0** (drifting: 532 hand-typed
colours and sizes in 53,038 lines). Contrast: 36 pairs, 6 fail.
5 Dec 2026 after W-01/02/03/04/08/10: **301 to fix, 950 to look at** (input-zooms moved from
FAIL to CHECK because of the global rule), 4 accepted, DRIFT 1.0. Contrast: 38 pairs, all pass.
No rules skipped. Add `--ignore dist` if a build sits in `frontend/dist`.

## Decision log (newest first)
- 5 Dec 2026 — Fixed W-01, 02, 03, 04, 08, 10 (John: "let's do changes"). Decisions: the focus
  ring is the brand indigo; dark-mode brand buttons use dark ink rather than a darker indigo
  (a darker indigo would have failed in the 83 places indigo is text); fields are 16 px on
  touch screens by a global rule rather than editing 51 screens. Found that `a11y.css` is not
  loaded; the audit now ignores CSS nothing imports.
- 4 Dec 2026 — Record written from the code; first review is code-only (no sign-in in the cloud
  session). Smallest text from now on is 11 px. Findings W-01…W-15 wait for John's choice.
- Nov 2026 — Phone navigation: four tabs (Home, Calendar, Tasks, Handover) + More; the old ☰
  drawer removed; People under More (John).
