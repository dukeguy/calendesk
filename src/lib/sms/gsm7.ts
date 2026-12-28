// A single character outside the GSM-7 (GSM 03.38) alphabet anywhere in an
// SMS forces the *entire* message into UCS-2 encoding — which cuts the
// one-segment limit from 160 characters down to 70, turning what should be
// a 1-credit text into 2 or 3. Service names are free text entered on the
// Admin page, so there's no guarantee they're plain ASCII — a name
// copy-pasted from Word or Pages can easily carry a curly quote or an en
// dash. This is a last line of defence, applied to the final composed
// message right before it's sent, regardless of which template built it
// or what introduced the character.

// The default GSM-7 alphabet (basic character set) plus the extension
// table (the ^{}\[~]|€ characters, each of which actually costs 2 septets
// when really sent over GSM-7 — not relevant here since we only use this
// set to decide "is this character safe", not to compute segment counts).
const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXTENDED = "^{}\\[~]|€";
const GSM7_SET = new Set([...GSM7_BASIC, ...GSM7_EXTENDED]);

// Common "smart"/typographic substitutes for plain-ASCII punctuation —
// the ones most likely to turn up from a copy-paste — mapped back to
// their GSM-7-safe equivalents rather than being dropped or turned into a
// "?" like a genuinely unexpected character would be.
const REPLACEMENTS: Record<string, string> = {
  "\u2018": "'", // ‘
  "\u2019": "'", // ’
  "\u201A": "'", // ‚
  "\u201C": '"', // “
  "\u201D": '"', // ”
  "\u2013": "-", // – en dash
  "\u2014": "-", // — em dash
  "\u2026": "...", // … ellipsis
  "\u00A0": " ", // non-breaking space
  "\u202F": " ", // narrow no-break space (shows up from some Intl time formatting)
  "\u2009": " ", // thin space
};

export function isGsm7(text: string): boolean {
  return [...text].every((ch) => GSM7_SET.has(ch));
}

/**
 * Returns a version of `text` that's safe for a single-segment GSM-7 SMS:
 * known typographic substitutes are swapped for their plain-ASCII
 * equivalent, and anything else outside the GSM-7 alphabet becomes "?"
 * (so sending never breaks — it just makes a genuinely unexpected
 * character visible rather than silently tripling the cost).
 */
export function toGsm7Safe(text: string): string {
  let out = "";
  for (const ch of text) {
    if (GSM7_SET.has(ch)) {
      out += ch;
    } else if (REPLACEMENTS[ch] !== undefined) {
      out += REPLACEMENTS[ch];
    } else {
      out += "?";
    }
  }
  return out;
}
