// The daily table: the same deal for everyone each UTC day (it changes at 00:00 UTC), with one
// of a few twists to how the round is set up.
import { Game, Setup, newGame } from "./game";

export interface Twist { id: string; bots: number; setup: Setup }
export const TWISTS: Twist[] = [
  { id: "classic", bots: 3, setup: {} },
  { id: "big", bots: 3, setup: { hand: 9 } },
  { id: "quick", bots: 2, setup: { hand: 5 } },
  { id: "charged", bots: 3, setup: { energy: 3 } },
  { id: "crowd", bots: 5, setup: { hand: 6 } },
  { id: "duel", bots: 1, setup: { energy: 2 } },
];

/** The UTC date, like 2026-12-20. */
export function dayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** A number from the date that is the same for everyone on that day. */
export function daySeed(day: string): number {
  let h = 2166136261;
  for (let i = 0; i < day.length; i++) h = Math.imul(h ^ day.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483647;
}

export interface Daily { day: string; seed: number; twist: Twist; deal(players: number): Game; rnd(): () => number }

export function daily(now: number): Daily {
  const day = dayKey(now);
  const seed = daySeed(day);
  const twist = TWISTS[seed % TWISTS.length];
  return {
    day, seed, twist,
    deal: (players) => newGame(players, seed, twist.setup),
    /** The bots' dice, the same each time the table is played. */
    rnd: () => {
      let a = seed ^ 0x5bd1e995;
      return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), a | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
  };
}
