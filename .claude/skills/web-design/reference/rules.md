# Web design rules

The rules this skill reviews against. Each one is short, specific and, where it can be,
measurable. `[audit: rule-id]` means `scripts/audit.cjs` looks for it; everything else needs
eyes on the screen. Phone and home-screen rules are in `phone.md`; the look-alike list is
`tells.md`.

Numbers in one place, so they are never typed twice:

| What | Number |
|---|---|
| Body text contrast | 4.5 : 1 |
| Large text (24 px, or 18.66 px bold), icons, input borders, focus rings | 3 : 1 |
| Tap target on a phone | 44 × 44 px (gloved thumb) |
| Smallest allowed target anywhere (WCAG 2.2, 2.5.8) | 24 × 24 px, or 24 px clear around it |
| Text in a field on a phone | 16 px or more (smaller makes iPhone zoom) |
| Smallest text | 11 px for labels and badges; 14 px for anything read |
| Reading line | 45-75 characters |
| Feedback motion | 100-150 ms |
| Routine motion (open, close, move) | 150-250 ms; exits faster than entrances |

## 1. Accessibility (WCAG 2.2 AA) — everyone can use it

- **Use the real element.** `<button>` for actions, `<a>`/`<Link>` for going somewhere. A
  `div` with `onClick` cannot be reached by keyboard and is not announced as a control.
  `[audit: click-on-div]` A backdrop that closes a dialog is the exception: Escape is its
  keyboard route.
- **Everything has a name.** An icon-only button gets `aria-label` (or `sr-only` text); the
  icon inside gets `aria-hidden`. The visible words must be part of the name (2.5.3): a
  button that says "Save" must not be labelled "btn-1". `[audit: icon-button-no-name]`
- **Pictures:** `alt=""` for decoration, a few words for meaning. `[audit: img-no-alt]`
- **Focus is always visible.** Never remove an outline without a replacement; a focus ring
  needs 3 : 1 against what is around it. Sticky headers, bottom bars and toasts must not cover
  the focused control (2.4.11): use `scroll-padding` the height of the bars.
  `[audit: focus-removed]` · ring colour: `contrast.cjs --theme`
- **Keyboard order follows the screen.** No `tabIndex` above 0. `[audit: tabindex-positive]`
  Nothing hidden from screen readers can take focus. `[audit: hidden-but-focusable]`
- **Every dialog has a title** (a visually hidden one is fine), closes on Escape and returns
  focus to what opened it. Radix does the last two: don't switch them off with
  `onCloseAutoFocus={e => e.preventDefault()}` without a reason written next to it.
  `[audit: dialog-no-title]`
- **Every field has a label that stays.** A placeholder is an example, not a label.
  Radio and checkbox groups sit in a `fieldset` with a `legend`. `[audit: input-no-label]`
- **Errors say what, why and how to fix**, in words beside the field (not just a red
  border), linked with `aria-describedby`; focus moves to the first error on submit; what was
  typed is kept.
- **Status changes are announced:** toasts and "saved" messages use a live region (the Radix
  toast already does). The live region exists before the message is put in it.
- **Colour is never the only signal.** On-call / off-run / sick pills carry a word or an
  icon too.
- **Dragging always has a tap alternative** (2.5.7): Move up / Move down, a menu, a select.
  `[audit: drag-only]`
- **Help is in the same place on every page** (3.2.6), and nothing asks for the same thing
  twice in one flow (3.3.7).
- **Sign-in works with password managers:** right `autoComplete`, paste allowed, no puzzle.
  `[audit: input-no-autofill, paste-blocked]`
- **The page title changes with the route**, and `<html lang>` is set.
  `[audit: html-no-lang]`
- **It survives** 200 % zoom, a 320 px wide window and larger text without losing content.
  Pinch-zoom is never switched off. `[audit: zoom-blocked]`

## 2. Colour

- **Colours come from the theme**, never typed into a component. The theme holds roles, not
  swatches: page, raised surface, text, quiet text, action, focus, border, and the four states
  (success, warning, danger, info). `[audit: raw-colour]` → the DRIFT score.
- **The accent means "act here" or "selected"**, nothing else. If everything is indigo,
  nothing is.
- **Measure every text-on-background pair in both modes.** `contrast.cjs --theme index.css`
  covers the theme; a palette class (`text-red-500`) is checked by hand.
  `[audit: light-text-on-light, dark-text-on-dark]`
- **Grey text on a coloured background** looks dirty and usually fails: take the text from the
  background's own hue (red-900 on red-100). `[audit: grey-on-colour]`
- **Dark mode is designed, not inverted.** Light shades (300/400) for text on dark; borders
  that are visible; status colours re-checked.
- **Translucent text and stacked see-through layers** make contrast depend on what is behind:
  measure the blend, or use a solid colour.

## 3. Type

- **One family, a fixed scale, two or three weights.** No fluid `clamp()` headings in a tool.
- **Sizes come from the scale**; `text-[13px]` is drift. `[audit: arbitrary-size]`
- **Nothing under 11 px.** `[audit: tiny-text]` Anything a person reads — a name, a time, a
  note — is 14 px or more.
- **Numbers that line up use `tabular-nums`** (rotas, times, counts in tables), and dates are
  formatted for the UK on purpose: `toLocaleDateString('en-GB', …)`. `[audit: date-no-locale]`
- **Headings wrap with `text-balance`**, paragraphs with `text-pretty`; reading lines 45-75
  characters; line-height at least 1.3.
- **Uppercase with wide tracking is for table headings and short badges**, not a label over
  every section. `[audit: eyebrow-label]`

## 4. Layout and spacing

- **Group by space before adding boxes.** Tight inside a group, clearly wider between groups;
  more space above a heading than below it.
- **One spacing scale** (Tailwind's 4 px steps); no card inside a card.
- **Hierarchy shows in the styling**: the one thing that matters on a screen is bigger,
  bolder or first. Cards, dialogs and chips do not all share the same radius and shadow.
- **At most four choices per decision point.** One primary action, one or two secondary, the
  rest in a menu.
- **Responsive changes are structural** (a table becomes cards, a sidebar becomes a bottom
  bar), not everything shrinking.
- **Long and empty content is planned for:** a very long name, an empty list, 500 rows, a slow
  network. `truncate` needs `min-w-0` on its flex parent.

## 5. Motion

- **Motion answers something the user did** (open, close, confirm, move) and shows what
  changed. No entrance animation on every section; nothing replays on every visit.
- **Animate `transform` and `opacity`**, never width, height, top, left or margin.
  `[audit: animate-layout]` Name the properties instead of `transition-all`.
  `[audit: transition-all]`
- **Ease-out, no bounce or elastic** in a working tool. A pulsing dot means live data — only
  use it when the data really updates by itself. `[audit: fake-liveness]`
- **Reduced Motion is honoured** (`motion-reduce:` / `motion-safe:`): travel becomes a fade.
  `[audit: no-reduced-motion]`
- **Content is visible by default**; an animation that fails must never leave it hidden.

## 6. States — every control and every screen

- **Every control** has rest, hover, focus, pressed, disabled, busy; and where it applies,
  error and done.
- **Every list or screen** has four separate states: loading (a skeleton shaped like the
  content), empty (says what to do next), error (says what failed and offers a retry), and
  the content. "Loading" and "nothing here" never look the same.
- **A save button locks while saving**, so a double tap cannot save twice, and says what it
  is doing ("Saving…").
- **Leaving with unsaved work asks first**; deleting offers Undo where it can, otherwise a
  confirm that names the thing ("Delete 'Ladder check'?").
- **Filters, tabs and pages live in the URL**, so Back works and a link can be shared.
- **`{count && …}` prints a 0**: use `count > 0 &&`. `[audit: zero-renders]`

## 7. Words

- **Name actions by what happens**: "Save handover", "Book sick", "Assign to Blue Watch" —
  never OK, Yes, Submit or Click here. The same action keeps its name all the way through
  (a "Publish" button gives a "Published" toast). `[audit: vague-action]`
- **Use the crew's words**, not the database's: "rider", "appliance", "watch", "on the run".
- **Errors say what failed and what to do**, without apologising or joking.
  `[audit: oops-error]`
- **Empty states tell the next step** ("No checks due today. Scheduled checks appear here.").
- **Sentence case** for buttons, headings and menu items. One ellipsis character (…) for
  "in progress" and "more to choose". `[audit: three-dots]`
- **Plain facts, no marketing.** `[audit: buzzword]`
- **Loading text names the real job** ("Loading the rota…"), never fake progress.

## 8. Performance a person feels

- **Pictures reserve their space** (`width`/`height` or `aspect-ratio`) so nothing jumps.
- **Nothing is inserted above what someone is reading** (banners and toasts take a reserved
  slot or overlay).
- **Feedback before heavy work**: the press shows at once, the slow part follows.
- **Long lists** (over ~100 rows) are paginated or virtualised.
- **Fonts** use `display=swap`; only the critical one is preloaded.
- **User-typed HTML is sanitised** before `dangerouslySetInnerHTML`. `[audit: raw-html]`
