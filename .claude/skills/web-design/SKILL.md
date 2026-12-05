---
name: web-design
description: Review, polish or design the screens of a React + Tailwind web app (shadcn / Radix) so it is accessible, consistent and works properly on a phone — including when it is installed on the home screen — instead of looking generated. Use when asked to review / audit / score a web app's design, build or restyle a page, check accessibility, contrast, tap targets or phone behaviour, or run a design check before a release. Sibling of `mobile-design` (which is for Expo / React Native apps).
---

# Web design

A way of working on the screens of a web app, written for The Station Hub (React 19, Vite,
Tailwind v4, shadcn / Radix, installed on crews' phones as a home-screen app). It is the web
sibling of our `mobile-design` skill (Kardio): same habits — a design record, measure before
and after, a numbered list of findings that John approves before anything changes — with the
rules swapped for the web.

It is written in our own words and installs nothing.

## Where this comes from, honestly

Read on 2026-12-04, as text only — nothing in them was installed or run. Each licence allows
reuse; none of their text or code is copied here.

| Skill | Licence | What we took |
|---|---|---|
| **Impeccable** (Paul Bakaus) | Apache 2.0 | "Operate" mode for tools (familiar is a feature); critique and audit run SEPARATELY so the checker does not anchor the judgement; the five-area 0-4 score and P0-P3 priorities; the polish order; most of the tells (gradient text, glow, side stripes, grey on colour, the AI palette, eyebrow labels, fake liveness); states for every control; type and motion numbers |
| **Web Interface Guidelines** (Vercel) | MIT | Most of the checkable rules: real elements not clickable divs, named icon buttons, focus never removed, no blocked paste or zoom, `transition-all`, the "…" character, URL state, `{count && …}`, touch and safe-area details; the terse `file:line` finding format |
| **frontend-design** (Anthropic) | Apache 2.0 | "Would I have made exactly this for any other dashboard?" as the test for a default; one bold thing per screen and remove one decoration; every visual device must carry information; words named after what happens and in the user's vocabulary; the tells about stat tiles, "A · B · C" strings and monospace labels |
| **web-quality-skills** (Addy Osmani) | MIT | Evidence discipline: a finding from source code is a lead, not a measurement, and the report says which it is; performance people feel (layout shift, reserved image space, feedback before heavy work); the manifest / install checks; capping noisy output |
| **a11y-audit** (Alireza Rezvani) | MIT | The WCAG 2.2 AA list, especially the four 2.2 additions (target size, dragging, focus not obscured, accessible sign-in) plus consistent help; the Radix-specific checks (dialog title, auto-focus overrides); checking each `dark:` text colour against the dark background |

And from our own `mobile-design` skill: the design record, the baseline, `web-design-ok`
exceptions, DRIFT, measure-don't-hope, and everything in `reference/phone.md` about thumbs,
edges, interruptions and Reduced Motion. None of the five skills covered home-screen web
apps; that chapter is ours.

### What we left out, and why

| Left out | From | Why |
|---|---|---|
| Landing-page modes, "bolder", "delight", "overdrive", hero and display-type rules | Impeccable, frontend-design | The Station Hub is a tool opened many times a shift. Consistency beats novelty; there is no hero. |
| A fresh palette and typefaces per brief; "self-host a characterful font" | frontend-design, Impeccable | The app has a theme. The plan step becomes "check against the existing tokens". |
| SEO, structured data, sitemaps, `llms.txt`, field Core Web Vitals | web-quality-skills | Behind a login; too few users for field data. |
| Server-rendering, hydration, Next.js-only and server security-header rules | Vercel, web-quality-skills | A Vite single-page app; headers belong to the host. |
| Title Case for buttons | Vercel | We write sentence case (Kardio decided the same). |
| Their scripts (a Rust detector, Python scanners, a bash checker) | all | Our `audit.cjs` rebuilds the useful checks in plain Node, parses multi-line JSX (theirs missed it), and puts landmark checks only where they belong. |
| The a11y-audit skill's contrast numbers and sample dialog | a11y-audit | Its Tailwind ratios were wrong and its sample dialog hid itself from screen readers. Ours computes ratios from the real theme. |
| Vue / Angular / Svelte notes; print, email, RTL | several | Different stack, not in scope. |

## What actually makes the difference

1. **A design record, read before every change.** Every decision (colours, type, spacing,
   how buttons reach 44 px on a phone) is written once in `docs/design-system.md` and
   followed; most inconsistency comes from designing each screen from scratch.
2. **Judge first, then measure, then compare.** Look at the screens and write down what is
   wrong *before* running the script, so the script's list does not become the review.
3. **Measure, don't hope.** Every claim is a file and line, a contrast ratio or a screenshot,
   re-measured after the fix.
4. **Findings before fixes.** A numbered list (W-01, W-02 …) with a priority; John chooses
   what to fix. Nothing in the app changes until he has.

## Order of working

### 1. Read the record

Read `docs/design-system.md`. If there is none, write it from the code first
(`templates/WEB-DESIGN.md` shows the shape): the theme variables, type scale, spacing, the
building blocks in `components/ui`, the navigation, and the decisions already taken. It
records what IS, not what should be.

### 2. Look before measuring

For each screen in scope, at phone width (390 px) and desktop, in light and dark mode — on a
real phone from the home screen where possible:

- What is the one thing this screen is for? Is it the most prominent thing?
- Score five areas 0-4: **accessibility, phone fit, consistency with the record, states
  (loading / empty / error / busy), words**. 4 = nothing to fix, 0 = blocks people.
- Note tells (`reference/tells.md`) and anything a person would trip over.

Write these down before step 3.

### 3. Measure

```
node .claude/skills/web-design/scripts/audit.cjs --root frontend --ignore client.ts
node .claude/skills/web-design/scripts/contrast.cjs --theme frontend/index.css --pair brand:background
```

- FAIL = a measurable rule is broken. CHECK = look at it; it is often fine.
- A finding from source is a **lead**: open the code (and the screen) and confirm it before it
  goes on the list. Say how each finding was confirmed: code, screenshot, or phone.
- A deliberate exception gets a `web-design-ok: <reason>` comment on the line; it then counts
  as accepted, with its reason next to the code. A deliberate palette (watch colours, label
  colours) gets `web-design-palette: <reason>` above it (to the next blank line) or
  `web-design-palette-file: <reason>` at the top; a drag area with a tap alternative gets
  `web-design-drag-alternative: <what to tap>` at the top of the file.
- **Read the app's global CSS before believing a finding.** Phone rules often live there, not
  on the component (the Station Hub's Nov 2026 phone pass makes fields 16 px, buttons 44 px and
  small text 11 px on phones). The script now reads them, but only from CSS the app actually
  loads; check its opening lines, which say what it found and what it ignored.
- `--write-baseline` after a review; `--baseline` next time lists only what is new.
- DRIFT (hand-typed colours and sizes per 100 lines): under 0.5 healthy, 0.5-2 drifting,
  over 2 systemic.

### 4. Write the findings

In the record's "Open" section, one per line, most serious first:

`W-07 [P1 · phone] Fields with text-sm zoom the page on iPhone — 51 fields, e.g.
components/InspectionPlans.tsx:319. Fix: drop text-sm/xs from Input, or max-md:text-base.`

Priorities: **P0** blocks someone from doing the job; **P1** a real barrier or a WCAG AA
failure; **P2** inconsistency or friction; **P3** polish (keep these few). Also list what is
good, so it is kept.

### 5. Fix, in this order (only what John chose)

1. Anything that stops a task. 2. Missing states (loading, empty, error, busy, offline).
3. Accessibility and phone barriers. 4. Drift from the record (tokens, sizes, building blocks).
5. Visual polish. 6. Clean-up.

Fix at the building block when possible (`components/ui/button.tsx` once, not 150 buttons).
Re-run the script and the contrast check; give before / after numbers; move each fixed item
to "Fixed" with its date.

### 6. Record

Add a dated line to the record's decision log: what was decided and why. Update the audit
command in the record if a rule was skipped for the whole app, with the reason.

## Building a new screen

Read the record; sketch the screen's one job and its four states; use the existing building
blocks (`components/ui`, the layout, the page container); write the words in the crew's
vocabulary; then step 3 on the new files only (`--only` or a baseline).

## Files

- `reference/rules.md` — the rules, grouped, with the numbers.
- `reference/phone.md` — the home-screen app chapter.
- `reference/tells.md` — 39 generated-look tells with the alternative.
- `scripts/audit.cjs` — the static check (`--help`).
- `scripts/contrast.cjs` — contrast for hex / rgb / oklch, and a whole theme file (`--help`).
  Very saturated oklch colours outside the screen's range are clipped, so their ratio is an
  estimate.
- `templates/WEB-DESIGN.md` — the shape of a design record.
