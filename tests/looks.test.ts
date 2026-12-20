import { describe, expect, it } from "vitest";
import { DEFAULT, KINDS, LOOKS, botLook, earned, isOpen, lookCode, ownLook, readLook, stat, unlocked } from "../src/client/looks";
import { defaults, migrate } from "../src/client/store";
import { cleanLook } from "../src/shared/room";
import tokiJson from "../toki.json?raw";
import progressSrc from "../src/client/progress.ts?raw";
import dressSrc from "../src/client/dress.tsx?raw";
import appSrc from "../src/client/app.tsx?raw";

describe("looks", () => {
  it("have unique ids per kind, a default each, and travel to rooms unharmed", () => {
    for (const k of KINDS) {
      const ids = LOOKS.filter((d) => d.kind === k).map((d) => d.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain(DEFAULT[k]);
      for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
    }
    const all = { b: "gold", t: "royal", a: "crown", f: "champion" };
    expect(cleanLook(lookCode(all))).toBe(lookCode(all));
    expect(readLook(lookCode(all))).toEqual(all);
  });

  it("a new player owns only the plain looks; the guided game unlocks four more", () => {
    const s = defaults();
    expect(unlocked(s).every((d) => d.need === "start")).toBe(true);
    expect(earned(s)).toBe(0);
    s.tut = true; s.games = 1; s.wins = 1; s.bestStreak = 1;
    expect(earned(s)).toBe(4);
  });

  it("every look can be unlocked", () => {
    const s = { ...defaults(), tut: true, games: 999, wins: 999, bestStreak: 99, chaos: 999, kinds: 31, sparks: 999, blocks: 99, online: 99, days: 99, dailyWins: 99 };
    expect(LOOKS.every((d) => isOpen(s, d))).toBe(true);
    expect(stat(s, "kinds")).toBe(5);
  });

  it("unknown or locked looks fall back to the defaults", () => {
    expect(readLook("")).toEqual(DEFAULT);
    expect(readLook("nope.wood.zzz")).toEqual({ ...DEFAULT, t: "wood" });
    const s = defaults();
    s.look = { b: "gold", t: "felt", a: "cat", f: "plain" };
    expect(ownLook(s)).toEqual(DEFAULT);
    s.tut = true;
    expect(ownLook(s).t).toBe("felt");
  });

  it("bots wear looks, always the same for the same name", () => {
    expect(botLook("Volt")).toEqual(botLook("Volt"));
    expect(LOOKS.some((d) => d.kind === "b" && d.id === botLook("Nova").b)).toBe(true);
  });
});

describe("saves", () => {
  it("a save from version 1.0 keeps its stats and skips the guided game", () => {
    const s = migrate({ pid: "abcdefghijklmnopqrstuvwx", name: "Ann", lang: "de", mute: true, bots: 3, games: 12, wins: 4, best: 88, seenHelp: true });
    expect(s).toMatchObject({ pid: "abcdefghijklmnopqrstuvwx", name: "Ann", nameSet: true, lang: "de", bots: 3, games: 12, wins: 4, best: 88, tut: true });
    expect(s.look).toEqual(DEFAULT);
    expect(s.streak).toBe(0);
  });

  it("a new player starts with the guided game and 2 bots", () => {
    const s = migrate({});
    expect(s.tut).toBe(false);
    expect(s.bots).toBe(2);
    expect(s.pid).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it("broken saves don't break the game", () => {
    const s = migrate({ look: "x", known: 5, fresh: null, bots: "lots" });
    expect(s.look).toEqual(DEFAULT);
    expect(s.known).toEqual([]);
    expect(s.fresh).toEqual([]);
    expect(s.bots).toBe(2);
  });
});

describe("toki.json", () => {
  it("lists exactly the achievements the game sends, with ids that never change", () => {
    const toki = JSON.parse(tokiJson);
    const listed: string[] = toki.achievements.map((a: { id: string }) => a.id);
    const code = [progressSrc, dressSrc, appSrc].join("\n");
    const sent = new Set([...code.matchAll(/achievement\("([a-z0-9-]+)"\)/g)].map((m) => m[1]));
    expect([...sent].sort()).toEqual([...listed].sort());
    expect(listed.length).toBeLessThanOrEqual(30);
    for (const id of ["first-win", "wins-10", "big-score", "shield-block", "turbo-finish", "swap-master", "spike-chain", "jackpot", "comeback", "full-table", "with-friends"]) {
      expect(listed).toContain(id);
    }
    for (const a of toki.achievements) {
      expect(a.name.length).toBeLessThanOrEqual(40);
      expect(a.description.length).toBeLessThanOrEqual(120);
      expect(a.name_de && a.description_de && a.icon).toBeTruthy();
    }
    const boards = toki.boards.map((b: { id: string }) => b.id);
    expect(boards).toEqual(["", "wins", "daily", "streak"]);
  });
});
