// Email addresses as the hub keeps them, and catching the typos that lock
// people out (John, Dec 2026: Mark Thompson was set up as
// "…@firescotland.gov.yk", so the right address never signed him in).
// Pure — the profile page and the sign-up form use it too.

/** How the hub stores an email: no spaces round it, lower case. */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Something@somewhere.tld, no spaces. */
export function looksLikeEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

/** Levenshtein distance (letters added, dropped or changed). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** The station's own domain first, then the usual personal ones. */
export const KNOWN_DOMAINS = [
  "firescotland.gov.uk",
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.co.uk", "outlook.com", "live.co.uk",
  "yahoo.com", "yahoo.co.uk", "icloud.com", "btinternet.com",
];

/**
 * A likely typo in the domain: "…@firescotland.gov.yk" → "…@firescotland.gov.uk".
 * Null when the address looks right (or is nothing like a known domain).
 */
export function emailTypoHint(email: string): string | null {
  const e = normaliseEmail(email);
  const at = e.lastIndexOf("@");
  if (at < 1) return null;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (domain.length < 5 || KNOWN_DOMAINS.includes(domain)) return null;
  let best: { domain: string; d: number } | null = null;
  for (const known of KNOWN_DOMAINS) {
    const d = editDistance(domain, known);
    if (d <= 2 && (!best || d < best.d)) best = { domain: known, d };
  }
  return best ? `${local}@${best.domain}` : null;
}

/**
 * The one saved email a typed one is a slip away from (up to two letters
 * out), e.g. someone typing the right address when the hub has a typo.
 * Null when none, or more than one, is that close.
 */
export function nearestEmail(typed: string, saved: string[]): string | null {
  const t = normaliseEmail(typed);
  let best: string | null = null;
  let bestD = 3;
  let tie = false;
  for (const s of saved) {
    const n = normaliseEmail(s);
    if (n === t) return s;
    if (Math.abs(n.length - t.length) > 2) continue;
    const d = editDistance(t, n);
    if (d < bestD) { best = s; bestD = d; tie = false; }
    else if (d === bestD) tie = true;
  }
  return best && !tie ? best : null;
}
