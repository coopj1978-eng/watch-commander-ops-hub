#!/usr/bin/env node
/**
 * web-design contrast — WCAG contrast ratios for colours written the way modern CSS writes
 * them: hex, rgb(), and oklch() (Tailwind v4 and shadcn themes). It never changes anything.
 *
 * Two ways to use it:
 *
 *   node contrast.cjs <text colour> <background colour>
 *       e.g.  node contrast.cjs "oklch(0.556 0 0)" "#ffffff"
 *             node contrast.cjs "#dc2626" "oklch(0.97 0 0)"
 *       A translucent text colour is blended over the background first: "oklch(1 0 0 / 60%)"
 *       or "#ffffff@0.6".
 *
 *   node contrast.cjs --theme <file.css> [--pair <text>:<background>[:<min>]] …
 *       Reads every --custom-property in :root and in .dark from the CSS file and checks the
 *       usual shadcn pairs (foreground on background, muted-foreground on background and on
 *       muted, primary-foreground on primary, …) in BOTH modes, plus any --pair you add, e.g.
 *       --pair brand:background (brand used as text) or --pair ring:background:3 (a focus
 *       ring needs 3 : 1). Exit code 1 if any pair fails.
 *
 * Thresholds (WCAG 2.2 AA): 4.5 : 1 for text, 3 : 1 for large text (24 px, or 18.66 px bold),
 * icons, input borders and focus rings.
 *
 * Plain Node, no dependencies.
 */
'use strict';
const fs = require('node:fs');

// ------------------------------------------------------------------ colour parsing
/** → { r, g, b, a } with r/g/b as LINEAR sRGB 0..1 (gamut-clipped) and a 0..1. */
function parse(input) {
  let s = String(input).trim();
  let alpha = 1;
  const at = s.match(/^(.*)@\s*(0?\.\d+|1(?:\.0+)?)$/);
  if (at) {
    s = at[1].trim();
    alpha = Number(at[2]);
  }
  let m;
  if ((m = s.match(/^#([0-9a-f]{3,8})$/i))) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    const a = h.length === 8 ? n(6) : 1;
    return { r: lin(n(0)), g: lin(n(2)), b: lin(n(4)), a: a * alpha };
  }
  if ((m = s.match(/^rgba?\(\s*([^)]*)\)$/i))) {
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    const ch = (v) => (v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v) / 255);
    const a = parts[3] !== undefined ? (parts[3].endsWith('%') ? Number(parts[3].slice(0, -1)) / 100 : Number(parts[3])) : 1;
    return { r: lin(ch(parts[0])), g: lin(ch(parts[1])), b: lin(ch(parts[2])), a: a * alpha };
  }
  if ((m = s.match(/^oklch\(\s*([^)]*)\)$/i))) {
    const [main, slashA] = m[1].split('/');
    const p = main.trim().split(/[\s,]+/);
    let L = p[0].endsWith('%') ? Number(p[0].slice(0, -1)) / 100 : Number(p[0]);
    const C = p[1] === 'none' ? 0 : Number(p[1].replace('%', '')) * (p[1].endsWith('%') ? 0.004 : 1);
    const H = p[2] === undefined || p[2] === 'none' ? 0 : parseFloat(p[2]);
    if (L > 1) L /= 100;
    let a = 1;
    if (slashA) {
      const t = slashA.trim();
      a = t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t);
    }
    const hr = (H * Math.PI) / 180;
    const A = C * Math.cos(hr);
    const B = C * Math.sin(hr);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const mm = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const ss = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const clip = (v) => Math.min(1, Math.max(0, v));
    return {
      r: clip(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * ss),
      g: clip(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * ss),
      b: clip(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * ss),
      a: a * alpha,
    };
  }
  const named = { white: '#ffffff', black: '#000000', transparent: '#00000000' };
  if (named[s.toLowerCase()]) return parse(named[s.toLowerCase()] + (alpha !== 1 ? `@${alpha}` : ''));
  throw new Error(`Cannot read the colour "${input}" (hex, rgb(), oklch() or white/black)`);
}

function lin(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function gam(c) {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** Blend a translucent colour over an opaque one (in gamma space, as browsers do). */
function over(top, under) {
  if (top.a >= 1) return top;
  const mix = (t, u) => lin(gam(t) * top.a + gam(u) * (1 - top.a));
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 };
}

const luminance = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

function ratio(fg, bg) {
  const base = bg.a < 1 ? over(bg, { r: 1, g: 1, b: 1, a: 1 }) : bg;
  const text = over(fg, base);
  const a = luminance(text);
  const b = luminance(base);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const hex = (c) => `#${[c.r, c.g, c.b].map((v) => Math.round(gam(v) * 255).toString(16).padStart(2, '0')).join('')}`;

// ------------------------------------------------------------------ theme files
/** Custom properties from every `:root {…}` and `.dark {…}` block (later blocks win). */
function readTheme(file) {
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const modes = { light: {}, dark: {} };
  const re = /(^|[}\s])(:root|\.dark)\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const target = m[2] === ':root' ? modes.light : modes.dark;
    for (const d of m[3].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) target[d[1]] = d[2].trim();
  }
  modes.dark = { ...modes.light, ...modes.dark };
  return modes;
}

function resolve(vars, name, depth = 0) {
  const v = vars[name];
  if (v === undefined || depth > 10) return undefined;
  const ref = v.match(/^var\(\s*--([\w-]+)\s*\)$/);
  return ref ? resolve(vars, ref[1], depth + 1) : v;
}

const DEFAULT_PAIRS = [
  ['foreground', 'background', 4.5],
  ['card-foreground', 'card', 4.5],
  ['popover-foreground', 'popover', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['secondary-foreground', 'secondary', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['destructive', 'background', 4.5],
  ['destructive-foreground', 'destructive', 4.5],
  ['brand-foreground', 'brand', 4.5],
  ['sidebar-foreground', 'sidebar', 4.5],
  ['sidebar-primary-foreground', 'sidebar-primary', 4.5],
  ['sidebar-accent-foreground', 'sidebar-accent', 4.5],
  ['ring', 'background', 3],
  ['input', 'background', 3],
];

function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n */')[0].replace(/^#!.*\n\/\*\*\n?/, '').replace(/^ \* ?/gm, ''));
    return;
  }
  const ti = args.indexOf('--theme');
  if (ti < 0) {
    const [fgS, bgS] = args;
    const fg = parse(fgS);
    const bg = parse(bgS);
    const r = ratio(fg, bg);
    const verdict = (min) => (r >= min ? 'pass' : 'FAIL');
    console.log(`${fgS} on ${bgS}: ${r.toFixed(2)} : 1   (text as seen: ${hex(over(fg, bg.a < 1 ? over(bg, { r: 1, g: 1, b: 1, a: 1 }) : bg))})`);
    console.log(`  body text 4.5 : 1 ${verdict(4.5)} · large text / icons / borders / focus 3 : 1 ${verdict(3)} · AAA 7 : 1 ${verdict(7)}`);
    process.exitCode = r >= 4.5 ? 0 : 1;
    return;
  }
  const theme = readTheme(args[ti + 1]);
  const pairs = [...DEFAULT_PAIRS];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--pair') {
      const [f, b, min] = args[i + 1].split(':');
      pairs.push([f.replace(/^--/, ''), b.replace(/^--/, ''), min ? Number(min) : 4.5]);
    }
  }
  let failed = 0;
  let checked = 0;
  for (const mode of ['light', 'dark']) {
    console.log(`\n${mode.toUpperCase()}`);
    for (const [f, b, min] of pairs) {
      const fv = resolve(theme[mode], f);
      const bv = resolve(theme[mode], b);
      if (!fv || !bv) continue;
      let r;
      try {
        r = ratio(parse(fv), parse(bv));
      } catch (e) {
        console.log(`  ?     --${f} on --${b}: ${e.message}`);
        continue;
      }
      checked += 1;
      const ok = r >= min;
      if (!ok) failed += 1;
      console.log(`  ${ok ? 'pass' : 'FAIL'}  ${r.toFixed(2).padStart(5)} : 1  (needs ${min})  --${f} on --${b}`);
    }
  }
  console.log(`\n${checked} pairs checked, ${failed} fail.${failed ? '' : ' ALL PAIRS PASS'}`);
  process.exitCode = failed ? 1 : 0;
}

main();
