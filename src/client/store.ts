// What the game remembers on this device. Inside Toki, localStorage follows the player to
// their other devices by itself.

/** What the player wears: ids of a card back, a table, an avatar and a frame (see looks.ts). */
export interface Look { b: string; t: string; a: string; f: string }

export interface Saved {
  pid: string;
  name: string;
  /** The player typed their name (then Toki's name doesn't replace it). */
  nameSet: boolean;
  lang: "en" | "de" | "";
  mute: boolean;
  bots: number;
  /** Rounds played to the end (in a seat). */
  games: number;
  wins: number;
  best: number;
  seenHelp: boolean;
  /** The guided first game is done (or skipped). */
  tut: boolean;
  streak: number;
  bestStreak: number;
  /** Chaos cards played, and which of the five kinds (bits in WILD order). */
  chaos: number;
  kinds: number;
  /** Sparks (a matching number on another suit) and attacks blocked with the shield. */
  sparks: number;
  blocks: number;
  /** Online rounds played with at least one other person. */
  online: number;
  /** Days the daily table was played, the last of them, and daily wins. */
  days: number;
  lastDay: string;
  dailyWins: number;
  /** The best daily score of `dailyDay`. */
  dailyDay: string;
  dailyBest: number;
  look: Look;
  /** Looks unlocked when last counted (to spot new ones), and those not looked at yet. */
  known: string[];
  fresh: string[];
}

const KEY = "dos:v1";

function newPid(): string {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 28);
}

export function defaults(): Saved {
  return {
    pid: "", name: "", nameSet: false, lang: "", mute: false, bots: 2, games: 0, wins: 0, best: 0, seenHelp: false,
    tut: false, streak: 0, bestStreak: 0, chaos: 0, kinds: 0, sparks: 0, blocks: 0, online: 0,
    days: 0, lastDay: "", dailyWins: 0, dailyDay: "", dailyBest: 0,
    look: { b: "classic", t: "night", a: "letter", f: "plain" }, known: [], fresh: [],
  };
}

/** Reads a save, also one from before the guided game and looks (version 1.0). */
export function migrate(raw: unknown): Saved {
  const base = defaults();
  const old = raw && typeof raw === "object" ? (raw as Partial<Saved>) : {};
  Object.assign(base, old);
  base.look = { ...defaults().look, ...(old.look && typeof old.look === "object" ? old.look : {}) };
  // Players from before the guided game already know how to play; a name they had was typed.
  if (old.tut === undefined) base.tut = (base.games > 0 || base.wins > 0);
  if (old.nameSet === undefined) base.nameSet = !!base.name;
  if (!Array.isArray(base.known)) base.known = [];
  if (!Array.isArray(base.fresh)) base.fresh = [];
  if (old.bots === undefined) base.bots = defaults().bots;
  base.bots = Math.max(1, Math.min(5, Math.round(Number(base.bots)) || 2));
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(base.pid)) base.pid = newPid();
  return base;
}

function load(): Saved {
  let raw: unknown = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { /* fresh start */ }
  return migrate(raw);
}

export const saved: Saved = load();

export function save(patch: Partial<Saved> = {}) {
  Object.assign(saved, patch);
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ }
}
save();
