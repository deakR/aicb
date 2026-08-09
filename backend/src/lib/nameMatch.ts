// Resolves a typed name to a real record with a confidence level, not a yes/no match:
// confident (use it), corrected (typo — say so), suggestions (ask), none.

/** Words too generic to identify a provider on their own. */
const GENERIC_PROVIDER_WORDS = new Set([
  "pharmacy", "pharmacies", "medical", "medicals", "store", "stores", "shop", "shops",
  "chemist", "chemists", "healthcare", "health", "lab", "labs", "laboratory", "laboratories",
  "diagnostic", "diagnostics", "centre", "center", "clinic", "hospital", "the", "and",
]);

const normalize = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, " ");

/** Lowercase, punctuation- and space-free, for character-level comparison. */
const compact = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, "");

const distinctiveTokens = (value: string): string[] =>
  value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !GENERIC_PROVIDER_WORDS.has(t));

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let prev = Array.from({ length: a.length + 1 }, (_, i) => i);
  const curr = new Array<number>(a.length + 1);

  for (let i = 1; i <= b.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= a.length; j++) {
      curr[j] = Math.min(
        prev[j - 1] + (b[i - 1] === a[j - 1] ? 0 : 1), // substitution
        curr[j - 1] + 1,                               // insertion
        prev[j] + 1                                    // deletion
      );
    }
    prev = curr.slice();
  }
  return prev[a.length];
}

/** 0..1, where 1 is identical. Compares ignoring case, spaces and punctuation. */
export function nameSimilarity(a: string, b: string): number {
  const x = compact(a);
  const y = compact(b);
  const longest = Math.max(x.length, y.length);
  if (longest === 0) return 1;
  return (longest - levenshtein(x, y)) / longest;
}

// deliberately high — tolerates ~2 wrong chars in a 14-char name ("Apolo" -> "Apollo") without over-matching
const CORRECTION_THRESHOLD = 0.85;
// worth a "did you mean", never acted on unasked
const SUGGESTION_THRESHOLD = 0.5;
// how far ahead of the runner-up the best match must be to auto-correct, avoids a coin-flip pick
const AMBIGUITY_MARGIN = 0.05;

export type NameMatch<T> =
  | { kind: "confident"; item: T; matchedName: string }
  | { kind: "corrected"; item: T; matchedName: string }
  | { kind: "suggestions"; candidates: T[]; names: string[] }
  | { kind: "none" };

// resolves query against items, tightest evidence first: exact name, substring, shared distinctive
// word, then character similarity (tiers 1-3 resolve confidently, tier 4 is a guess/suggestion)
export function matchProviderName<T>(
  items: T[],
  query: string,
  nameOf: (item: T) => string
): NameMatch<T> {
  const q = normalize(query);
  if (!q || items.length === 0) return { kind: "none" };

  const named = items
    .map((item) => ({ item, name: String(nameOf(item) || "").trim() }))
    .filter((entry) => entry.name.length > 0);

  const exact = named.find((e) => normalize(e.name) === q);
  if (exact) return { kind: "confident", item: exact.item, matchedName: exact.name };

  const queryTokens = distinctiveTokens(q);

  const containing = named
    .map((e) => ({ ...e, normalized: normalize(e.name) }))
    .filter((e) => {
      if (e.normalized.includes(q)) return true;
      // The reverse direction ("AQ LABORATRY" contains "lab") is only
      // meaningful when the record's own name carries something distinctive.
      // Without this, a store named "Lab" or "Pharmacy" is a substring of
      // nearly every query and swallows all of them.
      return q.includes(e.normalized) && distinctiveTokens(e.name).length > 0;
    })
    // Prefer a name the query *starts*: for "Eon", "Eon Healthcare" is the
    // answer, not the shorter "child eon" that merely contains it. Length is
    // only the tie-break, so "Apollo" still prefers "Apollo Pharmacy" over
    // "Apollo Pharmacy And Diagnostics Annexe 2".
    .sort((a, b) => {
      const aPrefix = a.normalized.startsWith(q) ? 0 : 1;
      const bPrefix = b.normalized.startsWith(q) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return a.name.length - b.name.length;
    });
  if (containing.length > 0) {
    // A query of nothing but category words ("pharmacy", "diagnostic lab") is
    // contained in half the catalogue. Matching it to whichever record sorts
    // first would dress a coin flip up as an answer, so offer the options
    // instead — unless only one record contains it, where there's no choice
    // to get wrong.
    if (queryTokens.length === 0 && containing.length > 1) {
      const candidates = containing.slice(0, 3);
      return {
        kind: "suggestions",
        candidates: candidates.map((e) => e.item),
        names: candidates.map((e) => e.name),
      };
    }
    return { kind: "confident", item: containing[0].item, matchedName: containing[0].name };
  }

  if (queryTokens.length > 0) {
    const tokenMatches = named
      .map((e) => {
        const nameTokens = distinctiveTokens(e.name);
        return {
          ...e,
          normalized: normalize(e.name),
          hits: queryTokens.filter((qt) => nameTokens.includes(qt)).length,
        };
      })
      .filter((e) => e.hits > 0)
      // Most distinctive words matched wins; then the name the query starts,
      // so "Eon Helthcare" reaches "Eon Healthcare" rather than "child eon",
      // which shares the token but buries it.
      .sort((a, b) => {
        if (b.hits !== a.hits) return b.hits - a.hits;
        const aPrefix = a.normalized.startsWith(queryTokens[0]) ? 0 : 1;
        const bPrefix = b.normalized.startsWith(queryTokens[0]) ? 0 : 1;
        if (aPrefix !== bPrefix) return aPrefix - bPrefix;
        return a.name.length - b.name.length;
      });
    if (tokenMatches.length > 0) {
      return { kind: "confident", item: tokenMatches[0].item, matchedName: tokenMatches[0].name };
    }
  }

  const scored = named
    .map((e) => ({ ...e, score: nameSimilarity(q, e.name) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  if (!best || best.score < SUGGESTION_THRESHOLD) return { kind: "none" };

  const runnerUp = scored[1];
  const isUnambiguous = !runnerUp || best.score - runnerUp.score >= AMBIGUITY_MARGIN;
  if (best.score >= CORRECTION_THRESHOLD && isUnambiguous) {
    return { kind: "corrected", item: best.item, matchedName: best.name };
  }

  const candidates = scored.filter((e) => e.score >= SUGGESTION_THRESHOLD).slice(0, 3);
  return {
    kind: "suggestions",
    candidates: candidates.map((e) => e.item),
    names: candidates.map((e) => e.name),
  };
}

/** "**A**, **B** or **C**" — for asking the user which one they meant. */
export function formatSuggestions(names: string[]): string {
  const bold = names.map((n) => `**${n}**`);
  if (bold.length <= 1) return bold.join("");
  return `${bold.slice(0, -1).join(", ")} or ${bold[bold.length - 1]}`;
}
