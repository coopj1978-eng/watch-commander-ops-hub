#!/usr/bin/env node
/**
 * web-design audit — a static check of a React + Tailwind web app's screens, including the
 * parts that matter when it is installed on a phone's home screen. It never changes the
 * app's code.
 *
 * "Measure, don't hope": every finding is a file and a line, so a review can say "12 icon
 * buttons with no name" instead of "some buttons are unlabelled", and can be re-run after a
 * fix to prove the number went to zero.
 *
 * Usage (from the repository root):
 *   node .claude/skills/web-design/scripts/audit.cjs --root frontend [options]
 *
 *   --root <dir>      the web app's folder (default: current directory). index.html and
 *                     public/manifest.json / public/sw.js are looked for inside it.
 *   --ignore <text>   skip any file whose path contains <text> (repeatable)
 *   --tokens <text>   also treat paths containing <text> as design-token files (repeatable)
 *   --only <rule>     run one rule (repeatable)
 *   --skip <rule>     leave one rule out (repeatable). For a rule the app has decided against
 *                     as a whole. Write the decision in the design record next to the command.
 *   --all             print every finding (default: first 25 per rule)
 *   --json            machine-readable output
 *   --write-baseline <file>   save today's findings to <file> (the only thing this script
 *                     ever writes, and only when asked)
 *   --baseline <file> list only what is NEW since that baseline; count what is still there
 *                     and what has gone. Findings are matched by rule + file + the text of the
 *                     line, never the line number. With a baseline the exit code reflects NEW
 *                     failures only, so a release check is run without one.
 *
 * Accepting a deliberate exception: put a comment containing `web-design-ok: <reason>` on the
 * flagged line or the line above it (in JSX: {/* web-design-ok: … *\/}). It is then counted as
 * accepted instead of reported, and the reason stays next to the code.
 *
 * Two levels:
 *   FAIL   a measurable rule is broken (exit code 1 if there are any)
 *   CHECK  a pattern that is often wrong and needs a look; never fails the run
 *
 * It reads source code only. It cannot see what a wrapper component renders, what cn() merges
 * at run time, or anything visual (hierarchy, rhythm, taste). A clean run means "no known
 * pattern found", not "the design is good" — and a finding from source is a lead to confirm,
 * not a measurement.
 *
 * No dependencies; plain Node 18+ on macOS, Linux and Windows.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// ------------------------------------------------------------------ args
function parseArgs(argv) {
  const a = { root: process.cwd(), ignore: [], tokens: [], only: [], skip: [], all: false, json: false, baseline: null, writeBaseline: null };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--root') a.root = path.resolve(argv[++i]);
    else if (k === '--ignore') a.ignore.push(argv[++i]);
    else if (k === '--tokens') a.tokens.push(argv[++i]);
    else if (k === '--only') a.only.push(argv[++i]);
    else if (k === '--skip') a.skip.push(argv[++i]);
    else if (k === '--baseline') a.baseline = path.resolve(argv[++i]);
    else if (k === '--write-baseline') a.writeBaseline = path.resolve(argv[++i]);
    else if (k === '--all') a.all = true;
    else if (k === '--json') a.json = true;
    else if (k === '--help' || k === '-h') a.help = true;
    else {
      console.error(`Unknown option: ${k}`);
      process.exit(2);
    }
  }
  return a;
}

// ------------------------------------------------------------------ files
const SKIP_DIRS = new Set(['node_modules', '.git', '.claude', 'dist', 'build', 'coverage', '__tests__', '__mocks__', '.vite', 'public']);
const SOURCE_EXT = new Set(['.tsx', '.jsx', '.ts', '.js', '.css']);

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), out);
    } else if (e.isFile()) {
      if (!SOURCE_EXT.has(path.extname(e.name))) continue;
      if (/\.(test|spec|d)\.[jt]sx?$/.test(e.name)) continue;
      if (/\.config\.[jt]s$/.test(e.name)) continue;
      out.push(path.join(dir, e.name));
    }
  }
}

const slash = (p) => p.split(path.sep).join('/');

function isTokenFile(rel, extra) {
  const p = slash(rel);
  if (extra.some((t) => p.includes(t))) return true;
  return /(^|\/)(tokens|design-tokens|theme|palette|colors?)\.(css|[jt]sx?)$/i.test(p);
}

// ------------------------------------------------------------------ helpers
function lineOf(src, index) {
  let n = 1;
  for (let i = 0; i < index; i += 1) if (src.charCodeAt(i) === 10) n += 1;
  return n;
}

/** Blank out comments (keeping line breaks) so commented-out code is never reported. */
function stripComments(src, css) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += d ?? '';
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
    } else if (!css && (c === '"' || c === "'" || c === '`')) {
      quote = c;
      out += c;
      i += 1;
    } else if (!css && c === '/' && d === '/' && src[i - 1] !== ':') {
      while (i < src.length && src[i] !== '\n') {
        out += ' ';
        i += 1;
      }
    } else if (c === '/' && d === '*') {
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      out += '  ';
      i += 2;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** The text of a JSX opening tag starting at `start` (the "<"), braces and strings respected. */
function openingTag(src, start) {
  let depth = 0;
  let quote = null;
  for (let i = start + 1; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === '\\') i += 1;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    else if (c === '>' && depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start, Math.min(src.length, start + 600));
}

/** What sits between an opening tag and its matching close, for simple (non-recursive) cases. */
function elementBody(src, start, tag, name) {
  if (/\/>$/.test(tag)) return '';
  const from = start + tag.length;
  const close = src.indexOf(`</${name}>`, from);
  if (close < 0 || close - from > 1500) return null;
  const body = src.slice(from, close);
  if (new RegExp(`<${name}[\\s>]`).test(body)) return null; // nested same tag: give up
  return body;
}

/** Every class string inside className="…" / className={cn("…", "…")} / cva(...) in a tag. */
function classText(tag) {
  const m = tag.match(/className\s*=\s*(\{[\s\S]*\}|"[^"]*"|'[^']*')/);
  if (!m) return '';
  return (m[1].match(/(["'`])((?:(?!\1)[\s\S])*)\1/g) || []).map((s) => s.slice(1, -1)).join(' ');
}

// ------------------------------------------------------------------ rules
const RULES = {
  // -- accessibility: can everybody use it
  'click-on-div': {
    level: 'FAIL',
    why: 'onClick on a div/span/li/td/img with no role and no keyboard handler. A keyboard or switch user cannot reach it, a screen reader does not call it a button. Use <button> (or <a>/<Link> to go somewhere).',
  },
  'icon-button-no-name': {
    level: 'FAIL',
    why: 'A button whose only content is an icon, with no aria-label / sr-only text. A screen reader says "button" and nothing else.',
  },
  'img-no-alt': {
    level: 'FAIL',
    why: 'An <img> with no alt. Use alt="" for a decorative picture and a short description for one that carries meaning.',
  },
  'focus-removed': {
    level: 'FAIL',
    why: 'outline-none / outline: none with no focus-visible replacement in the same place. A keyboard user loses track of where they are. (Downgraded to CHECK when the app has a global :focus-visible outline. A fixed dialog/sheet container is not reported: it takes focus only so focus can move inside it.)',
  },
  'tabindex-positive': {
    level: 'FAIL',
    why: 'tabIndex above 0 reorders the keyboard path for the whole page. Use 0 or -1 and fix the source order.',
  },
  'hidden-but-focusable': {
    level: 'FAIL',
    why: 'aria-hidden on something a keyboard can still reach: focus lands on an element the screen reader says does not exist.',
  },
  'dialog-no-title': {
    level: 'FAIL',
    why: 'A Radix dialog / alert dialog / sheet with no Title in the file. The dialog has no name when it opens (Radix also warns in the console). A visually hidden title is fine.',
  },
  'link-to-nowhere': {
    level: 'FAIL',
    why: 'href="#" or an empty href: it scrolls to the top, adds a history entry, and is not a real link. A button for actions, a real address for links.',
  },
  'paste-blocked': {
    level: 'FAIL',
    why: 'Paste is blocked on a field. It breaks password managers and anyone who cannot type the value again.',
  },
  'zoom-blocked': {
    level: 'FAIL',
    why: 'The viewport stops pinch-zoom (user-scalable=no or maximum-scale below 2). People with poor sight need it, and on a phone it is the only way to read small print.',
  },
  'html-no-lang': {
    level: 'FAIL',
    why: '<html> has no lang, so screen readers guess the pronunciation.',
  },
  'input-no-label': {
    level: 'CHECK',
    why: 'A field with no id (to pair with a <label htmlFor>), no aria-label and no aria-labelledby. A placeholder is not a label: it disappears once typing starts.',
  },
  'input-no-autofill': {
    level: 'CHECK',
    why: 'An email / password / phone / name field with no autoComplete. The phone cannot offer the saved value or the right keyboard.',
  },
  autofocus: {
    level: 'CHECK',
    why: 'autoFocus pops the keyboard on a phone and skips a screen reader past the page heading. Fine inside a dialog the user just opened on purpose.',
  },
  'drag-only': {
    level: 'CHECK',
    why: 'A drag interaction. WCAG 2.2 (2.5.7) needs a single-tap way to do the same thing (Move up/down, a menu, a select).',
  },
  // -- phone and home-screen app
  'fixed-bar-unsafe': {
    level: 'FAIL',
    why: 'A bar fixed to the bottom with no safe-area padding. With viewport-fit=cover it sits under the iPhone home indicator.',
  },
  'fixed-top-unsafe': {
    level: 'CHECK',
    why: 'Something fixed / sticky to the top with no safe-area padding. With a black-translucent status bar it can sit under the clock and notch when opened from the home screen.',
  },
  'viewport-height': {
    level: 'CHECK',
    why: 'h-screen / 100vh. On a phone, 100vh is taller than what is visible while the browser bars show; the bottom is cut off. Use h-dvh / 100dvh (or svh).',
  },
  'input-zooms': {
    level: 'FAIL',
    why: 'A text field whose base text is under 16 px (text-xs / text-sm with no larger size below md:). iPhone zooms the whole page in when it is tapped and does not zoom back out.',
  },
  'hover-only': {
    level: 'CHECK',
    why: 'Something that only appears on mouse hover (opacity-0 … group-hover:opacity-100) with no focus or touch equivalent. On a phone it is never seen.',
  },
  'small-target': {
    level: 'CHECK',
    why: 'An interactive element sized 32 px or less (h-8, size-8, w-8 and smaller). Fine for a mouse; under the 44 px a gloved thumb needs on the phone. Under 24 px it also fails WCAG 2.2 (2.5.8).',
  },
  'tiny-target': {
    level: 'FAIL',
    why: 'An interactive element sized under 24 px (h-5, size-5 and smaller) with no padding to enlarge its hit area. Fails WCAG 2.2 target size (2.5.8).',
  },
  'non-passive-touch': {
    level: 'CHECK',
    why: 'A touchstart / touchmove / wheel listener without { passive: true }. Scrolling waits for the handler on every frame.',
  },
  // -- colour, type, motion
  'raw-colour': {
    level: 'FAIL',
    why: 'A colour typed by hand in a component (hex, rgb(), oklch() or a [#…] class). Colours belong in the theme (index.css variables) so one change restyles the app and contrast is checked in one place.',
  },
  'arbitrary-size': {
    level: 'CHECK',
    why: 'A font size typed by hand (text-[13px], font-size in a component). Sizes belong in the type scale.',
  },
  'small-desk-text': {
    level: 'CHECK',
    why: 'Text under 11 px on a desktop. A global rule already lifts this size to 11 px on phones, so this is a desk-only decision: fine for compact labels, not for anything a person reads.',
  },
  'tiny-text': {
    level: 'FAIL',
    why: 'Text under 11 px. Unreadable on a phone at arm\'s length, and for anyone over 40 in a cab.',
  },
  'light-text-on-light': {
    level: 'CHECK',
    why: 'A light palette shade used as text with no dark: variant (grey 300/400, or 300-500 of red/orange/amber/yellow/green/sky…). On a white or pale background these are about 1.5-3.8 : 1, under the 4.5 : 1 text needs. Measure with contrast.js.',
  },
  'dark-text-on-dark': {
    level: 'CHECK',
    why: 'dark:text-*-600/700/800/900 — a dark shade as text in dark mode. On a near-black background most of these are under 4.5 : 1. Use 300/400 in dark mode.',
  },
  'grey-on-colour': {
    level: 'CHECK',
    why: 'Grey text on a saturated background. It looks dirty and usually fails contrast; take the text colour from the background\'s own hue (e.g. red-900 on red-100).',
  },
  'transition-all': {
    level: 'CHECK',
    why: 'transition-all animates every property that changes, including layout ones, and makes changes nobody meant to animate. Name the properties (transition-colors, transition-opacity, transition-transform).',
  },
  'animate-layout': {
    level: 'CHECK',
    why: 'Animating width / height / top / left / margin. It stutters on phones and shifts the page. Animate transform and opacity.',
  },
  'no-reduced-motion': {
    level: 'FAIL',
    why: 'The app animates but nothing anywhere honours prefers-reduced-motion (motion-reduce: / motion-safe: / the media query).',
  },
  'fake-liveness': {
    level: 'CHECK',
    why: 'animate-ping / animate-pulse / animate-bounce. A pulsing dot says "live" — true only if the data really updates by itself. Bounce reads as a toy in a working tool.',
  },
  // -- generic "made by AI" tells (see reference/tells.md)
  'gradient-text': {
    level: 'FAIL',
    why: 'Gradient-filled text (bg-clip-text + text-transparent). The single most common AI-generated tell, and it breaks in forced-colours mode.',
  },
  'ai-gradient': {
    level: 'CHECK',
    why: 'A purple / violet / indigo-to-blue/pink gradient. The default AI palette. In an ops tool colour should mean something (state, action), not decorate.',
  },
  'glow-shadow': {
    level: 'CHECK',
    why: 'A coloured zero-offset shadow (a glow). Decoration with no meaning, and it reads as generated.',
  },
  'eyebrow-label': {
    level: 'CHECK',
    why: 'Small uppercase widely-tracked text (an "eyebrow"). Fine for table headings and status badges; a tell when it sits above every section heading.',
  },
  'side-stripe-card': {
    level: 'CHECK',
    why: 'A thick coloured left/right border on a rounded card. Fine as a status marker if it means something consistent; a tell when every card has one.',
  },
  // -- words
  'vague-action': {
    level: 'CHECK',
    why: 'A button labelled OK / Yes / Submit / Click here. Name what happens: "Save handover", "Delete task", "Book sick".',
  },
  'three-dots': {
    level: 'CHECK',
    why: 'Three full stops ("Loading...") instead of the ellipsis character (…).',
  },
  'oops-error': {
    level: 'CHECK',
    why: '"Oops" / "Something went wrong" / "An error occurred". Say what failed and what to do next; don\'t apologise or joke.',
  },
  buzzword: {
    level: 'CHECK',
    why: 'Marketing words (seamless, effortless, streamline, empower, supercharge, unlock, elevate…). Crews want the fact.',
  },
  // -- React bits that show on screen
  'zero-renders': {
    level: 'CHECK',
    why: '{count && <…>} or {list.length && <…>}. When the number is 0, React prints a stray "0" on the page. Use count > 0 && ….',
  },
  'date-no-locale': {
    level: 'CHECK',
    why: 'toLocaleDateString() / toLocaleTimeString() with no locale. The date follows the device (US phones show 12/31), not the station. Pass "en-GB".',
  },
  'raw-html': {
    level: 'CHECK',
    why: 'dangerouslySetInnerHTML with no DOMPurify in the file. Anything a user typed can run as code on a colleague\'s screen.',
  },
  // -- home-screen app files
  'manifest-incomplete': {
    level: 'FAIL',
    why: 'manifest.json is missing something a phone needs to install the app properly (name, short_name, start_url, display or icons).',
  },
  'manifest-icons': {
    level: 'CHECK',
    why: 'The manifest has no 192 px and 512 px icon, or no maskable icon (Android crops a non-maskable icon into a circle).',
  },
  'ios-head': {
    level: 'CHECK',
    why: 'index.html is missing an iPhone home-screen tag (apple-touch-icon, apple-mobile-web-app-capable / title, theme-color).',
  },
  'sw-stale': {
    level: 'CHECK',
    why: 'The service worker caches without clearing old caches on activate, or serves /api from cache first. Crews could see yesterday\'s rota.',
  },
};

const INTERACTIVE_TAGS = 'button|Button|a|Link|NavLink|IconButton|DropdownMenuTrigger|PopoverTrigger|DialogTrigger|SheetTrigger|TooltipTrigger|SelectTrigger|Switch|Checkbox|TabsTrigger|input|Input';
const SIZE_STEP = { 0: 0, 0.5: 2, 1: 4, 1.5: 6, 2: 8, 2.5: 10, 3: 12, 3.5: 14, 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 9: 36, 10: 40, 11: 44, 12: 48 };

function auditFile(abs, rel, opts, project) {
  const findings = [];
  const raw = fs.readFileSync(abs, 'utf8');
  const isCss = abs.endsWith('.css');
  const src = stripComments(raw, isCss);
  const rawLines = raw.split('\n');
  const add = (rule, index, message) => {
    if (opts.only.length && !opts.only.includes(rule)) return;
    if (opts.skip.includes(rule)) return;
    const line = lineOf(src, index);
    let accepted = /web-design-ok/.test(`${rawLines[line - 2] ?? ''}\n${rawLines[line - 1] ?? ''}`);
    // A deliberate palette (watch colours, label colours …) is data, not drift: a
    // `web-design-palette: <reason>` comment accepts raw-colour for the lines that follow it,
    // up to the next blank line; `web-design-palette-file: <reason>` for the whole file.
    // `web-design-drag-alternative: <what to tap instead>` anywhere in a file accepts its drag-only hits.
    if (!accepted && rule === 'drag-only' && /web-design-drag-alternative:/.test(raw)) accepted = true;
    if (!accepted && rule === 'raw-colour') {
      if (/web-design-palette-file:/.test(raw)) accepted = true;
      else for (let i = line - 1; i >= 0 && (rawLines[i] ?? '').trim() !== ''; i--) if (/web-design-palette:/.test(rawLines[i])) { accepted = true; break; }
    }
    let level = RULES[rule].level;
    if (rule === 'focus-removed' && project.globalFocus) level = 'CHECK';
    if (rule === 'input-zooms' && project.globalInputs) level = 'CHECK';
    const text = (rawLines[line - 1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    findings.push({ rule, level: accepted ? 'ACCEPTED' : level, file: slash(rel), line, message, text });
  };
  const tokenFile = isTokenFile(rel, opts.tokens);
  let m;

  // ---------------------------------------------------------------- CSS files
  if (isCss) {
    const outline = /outline\s*:\s*(none|0)\b/g;
    while ((m = outline.exec(src))) {
      const block = src.slice(src.lastIndexOf('{', m.index) - 120, m.index);
      if (!/focus-visible/.test(block)) add('focus-removed', m.index, 'outline removed in CSS');
    }
    const anim = /transition(?:-property)?\s*:\s*([^;]*)/g;
    while ((m = anim.exec(src))) {
      if (/\ball\b/.test(m[1])) add('transition-all', m.index, `transition: ${m[1].trim().slice(0, 40)}`);
      if (/\b(width|height|top|left|margin)\b/.test(m[1])) add('animate-layout', m.index, `transition on ${m[1].trim().slice(0, 40)}`);
    }
    const vh = /\b100vh\b/g;
    while ((m = vh.exec(src))) add('viewport-height', m.index, '100vh');
    const fsz = /font-size\s*:\s*(\d+(?:\.\d+)?)px/g;
    while ((m = fsz.exec(src))) {
      if (Number(m[1]) >= 11) continue;
      const open = src.lastIndexOf('{', m.index);
      const selector = src.slice(src.lastIndexOf('}', open) + 1, open).trim();
      const lifted = selector.split(',').every((one) => project.phoneSelectors.has(one.trim()));
      add(lifted ? 'small-desk-text' : 'tiny-text', m.index, `font-size ${m[1]}px (${selector.slice(0, 40)})`);
    }
    return findings;
  }

  // ---------------------------------------------------------------- JS/TS files
  if (!tokenFile) {
    const hexStr = /(['"`])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))\1/g;
    while ((m = hexStr.exec(src))) add('raw-colour', m.index, `${m[2]} typed by hand`);
    const fnStr = /(['"`])((?:rgba?|hsla?|oklch|oklab)\([^'"`]*\))\1/g;
    while ((m = fnStr.exec(src))) add('raw-colour', m.index, `${m[2].replace(/\s+/g, '')} typed by hand`);
    const arbitrary = /\b(?:bg|text|border|from|to|via|fill|stroke|ring|outline|shadow|decoration)-\[(#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?|oklch)\([^\]]*\))\]/g;
    while ((m = arbitrary.exec(src))) add('raw-colour', m.index, `${m[0]} — an arbitrary colour class`);
    const arbSize = /\btext-\[(\d+(?:\.\d+)?)(px|rem)\]/g;
    while ((m = arbSize.exec(src))) {
      const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
      if (px < 11) add(project.phoneText.has(px) ? 'small-desk-text' : 'tiny-text', m.index, `${m[0]} = ${px}px`);
      else add('arbitrary-size', m.index, m[0]);
    }
    const inlineFs = /\bfontSize\s*:\s*['"]?(\d+(?:\.\d+)?)(px)?['"]?/g;
    while ((m = inlineFs.exec(src))) {
      if (Number(m[1]) < 11) add('tiny-text', m.index, `fontSize ${m[1]}`);
      else add('arbitrary-size', m.index, `fontSize ${m[1]} typed by hand`);
    }
  }

  // Class-string rules: anywhere a Tailwind string appears (className, cn(), cva()).
  const strRe = /(["'`])((?:(?!\1)[^\\\n]|\\.){3,})\1/g;
  while ((m = strRe.exec(src))) {
    const s = m[2];
    if (!/\b(?:bg|text|from|shadow|outline|border|h|w|size|tracking|animate|transition|fixed|sticky|opacity)-/.test(s) && !/\b(fixed|sticky|uppercase|outline-none|h-screen|transition-all)\b/.test(s)) continue;
    const at = m.index;
    if (/\bbg-clip-text\b/.test(s) && /\btext-transparent\b/.test(s)) add('gradient-text', at, 'bg-clip-text + text-transparent');
    if (/\bfrom-(purple|violet|indigo|fuchsia)-\d+/.test(s) && /\bto-(purple|violet|indigo|blue|cyan|pink|fuchsia)-\d+/.test(s)) add('ai-gradient', at, s.match(/\bfrom-(?:purple|violet|indigo|fuchsia)-\d+/)[0] + ' … ' + s.match(/\bto-(?:purple|violet|indigo|blue|cyan|pink|fuchsia)-\d+/)[0]);
    if (/\b(?:shadow|drop-shadow)-\[0_0_[^\]]*(?:#|rgb|oklch|hsl)/.test(s) && !/rgba?\(0,\s*0,\s*0/.test(s)) add('glow-shadow', at, s.match(/\b(?:shadow|drop-shadow)-\[[^\]]*\]/)[0]);
    const ownTag = (src.slice(src.lastIndexOf('<', at), at).match(/^<([\w.]+)/) || [])[1] || '';
    if (!/^(th|TableHead|DropdownMenuLabel|legend|SelectLabel|kbd)$/.test(ownTag) && /\buppercase\b/.test(s) && /\btracking-(wide|wider|widest|\[0?\.\d+em\])\b/.test(s) && /\btext-(xs|\[1[01]px\]|\[0?\.[67]\d*rem\])\b/.test(s)) add('eyebrow-label', at, 'uppercase + wide tracking + small');
    if (/\bborder-[lrse]-(?:[2-8]|\[\d+px\])\b/.test(s) && /\brounded(?:-(?:md|lg|xl|2xl|3xl))?\b/.test(s)) add('side-stripe-card', at, (s.match(/\bborder-[lrse]-\S+/) || [''])[0] + ' on a rounded box');
    if (/(?<![\w:-])transition-all\b/.test(s)) add('transition-all', at, 'transition-all');
    if (/(?<![\w-])(?:min-)?h-screen\b/.test(s) || /\b(?:min-|max-)?h-\[100vh\]/.test(s)) add('viewport-height', at, (s.match(/(?:min-)?h-(?:screen|\[100vh\])/) || ['h-screen'])[0]);
    if (/(?<![\w:-])animate-(ping|pulse|bounce)\b/.test(s) && !/\bskeleton\b/i.test(s)) add('fake-liveness', at, s.match(/animate-(ping|pulse|bounce)/)[0]);
    if (/(?<![\w:-])outline-none\b/.test(s) && !/focus-visible:|focus:ring|focus:outline-|focus-within:|data-\[focus|ring-offset/.test(s) && !/\bfixed\b/.test(s) && !/^\s*,?\s*(?:\/\/[^\n]*\n\s*)*["'`][^"'`]*focus-visible:/.test(src.slice(at + m[0].length, at + m[0].length + 600))) add('focus-removed', at, 'outline-none with no focus-visible style in the same class list');
    if (/\b(?:opacity-0|invisible)\b/.test(s) && /\bgroup-hover(?:\/\w+)?:(?:opacity-100|visible)\b/.test(s) && !/(?:focus-within|focus-visible|focus:opacity|group-focus|pointer-coarse|max-md|sm:opacity|md:opacity)/.test(s)) add('hover-only', at, 'shown only on group-hover');
    // light / dark text shades
    for (const t of s.split(/\s+/)) {
      const plain = t.match(/^text-(gray|slate|zinc|neutral|stone)-(300|400)$|^text-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky)-(300|400|500)$/);
      if (plain && !/\bbg-(?:\w+-)?(?:700|800|900|950)\b|\bbg-black\b|\bbg-sidebar\b|\bbg-foreground\b|\bbg-primary\b|\bbg-brand\b/.test(s)) add('light-text-on-light', at, `${t} with no dark background in the same class list`);
      const dk = t.match(/^dark:text-(?:gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|pink|rose)-(600|700|800|900)$/);
      if (dk && !/\bdark:bg-(?:\w+-)?(?:50|100|200|300)\b|\bdark:bg-white\b/.test(s)) add('dark-text-on-dark', at, t);
    }
    const greyOn = s.match(/(?:^|\s)text-(gray|slate|zinc|neutral|stone)-(300|400|500|600)(?:\s|$)/);
    const satBg = s.match(/(?:^|\s)bg-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(\d+)(?:\s|$)/);
    if (greyOn && satBg && Number(satBg[2]) >= 400) add('grey-on-colour', at, `${greyOn[0].trim()} on ${satBg[0].trim()}`);
  }

  // Inline-style and script rules.
  const layoutAnim = /transition(?:Property)?\s*:\s*['"`][^'"`]*\b(width|height|top|left|margin)\b/g;
  while ((m = layoutAnim.exec(src))) add('animate-layout', m.index, `transition on ${m[1]}`);
  const listen = /addEventListener\(\s*['"](touchstart|touchmove|wheel)['"]\s*,[^)]*\)/g;
  while ((m = listen.exec(src))) if (!/passive/.test(m[0])) add('non-passive-touch', m.index, `${m[1]} listener without passive`);
  const zero = /\{\s*([A-Za-z_$][\w$.]*?(?:\.length|[cC]ount|[tT]otal))\s*&&/g;
  while ((m = zero.exec(src))) add('zero-renders', m.index, `{${m[1]} && …} prints "0" when it is zero`);
  const loc = /\.(toLocaleDateString|toLocaleTimeString|toLocaleString)\(\s*\)/g;
  while ((m = loc.exec(src))) if (!/^\s*\/\//.test(rawLines[lineOf(src, m.index) - 1])) add('date-no-locale', m.index, `${m[1]}() with no locale`);
  if (/dangerouslySetInnerHTML/.test(src) && !/DOMPurify|sanitize/i.test(src)) add('raw-html', src.indexOf('dangerouslySetInnerHTML'), 'dangerouslySetInnerHTML with no sanitiser in this file');
  const paste = /onPaste\s*=\s*\{[^}]*preventDefault/g;
  while ((m = paste.exec(src))) add('paste-blocked', m.index, 'onPaste calls preventDefault');
  const drag = /\bdraggable\b(?!\s*=\s*\{?\s*false)|onDragStart\s*=|from\s+['"]@dnd-kit\/|from\s+['"]react-beautiful-dnd['"]|from\s+['"]@hello-pangea\/dnd['"]/g;
  while ((m = drag.exec(src))) add('drag-only', m.index, 'drag interaction: is there a tap alternative?');

  // Words: string literals and JSX text.
  const words = /(["'`>])([^"'`<>{}\n]*?)(?=["'`<])/g;
  while ((m = words.exec(src))) {
    const t = m[2];
    if (!/[A-Za-z]/.test(t) || t.length > 300) continue;
    if (/\b[A-Za-z]{2,}\s?\.\.\.(?:\s|$)/.test(t) && !/^\s*\.\.\./.test(t)) add('three-dots', m.index, `"${t.trim().slice(0, 50)}"`);
    if (/\b(oops|whoops|uh[- ]oh)\b|something went wrong|an error (has )?occurred/i.test(t)) add('oops-error', m.index, `"${t.trim().slice(0, 60)}"`);
    const bw = t.match(/\b(seamless(?:ly)?|effortless(?:ly)?|streamlin\w+|empower\w*|supercharg\w+|unlock\w*|elevat(?:e|es|ing)|revolutioni[sz]\w+|cutting[- ]edge|world[- ]class|game[- ]chang\w+|next[- ]level|delightful)\b/i);
    if (bw && /\s/.test(t)) add('buzzword', m.index, `"${bw[0]}" in "${t.trim().slice(0, 50)}"`);
  }

  if (!/\.(tsx|jsx)$/.test(abs)) return findings;

  // ---------------------------------------------------------------- JSX element rules
  const clickTag = /<(div|span|li|td|tr|p|section|article|img|svg|label|h[1-6])(?=[\s>])/g;
  while ((m = clickTag.exec(src))) {
    const tag = openingTag(src, m.index);
    if (!/\bonClick\s*=/.test(tag)) continue;
    if (/\brole\s*=/.test(tag) && /onKey(?:Down|Up|Press)\s*=/.test(tag)) continue;
    // Spread props ({...attributes} from dnd-kit, {...props}) may carry the role and keys: unknown.
    if (/\{\s*\.\.\./.test(tag)) continue;
    // A backdrop that closes an overlay: Escape is the keyboard route, so it needs no role.
    if (/inset\s*:\s*0|\binset-0\b|aria-hidden/.test(tag)) continue;
    // A wrapper that only stops clicks bubbling is not a control.
    const handler = (tag.match(/onClick\s*=\s*\{([\s\S]*?)\}\s*(?:\w+\s*=|\/?>)/) || [])[1] || '';
    if (/stopPropagation\(\)/.test(handler) && !/\w\(/.test(handler.replace(/\w+\.stopPropagation\(\)/g, ''))) continue;
    add('click-on-div', m.index, `<${m[1]} onClick> with ${/\brole\s*=/.test(tag) ? 'a role but no keyboard handler' : 'no role or keyboard handler'}`);
  }

  const imgRe = /<img(?=[\s>/])/g;
  while ((m = imgRe.exec(src))) {
    const tag = openingTag(src, m.index);
    if (!/\balt\s*=/.test(tag) && !/\{\s*\.\.\./.test(tag)) add('img-no-alt', m.index, '<img> with no alt');
  }

  const btnRe = /<(button|Button|IconButton|DropdownMenuTrigger|PopoverTrigger|DialogTrigger|SheetTrigger|TooltipTrigger|AlertDialogTrigger|Toggle)(?=[\s>])/g;
  while ((m = btnRe.exec(src))) {
    const tag = openingTag(src, m.index);
    if (/\basChild\b/.test(tag)) continue;
    if (/aria-label(?:ledby)?\s*=|\btitle\s*=|\{\s*\.\.\./.test(tag)) continue;
    const body = elementBody(src, m.index, tag, m[1]);
    if (body === null || body === '') continue;
    const noJsx = body.replace(/<[^>]*>/g, ' ');
    if (/sr-only/.test(body)) continue;
    if (/\{(?!\s*\/\*)/.test(noJsx)) continue; // an expression could be text: unknown
    if (/[A-Za-z0-9£%]/.test(noJsx)) continue;
    if (!/<[A-Z]\w*[\s/>]|<svg/.test(body)) continue;
    add('icon-button-no-name', m.index, `<${m[1]}> holds only an icon`);
  }

  const vague = /<(button|Button|AlertDialogAction|AlertDialogCancel)(?=[\s>])[^>]*>\s*(OK|Ok|Okay|Yes|Submit|Click here|Click Here|Go)\s*</g;
  while ((m = vague.exec(src))) add('vague-action', m.index, `a button labelled "${m[2]}"`);

  const tabIdx = /tab[iI]ndex\s*=\s*(?:\{\s*([1-9]\d*)\s*\}|["']([1-9]\d*)["'])/g;
  while ((m = tabIdx.exec(src))) add('tabindex-positive', m.index, `tabIndex ${m[1] ?? m[2]}`);

  const hid = /<(button|Button|a|Link|input|Input|select|textarea)(?=[\s>])/g;
  while ((m = hid.exec(src))) {
    const tag = openingTag(src, m.index);
    if (/aria-hidden\s*=\s*(?:\{\s*true\s*\}|["']true["'])/.test(tag) && !/tabIndex\s*=\s*\{?\s*-1/.test(tag)) add('hidden-but-focusable', m.index, `aria-hidden on <${m[1]}>`);
  }
  const hidWrap = /aria-hidden\s*=\s*(?:\{\s*true\s*\}|["']true["'])[^>]*tabIndex\s*=\s*\{?\s*0/g;
  while ((m = hidWrap.exec(src))) add('hidden-but-focusable', m.index, 'aria-hidden with tabIndex 0');

  const nowhere = /<(?:a|Link)\s[^>]*\b(?:href|to)\s*=\s*["'](#?)["']/g;
  while ((m = nowhere.exec(src))) add('link-to-nowhere', m.index, `href="${m[1]}"`);

  for (const [content, title] of [['DialogContent', 'DialogTitle'], ['AlertDialogContent', 'AlertDialogTitle'], ['SheetContent', 'SheetTitle'], ['DrawerContent', 'DrawerTitle'], ['Dialog.Content', 'Dialog.Title'], ['AlertDialog.Content', 'AlertDialog.Title'], ['DialogPrimitive.Content', 'DialogPrimitive.Title']]) {
    const at = src.search(new RegExp(`<${content.replace('.', '\\.')}(?=[\\s>])`));
    if (at >= 0 && !new RegExp(`<${title.replace('.', '\\.')}(?=[\\s>])`).test(src) && !/components\/ui\//.test(slash(rel))) add('dialog-no-title', at, `<${content}> with no <${title}> in this file`);
  }

  const fieldRe = /<(input|Input|textarea|Textarea)(?=[\s>/])/g;
  while ((m = fieldRe.exec(src))) {
    const tag = openingTag(src, m.index);
    const type = (tag.match(/\btype\s*=\s*["'](\w+)["']/) || [])[1] || 'text';
    if (['hidden', 'checkbox', 'radio', 'file', 'submit', 'button', 'range', 'color'].includes(type)) continue;
    const spreads = /\{\s*\.\.\./.test(tag);
    if (!spreads && !/\bid\s*=|aria-label(?:ledby)?\s*=|aria-hidden/.test(tag)) {
      const before = src.slice(Math.max(0, m.index - 400), m.index);
      const openLabel = before.lastIndexOf('<label');
      const closeLabel = before.lastIndexOf('</label>');
      if (!(openLabel > closeLabel)) add('input-no-label', m.index, `<${m[1]}> with no id / aria-label`);
    }
    const hint = `${type} ${(tag.match(/\b(?:name|id|placeholder)\s*=\s*["'][^"']*["']/g) || []).join(' ')}`.toLowerCase();
    if (/\b(email|password|tel|phone|mobile|surname|first ?name|last ?name|full ?name|username)\b/.test(hint) && !/autoComplete\s*=/.test(tag) && !spreads) add('input-no-autofill', m.index, `<${m[1]}> (${hint.trim().slice(0, 40)}) with no autoComplete`);
    if (/\bautoFocus\b/.test(tag)) add('autofocus', m.index, `autoFocus on <${m[1]}>`);
    const cls = classText(tag);
    if (/(?:^|\s)text-(xs|sm|\[1[0-5]px\])(?:\s|$)/.test(cls) && !/(?:^|\s)(?:max-md|max-sm):text-(base|lg)/.test(cls)) add('input-zooms', m.index, `<${m[1]}> text is ${cls.match(/(?:^|\s)(text-(?:xs|sm|\[\d+px\]))/)[1]} on a phone`);
  }

  // Tap targets: interactive tags whose own classes fix a small height/width/size.
  const tgtRe = new RegExp(`<(${INTERACTIVE_TAGS})(?=[\\s>/])`, 'g');
  while ((m = tgtRe.exec(src))) {
    const tag = openingTag(src, m.index);
    if (/type\s*=\s*["'](hidden|checkbox|radio)["']/.test(tag)) continue;
    const cls = classText(tag);
    if (/\b(sr-only|opacity-0|pointer-events-none|invisible)\b/.test(cls)) continue;
    const sizeProp = (tag.match(/\bsize\s*=\s*["']([\w-]+)["']/) || [])[1];
    let px = null;
    let what = '';
    for (const t of cls.split(/\s+/)) {
      const k = t.match(/^(?:h|size|min-h)-(\d+(?:\.\d+)?)$/);
      if (k && SIZE_STEP[k[1]] !== undefined) {
        const v = SIZE_STEP[k[1]];
        if (px === null || /^min-h/.test(t) || v > px) { px = /^min-h/.test(t) ? Math.max(px ?? 0, v) : v; what = t; }
      }
      const a = t.match(/^(?:h|size)-\[(\d+)px\]$/);
      if (a) { px = Number(a[1]); what = t; }
    }
    if (px === null && sizeProp && /^(icon-sm|sm|xs|icon-xs)$/.test(sizeProp) && /^(Button|IconButton)$/.test(m[1])) { px = 32; what = `size="${sizeProp}"`; }
    if (px === null || px <= 1) continue;
    if (/(?:^|\s)(?:p|px|py)-([2-9]|1\d)\b|before:|after:|-m-\d|pointer-coarse:/.test(cls)) continue;
    if (px < 24) add('tiny-target', m.index, `<${m[1]}> ${what} = ${px}px`);
    else if (px <= 32 && !(project.coarseButtons && /^(Button|IconButton)$/.test(m[1])) && !(/^[A-Z]/.test(m[1]) && project.coarseSlots.has(m[1].replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase())) && !/(?:^|\s)tap(?:\s|$)/.test(cls)) add('small-target', m.index, `<${m[1]}> ${what} = ${px}px`);
  }

  // Fixed / sticky bars and safe areas.
  for (const s of src.match(/(["'`])(?:(?!\1)[^\n])*\b(?:fixed|sticky)\b(?:(?!\1)[^\n])*\1/g) || []) {
    const at = src.indexOf(s);
    // The safe-area padding often sits in the next class string of the same cn(), in a style
    // prop, or on the sheet's scrolling body: look at the surrounding stretch, not one string.
    const near = src.slice(Math.max(0, at - 600), at + 2500);
    if (/safe-area|pb-safe|pt-safe|safe-bottom|safe-top/.test(near)) continue;
    const toks = s.replace(/^["'`]|["'`]$/g, '').split(/\s+/);
    const hiddenOnPhones = toks.includes('hidden') || toks.includes('max-md:hidden') || toks.includes('max-sm:hidden');
    if (/\bfixed\b/.test(s) && /\bbottom-0\b|\bbottom-\[/.test(s) && !/\binset-0\b/.test(s) && !/safe-area|pb-safe|safe-bottom|env\(/.test(s) && !hiddenOnPhones) {
      add('fixed-bar-unsafe', at, 'fixed to the bottom with no safe-area padding');
    }
    if (/\b(?:fixed|sticky)\b/.test(s) && /\btop-0\b/.test(s) && !/\binset-0\b/.test(s) && !/safe-area|pt-safe|env\(/.test(s)) add('fixed-top-unsafe', at, 'fixed/sticky to the top with no safe-area padding');
  }

  return findings;
}

// ------------------------------------------------------------------ project-level checks
function projectChecks(root, cssFiles, add, opts) {
  const htmlPath = path.join(root, 'index.html');
  if (fs.existsSync(htmlPath)) {
    const html = fs.readFileSync(htmlPath, 'utf8');
    const vp = html.match(/<meta[^>]+name=["']viewport["'][^>]*>/i);
    if (vp) {
      const content = (vp[0].match(/content=["']([^"']*)["']/i) || [])[1] || '';
      const max = content.match(/maximum-scale\s*=\s*([\d.]+)/);
      if (/user-scalable\s*=\s*(no|0)/i.test(content) || (max && Number(max[1]) < 2)) add('zoom-blocked', 'index.html', html, html.indexOf(vp[0]), content);
    }
    if (!/<html[^>]*\blang=/.test(html)) add('html-no-lang', 'index.html', html, Math.max(0, html.indexOf('<html')), '<html> with no lang');
    const missing = [];
    if (!/apple-touch-icon/.test(html)) missing.push('apple-touch-icon');
    if (!/apple-mobile-web-app-capable|mobile-web-app-capable/.test(html)) missing.push('mobile-web-app-capable');
    if (!/apple-mobile-web-app-title/.test(html)) missing.push('apple-mobile-web-app-title');
    if (!/name=["']theme-color/.test(html)) missing.push('theme-color');
    if (missing.length) add('ios-head', 'index.html', html, 0, `missing ${missing.join(', ')}`);
  }
  const manPath = path.join(root, 'public', 'manifest.json');
  if (fs.existsSync(manPath)) {
    const text = fs.readFileSync(manPath, 'utf8');
    try {
      const man = JSON.parse(text);
      const need = ['name', 'short_name', 'start_url', 'display'].filter((k) => !man[k]);
      if (!Array.isArray(man.icons) || !man.icons.length) need.push('icons');
      if (need.length) add('manifest-incomplete', 'public/manifest.json', text, 0, `missing ${need.join(', ')}`);
      const icons = man.icons || [];
      const sizes = icons.flatMap((i) => String(i.sizes || '').split(/\s+/));
      const gaps = [];
      if (!sizes.includes('192x192')) gaps.push('192x192');
      if (!sizes.includes('512x512')) gaps.push('512x512');
      if (!icons.some((i) => /maskable/.test(i.purpose || ''))) gaps.push('a maskable icon');
      if (gaps.length) add('manifest-icons', 'public/manifest.json', text, 0, `no ${gaps.join(', ')}`);
    } catch (e) {
      add('manifest-incomplete', 'public/manifest.json', text, 0, `not valid JSON: ${e.message}`);
    }
  }
  const swPath = path.join(root, 'public', 'sw.js');
  if (fs.existsSync(swPath)) {
    const sw = stripComments(fs.readFileSync(swPath, 'utf8'));
    if (/caches\.open/.test(sw) && !/addEventListener\(\s*['"]activate['"][\s\S]*caches\.delete/.test(sw)) add('sw-stale', 'public/sw.js', sw, sw.indexOf('caches.open'), 'caches are never cleared on activate');
    const apiFirst = sw.match(/\/api[\s\S]{0,300}?caches\.match/);
    if (apiFirst && !/fetch\([^)]*\)[\s\S]{0,80}?\.catch[\s\S]{0,120}?caches\.match/.test(apiFirst[0])) add('sw-stale', 'public/sw.js', sw, sw.indexOf(apiFirst[0]), '/api may be answered from the cache before the network');
  }
  // Reduced motion: once for the whole app.
  let animates = false;
  let honours = false;
  for (const f of cssFiles) {
    const t = fs.readFileSync(f, 'utf8');
    if (/animate-|@keyframes|transition|tw-animate|framer-motion|motion\//.test(t)) animates = true;
    if (/prefers-reduced-motion|motion-reduce:|motion-safe:|useReducedMotion|MotionConfig[^>]*reducedMotion/.test(t)) honours = true;
  }
  if (animates && !honours) add('no-reduced-motion', '(whole app)', '', 0, 'no motion-reduce: / motion-safe: / prefers-reduced-motion anywhere');
  return opts;
}

// ------------------------------------------------------------------ main
function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n */')[0].replace(/^#!.*\n\/\*\*\n?/, '').replace(/^ \* ?/gm, ''));
    return;
  }
  for (const r of [...opts.only, ...opts.skip]) {
    if (!RULES[r]) {
      console.error(`Unknown rule: ${r}. Rules: ${Object.keys(RULES).join(', ')}`);
      process.exit(2);
    }
  }
  const files = [];
  walk(opts.root, files);
  const kept = files
    .map((abs) => ({ abs, rel: path.relative(opts.root, abs) }))
    .filter((f) => !opts.ignore.some((t) => slash(f.rel).includes(t)));

  // Project-wide CSS only counts if the app actually LOADS it: a stylesheet that nothing imports
  // (or links from index.html) changes nothing on screen. Learned on the Station Hub, Dec 2026:
  // its a11y.css held a global focus ring that no file imported.
  const htmlFile = path.join(opts.root, 'index.html');
  const sources = kept.map((f) => fs.readFileSync(f.abs, 'utf8'));
  if (fs.existsSync(htmlFile)) sources.push(fs.readFileSync(htmlFile, 'utf8'));
  const isLoaded = (f) => {
    const name = path.basename(f.abs).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const ref = new RegExp(`(?:import\\s*(?:\\(\\s*)?|@import\\s+(?:url\\()?|href=)['"][^'"]*\\b${name}['"]`);
    return sources.some((src) => ref.test(src));
  };
  const loadedCss = kept.filter((f) => f.abs.endsWith('.css') && isLoaded(f)).map((f) => fs.readFileSync(f.abs, 'utf8'));
  const unloadedCss = kept.filter((f) => f.abs.endsWith('.css') && !isLoaded(f)).map((f) => slash(f.rel));
  // A global `:focus-visible { outline: … }` rule puts a ring back on everything, so a stray
  // outline-none is a CHECK rather than a FAIL there. A global "fields are 16 px on touch
  // screens" rule (marked `web-design: inputs-16px`) does the same for input-zooms.
  const project = {
    globalFocus: loadedCss.some((css) => /(^|[\s,}])(\*|:root|html|body)?:focus-visible\s*\{[^}]*outline\s*:\s*\d/.test(css)),
    globalInputs: loadedCss.some((css) => (/web-design:\s*inputs-16px/.test(css) && /font-size\s*:\s*(?:16px|1rem)/.test(css))
      || /@media[^{]*(?:pointer\s*:\s*coarse|hover\s*:\s*none)[^{]*\{[^@]*?\btextarea\b[^{]*\{[^}]*font-size\s*:\s*16px/.test(css)),
    // A touch-screen rule that makes the shared Button 44 px (e.g. `[data-slot="button"] { min-height: 44px }`).
    coarseButtons: loadedCss.some((css) => /@media[^{]*pointer\s*:\s*coarse[^{]*\{[^@]*?\[data-slot=["']?button["']?\][^{]*\{[^}]*min-height\s*:\s*44px/.test(css)),
    // Every shadcn data-slot a touch-screen rule makes 44 px tall (button, input, select-trigger …).
    coarseSlots: (() => {
      const slots = new Set();
      for (const css of loadedCss) {
        for (const media of css.matchAll(/@media[^{]*pointer\s*:\s*coarse[^{]*\{([^@]*)/g)) {
          for (const rule of media[1].matchAll(/([^{}]+)\{([^}]*)\}/g)) {
            if (!/min-height\s*:\s*(4[4-9]|[5-9]\d)px/.test(rule[2])) continue;
            for (const sl of rule[1].matchAll(/\[data-slot=["']?([\w-]+)["']?\]/g)) slots.add(sl[1]);
          }
        }
      }
      return slots;
    })(),
    // Arbitrary text sizes a phone-width rule lifts to 11 px or more (e.g. `.text-\[10px\] { font-size: 11px }`).
    phoneText: (() => {
      const sizes = new Set();
      for (const css of loadedCss) {
        const blk = /@media[^{]*max-width\s*:\s*\d+px[^{]*\{([^@]*?)\{\s*font-size\s*:\s*(1[1-9]|[2-9]\d)px/g;
        let b;
        while ((b = blk.exec(css))) for (const t of b[1].matchAll(/\.text-\\\[(\d+(?:\\\.\d+)?)px\\\]/g)) sizes.add(Number(t[1].replace('\\', '')));
      }
      return sizes;
    })(),
    // CSS selectors the same phone-width rule lifts to 11 px (.eyebrow, .cal .ev …).
    phoneSelectors: (() => {
      const sel = new Set();
      for (const css of loadedCss) {
        for (const b of css.matchAll(/@media[^{]*max-width\s*:\s*\d+px[^{]*\{([^@{]*?)\{\s*font-size\s*:\s*(1[1-9]|[2-9]\d)px/g)) {
          for (const one of b[1].split(',')) sel.add(one.replace(/\/\*[\s\S]*?\*\//g, '').trim());
        }
      }
      return sel;
    })(),
    unloadedCss,
  };

  const findings = [];
  let lines = 0;
  for (const f of kept) {
    findings.push(...auditFile(f.abs, f.rel, opts, project));
    lines += fs.readFileSync(f.abs, 'utf8').split('\n').length;
  }
  const addProject = (rule, file, text, index, message) => {
    if (opts.only.length && !opts.only.includes(rule)) return;
    if (opts.skip.includes(rule)) return;
    const line = text ? lineOf(text, index) : 1;
    const lineText = text ? (text.split('\n')[line - 1] || '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    findings.push({ rule, level: RULES[rule].level, file, line, message, text: lineText });
  };
  projectChecks(opts.root, kept.map((f) => f.abs), addProject, opts);

  // Drift: values typed by hand instead of coming from the theme, per 100 lines.
  const escapes = findings.filter((f) => (f.rule === 'raw-colour' || f.rule === 'arbitrary-size') && f.level !== 'ACCEPTED').length;
  const drift = lines ? Math.round((escapes / lines) * 1000) / 10 : 0;
  const driftWord = drift < 0.5 ? 'healthy' : drift <= 2 ? 'drifting' : 'systemic: the theme is missing or unused';
  const accepted = findings.filter((f) => f.level === 'ACCEPTED').length;

  const fingerprint = (f) => JSON.stringify([f.rule, f.file, f.text]);
  if (opts.writeBaseline) {
    const saved = {};
    for (const f of findings) {
      if (f.level === 'ACCEPTED') continue;
      saved[fingerprint(f)] = (saved[fingerprint(f)] ?? 0) + 1;
    }
    fs.writeFileSync(opts.writeBaseline, `${JSON.stringify({ version: 1, tool: 'web-design', written: new Date().toISOString().slice(0, 10), findings: saved }, null, 2)}\n`);
  }
  let base = null;
  if (opts.baseline) {
    try {
      base = JSON.parse(fs.readFileSync(opts.baseline, 'utf8'));
      if (base.version !== 1 || typeof base.findings !== 'object' || base.findings === null) throw new Error('not a web-design baseline');
    } catch (e) {
      console.error(`Cannot use baseline ${opts.baseline}: ${e.message}`);
      process.exit(2);
    }
    const left = new Map(Object.entries(base.findings));
    for (const f of findings) {
      if (f.level === 'ACCEPTED') continue;
      const n = left.get(fingerprint(f)) ?? 0;
      if (n > 0) {
        left.set(fingerprint(f), n - 1);
        f.known = true;
      }
    }
    base.gone = [...left.values()].reduce((a, b) => a + b, 0);
    base.known = findings.filter((f) => f.known).length;
  }
  const counted = (f) => f.level !== 'ACCEPTED' && !f.known;
  const fails = findings.filter((f) => f.level === 'FAIL' && counted(f)).length;
  const checks = findings.filter((f) => f.level === 'CHECK' && counted(f)).length;

  if (opts.json) {
    const since = base ? { written: base.written ?? null, new: fails + checks, stillThere: base.known, gone: base.gone } : undefined;
    console.log(JSON.stringify({ filesScanned: kept.length, linesScanned: lines, driftPer100Lines: drift, globalFocusRing: project.globalFocus, globalInputs16px: project.globalInputs, coarseButtons: project.coarseButtons, phoneText: [...project.phoneText], coarseSlots: [...project.coarseSlots], unloadedCss: project.unloadedCss, fails, checks, accepted, baseline: since, findings }, null, 2));
    // exitCode, not exit(): exit() can cut a long report off before a pipe has read it all.
    process.exitCode = fails ? 1 : 0;
    return;
  }

  console.log(`web-design audit — ${kept.length} files scanned in ${opts.root}`);
  if (project.globalFocus) console.log('(A global :focus-visible outline was found, so focus-removed is reported as CHECK.)');
  if (project.globalInputs) console.log('(A global 16 px rule for fields on touch screens was found, so input-zooms is reported as CHECK.)');
  if (project.coarseButtons) console.log('(The shared Button grows to 44 px on touch screens, so small <Button>s are not reported as small-target.)');
  if (project.phoneText.size) console.log(`(Phones lift ${[...project.phoneText].map((n) => n + 'px').join(', ')} text to 11 px, so those sizes are small-desk-text, not tiny-text.)`);
  if (project.unloadedCss.length) console.log(`(Not loaded by anything, so ignored: ${project.unloadedCss.join(', ')})`);
  const levelOf = (rule) => ((rule === 'focus-removed' && project.globalFocus) || (rule === 'input-zooms' && project.globalInputs) ? 'CHECK' : RULES[rule].level);
  for (const [rule, meta] of Object.entries(RULES)) {
    const hits = findings.filter((f) => f.rule === rule && counted(f));
    if (!hits.length) continue;
    console.log(`\n${levelOf(rule)}  ${rule}  (${hits.length}${base ? ' new' : ''})`);
    console.log(`  ${meta.why}`);
    const shown = opts.all ? hits : hits.slice(0, 25);
    for (const h of shown) console.log(`    ${h.file}:${h.line}  ${h.message}`);
    if (shown.length < hits.length) console.log(`    … ${hits.length - shown.length} more (run with --all)`);
  }

  console.log('\nSUMMARY');
  for (const rule of Object.keys(RULES)) {
    if (opts.only.length && !opts.only.includes(rule)) continue;
    if (opts.skip.includes(rule)) { console.log(`  skip  ${rule}`); continue; }
    const n = findings.filter((f) => f.rule === rule && counted(f)).length;
    const ok = findings.filter((f) => f.rule === rule && f.level === 'ACCEPTED').length;
    const old = findings.filter((f) => f.rule === rule && f.known).length;
    console.log(`  ${levelOf(rule).padEnd(5)} ${rule.padEnd(21)} ${String(n).padStart(4)}${base ? ' new' : ''}${old ? `   (${old} in the baseline)` : ''}${ok ? `   (+${ok} accepted)` : ''}`);
  }
  if (!opts.only.length) {
    console.log(`\nDRIFT  ${drift.toFixed(1)} hand-typed colours / font sizes per 100 lines (${escapes} in ${lines} lines): ${driftWord}.`);
    console.log('       Under 0.5 healthy · 0.5 to 2 drifting · over 2 systemic.');
  }
  if (opts.writeBaseline) console.log(`\nBaseline written to ${opts.writeBaseline}.`);
  if (base) {
    console.log(`\nSINCE THE BASELINE${base.written ? ` (written ${base.written})` : ''}: ${fails + checks} new, ${base.known} still there, ${base.gone} gone.`);
    console.log(`${fails} new to fix, ${checks} new to look at${accepted ? `, ${accepted} accepted with a web-design-ok comment` : ''}.`);
    if (!fails) console.log('No new FAIL pattern. A release check is run without a baseline.');
  } else {
    console.log(`\n${fails} to fix, ${checks} to look at${accepted ? `, ${accepted} accepted with a web-design-ok comment` : ''}.`);
    if (!fails) console.log('No known FAIL pattern found. That is not the same as "the design is good".');
  }
  process.exitCode = fails ? 1 : 0;
}

main();
