# The Station Hub — design record

Written from the code on 4 Dec 2026 with the `web-design` skill (`.claude/skills/web-design/`).
It records what IS; the "Open" list records where the code does not yet follow it. Read this
before changing any screen.

**How this first review was done:** from the code only. The app needs a Clerk sign-in and the
Encore backend, neither of which the cloud session can run, so there are no screenshots yet and
the five-area scores below are provisional. Every finding was confirmed by opening the file at
the line given — but not against the app-wide CSS, which is how three findings (W-01, W-05,
W-07) turned out to be wrong; see "Withdrawn" under Fixed. The next review should start on
John's phone, from the home screen.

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
| Success | --success | 0.52 0.13 150 | 0.78 0.15 155 | done, in date, settled (text and icons) |
| Warning | --warning | 0.55 0.14 60 | 0.82 0.15 80 | due soon, pending, attention |
| Info | --info | 0.52 0.13 240 | 0.78 0.11 235 | neutral notices, leave |
| Danger | --destructive | (as above) | | errors, overdue, delete |

Status colour (Dec 2026): `text-success`, `text-warning`, `text-info`, `text-destructive` — never
`text-green-500` and friends, which are 2-3.8 : 1 on white. A pale tint behind them is fine
(`bg-green-500/10 text-success`).

**The Calendar and Tasks screens have their own look** (`--cal-*` variables in `index.css`, the
"v2" style, inline styles). Its roles include `--cal-on-brand` (white on the indigo fill),
`--cal-danger-solid` (a red that white text can sit on), `--cal-scrim` / `--cal-scrim-faint`
(the dimmed backdrop behind pop-ups). Deliberate palettes (task label colours, routine-day
header colours, watch colours, event-type colours) are marked `web-design-palette`.

Contrast (`contrast.cjs --theme frontend/index.css`): 4 Dec 36 pairs, 6 fail → 5 Dec **50 pairs,
all pass** (status roles included).

## Type
IBM Plex Sans for everything, IBM Plex Mono for codes, times and small group labels. Tailwind's
scale for most text; `text-[11px]` for badges and table headings. **Desk-only compact sizes:**
`text-[9px]`, `text-[10px]` and `text-[10.5px]` exist for dense desk labels, and the Nov 2026
phone pass (`index.css`, `@media (max-width: 767px)`) lifts every one of them — plus `.eyebrow`,
`.divider-label` and the calendar's small labels — to 11 px on phones. Nothing is under 11 px on
a phone. The Calendar / Tasks look sets sizes inline (`fontSize: 13`), which is most of the
remaining "arbitrary-size" drift.

## Spacing, radius, depth
Tailwind 4-px steps, plus three app variables: `--pad-block` 12 px, `--pad-row` 8 px,
`--gap-section` 32 px. One radius, `--radius` 6 px (sm 2, md 4, lg 6, xl 10). Shadows are the
shadcn `shadow-xs` / `shadow-sm` / `shadow-lg` for dialogs. Cards no longer lift on hover
(5 Dec): hover changes colour, never position.

## Building blocks
- **Button** (`components/ui/button.tsx`): variants default / destructive / outline / secondary
  / ghost / link; sizes default 36 px, `sm` 32, `lg` 40, `icon` 36, `icon-sm` 32 **on a mouse**.
  On a touch screen the Nov 2026 phone pass makes every Button, Input, Select trigger and tab
  list at least 44 px (`@media (pointer: coarse)` in `index.css`). Hand-made `<button>`s don't
  get that: give them `pointer-coarse:min-h-11 pointer-coarse:min-w-11`, `.tap` (a 44 px hit area
  for one that stands alone), or `before:absolute before:-inset-2.5 before:content-['']` for a
  small corner button.
- **Input**: 36 px, `text-base md:text-sm`. On touch screens every typing field is 16 px
  (Nov 2026 phone pass), so iPhone never zooms whatever size a screen sets.
- **Focus**: every building block shows a solid 2 px `ring-ring` (brand indigo) on keyboard
  focus. Hand-made fields add `focus-visible:ring-2 focus-visible:ring-ring`.
- **Labels**: every field has a visible label AND a name a screen reader can read (`<Label
  htmlFor>` + `id`, or `aria-label`). Placeholders are examples only.
- **Dialog**: sized to the visible viewport (`--vvh`), safe-area aware, scrolls inside itself.
- **Sheet**: the More sheet and the TopBar side panel are safe-area aware.
- **Toast**: Radix toast, top on phones with safe-area padding, a live region; its close
  button shows on touch screens.
- **OfflineBar** (`components/OfflineBar.tsx`): under the top bar on every page when the phone
  is offline.
- Table, Card, Badge, Select, Popover: shadcn defaults.

## Navigation
- **Desktop:** `SidebarNav` (grouped, dark chrome) + `TopBar` (sticky, blurred, safe-area aware).
- **Phone:** `MobileBottomNav` (below `md`): four tabs for the pages used every shift — Home,
  Calendar, Tasks, Handover — and **More**, a sheet with every other page, search and the
  account. John's choice, Nov 2026; People lives under More. Tabs are 64 px tall with safe-area
  padding; the sheet's Close button is 44 px.
- Rows that go somewhere are links (`<Link>`), so they work with a keyboard and open in a new tab.
- Pages reached from inside another page need their own Back (there is no browser Back from the
  home screen) — not yet checked screen by screen.

## Phone and home screen
- Safe areas: handled on TopBar, bottom nav, More sheet, dialogs, toasts and the TopBar panel.
- Full-height screens use `dvh`, not `vh` (5 Dec).
- Tap size, field text and small print: the Nov 2026 phone pass in `index.css` (above).
- Service worker (`public/sw.js`): network-first for the app's own files, never caches API
  calls, deletes old caches on activate: crewing is never served from yesterday's cache.
- Offline: the OfflineBar says since when, and that changes won't save until back online.
- Dragging: every drag has a tap alternative (person picker on the crewing board, the card menu
  on the task board, Move up / Move down on checklists). Marked `web-design-drag-alternative`.
- Pinch-zoom is allowed; Reduced Motion is honoured, including the "now" markers on the hero.
- `frontend/a11y.css` is **not imported anywhere**, so it does nothing. Keep it unloaded or
  delete it: loading it now would draw an outline AND a ring on every control.

## Words
Sentence case for buttons and labels ("Save handover", "Add person"). The crew's words: watch,
appliance, rider, crewing, handover, hydrant, TOIL. One "…" character. Errors say what to do
("Check your connection and try again."), never "An error occurred". Dates and numbers are
formatted for the UK on purpose (`'en-GB'`).

## Scores (provisional, from code — redo on the phone)
| Area | 4 Dec | 5 Dec | Why |
|---|---|---|---|
| Accessibility | 2 | 3 | Names, labels, focus, keyboard rows, drag alternatives fixed; not yet tried with VoiceOver |
| Phone fit | 3 | 3 | (corrected: the Nov phone pass already covered zoom, tap size and small print) + offline bar |
| Consistency | 2 | 3 | Status roles, palettes named, drift 1.0 → 0.7; the Calendar / Tasks look is still separate |
| States | ? | 3 | (8 Dec, stand-in data) empty states say what to do; a failed page now says so instead of going white |
| Words | 3 | 4 | Ellipses, error wording, UK formats, sentence case |

## Open
- **W-16 [P3 · consistency]** The Calendar / Tasks look sets 291 font sizes inline and has its
  own colour variables. It is consistent within itself; moving it onto the shared scale is a
  restyle to judge on screen, not blind.
- **W-17 [P3 · look]** 28 small uppercase section labels inside widgets and lists. Kept as the
  app's house style for group labels (like the sidebar); not for form labels or headings.
- **S-06 [P2 · phone] needs John's OK** The app ignores the phone's own dark-mode setting: it
  starts light and only the Settings toggle changes it. Suggest a third choice, "Match my
  phone", kept OFF by default so nobody's screen changes overnight.
- **S-07 [P2 · phone] needs John's OK** On a phone every page shows its name twice: the top bar
  says "Settings" and the big heading under it says "Settings" again, about 70 px of the first
  screen. Options: hide the big heading on phones, or hide the top-bar name until you scroll.
  A look change on every page, so not done blind.
- **S-08 [P3 · consistency]** The helper-key "Lasts 30 days" box is the browser's own dropdown,
  not the app's Select; it looks different from every other dropdown.
- **To check on a phone:** the dark-ink brand buttons in dark mode, the darker field borders,
  cards without the hover lift, the offline bar (turn on Aeroplane mode), Move up / Move down
  on a routine card, solid avatar colours.

## Good — keep these
- The Nov 2026 phone pass in `index.css`: 16 px fields, 44 px controls, 11 px minimum text on
  phones. It is the reason three of the first review's findings were wrong.
- The phone bottom nav: four shift tabs + More, safe areas right, 44 px Close.
- Dialogs and sheets sized to the visible screen, safe-area aware, scrolling inside themselves.
- The service worker never caches API data and clears old caches.
- Complete home-screen install files; pinch-zoom left on; `lang="en"`.
- No gradient text, no blocked paste, no positive tabIndex, every dialog has a title.

## Fixed
- **S-01** (8 Dec) No safety net: one bad value while drawing a page blanked the whole app to
  white. Now the page says "This page couldn't load" with Reload / Home, the top bar and nav
  keep working, and moving to another page clears it (`components/ErrorBoundary.tsx`, one round
  each page in `Layout.tsx`, one round the whole app in `main.tsx`).
- **S-02** (8 Dec) The sign-in, sign-up and reset password boxes showed "••••••••" as a hint,
  which looks like a password already typed. Removed.
- **S-03** (8 Dec) Home tiles cut their note to one line ("No shifts in the next thr…"). Now two
  lines before cutting.
- **S-04** (8 Dec) "click" on a touch app: the crewing roster says "tap a slot to pick someone";
  empty states say "Use …" / "Choose files" instead of "Click …".
- **S-05** (8 Dec) About 80 more Title Case buttons, tabs and headings → sentence case ("New report",
  "Crewing board", "Log hours"). Kept: acronyms (J4, TOIL, OK, CoS), watch names, ranks, the
  SFRS form name "Watch Based Quarterly Checklist", and Apple's own "Add to Home Screen".
- **W-02** (5 Dec) 38 icon-only buttons had no name → each says what it does.
- **W-03** (5 Dec) Dark-mode brand buttons 3.53 : 1 → dark ink on the indigo, 5.29 : 1.
- **W-04** (5 Dec) Focus ring 2.59 : 1 at half strength → brand indigo, solid, 6.79 / 5.29 : 1;
  four hand-made fields got their ring back.
- **W-06** (5 Dec) The report row is now a real link; the calendar's tap-a-time shortcut is
  documented as having the New button as its keyboard route.
- **W-08** (5 Dec) Field borders 1.26 / 1.47 : 1 → 3.64 / 3.30 : 1.
- **W-09** (5 Dec) Five buttons under 24 px → 24 px on a mouse, 40-44 px hit areas on touch;
  the inline source numbers in the Assistant and the TOIL tick box are accepted exceptions.
  Also 22 small hand-made buttons get a 44 px touch size.
- **W-10** (5 Dec) Quiet text on grey panels 4.34 : 1 → 5.05 : 1.
- **W-11** (5 Dec) Theme roles for success / warning / info; 77 pale status texts and icons moved
  to them; the calendar's white-on-indigo, backdrops and red Delete button named in the theme
  (the Delete button's white text was 3.8 : 1, now 4.8 : 1); deliberate palettes marked.
- **W-12** (5 Dec) Offline bar.
- **W-13** (5 Dec) 66 fields got a name a screen reader reads; sign-in, sign-up and reset fields
  got the right autofill (`email`, `current-password`, `new-password`), and fields about
  someone else are `autoComplete="off"`; checklists got Move up / Move down.
- **W-14** (5 Dec) 22 "..." → "…", 14 vague errors → what to do, UK number formats, sentence-case
  buttons.
- **W-15** (5 Dec) Purple-to-indigo gradients on avatars, icon tiles and page backgrounds →
  solid colours (indigo-600; teal-700 for an assigned seat, amber-700 for an external person).
- Also (5 Dec): hover-only TOIL buttons and toast close show on touch; `vh` → `dvh`;
  `transition-all` → named transitions; toggle knobs slide by transform; pulsing markers honour
  Reduced Motion; the shared Card no longer lifts on hover.
- **Withdrawn — the first review was wrong:** W-01 (fields zooming), W-05 (text under 11 px on
  phones) and W-07 (buttons under 44 px on phones) were already handled by the Nov 2026 phone
  pass in `index.css`, which the first version of the script did not read. My duplicate 16 px
  rule was removed. The desk-only small sizes are a recorded decision, not a fault.

## How to check
```
node .claude/skills/web-design/scripts/audit.cjs --root frontend --ignore client.ts --ignore dist
node .claude/skills/web-design/scripts/contrast.cjs --theme frontend/index.css --pair brand:background --pair brand-foreground:brand --pair success:background --pair warning:background --pair info:background
```
The audit's first lines say which global rules it found (16 px fields, 44 px controls, phone
text floor) and which CSS it ignored because nothing loads it.
- 4 Dec 2026 (first script): 391 to fix, 912 to look at, DRIFT 1.0. Contrast 6 of 36 fail.
- 5 Dec 2026 (script reads the phone pass): before fixes 166 to fix; after **0 to fix, 664 to
  look at, 144 accepted with a reason, DRIFT 0.7**. Contrast **50 pairs, all pass**. Type check
  clean, build clean. The "look at" items left are: autofocus (36, all inside a dialog or after
  a tap — reviewed), input-zooms (covered by the phone pass), arbitrary-size and small-desk-text
  (W-16 and the desk-only decision), eyebrow-label (W-17).

## Decision log (newest first)
- 8 Dec 2026 — First look at the screens. The cloud session cannot run Encore or sign in, so the
  app was run with stand-in data (a signed-in Watch Commander, every list empty) at iPhone size,
  light and dark, 14 pages, scrolled to the end. That shows layout, words and empty states, not
  real data. Bottom of every page clears the nav; the install banner is big but remembered for
  7 days once closed. Fixed S-01 to S-05; S-06 and S-07 wait for John.
- 5 Dec 2026 (afternoon) — "Do the rest". Merged main first (31 commits). Found the Nov 2026
  phone pass and withdrew W-01 / 05 / 07. Decisions: status colours are theme roles; the
  Calendar / Tasks look keeps its own variables but no raw white or backdrop colours; small
  uppercase group labels stay as house style (not on form labels); avatars are solid, not
  gradients; cards don't lift on hover; desk-only 9-10.5 px labels are allowed because phones
  lift them to 11 px; `autoComplete="off"` on fields about someone else.
- 5 Dec 2026 — Fixed W-02, 03, 04, 08, 10 (John: "let's do changes"). The focus ring is the
  brand indigo; dark-mode brand buttons use dark ink (a darker indigo would have failed in the
  83 places indigo is text). Found that `a11y.css` is not loaded.
- 4 Dec 2026 — Record written from the code; first review is code-only (no sign-in in the cloud
  session). Findings W-01…W-15 wait for John's choice.
- Nov 2026 — Phone pass (16 px fields, 44 px controls, 11 px phone text) in `index.css`. Phone
  navigation: four tabs (Home, Calendar, Tasks, Handover) + More; People under More (John).
