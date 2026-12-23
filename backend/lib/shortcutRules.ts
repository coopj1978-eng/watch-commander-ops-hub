/**
 * Shortcuts in the Station Assistant (John, 23 Dec 2026): nobody else should
 * see "the exact messages", but when a question is useful "a similar question
 * can be saved … and used as a short cut" by every WC and CC. So the box to
 * save one starts with the message in a general form, with a blank to fill in
 * where it says who or when, and only the words left in that box are kept.
 * No Encore imports, so it can be unit-tested directly.
 */

/** The longest a shortcut can be: it has to fit on a button. */
export const SHORTCUT_MAX = 200;
/** Anything shorter is an answer ("yes, all three"), not a question to keep. */
const WORTH_KEEPING = 15;

const tidy = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

// ─── Who ─────────────────────────────────────────────────────────────────────

/** Station words that are never somebody, whatever anyone is called. */
const STATION_WORDS = new Set(
  "admin user test guest account station office fire control training watch crew commander officer driver day night red white blue amber green april may june august".split(" "),
);
/** Names that are everyday words too: only somebody with a capital inside a sentence ("is Mark on?"), or an 's. */
const EVERYDAY_WORDS = new Set(
  ("art banks bell best bill black bridge bridges brown burns carol chance chase church clay cook cross crow dale dawn dean don drew eve faith field fields ford forest " +
    "frank frost gale glen good grant gray grey guy hall hand hardy heath heather hill holly hope ivy jack joy king kit lane law little long love major mark marsh mason " +
    "max miles mills moss noble north olive page park pat penny pool poppy porter post price ray reed rice rich rob robin rose ruby rush sandy sharp short small snow " +
    "stone storm street sue summer swift van ward waters west will willow winter wise wood woods young").split(" "),
);
/** Straight after a name, it's a street or a place: "the hydrants on Shaw Street". (With a capital where it's a word on its own: "can Evan drive?") */
const PLACE = /^\s+(?:[Ss]treet|[Rr]oad|[Aa]venue|[Cc]rescent|[Tt]errace|St|Rd|Ave|Drive|Lane|Place|Court|Gardens|Square|Park|Station|Hospital|School|Academy)\b/;

const pattern = (name: string) =>
  name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/-/g, "[\\s-]").replace(/['’]/g, "['’]").replace(/ /g, "\\s+");
/** Any of these as whole words, and an 's or an s after it ("whats evans toil"). Longest first, so a full name is found before its first name. */
const anyOf = (names: string[], flags: string) =>
  new RegExp(`(^|[^\\p{L}\\p{N}])(${[...new Set(names)].sort((a, b) => b.length - a.length).map(pattern).join("|")})(['’]?s)?(?![\\p{L}\\p{N}])`, flags);

const fullNames = (people: string[]) => people.map(tidy).filter((n) => n.includes(" "));
const ends = (name: string) => [name.slice(0, name.indexOf(" ")), name.slice(name.lastIndexOf(" ") + 1)];
/** "Evan Shaw", "Shaw Evan", "Shaw, Evan". */
const inFull = (name: string) => { const [first, last] = ends(name); return [name, `${last} ${first}`, `${last}, ${first}`]; };
/** "E Shaw", "E. Shaw", "Shaw E". */
const byInitial = (name: string) => { const [first, last] = ends(name); return [`${first[0]} ${last}`, `${first[0]}. ${last}`, `${last} ${first[0]}`]; };

/** Somebody at the station named in full, or null. */
export const fullNameIn = (text: string, people: string[]): string | null =>
  fullNames(people).find((n) => anyOf(inFull(n), "iu").test(text)) ?? null;

/** "What's Evan's TOIL?" as "What's [name]'s TOIL?": anyone at the station, by full name, first name or surname. */
function withoutNames(message: string, people: string[]): string {
  const names = fullNames(people);
  if (!names.length) return message;
  const parts = names.flatMap((n) => n.split(" ")).filter((w) => w.length > 2 && !STATION_WORDS.has(w.toLowerCase()));
  const blank = (before: string, s?: string) => `${before}[name]${s ? "'s" : ""}`;
  // Initials have to be written as initials, or "a reid" and "a hill" are somebody.
  const text = message.replace(anyOf(names.flatMap(byInitial), "gu"), (_, before: string, _who, s?: string) => blank(before, s));
  return text.replace(anyOf([...names.flatMap(inFull), ...parts], "giu"), (all, before: string, who: string, s: string | undefined, at: number) => {
    if (EVERYDAY_WORDS.has(who.toLowerCase())) {
      const lead = text.slice(0, at + before.length).trimEnd();
      const theirs = !!s && s.length > 1;
      const inside = lead !== "" && !/[.?!:]$/.test(lead);
      if (who[0] === who[0].toLowerCase() || !(theirs || (inside && !s))) return all;
    }
    if (!who.includes(" ") && PLACE.test(text.slice(at + all.length))) return all;
    return blank(before, s);
  });
}

/** An email address or a phone number is somebody's too. */
const withoutContacts = (text: string) =>
  text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]").replace(/(?:\+44\s?|\b0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g, "[phone]");

// ─── When ────────────────────────────────────────────────────────────────────

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const WEEKDAY = "(?:mon|tue(?:s)?|wed(?:s|nes)?|thu(?:r|rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+";
const TH = "(?:st|nd|rd|th)";
const DAY = `\\d{1,2}${TH}?`;
/** Not "30 December 0900", or 2030: those are times. */
const YEAR = "(?:,?\\s+20[12]\\d\\b)?";
/** The first of two: "12-16 Jan", "the 4th and 5th of Jan". */
const FIRST = `(?:${DAY}\\s*(-|–|to|and|&)\\s*(?:the\\s+)?)?`;
/** A day needs one of these before it to be one, when all it says is "24/12" or "the 30th". */
const WHEN = "(?<=\\b(?:on|from|until|till|by|since|before|after|between|to|and)\\s)";
/** "30th December", "Tue 5 January 2027", "Dec 14", "30/12/2026", "Monday 11th", "on 24/12". Not "tomorrow" or "last Saturday": those are right whenever it's asked. */
const DATE = new RegExp(
  [
    `\\b(?:${WEEKDAY})?(?:the\\s+)?${FIRST}${DAY}(?:\\s+of)?\\s+${MONTH}\\b${YEAR}`,
    `\\b(?:${WEEKDAY})?${MONTH}\\s+${DAY}\\b${YEAR}`,
    `\\b(?:${WEEKDAY})?(?:\\d{1,2}/\\d{1,2}/(?:\\d{4}|\\d{2})|\\d{1,2}[.-]\\d{1,2}[.-]\\d{4}|\\d{1,2}\\.[01]\\d\\.\\d{2}|\\d{4}-\\d{2}-\\d{2})\\b`,
    `\\b${WEEKDAY}(?:the\\s+)?\\d{1,2}${TH}\\b`,
    // Not "24/7", or "on the 2nd Night".
    `${WHEN}(?!24/7\\b|1/[24]\\b|3/4\\b)(?:0?[1-9]|[12]\\d|3[01])/(?:0?[1-9]|1[0-2])\\b(?!/)`,
    `${WHEN}the\\s+\\d{1,2}${TH}(?=$|[.,?!;)]|\\s+(?:and|to|at|from|for|if|with|until|as|but)\\b)`,
  ].join("|"),
  "gi",
);
/** "If 2 may be off" isn't a day in May; "2 May", "2nd may" and "2 may 2027" are. */
const isDay = (found: string) => !/\bmay\b/.test(found) || /\d(?:st|nd|rd|th)\b|\d{4}/.test(found);

const withoutDates = (text: string) =>
  text.replace(DATE, (found, two?: string) => (!isDay(found) ? found : !two ? "[date]" : /and|&/i.test(two) ? "[date] and [date]" : "[date] to [date]"));

// ─── A message as a shortcut ─────────────────────────────────────────────────

/** What's being asked, without the email or list pasted in after it. */
function asked(message: string): string {
  const part = message.split(/\n\s*\n/).map((p) => p.trim()).find((p) => tidy(p).length >= WORTH_KEEPING) ?? "";
  const line = part.split("\n")[0].trim();
  const alone = line.length >= WORTH_KEEPING && (line.endsWith(":") || tidy(part).length > SHORTCUT_MAX);
  return tidy(alone ? line : part);
}

/** Cut to fit a button: after a sentence if it can be, or between words. */
function toFit(text: string): string {
  if (text.length <= SHORTCUT_MAX) return text;
  const start = text.slice(0, SHORTCUT_MAX);
  const sentence = Math.max(...[". ", "? ", "! "].map((end) => start.lastIndexOf(end)));
  return start.slice(0, sentence >= WORTH_KEEPING ? sentence + 1 : Math.max(0, start.lastIndexOf(" "))).trim();
}

/**
 * A message in a general form, for the box to start with: just what's asked,
 * with [name], [date], [email] or [phone] where it says one. Null when there's
 * nothing in it worth keeping.
 */
export function generalForm(message: string | null | undefined, people: string[]): string | null {
  const text = toFit(withoutDates(withoutNames(withoutContacts(asked(message ?? "")), people)));
  return text.length >= WORTH_KEEPING ? text : null;
}

/** The words to keep, or why they can't be. */
export function cleanShortcut(raw: string | null | undefined, people: string[]): { question: string } | { error: string } {
  const question = tidy(raw);
  if (question.length < 5) return { error: "Write the question first." };
  if (question.length > SHORTCUT_MAX) return { error: `That's too long for a shortcut. Keep it to ${SHORTCUT_MAX} letters.` };
  const who = fullNameIn(question, people);
  if (who) return { error: `That names ${who}. Put [name] instead, so it works for anyone.` };
  return { question };
}

/** Whoever saved it can change it or take it off, and so can the admin. */
export const mayChangeShortcut = (who: { userID: string; isAdmin?: boolean | null }, savedBy: string | null) =>
  who.isAdmin === true || savedBy === who.userID;
