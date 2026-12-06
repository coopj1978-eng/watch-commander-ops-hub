# Tells: what makes a web app look generated

A "tell" is a choice that nobody made: the default an AI (or a template) reaches for when it
was not told otherwise. One alone is harmless; five together and people stop trusting the
screen. Each one comes with the alternative. `[audit: …]` means the script looks for it.

Before calling a screen done, ask: **"Would I have produced exactly this for any other ops
dashboard?"** If yes, it is a default, not a decision.

## Colour and surface

1. **Purple-to-blue (or indigo-to-pink) gradients**, especially on avatars, heroes and
   buttons. → Solid colour from the theme; a gradient only where it carries meaning.
   `[audit: ai-gradient]`
2. **Gradient text.** → Solid text, weight or size for emphasis. `[audit: gradient-text]`
3. **Glows**: coloured shadows with no offset. → Shadows are for elevation and are neutral.
   `[audit: glow-shadow]`
4. **Every card the same**: same radius, same soft grey shadow, same border, in every size.
   → Hierarchy: the important thing differs; most things need no box at all.
5. **Gradient washes and blurred colour blobs behind content.** → A plain surface.
6. **Near-black `#0B0B0B` / `#111` and cream backgrounds typed by hand.** → Theme roles.
   `[audit: raw-colour]`
7. **Grey text on a coloured pill.** → The pill's own hue, dark on light.
   `[audit: grey-on-colour]`
8. **The accent everywhere** (every icon, every heading, every link indigo). → Accent means
   "act here" or "selected".
9. **Thick coloured stripe down the side of every card.** → Fine as a status marker with one
   consistent meaning; otherwise drop it. `[audit: side-stripe-card]`

## Type and labels

10. **A small uppercase, widely tracked label over every heading** ("OVERVIEW", "INSIGHTS").
    → The heading alone. Keep caps for table headings and short badges.
    `[audit: eyebrow-label]`
11. **"A · B · C" meta strings and "WORD — phrase" labels.** → Separate, aligned fields.
12. **One word of a heading picked out in another colour or style.** → Plain heading.
13. **Monospace for small labels to look "technical".** → Monospace only for codes, service
    numbers and times that must line up.
14. **Big number + tiny label + gradient as the default stat tile.** → Ask whether the number
    needs a tile at all; often a sentence or a table row is clearer.
15. **Text under 11 px to fit more in.** → Fewer things. `[audit: tiny-text]`
16. **Inter everywhere** (or any one default font) with no decision recorded. → Fine for a
    tool if it was chosen; write the choice in the design record.

## Layout

17. **Everything centred.** → Left-aligned text and grids; centre only short, single things.
18. **Three equal feature cards in a row.** → Tools are not landing pages.
19. **Icon in a rounded tinted square above every card title.** → Icons where they help
    recognition (nav, status), not as decoration.
20. **01 / 02 / 03 numbering when there is no sequence.** → Numbers only for real steps.
21. **A card inside a card inside a card.** → Space and a heading.
22. **Every section the same height and padding** (monotonous rhythm). → Size by content.

## Motion and liveness

23. **Everything fades or slides in on arrival**, again on every visit. → Motion only for
    things the user did. (Checked by eye.)
24. **Pulsing "live" dots on data that is fetched once.** `[audit: fake-liveness]`
25. **Bounce and spring easing in a working tool.** → Ease-out.
26. **Hover lift (translate-y + bigger shadow) on every card.** → Hover changes colour, not
    position; the hit area never moves.

## Words

27. **"Oops! Something went wrong."** → What failed, and what to do. `[audit: oops-error]`
28. **Seamless, effortless, streamline, empower, unlock, elevate.** `[audit: buzzword]`
29. **Buttons ending in "→"** and links that say "Learn more". → Say where it goes.
30. **"Submit", "OK", "Yes".** → Name the action. `[audit: vague-action]`
31. **"Loading..." with three dots, everywhere the same.** → "Loading the rota…".
    `[audit: three-dots]`
32. **Em-dashes in every sentence and "Not X. Y." slogans.** → Ordinary sentences.
33. **Exclamation marks on success.** → "Handover saved."

## Website habits that look wrong on a phone

34. **Hover-only actions.** `[audit: hover-only]`
35. **Tiny tap targets** (the 32 px icon button). `[audit: small-target]`
36. **A top bar sitting under the clock** when opened from the home screen.
    `[audit: fixed-top-unsafe]`
37. **Full-height screens cut off at the bottom** (100vh). `[audit: viewport-height]`
38. **The page zooming when a field is tapped.** `[audit: input-zooms]`
39. **Dropdowns where a bottom sheet would fit the thumb**, and tables that scroll sideways
    instead of becoming cards.
