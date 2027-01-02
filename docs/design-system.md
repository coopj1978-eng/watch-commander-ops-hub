# The Station Hub — design record

First written from the code on 4 Dec 2026 with the `web-design` skill
(`.claude/skills/web-design/`); rewritten on 23 Dec 2026 after the visual refresh. It records
what IS; the "Open" list records where the code does not yet follow it. Read this before
changing any screen.

**How the refresh was checked:** every page, pop-up and inner screen was photographed in a real
browser over the live hub's data (reading only, nothing saved), light and dark, at 390, 360 and
320 px and at 1440, 1100, 820 and 768 px, and swept by script for the things listed under
"Finishing a screen". It has not been tried on John's own iPhone, or with VoiceOver.

## The app in one line
Watch managers and crews at a fire station use it on the station PC and on their own phones
(installed to the home screen) to run the shift: crewing, calendar, tasks, handover, equipment
checks, hydrants, training and reports.

## Platforms
React 19 + Vite, Tailwind v4 (`frontend/index.css`), shadcn / Radix building blocks in
`frontend/components/ui`, Encore backend, the hub's own sign-in. Routes in `frontend/App.tsx`.
Installable: `public/manifest.json` ("The Station Hub", standalone, 192 / 512 / maskable icons),
`index.html` has `viewport-fit=cover`, a black-translucent iPhone status bar (so the home-screen
app draws under the clock and the home bar), `theme-color` and `lang="en"`. Light and dark mode
(`.dark` class, `color-scheme` set for both).

## Theme (roles, not swatches)
One look since the refresh: the cool greys, soft corners and tinted page that Calendar and Tasks
already had. The values are at the top of `index.css`; the `--cal-*` names point back to them.

| Role | Variable | Light | Dark | Use for |
|---|---|---|---|---|
| Page | --page | #f5f6fa | #0b0d18 | behind the cards |
| Surface | --background / --card | white | #141728 | cards, fields, pop-ups |
| Menu | --popover | white | #1b1f35 | menus, pickers |
| Text | --foreground | #111427 | #eceefa | all body text |
| Quiet text | --muted-foreground | #5a6180 | #989eb9 | secondary text |
| Quiet fill | --muted | #f2f3f8 | #1f243c | group headings, a hovered row |
| Groove | --track | #e7e9f1 | #242943 | behind a switch or a progress bar |
| Chosen tile | --raised | white | #363c5e | the picked answer in a switch |
| Hairline | --border / --border-strong | #e3e5ee / #cfd3e0 | #2a2f4a / #3b4166 | card edges / a white button or chip |
| Field edge | --input | #878ea8 | #6a7296 | fields (3 : 1 needed, W-08) |
| Action | --brand = --primary | indigo 0.48 0.16 268 | 0.62 0.16 268 | the one "act here" colour, every main button |
| Text on action | --brand-foreground | near-white | dark ink | words on a brand button |
| Picked, pale | --brand-soft / --brand-strong | #eceefe / #3730a3 | #22254a / #c7cbff | a chosen filter, day or row, and its words |
| Danger | --destructive (+ -foreground) | 0.53 0.215 27, white | 0.704 0.191 22, dark ink | errors, overdue, High priority, over a limit, delete |
| Success / Warning / Info | --success / --warning / --info | 0.52 / 0.55 / 0.52 | 0.78 / 0.82 / 0.78 | done / due soon, waiting / neutral notices |
| Focus | --ring | brand indigo | brand indigo | solid, 2 px |
| Dark frame | --chrome / --chrome-2 | #10132a / #191d3a | #0f1226 / #181c37 | side menu, Home's shift panel, messages |

- Status words and icons use the role (`text-success` …), never `text-green-500` and friends. A
  pale tint behind them is fine (`bg-emerald-500/10`, edge `/30`). A solid count is
  `bg-red-600 text-white`, a solid tick `bg-emerald-600 text-white`.
- On the dark frame, words are `text-white/55` or stronger (`/60` on the shift panel, whose
  corner glows); `/50` is for icons only.
- Colour is for problems: cards have no coloured tops, targets on pace are plain. Deliberate
  palettes (task labels, watches, event types, routine days) are marked `web-design-palette`.
  The one page that differs is a WC's and CC's Home on a phone: each part of it starts with a pale
  band in a cool colour of its own (`components/home/bands.ts`).

Contrast (`contrast.cjs`, 23 Dec): every pair passes in both themes. Quiet text 5.0 to 6.1 in
light and 5.4 to 7.3 in dark; field edges 3.0 to 3.3 and 3.8 to 4.1; red 5.1 or better on its own tint.

## Type
IBM Plex Sans for everything; IBM Plex Mono for codes, times and small group labels. Page
heading 28 px on a computer, 26 on a phone; card heading `text-sm font-semibold`; body 14;
hints 13. **Desk-only compact sizes** (`text-[9px]` to `[10.5px]`) are lifted to 11 px on a phone
by `index.css`; nothing is under 11 there. Small capitals are for group labels only, never form
labels, headings, table heads or statuses.

## Spacing, radius, depth
Tailwind 4-px steps, plus `--pad-block` 12 px, `--pad-row` 8 px and `--gap-section` 24 px.
Corners: `rounded-2xl` (20) a card, `rounded-xl` (14) a panel inside one, `rounded-lg` /
`rounded-md` (12 / 10) controls, `rounded-full` tags. `shadow-card` for a card, `shadow-raised`
for the picked tile. Cards never lift on hover: hover changes colour, not position.

## Building blocks
- **PageHeader** (20 pages): title, a line of what the page is for, the main button at the right.
  Home, Calendar, Tasks and a person's page have their own. On a phone the top bar already says
  the title, so it isn't said twice, but it's always there for a screen reader: one main heading
  and one `<main>` per page, and the top bar sits outside it. **PageTabs** for tabs,
  **SectionJumps** for a long page on a phone.
- **Grouped list**: records that used to be tall cards (documents, hydrants, contacts, training,
  bulletins, reports, admin) are one card of rows: `rounded-2xl border border-border/70 bg-card
  shadow-card`, `divide-y`, group headings on `bg-muted/50`. A row opens in place, one at a time in
  a pop-up. Unread things have a dot at the left.
- **Button**: default / outline / ghost / link / destructive / `destructive-ghost` (a quiet delete
  beside a main button). 36 px on a mouse (`sm` 32, `lg` 40), 44 on a touch screen. One filled
  button per screen, named after what it does ("Post bulletin", not "Submit"). A phone's pop-up
  buttons share the width.
- **Field** (`ui/field`): label above in sentence case, hint below, an error replaces the hint and
  is read out. **Segmented** for two to five answers (a watch, Day or Night, OK / Defect /
  Missing), **Switch** for on and off, **Chip** for filters, **HoursInput** for hours to the half
  (overtime, training), **HoursMinutesInput** for hours to the minute (TOIL), **WatchPerson** to
  pick someone, **CopyLink**, **Select** for more.
  Hand-made controls add `focus-visible:ring-2 focus-visible:ring-ring`.
- **Hours to the minute** are said and added up by `backend/lib/hoursMinutes`, never by hand:
  "9 hours 30 minutes" in a sentence, "9h 30m" in a figure or a table, `HoursFigure` when it's the
  big number on a card.
- **When a shift starts, ends and how long it is** comes from `backend/lib/shiftHours`, on the server
  and the pages: `shiftTimes` ("18:00–10:00"), `shiftTimesShort` ("18–10") and `shiftLength`, each
  for a date and Day or Night. Never type 08:00 or "14 hours": the weekend is different.
- **Dialog**: from the bottom on a phone, centred on a computer. `pinned` keeps the heading and
  buttons still while the middle scrolls; `beside` puts it next to what was pressed. It never
  puts the keyboard up by itself on a phone, starts in the first empty box on a computer, and
  gives the keyboard back to whatever opened it. **ConfirmBox** (`useConfirm`) is the one "are you
  sure?": the title is the question, the button says what happens. Leaving a half-done form asks.
- **Toast**: one at a time, on navy, with a mark for done, notice or warning; red when it failed.
  Since only one shows, a warning goes in the last one, never before it.
- **Menu** (`.cal-menu`): a line with more choices opens them under itself, one list at a time.
  Never beside it: on a phone that's off the edge.
- **DidntLoad** and **OfflineBar**: see "Loading, and a bad signal".
- **EmptyState**, **PersonAvatar** (solid, never a gradient), **WatchBadge**, **Badge**,
  **LineMenu** (one "…" per checklist line where there are fingers, a button each with a mouse:
  `useFingers()`).

## Navigation
- **Computer:** `SidebarNav` (grouped, dark) and `TopBar` (search, shift, bell).
- **Phone:** `MobileBottomNav`: Home, Calendar, Tasks, Crewing, and **More** for every other page
  (John's choice, Nov 2026). The round "+" adds a card or an event; hidden on Admin.
- Rows that go somewhere are links. An address with nothing at it says so; a page that isn't
  switched on yet says that; a page that gets no answer isn't "signed out".
- The signed-out pages share one frame (`SignedOutPage`). Password boxes have a show / hide eye.

## Phone and home screen
- 16 px fields, 44 px controls (40 in a menu), nothing under 11 px. `tap` gives a small link that
  stands alone a 44 px area; rows use `pointer-coarse:min-h-11`.
- `lib/visualViewport` keeps `--vvh` / `--vvt` (what can be seen) and `data-keyboard`;
  `--home-bar` and `--topbar` cover the iPhone's strips. Nothing sits under the clock or the home
  bar, and with the keyboard up a pop-up shrinks to what's visible, buttons included, with the box
  being typed in brought back into view.
- No page is wider than a phone, down to 320 px. A table that must scroll sideways keeps its name
  column still and shades that edge (`lib/sideScroll`).
- A name, a reason or a file name is never cut to less than about two-thirds: it wraps instead.
  A calendar square is the exception, since it opens. Drop-downs and hints end in "…".
- With Reduce Motion on, nothing slides, grows, turns or fills (one rule in `index.css`).
- Every drag has a tap alternative. Pinch-zoom is allowed. `sw.js` never caches API data.
- `frontend/a11y.css` is not imported anywhere. Keep it unloaded.

## Loading, and a bad signal
Nothing may read as "none", "0" or "all done" because it didn't load, or hasn't yet.
- Ask in this order: `didntLoad(q)`, then loading, then empty. `<DidntLoad>` is the one message;
  one "Try again" asks for everything missing on the page.
- A failed refresh never clears what's on screen. The bar under the top bar covers whatever
  doesn't say so itself, and says when a page is old. `meta: { extra: true }` marks what a page is
  whole without (weather, badges).
- "It's gone" and "not yours to see" are answers, said in their own words and not asked twice.
- Anything whose save replaces what's there (Routines, a reference's duties, the page
  switches, "Copy last" on the crewing board) can't be changed until it's in.
- "Show more" adds to a list, never swaps it. A counting-up number ends on the exact figure.

## On paper

The Crewing page is what gets printed: the crewing board, the handover notes, the rotas.

- Always light, whatever the screen is (`lightOnPaper` in `lib/theme.ts`), and paper-sized: `html`
  is 14 px in `@media print`, so words are 10.5 pt and the gaps shrink with them.
- Nothing you'd press: buttons, hints, suggestions and "You" tags are `print:hidden`. Of a few to
  pick from (`.seg`), only the picked one shows, as a heading. An empty seat stays as a box to
  write a name in.
- Names in full: `truncate` gets `print:whitespace-normal`, and the initials beside a name go.
- The crewing board is one sheet of A4: the shift at the top, the pumps side by side, canteen and
  detached under them, then the roster in three columns.
- The page's own margins go (`print:p-0`): the room left for a phone's bottom bar made a second,
  empty sheet. On a phone, Print is at the foot of the page.
- The quarterly report is a copy of the paper form and sets its own sizes in points.

## Whose is it?
- An entry you made on someone else's calendar isn't yours: it shows with their name, from the
  watch's calendar. Your own booking shows once.
- A day off, a cover or overtime is worth knowing, not a job to do: it isn't counted.
- An all-day entry says "All day", never a made-up time.
- One-to-ones, absence triggers and private notes are for the WC and CC, and the person's own.
- Edits, links and half-written notes belong to one person: they never follow you to the next.

## Words
Sentence case. The crew's words: watch, appliance, rider, crewing, handover, hydrant, TOIL,
"strike through"; the printed forms copy the paper. A code never shows: `station_drill` reads
"Station drill". One "…" character; no long dashes or "A · B · C" strings in a sentence. Errors
say what to do. Days lost are "working days" everywhere. Dates and numbers are UK, times 09:00.
A number a phone can't ring is plain text.

## Finishing a screen
Check each of these before calling it done, in light and dark:
1. widths 390, 360, 320, 820, 768 and 1440: nothing cut off, nothing off the side;
2. everything tapped is 40 px or more on a phone;
3. every box typed in with the keyboard up, on a tall iPhone and the smallest one;
4. the iPhone's clock and home bar pretended: nothing under them;
5. each request failing, then all of them, then no signal: no "none", "0" or "all done";
6. Reduce Motion on: nothing moves;
7. opened and closed with the keyboard: it goes back to what opened it;
8. printed, if it's something a watch prints: one sheet, no buttons, names in full;
9. against the version it replaces, word by word and button by button: nothing dropped by accident.

## Scores (from the screens, not from John's phone)
| Area | 4 Dec | 5 Dec | 23 Dec | Why |
|---|---|---|---|---|
| Accessibility | 2 | 3 | 3 | Every pair of colours passes, one heading a page, the keyboard comes back; VoiceOver still untried |
| Phone fit | 3 | 3 | 4 | Down to 320 px, keyboard up, clock and home bar |
| Consistency | 2 | 3 | 4 | One set of colours, corners, headings, lists, pop-ups and forms |
| States | ? | ? | 4 | Loading, empty, failed and old each say what they are |
| Words | 3 | 4 | 4 | Plain sentences, no codes |

## Open
- **W-16 [P3 · consistency]** Calendar and Tasks still set many sizes inline. Their colours and
  corners now come from the shared roles, so this is tidying, not something anyone sees.
- **W-17 [P3 · look]** Small uppercase group labels: kept as house style.
- **To check on a phone:** the bell's red count under the status bar, VoiceOver through a pop-up,
  and the keyboard on John's own iPhone.
- `CCDashboardWidgets.tsx` isn't shown to anyone; it still has the old look.

## Good — keep these
- The phone's four tabs and More; the side menu; ⌘K search.
- Each profile card is edited where it sits, with Save and Cancel in its header (John, Nov 2026).
- The service worker never caches API data and clears old caches.
- Complete home-screen install files; pinch-zoom left on.
- No gradient text, no blocked paste, no positive tabIndex, every dialog has a title.

## Fixed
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
- **W-12** (5 Dec) Offline bar; since 23 Dec it also says when part of a page is missing or old.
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
node .claude/skills/web-design/scripts/contrast.cjs --theme frontend/index.css --pair brand:background --pair brand-foreground:brand --pair success:background --pair warning:background --pair info:background --pair muted-foreground:page --pair muted-foreground:track --pair destructive-foreground:destructive --pair brand-strong:brand-soft
```
The audit's first lines say which global rules it found (16 px fields, 44 px controls, phone
text floor) and which CSS it ignored because nothing loads it.
- 4 Dec 2026 (first script): 391 to fix, 912 to look at, DRIFT 1.0. Contrast 6 of 36 fail.
- 5 Dec 2026 (script reads the phone pass): before fixes 166 to fix; after **0 to fix, 664 to
  look at, 144 accepted with a reason, DRIFT 0.7**. Contrast **50 pairs, all pass**. Type check
  clean, build clean. The "look at" items left are: autofocus (36, all inside a dialog or after
  a tap — reviewed), input-zooms (covered by the phone pass), arbitrary-size and small-desk-text
  (W-16 and the desk-only decision), eyebrow-label (W-17).
- 23 Dec 2026, after the refresh: **0 to fix, 645 to look at, 155 accepted with a reason**. Every
  colour pair passes. 334 page tests, 417 server tests.

## Decision log (newest first)
- 1 Jan 2027 — The assistant can put someone's TOIL record right (John, after showing it a paper TOIL sheet: "can we
  allow the assistant to do this change?"). It makes one card for one person: every line it would add, change,
  approve or delete, in date order, then the hours they'd have to take before and after, and whether that's what
  the sheet says. Nothing on it is folded away until it's confirmed, because that's what's being confirmed.
  Anything odd (time off on a day they weren't in, hours that are on the record already, a balance below zero) is
  a warning beside Confirm and not a refusal. A line that makes no difference to the hours, because it's waiting
  for approval or was rejected, says so. Confirm does all of it or none of it, and it's refused if the record has
  changed since the card was made, as its sums would be out. A newer card for the same person in the same chat
  takes the older one's place, and the older one says so instead of keeping its buttons. The word is "delete", as
  on the profile: "take off" reads as time off. When the lines don't come to what the sheet says, the card says by
  how much. If the WC or CC says to go by the sheet even so (John, 2 Jan 2027), the difference is a line of its own,
  "Adjustment to match the paper sheet", and the card says what the lines came to without it.
- 1 Jan 2027 — On a phone, each part of the roll call page starts with a pale band in its own colour (John, after
  using it for a shift: "perhaps a little colour to separate sections"). B10P1 is indigo, B10P2 teal, This shift
  sky blue, Crew's checks purple and Office grey. The three lists had headings on the page above their cards;
  now they're on the band, so all five start the same way. A thicker grey line comes before Canteen, which read
  as one more seat on B10P2. All of the colours are cool and come from the calendar's and the people's, so a gap
  (amber) and somebody who isn't in (red) are still the only warm things on it. Amber, red and the brand's blue
  can't be read on a band (4.0 to 4.3 : 1 for amber), so the weather and "Add" sit on white chips.
- 1 Jan 2027 — The roll call sheet sets the whole shift up, so a WC or CC needn't open the crewing board on a
  phone (John: "before the shift starts the CC/WC will set up the crewing, pick detached and canteen"). On a
  blank sheet "Fill the crew" gives everyone who's in a seat they can do, and "Copy last" puts the watch's own
  people back where they were, apart from anyone who's off. After that only what's left stands out. A gap is
  amber, says who'd be next, and has one button.
  Whatever's pressed opens from the bottom, asks one thing and lists the answers, the likeliest first. Most
  are one press. Then it closes and says what it did, with Undo. It works from the sheet as it was when it
  opened, so nothing moves under a finger. A skill somebody hasn't got is a warning beside their name, never a
  refusal, and the seats they can do come first. Numbers to ring are only fetched once a name's been pressed.
  One person to a seat, kept by the hub and not by the page, since two commanders can have the same shift
  open. Each change says who the page showed in the seat as well as who should be in it, and the second of
  two is stopped and told who's there. A change is all of it or none: nobody's left off a pump halfway
  through a swap, or an Auto-crew. The crewing board goes by the same rule and is otherwise as it was.
  "Not coming in" is a mark for that shift, not a sickness record. It counts them out as a booking does, stays
  on their seat in red until somebody's found, and comes off with "In after all", here or on the board.
  Booking them off sick is a press further on, and uses the same form as everywhere else.
  Canteen offers one name before two, because most shifts have one. Detached offers the next in line and
  when they last went, then the stations the watch has really sent people to. Bringing somebody back takes
  the day off the detachment rota too, from the board as well as from here.
  With no signal a change fails at once and says so, and what was open stays open. Presses are saved in the
  order they're made, each after the one before, so two quick ones both go in. A panel takes no taps for
  300 ms after its question changes, or while it closes: the second of a double tap would pick somebody.
  There's only ever one message up. If it says something wasn't saved, and the next thing's saved before that
  can have been read, the next message says both. Marking somebody as not in and filling their seat is one
  job, so one Undo takes back both. Undo says "Put back as it was". On a computer the keyboard goes back to
  the line that was pressed, even if it was a gap and is now a name: both have the same `data-opener`.
- 31 Dec 2026 — On a phone, a WC's and CC's Home starts with the roll call sheet (John: "this will be
  mainly used on the phone", "ideally a full list of the crewing (full names and positions), canteen,
  detached"). It's read out loud, so there's one name to a line, 17 px, in the order they're called, and
  everyone on the watch is on it once: riding, detached and where to, not placed, or off. Off is names
  only. Why is a press away, since a phone gets left lying about. Under it come one press to the pages
  they use most, then This shift, Crew's checks and Office, each ticked from Home. Whatever is only yours
  (your calendar, your own jobs) is behind "Just you", off the part that's read out. A wider screen keeps
  the shift panel.
  The sheet says what time it's from and is asked for again every minute. The last one stays on the phone
  for a bay with no signal, names and seats only, and goes when they sign out. Whatever didn't load says
  so: it never says "Nobody".
  Being on the board doesn't put you in. Somebody off sick, or booked off after they were given a seat,
  stays on it, marked, and is counted out: on the board, the sheet and Home's panel alike. Two people in
  one seat both show. Detaching somebody from a seat is one press and one detachment a day. Copying the
  last crew brings the watch's own people only: whoever was covering, and whoever was detached, was for
  that shift.
  Ticks: on Home's own lines the box is on the right, and in a list that's opened it's on the left, as on
  the cards, with an outline in the field colour (3 to 1) everywhere. Only the line pressed is sent, so two
  people on one list both count, and each goes as it's pressed, so none is left on a phone that's locked
  and put in a pocket. One that isn't saved comes off again and says why, with no signal too, where it used
  to wait and look saved. A list closes on its last tick, because the message with Undo comes up where its
  heading was. Undo puts a job back in the column it came from. Somebody else's tick is asked about first.
  On an extra shift it's all the other watch's: their crew, lists and jobs, which open on that shift on
  Tasks. Their handover can be read, and it says that only they can mark it.
  Whose list a routine card is on, the crew's or the office's, is set on the card in Routines, never
  guessed from its name.
  The page called Shift is Crewing (John's word) and opens on the board. Its address and its shortcut are
  the same, and searching "shift" or "handover" still finds it. With very large words a line's name goes
  under its label, not beside it, and the phone's bottom bar keeps all five.
- 30 Dec 2026 — "Weekly routine" is Routines, and the quarterly cards are in it, changed the same way
  as the rest and in a section of their own under the daily, weekly and monthly ones (John: "have the
  quarely section on its own"). He'd gone looking for where to change the report to the SC. There was
  nowhere: it was built in, and the note on its card sent him to a page with nothing on it. The section
  has the report, the five references' quarterly cards, any card made quarterly, and new ones. Each says
  who does it and when it's next due, since the day of the week doesn't: every watch or one, on its last
  tour of the quarter; whoever holds the reference; or whoever's on duty that day. A reference's is the
  same card as on Watch references, so it can be changed in either place, and both pages say so. A
  quarterly card can't be made again once its tour is over, so a deleted one is kept out of sight, with
  its cards from the boards, and Undo brings back the very same ones. A check's note says where its card
  is changed and opens Routines there, with a ring round it. With two people in Routines at once, only
  the card someone changed is sent whole, so neither undoes the other, and what the other did shows after
  the next save. A card's ⋯ opens its lists under the line pressed: beside the menu they were off the
  edge of a phone. On a touch screen its header colours fold away, or "Delete card" is out of sight.
  A link to one part of a page stays there; opening a page used to go back to its top after it.
- 26 Dec 2026 — TOIL can be taken off a shift someone is working for another watch, not only their own
  watch's (John: "the hub only lets someone take TOIL off a shift on their own watch's rota"). It counts
  an orange day, a flexi payback, and covering somebody's H4H or TOIL; not overtime, which is changed or
  deleted itself. The rule is in one file (`backend/lib/extraShifts`). "Log a shift" picks the shift they
  are down for and says whose it is before anything's saved; if there's no shift then, or they're off it
  already, it says that instead of leaving it to be found out later. On that watch's crewing board they
  move to "Not on this shift", with what they were coming in for, and their own watch's count doesn't
  change. The extra shift stays on the calendar with a line through it, "Taken as TOIL", so it can still
  be seen what the TOIL is off; the schedule's orange day says "Off as TOIL". It can't be moved or
  deleted from under the TOIL: the TOIL goes first, which gives the hours back and brings the shift back.
  The message after booking names the board and the calendars, since it isn't on their own watch's.
  Home's "My next shifts" no longer cuts a shift, a name or a reason short on a phone: the reason goes
  under the times, and the pill under both when it won't fit beside them.
- 26 Dec 2026 — Sunday's day shift starts at 10:00 and Saturday's night works on until then (John:
  "all the way through to 10am sunday morning"). So a Saturday's night is 16 hours and a Sunday's day
  8; every other day is still 10 and every other night 14. The hours were typed in all over the hub and
  are in one file now (`backend/lib/shiftHours`). What follows from it: Home, the top bar and the crewing board
  keep the night watch on until 10:00; station checks are due when that night ends, and Sunday's own
  come up two hours before 10:00; the bar on Home marks every two hours, then the end; TOIL and
  overtime start at that shift's own hours and follow the date as well as Day or Night, but hours
  somebody's typed are left alone. Where one line speaks for the whole week (the calendar's key, the
  weekly routine's rows) it gives the usual hours, with the different one under them. The crewing board
  says when the shift on duty finishes, since "Tonight's 2nd Night" is wrong at 09:00 on a Sunday.
  Bookings already saved keep the hours they were saved with.
- 26 Dec 2026 — TOIL is hours and minutes everywhere it's shown, typed or told (John: the profile's
  "is done in decimal"). 38.3 was being read as 38 hours 30 and is 38 hours 18, and people had typed
  hours and minutes with a dot. The hours and the minutes each have their own box now; a dot, a colon
  or "h" moves on from one to the other, so "9.30" typed the old way is 9 hours 30. The figures are
  still kept as decimals (finer than a minute, so nothing saved had to change), but each entry is
  turned into minutes before it's added up: three lots of 20 minutes are an hour, not 59. Overtime
  stays as it was, to the half hour. The profile's TOIL record stacks its lines by the width of its
  card, not the window's: beside a tablet's side menu the pencil and bin were off the edge.
- 24 Dec 2026 — Tasks, Training and Hydrants open as you left them, as People does (John: "it should
  auto save to your preference"). Each page's filters are on your account, so a phone and a computer
  match and nobody gets anyone else's; a search stays until the hub's closed. Something left on must
  never hide or decide a thing without a word, so: the board says "Showing 3 of 15 cards" with each
  filter there to press off (`tasks/FilterLine`), and a card you add that they'd hide says so, with
  "Show all"; a person who's left the watch isn't filtered on; Hydrants always opens on this year and
  your own route, so a tick can't land on one left open (someone with no watch gets the one they last
  picked), and says when nothing matches instead of showing nothing; "Plan training" has a Watch box
  that starts on your own, or on one you've picked on this visit. A link that's about something wins
  and isn't kept until you change it: Home's overdue tasks and hydrant faults open on just those, and
  a session opens on its own watch's training. Tasks still opens on your own watch's board; "All
  tasks" is in the address, so Back returns to it. "Overdue" in All tasks leaves out what's done and
  what has no date. A new page does the same with `lib/usePageSettings`, its rules in a file of their
  own with tests (`lib/taskFilters`, `lib/watchFilters`).
- 24 Dec 2026 — A skill's reminder is on the calendar of the person whose skill it is, and nobody
  else's (John: "this should flag up to the users watch commander as well as the user"). It used to
  be asked for once, when a skill was added, as an entry for the whole station with a job for the
  watch, and it never followed the skill. Now the server keeps one entry a skill, "Renew …", which
  moves, changes its name and goes with it, and can't be changed on the calendar: its card opens your
  skills instead. At 07:00 that day the bell tells the person and their Watch Commander, and opens
  the Skills tab. Decisions: a watch with no Watch Commander has its Crew Commanders told; a Watch
  Commander's own only tells them; it never says again what "expiring soon" has just said; a day
  that's gone puts nothing on. The form fills in 30 days before it expires (today, if that's gone)
  and says under the box what will happen and who's told. One with no expiry date is "Due for
  renewal" once its day comes, not "Expires today". The reminders already set were put on.
- 24 Dec 2026 — "Give a task to several people" (a Crew Commander's Home) had never saved one: it
  left out who gave it. It saves all of them or none now, for a WC, a CC or the admin only, and each
  person is told as they are for a single task. Everyone's due the same day unless you space them out,
  since a day apart soon runs into the watch's days off; spaced out, it says when the last one's due.
  When it can't be saved it says why, and keeps what was typed.
- 24 Dec 2026 — A handover stays on the handover (John: it "goes on the calendar and the next watch
  ons tasks section, this should stay on the handover only as a quick note for the next watch"). A
  "Needs doing" line used to make a card, which sat on the next watch's board and on every shift
  ahead until somebody ticked it off. It makes none now, and a card left over from before is off
  every list, download and alert that shows tasks; one already done still says who did it, on its
  note. The notes are only in Shift → Handover notes. Decisions: Home says "Handover to read" and
  opens them, and the tab has an amber count, until anyone on the watch it's for presses "Mark as
  read" on the note itself, for the whole watch; the newest note is open, and so is any your watch
  hasn't read; a line kept up until a date is at the top for every watch until then, not on Tasks;
  the form says a job for the board goes in Tasks.
- 23 Dec 2026 — Shortcuts on the Assistant's new-chat screen (John: nobody else should "see the exact
  messages", but "a similar question can be saved … and used as a short cut"). "Save as a shortcut",
  under a question of your own, opens a box that starts with it in general terms: only what's asked,
  with [name], [date], [email] or [phone] where it says one (`backend/lib/shortcutRules.ts`). You put
  it as you like, and it's a button for every WC, CC and admin, first on the screen so a phone needs
  no scroll; what the assistant's for and the examples come after. Only the words in the box are kept.
  Nothing records the message or chat they came from, the page doesn't say who saved it (the activity
  log does, as for anything shared), and a full name from the station is turned down. Pressing one
  puts it in the message box with its first blank picked out; nothing's sent. Whoever saved it, or the
  admin, can change it or take it off.
- 23 Dec 2026 — A note saved from the assistant is only for whoever saved it (John: "the notes
  should only be seen by the person that wrote those"), other WCs, CCs and admins included, as
  notes on a person's page already were. It replaces "notes stay with WCs, CCs and admins" in "One
  place for documents" below. In Documents your own say "Only you" where a file has its category,
  the filter is "Your notes", and the card in a chat says "Only you will see it" before you save.
  The assistant answers you from your own notes and nobody else from them; the activity log and its
  download show your note lines to you alone; your notes go when your account does. What everyone
  needs goes into Documents as a file.
- 23 Dec 2026 — Personal calendar entries stay out of the activity log for everyone but the person
  they belong to (John: "hide the personal entries"), in Admin and in the download from Reports, as
  private notes and private tasks already did: added by hand, by a calendar key or from one of the
  assistant's cards, and once deleted too. It goes by whose calendar the entry is on now. Deleting
  one records whether it was personal; for entries deleted before that nothing says, so their lines
  are kept to whoever made them. One rule for both: `backend/lib/logPrivacy.ts`.
- 23 Dec 2026 — A page never pulls you back: the router keeps the page you're leaving until the next
  one is drawn, and People, Tasks and the Assistant could change their own address in that moment,
  which brought you back to them. A page that changes its own address later than the press, as
  filters settle or a list comes in, asks `lib/stillOn.ts` first. A first message sent in the
  Assistant no longer takes you to its chat if you've gone to another page or chat meanwhile.
- 23 Dec 2026 — One place for documents (John: "it seems as though those could be shared"): the
  Assistant's Knowledge box listed the same files as Library → Documents, so it's gone and its
  button goes to Documents, which now also holds the notes saved from the assistant's chats.
  Decisions: one list, newest first, a note told from a file by its tile and its button (Read,
  not Download) in the same places; notes stay with WCs, CCs and admins, and say so where a file
  has its category; how far the assistant has got is above the list, with a way to act, only when
  something's waiting or can't be read, and otherwise one quiet line at the end; while firefighters
  can't open the page, it says so; files wait up to 2 seconds for the notes that go in among them,
  so lines don't jump; "knowledge base" isn't said on screen, it's Documents. A message typed in
  the Assistant and not sent stays, with its chat, while you look something up on another page.
- 23 Dec 2026 — People opens as you left it (John: "it should auto save to your preference"):
  watch, filters, order and columns are kept as they're changed, with nothing to press, on the
  device and on the person's account, so another computer or phone opens the same. Decisions:
  the newest change wins; opening a page keeps nothing, only changing something does, so the
  first-visit start (own watch and station) lasts until then and "Clear them" stays cleared; a
  link that carries filters wins for that visit; filters and columns are kept apart, because a
  phone has no columns; the order is picked on the table's headings, so a phone stays in watch
  order; a search is for now, not a preference, so it lasts until the hub is closed. The page
  never waits more than two seconds to hear, and says nothing when it can't. Any page can do the
  same: `lib/usePageSettings`, with its name added to the server's `lib/pageSettings`.
- 23 Dec 2026 — The visual refresh (John: "can you make the app visually better?"). Every page
  brought to the look Calendar and Tasks already had, in separate commits so any one can be
  dropped, then every pop-up and inner screen. Decisions, each in its section above: one set of
  roles; tall cards of records become grouped lists (Hydrants 12,367 px to about 1,000 on a
  computer, Documents 3,632 to 1,466, Contacts 4,218 to 1,941); pop-ups come from the bottom on a
  phone; one shared form field, switch, question box and message; the page's own words when
  something doesn't load; a person's page never carries edits to the next person; Home doesn't
  count a day off as a job; the notifications panel left as it was (John: not yet). Ideas looked
  at on 21st.dev, no code copied: page-header-5, app-dashboard-shell, app-1, team-directory.
  Error messages had no `--destructive-foreground` (dark on red, 2.8 to 4.2 : 1): now 5.9 and 6.8.
  Compared with live word by word before finishing: Print had gone from the Shift page on a phone,
  so it's back, at the foot; the board prints on one clean sheet (On paper). Home's shift list
  holds nine lines and, when a shift has more, keeps the ones with a time: finished lines give way
  first, then those with no time.
- 22 Dec 2026 — A shift picked on the Tasks page opens in full, and a task you give yourself is
  yours alone (John: "click on the tomorrow button or next shift and it should bring everything
  up in full, tick box, calendar entries, training etc."; "when a user I assign a task to myself I
  would like it only to appear to me"). Decisions: every line and link of a card is on the page
  (`components/tasks/ShiftCard`), so nothing has to be opened to be read or ticked; a box that
  can't be ticked yet is grey, says when it opens on the card and again when it's pressed, and is
  `aria-disabled`, never missing; a part that didn't load says so with "Try again" and shows no
  count, so it never reads as 0; `Only you` (a padlock tag) marks a private task everywhere it's
  listed; long phone pages share one jump bar (`components/SectionJumps`: looks 36 px, takes a
  44 px tap); a board card's "…" stays beside its first row of tags and more tags wrap under it;
  the "Now" tag on the row of shifts went from 9 to 11 px. Audit 0 to fix, all colour
  pairs pass. Known, not changed: error messages (`variant: "destructive"`, 181 places) have no
  `--destructive-foreground`, so they're dark on red: 4.15 : 1 in light, 2.77 : 1 in dark, and
  4.5 is the least they should be.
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
