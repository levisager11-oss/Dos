// What the player has done, round by round: stats, win streaks, the daily table, looks that
// unlock, and what goes to Toki (achievements, high scores, stats moments).
import { Ev, WILD } from "../shared/game";
import { View } from "../shared/room";
import { LookDef, LOOKS, earned, isOpen, key } from "./looks";
import { save, saved } from "./store";
import { toki } from "./toki";

/** tut: the guided first game; solo: against bots; daily: the daily table; online: a room. */
export type RoundKind = "tut" | "solo" | "daily" | "online";

export interface RoundEnd {
  won: boolean;
  points: number;
  /** Looks this round unlocked. */
  unlocks: LookDef[];
  streak: number;
  /** The daily table: today's best and whether this round beat it. */
  dailyBest?: number;
  record?: boolean;
}

const round = { no: -1, maxHand: 0 };

/** Looks unlocked now that weren't before: they become "new" in the looks screen. */
export function checkUnlocks(): LookDef[] {
  const known = new Set(saved.known);
  const fresh = LOOKS.filter((d) => isOpen(saved, d) && !known.has(key(d)));
  if (fresh.length) {
    const first = !saved.known.length;
    save({
      known: [...saved.known, ...fresh.map(key)],
      // Everyone starts with the plain looks: those are not news.
      fresh: [...saved.fresh, ...fresh.filter((d) => !first || d.need !== "start").map(key)],
    });
  }
  const n = earned(saved);
  if (n >= 10) toki.achievement("looks-10");
  if (n >= LOOKS.filter((d) => d.need !== "start").length) toki.achievement("looks-all");
  return fresh.filter((d) => d.need !== "start");
}

export function roundStart(kind: RoundKind) {
  round.no = -1;
  if (kind !== "online") toki.event(kind === "tut" ? "tut-start" : kind === "daily" ? "daily-start" : "solo-start");
}

/** Called with each view's events while a round runs. */
export function seeEvents(v: View, kind: RoundKind) {
  const g = v.game;
  if (!g || g.me < 0) return;
  if (round.no !== v.round) { round.no = v.round; round.maxHand = 0; }
  round.maxHand = Math.max(round.maxHand, g.hand.length);
  let changed = false;
  for (const e of v.ev) {
    const mine = e.p === g.me;
    if (e.t === "play" && mine && e.card && e.card.s === null) {
      saved.chaos++;
      saved.kinds |= 1 << WILD.indexOf(e.card.k);
      changed = true;
      if (saved.chaos >= 25) toki.achievement("chaos-25");
      if (saved.kinds === 31) toki.achievement("all-chaos");
    }
    if (e.t === "spark" && mine) { saved.sparks++; changed = true; }
    if (e.t === "block" && mine) { saved.blocks++; changed = true; toki.achievement("shield-block"); }
    if (e.t === "dice" && e.fx === "jackpot" && mine) toki.achievement("jackpot");
    if (e.t === "swap" && mine && (e.n ?? 0) >= 4) toki.achievement("swap-master");
    if (e.t === "hit" && e.q === g.me && (e.n ?? 0) >= 6) toki.achievement("spike-chain");
    if (e.t === "win") end.last = roundEnd(v, kind, e);
  }
  if (changed) save();
}

/** The result of the round that just ended (for the end screen). */
export const end: { last: RoundEnd | null } = { last: null };

function roundEnd(v: View, kind: RoundKind, e: Ev): RoundEnd {
  const g = v.game!;
  const won = e.p === g.me;
  const points = e.n ?? 0;
  const p: Partial<typeof saved> = { games: saved.games + 1 };
  if (won) {
    p.wins = saved.wins + 1;
    p.streak = saved.streak + 1;
    p.bestStreak = Math.max(saved.bestStreak, p.streak);
    if (kind !== "tut") p.best = Math.max(saved.best, points);
  } else p.streak = 0;
  if (kind === "tut") p.tut = true;
  if (kind === "online" && g.players.filter((pl) => v.members[pl.m] && !v.members[pl.m].bot).length >= 2) p.online = saved.online + 1;
  const res: RoundEnd = { won, points, unlocks: [], streak: p.streak! };
  if (kind === "daily") {
    const day = dailyDay;
    if (saved.lastDay !== day) { p.days = saved.days + 1; p.lastDay = day; }
    const before = saved.dailyDay === day ? saved.dailyBest : 0;
    if (won) {
      p.dailyWins = saved.dailyWins + 1;
      res.record = points > before;
      p.dailyDay = day;
      p.dailyBest = Math.max(before, points);
    }
    res.dailyBest = Math.max(before, won ? points : 0);
  }
  const streakUp = (p.bestStreak ?? 0) > saved.bestStreak;
  save(p);

  toki.event(won ? "round-won" : "round-lost");
  if (saved.games === 5) toki.event("rounds-5");
  if (saved.games === 20) toki.event("rounds-20");
  if (kind === "tut") { toki.event("tut-done"); toki.achievement("first-game"); }
  if (kind === "daily") {
    toki.achievement("daily-play");
    if (saved.days >= 7) toki.achievement("daily-7");
  }
  if (won) {
    toki.achievement("first-win");
    if (saved.wins >= 10) toki.achievement("wins-10");
    if (saved.wins >= 50) toki.achievement("wins-50");
    if (saved.streak >= 3) toki.achievement("streak-3");
    if (saved.streak >= 5) toki.achievement("streak-5");
    if (e.bonus) toki.achievement("turbo-finish");
    if (round.maxHand >= 12) toki.achievement("comeback");
    if (g.players.length >= 6) toki.achievement("full-table");
    if (kind === "online" && (p.online ?? 0) > 0) toki.achievement("with-friends");
    // The guided game is the same for everyone: it doesn't go on the high-score lists.
    if (kind !== "tut") {
      if (points >= 100) toki.achievement("big-score");
      toki.score(points);
      toki.score(saved.wins, "wins");
      if (streakUp) toki.score(saved.bestStreak, "streak");
    }
    if (kind === "daily") {
      toki.event("daily-won");
      toki.achievement("daily-win");
      toki.score(points, "daily");
    }
  }
  res.unlocks = checkUnlocks();
  return res;
}

/** The day of the daily table being played (set when it starts). */
let dailyDay = "";
export function setDailyDay(day: string) { dailyDay = day; }
