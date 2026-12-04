# <App> design record

Written from the code on <date>. Records what IS; the "Open" list records where the code does
not yet follow it. Read this before changing any screen.

## The app in one line
Who uses it, where (desk / phone / both), and the one job it does for them.

## Platforms
Stack, browsers, phone install (home-screen app? which status-bar style?), light / dark.

## Theme (roles, not swatches)
| Role | Variable | Light | Dark | Use for |
|---|---|---|---|---|
| Page | --background | | | |
| Text | --foreground | | | |
| Quiet text | --muted-foreground | | | |
| Action / selected | --brand | | | |
| Focus | --ring | | | |
| Danger / warning / success / info | | | | |

Contrast: `contrast.cjs --theme <css>` result and date.

## Type
Family, the scale in use (and which sizes are allowed), weights, where monospace is used.

## Spacing, radius, depth
The spacing steps in use, radius token, shadow levels.

## Building blocks
Button (variants, sizes, and how they reach 44 px on a phone), Input, Select, Dialog / Sheet,
Table, Card, Badge, Toast — and when to use which.

## Navigation
Desktop sidebar, phone bottom bar, which pages are where, how every page gets back.

## Phone and home screen
Safe areas, tap size, input size, offline behaviour, service-worker update.

## Words
Vocabulary (the crew's words), sentence case, button naming, date and time format.

## Open (delete each line when fixed)
W-01 [P? · area] …

## Fixed
W-00 … (date)

## How to check
The exact audit and contrast commands, any `--skip` with its reason, accepted exceptions,
today's numbers and drift.

## Decision log (newest first)
- <date> — what was decided and why.
