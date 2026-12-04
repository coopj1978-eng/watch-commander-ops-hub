# On a phone, from the home screen

The Station Hub is a website that crews add to their home screen. Opened that way it runs
full-screen with no address bar and no browser Back button, under the iPhone's clock and above
its home bar. These rules are what changes. They come mostly from our phone-app skill
(`mobile-design`, Kardio) translated to the web, plus the web-specific parts none of the
skills we read covered.

**Test on a real phone, opened from the home screen, not in a desktop browser shrunk down.**
Say which one a finding came from.

## 1. The edges

- `viewport-fit=cover` plus a black-translucent status bar means the page draws **behind the
  clock and notch and under the home bar**. Anything fixed to the top needs
  `pt-[env(safe-area-inset-top)]`; anything fixed to the bottom needs
  `pb-[env(safe-area-inset-bottom)]` (or `calc(…px + env(safe-area-inset-bottom))`).
  `[audit: fixed-bar-unsafe, fixed-top-unsafe]`
- **Use `dvh`, not `vh`.** `100vh` is the height with the browser bars hidden, so the bottom
  of a full-height screen is cut off while they show. `h-dvh` / `100dvh`.
  `[audit: viewport-height]`
- **Never switch off pinch-zoom** (`user-scalable=no`, `maximum-scale=1`). `[audit: zoom-blocked]`

## 2. Thumbs, not mice

- **44 × 44 px for anything tapped**, more for anything tapped in a hurry or in gloves. A
  small icon can keep its look and get a bigger hit area from padding or a `before:` layer.
  `[audit: small-target, tiny-target]` The shadcn defaults are 32-40 px: decide once, in the
  design record, how the app makes them 44 on a phone (e.g. a `pointer-coarse:` size).
- **Nothing works only on hover.** Buttons that appear on row hover are invisible on a phone.
  Show them, or put them in a menu, below `md:`. `[audit: hover-only]`
- **Primary actions sit where the thumb is**: the bottom half of the screen, the bottom bar,
  a bottom sheet. Not a small link in the top corner.
- **`touch-action: manipulation`** on the page removes the double-tap-zoom delay;
  `-webkit-tap-highlight-color` is set on purpose and replaced by our own pressed state.
- **Touch and wheel listeners are passive.** `[audit: non-passive-touch]`

## 3. Typing

- **Text in a field is at least 16 px on a phone**, or iPhone zooms the whole page when the
  field is tapped and leaves it zoomed. shadcn's inputs are `text-base md:text-sm` for this
  reason; adding `text-sm` or `text-xs` to one undoes it. `[audit: input-zooms]`
- **The right keyboard**: `type="email"`, `type="tel"`, `inputMode="numeric"` for service
  numbers and codes, `enterKeyHint` on the last field.
- **Autofill**: `autoComplete` on names, emails, phones and passwords.
  `[audit: input-no-autofill]`
- **No `autoFocus` on a page**: on a phone it throws the keyboard up over the page before the
  person has read it. Inside a dialog they just opened it can be fine. `[audit: autofocus]`
- **The keyboard must not cover the field or the Save button**: a sheet's footer sits above
  the keyboard, or the form scrolls the field into view.

## 4. No browser around it

- **There is no Back button.** Every screen past the first needs its own way back, and the
  Android back gesture must do the same thing.
- **Links that leave the app** (policies, external references) open in the browser on
  purpose and say so, or the person is stranded outside the app with no way home.
- **Pull-to-refresh does not exist** in a home-screen app on iPhone: a screen whose data goes
  stale needs its own refresh, or refreshes itself when the app comes back to the front.
- **Scrolling inside a sheet stays inside the sheet**: `overscroll-contain` on sheet and dialog
  bodies, so the page behind does not move.

## 5. Offline and updates

- **Say when it is offline**, and keep showing the last data with its time ("Rota as of
  06:58"), not a blank screen. Crews use it in appliance bays and basements.
- **The service worker never serves today's crewing from yesterday's cache**: data requests go
  to the network first; old caches are deleted when a new version activates; a new version
  tells the person to reload instead of half-updating. `[audit: sw-stale]`
- **The install files are complete**: name, short name, start URL, `standalone`, 192 and 512
  icons, a maskable icon, and the iPhone tags in `index.html`.
  `[audit: manifest-incomplete, manifest-icons, ios-head]`

## 6. Interruptions

- **A call, a shout or a turn-out can interrupt anything.** Coming back must find the same
  screen, the same scroll position and anything half-typed still there.
- **Ask for notifications or location only after the person did something that needs it**,
  with a sentence saying why — never on first load.

## 7. Motion and comfort

- **Reduced Motion** (iPhone Settings → Accessibility → Motion) turns slides into fades.
- **Dark mode follows the phone** unless the person picked one, and the status bar colour
  (`theme-color`) matches the top of the screen in both modes.
