import { describe, expect, it } from "vitest";
import { Game, apply, buildDeck, newGame, playable } from "../src/shared/game";
import { RoomCore, cleanLook, newRoom } from "../src/shared/room";
import { STEPS, Step, tutorialAllowed, tutorialGame, tutorialPlan, tutorialStep } from "../src/shared/tutorial";
import { TWISTS, daily, dayKey } from "../src/shared/daily";

const count = (g: Game) => g.deck.length + g.pile.length + g.players.reduce((n, p) => n + p.hand.length, 0);

describe("guided first game", () => {
  it("deals the whole deck once, you start", () => {
    const g = tutorialGame();
    expect(count(g)).toBe(buildDeck().length);
    const ids = [...g.deck, ...g.pile, ...g.players.flatMap((p) => p.hand)].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.turn).toBe(0);
  });

  it("goes through every step in order and ends in your win with Turbo", () => {
    const g = tutorialGame();
    const seen: Step[] = [];
    let win = null as null | { n?: number; bonus?: boolean };
    for (let i = 0; i < 60 && g.winner < 0; i++) {
      if (g.turn === 0) {
        const step = tutorialStep(g);
        if (seen[seen.length - 1] !== step) seen.push(step);
        const a = tutorialAllowed(g);
        // Exactly the coached card is playable by the rules too.
        if (a.card !== undefined) expect(playable(g, 0)).toContain(a.card);
        const r = a.draw ? apply(g, 0, { t: "draw" })
          : a.power ? apply(g, 0, { t: "power", p: a.power })
          : apply(g, 0, { t: "play", id: a.card!, suit: a.suit });
        expect(r.ok).toBe(true);
        if (r.ok) win = r.ev.find((e) => e.t === "win") ?? win;
      } else {
        const m = tutorialPlan(g, g.turn);
        expect(m).not.toBeNull();
        expect(apply(g, g.turn, m!).ok).toBe(true);
      }
    }
    expect(g.winner).toBe(0);
    expect(seen).toEqual(STEPS);
    expect(win?.bonus).toBe(true);
    expect(win?.n).toBeGreaterThan(30);
  });

  it("runs in a room with scripted bots and no clock", () => {
    const core = new RoomCore(newRoom("SOLO", 0), { deal: () => tutorialGame(), plan: tutorialPlan, untimed: true });
    core.join("me-0123456789abcdef", "Me", 0);
    core.handle("me-0123456789abcdef", { t: "bot" }, 0);
    core.handle("me-0123456789abcdef", { t: "bot" }, 0);
    core.handle("me-0123456789abcdef", { t: "start" }, 0);
    expect(core.s.deadline).toBe(0);
    let now = 0;
    for (let i = 0; i < 200 && core.s.phase === "play"; i++) {
      const g = core.s.game!;
      now += 5000;
      if (g.turn === 0) {
        const a = tutorialAllowed(g);
        const act = a.draw ? { t: "draw" as const } : a.power ? { t: "power" as const, p: a.power } : { t: "play" as const, id: a.card!, suit: a.suit };
        expect(core.handle("me-0123456789abcdef", { t: "act", a: act }, now)).toBeNull();
      } else core.tick(now);
    }
    expect(core.s.result?.winner).toBe(0);
  });
});

describe("daily table", () => {
  it("is the same all UTC day and changes at midnight", () => {
    const a = Date.UTC(2026, 11, 20, 0, 0, 1), b = Date.UTC(2026, 11, 20, 23, 59, 59), c = Date.UTC(2026, 11, 21, 0, 0, 0);
    expect(dayKey(a)).toBe("2026-12-20");
    expect(daily(a).seed).toBe(daily(b).seed);
    expect(daily(a).seed).not.toBe(daily(c).seed);
    const d = daily(a);
    const g1 = d.deal(d.twist.bots + 1), g2 = d.deal(d.twist.bots + 1);
    expect(g1.players.map((p) => p.hand.map((x) => x.id))).toEqual(g2.players.map((p) => p.hand.map((x) => x.id)));
    expect(g1.turn).toBe(g2.turn);
  });

  it("every twist deals a full, valid game", () => {
    for (const tw of TWISTS) {
      const g = newGame(tw.bots + 1, 99, tw.setup);
      expect(count(g)).toBe(buildDeck().length);
      expect(g.players[0].hand.length).toBe(tw.setup.hand ?? 7);
      expect(g.players[0].energy).toBe(tw.setup.energy ?? 0);
    }
  });

  it("uses every twist over a few weeks", () => {
    const ids = new Set<string>();
    for (let d = 0; d < 60; d++) ids.add(daily(Date.UTC(2027, 0, 1) + d * 864e5).twist.id);
    expect(ids.size).toBe(TWISTS.length);
  });
});

describe("looks in rooms", () => {
  it("cleans what players send", () => {
    expect(cleanLook("ember.felt.cat.gold")).toBe("ember.felt.cat.gold");
    expect(cleanLook("<b>x</b>")).toBe("bxb");
    expect(cleanLook(undefined)).toBe("");
    expect(cleanLook("a".repeat(99)).length).toBe(40);
  });

  it("passes each player's look to everyone, and players without one get none", () => {
    const core = new RoomCore(newRoom("ABCD", 0));
    expect(core.join("pid-aaaaaaaaaaaaaaaa", "Ann", 0, "waves.wood.cat.gold")).toBeNull();
    expect(core.join("pid-bbbbbbbbbbbbbbbb", "Ben", 0)).toBeNull(); // a game from before looks
    const v = core.view("pid-bbbbbbbbbbbbbbbb", [], 0);
    expect(v.members.map((m) => m.look)).toEqual(["waves.wood.cat.gold", ""]);
    // Coming back with a new look changes it.
    core.join("pid-aaaaaaaaaaaaaaaa", "Ann", 1, "gold.night.crown.rainbow");
    expect(core.view("pid-aaaaaaaaaaaaaaaa", [], 1).members[0].look).toBe("gold.night.crown.rainbow");
  });

  it("an old saved room without looks still works", () => {
    const s = newRoom("OLDR", 0);
    s.members.push({ pid: "pid-cccccccccccccccc", name: "Cat", bot: false, on: true, wins: 2 });
    const core = new RoomCore(s);
    expect(core.view("pid-cccccccccccccccc", [], 0).members[0].look).toBe("");
  });
});
