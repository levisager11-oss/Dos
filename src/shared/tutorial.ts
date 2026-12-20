// The guided first game: you against two bots, with the cards stacked so that each of your
// turns shows one thing (match a suit, match a number, draw, a chaos card, an action card, Turbo)
// and the round ends in a win. The bots' moves are fixed too, so it always goes the same way.
import { Action, Card, Game, Kind, Suit, buildDeck, canPlay, newGame } from "./game";

export const TUT_BOTS = ["Volt", "Nova"];
export const TUT_SUIT: Suit = "moss";

type Want = [Kind, Suit | null, number?];
const YOU: Want[] = [["num", "dusk", 2], ["num", "ember", 7], ["num", "moss", 6], ["stun", "moss"], ["num", "tide", 6]];
/** The bots' cards in the order they play them; the rest of their hands never gets played. */
const PLAYS: Want[][] = [
  [["num", "dusk", 9], ["num", "ember", 3], ["num", "moss", 2]],
  [["num", "dusk", 7], ["num", "dusk", 3], ["num", "moss", 9], ["num", "moss", 4]],
];
const KEEP: Want[][] = [
  [["num", "tide", 1], ["num", "ember", 8], ["spike", "tide"], ["num", "tide", 9]],
  [["num", "tide", 8], ["num", "ember", 1], ["flip", "ember"]],
];
const START: Want = ["num", "dusk", 5];
const FIRST_DRAW: Want = ["prism", null];

/** The stacked game. Seat 0 is you and starts. */
export function tutorialGame(): Game {
  const g = newGame(3, 7);
  const deck = buildDeck();
  const take = ([k, s, n = 0]: Want): Card => {
    const i = deck.findIndex((c) => c.k === k && c.s === s && c.n === n);
    return deck.splice(i, 1)[0];
  };
  g.players[0].hand = YOU.map(take);
  g.players[1].hand = [...PLAYS[0], ...KEEP[0]].map(take);
  g.players[2].hand = [...PLAYS[1], ...KEEP[1]].map(take);
  g.pile = [take(START)];
  g.suit = g.pile[0].s!;
  const prism = take(FIRST_DRAW);
  g.deck = [...deck, prism];
  g.turn = 0;
  g.dir = 1;
  return g;
}

const is = (c: Card, [k, s, n = 0]: Want) => c.k === k && c.s === s && c.n === n;

/** The bots' fixed moves: the first card of their list they still hold. */
export function tutorialPlan(g: Game, seat: number): Action | null {
  const list = PLAYS[seat - 1];
  if (!list) return null;
  for (const w of list) {
    const c = g.players[seat].hand.find((x) => is(x, w));
    if (c) return canPlay(g, c) ? { t: "play", id: c.id } : null;
  }
  return null;
}

export type Step = "suit" | "number" | "draw" | "chaos" | "action" | "turbo" | "turbo-play" | "finish" | "done";
export const STEPS: Step[] = ["suit", "number", "draw", "chaos", "action", "turbo", "turbo-play", "finish"];

/** What you are asked to do now, worked out from your cards. */
export function tutorialStep(g: Game, me = 0): Step {
  if (g.winner === me) return "done";
  const hand = g.players[me].hand;
  const has = (w: Want) => hand.some((c) => is(c, w));
  if (has(YOU[0])) return "suit";
  if (has(YOU[1])) return "number";
  if (has(FIRST_DRAW)) return "chaos";
  if (!g.pile.some((c) => c.k === "prism")) return "draw";
  if (has(YOU[3])) return "action";
  if (g.bonus) return "finish";
  return g.overdrive ? "turbo-play" : "turbo";
}

/** The one move the guided game allows now (anything else is greyed out). */
export interface Allowed { card?: number; draw?: boolean; power?: "overdrive"; suit?: Suit }
export function tutorialAllowed(g: Game, me = 0): Allowed {
  const hand = g.players[me].hand;
  const find = (w: Want) => hand.find((c) => is(c, w))?.id;
  switch (tutorialStep(g, me)) {
    case "suit": return { card: find(YOU[0]) };
    case "number": return { card: find(YOU[1]) };
    case "draw": return { draw: true };
    case "chaos": return { card: find(FIRST_DRAW), suit: TUT_SUIT };
    case "action": return { card: find(YOU[3]) };
    case "turbo": return { power: "overdrive" };
    case "turbo-play": return { card: find(YOU[2]) };
    case "finish": return { card: find(YOU[4]) };
    default: return {};
  }
}
