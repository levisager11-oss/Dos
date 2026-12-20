// Looks to unlock by playing: card backs, tables, avatars and frames. Others at the table see
// them too: the game sends them to the room as "back.table.avatar.frame". Ids are stored in
// saves and sent to rooms, so never rename one; new looks go anywhere in the lists.
import type { Look, Saved } from "./store";

export type LookKind = "b" | "t" | "a" | "f";
export const KINDS: LookKind[] = ["b", "t", "a", "f"];

/** What a look asks for: a number of something the player did (see stat()). */
export type Need = "start" | "tut" | "games" | "wins" | "streak" | "chaos" | "kinds" | "sparks" | "blocks" | "online"
  | "daily" | "dailyWins";
export interface LookDef { id: string; kind: LookKind; need: Need; n: number }

const L = (kind: LookKind, id: string, need: Need, n = 1): LookDef => ({ id, kind, need, n });

export const LOOKS: LookDef[] = [
  L("b", "classic", "start"), L("b", "spark", "tut"), L("b", "waves", "games", 3), L("b", "leaf", "wins", 3),
  L("b", "checker", "daily", 1), L("b", "night", "chaos", 10), L("b", "blaze", "streak", 3), L("b", "prism", "kinds", 5),
  L("b", "circuit", "online", 3), L("b", "gold", "wins", 50),

  L("t", "night", "start"), L("t", "felt", "tut"), L("t", "navy", "games", 5), L("t", "wine", "wins", 5),
  L("t", "velvet", "daily", 3), L("t", "lagoon", "chaos", 30), L("t", "wood", "games", 25), L("t", "arcade", "streak", 5),
  L("t", "royal", "wins", 100),

  L("a", "letter", "start"), L("a", "bolt", "tut"), L("a", "cat", "games", 2), L("a", "rocket", "wins", 2),
  L("a", "flame", "streak", 2), L("a", "ghost", "chaos", 5), L("a", "wave", "daily", 2), L("a", "moon", "online", 1),
  L("a", "sprout", "games", 10), L("a", "heart", "blocks", 3), L("a", "diamond", "dailyWins", 3), L("a", "star", "sparks", 15),
  L("a", "crown", "wins", 25),

  L("f", "plain", "start"), L("f", "gold", "wins", 1), L("f", "ember", "sparks", 5), L("f", "tide", "games", 15),
  L("f", "moss", "daily", 5), L("f", "dusk", "chaos", 20), L("f", "rainbow", "streak", 4), L("f", "champion", "wins", 75),
];

export const DEFAULT: Look = { b: "classic", t: "night", a: "letter", f: "plain" };
export const key = (d: { kind: LookKind; id: string }) => `${d.kind}:${d.id}`;
export const find = (kind: LookKind, id: string) => LOOKS.find((d) => d.kind === kind && d.id === id);

type Stats = Pick<Saved, "tut" | "games" | "wins" | "bestStreak" | "chaos" | "kinds" | "sparks" | "blocks" | "online" | "days" | "dailyWins">;

/** How far the player is towards what a look asks for. */
export function stat(s: Stats, need: Need): number {
  switch (need) {
    case "start": return 1;
    case "tut": return s.tut ? 1 : 0;
    case "streak": return s.bestStreak;
    case "kinds": { let n = 0; for (let k = s.kinds; k; k >>= 1) n += k & 1; return n; }
    case "daily": return s.days;
    default: return s[need];
  }
}

export const isOpen = (s: Stats, d: LookDef) => stat(s, d.need) >= d.n;
export const unlocked = (s: Stats) => LOOKS.filter((d) => isOpen(s, d));
/** Looks earned by playing (the ones everybody starts with don't count). */
export const earned = (s: Stats) => unlocked(s).filter((d) => d.need !== "start").length;

/** The look as it travels to the room. */
export function lookCode(l: Look): string {
  return `${l.b}.${l.t}.${l.a}.${l.f}`;
}

/** Reads a look from a room; anything unknown (an older or newer game) becomes the default. */
export function readLook(code: string | undefined): Look {
  const [b, t, a, f] = String(code || "").split(".");
  const pick = (kind: LookKind, id: string | undefined) => (id && find(kind, id) ? id : DEFAULT[kind]);
  return { b: pick("b", b), t: pick("t", t), a: pick("a", a), f: pick("f", f) };
}

/** What a player may really wear: only what they unlocked. */
export function ownLook(s: Stats & { look: Look }): Look {
  const ok = (kind: LookKind) => {
    const d = find(kind, s.look[kind]);
    return d && isOpen(s, d) ? d.id : DEFAULT[kind];
  };
  return { b: ok("b"), t: ok("t"), a: ok("a"), f: ok("f") };
}

/** Bots dress up too (always with the robot face), so players see what there is to win. */
export function botLook(name: string): Look {
  let h = 7;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const of = (kind: LookKind) => LOOKS.filter((d) => d.kind === kind);
  const backs = of("b"), frames = of("f");
  return { b: backs[h % backs.length].id, t: DEFAULT.t, a: "letter", f: frames[(h >> 4) % frames.length].id };
}
