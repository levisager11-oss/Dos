// Recording mode for promo videos (?record=1&scene=<n>&seed=<number>).
// Only loaded with ?record=1: the normal game never runs this. Bots play every seat, the first
// seat's hand is shown face up, and the real table screen is drawn with no menus. The recorder in
// toki-clips drives time itself and reads `window.__record`. Offline: no server is contacted.
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Card, COST, Game, Kind, MAX_ENERGY, newGame } from "../shared/game";
import { botMove } from "../shared/bot";
import { RoomCore, View, newRoom } from "../shared/room";
import { Table, describe } from "./app";
import { saved } from "./store";

interface SceneInfo { id: number; name: string; about: string }
interface Moment { t: number; kind: string; text: string }
interface Line { id: number; text: string }

const SCENES: SceneInfo[] = [
  { id: 0, name: "full-game", about: "A whole round of Dos at a four-player table: cards fly onto the pile, spikes, stuns and reverses change who is in danger, energy builds up until someone wins." },
  { id: 1, name: "hand-swap", about: "A player holding a big pile of cards throws a chaos card and swaps hands with the leader, then the dice roll and everything changes again." },
  { id: 2, name: "turbo-shield", about: "Fully charged energy bars: players raise shields to block spikes and swaps, and fire turbo turns to play two cards in a row." },
  { id: 3, name: "final-race", about: "Everyone is down to a couple of cards: a tense sprint where every card could be the last, and one chaos card flips the whole race." },
  { id: 4, name: "full-table", about: "A packed table of six players, every seat busy, chaos cards flying and the turn marker racing around the table." },
];

const NAMES = ["Rex", "Volt", "Pixel", "Nova", "Zap", "Echo", "Blip", "Fuse", "Orbit"];

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CSS = `
.bar, .turn-actions, .overlay { display: none !important; }
*, *::before, *::after { animation: none !important; transition: none !important; }
:root { --cw: 88px; }
.table { padding-top: 40px; }
.opponents { zoom: 1.35; gap: 6px; }
.mat { zoom: 1.5; }
.pile .card { --cw: 96px; }
.status { zoom: 1.7; min-height: 120px; }
.status strong { zoom: 1.25; }
.me { --cw: 104px; }
.me-bar { zoom: 1.2; }
.hand { padding-top: 34px; }
.rec-win { position: fixed; left: 50%; top: 44%; transform: translate(-50%, -50%) rotate(-3deg); z-index: 40; background: var(--gold); color: var(--ink);
  border: 3px solid #000; border-radius: 8px; box-shadow: 6px 6px 0 #000; padding: 14px 22px; font-family: var(--f-px); font-size: 26px; text-transform: uppercase; text-align: center; white-space: nowrap; }
.rec-win small { display: block; font-size: 14px; margin-top: 6px; }
`;

export function startRecording(root: HTMLElement) {
  const q = new URLSearchParams(location.search);
  const sceneId = Math.max(0, Math.min(SCENES.length - 1, Number(q.get("scene") ?? 0) || 0));
  const seed = Math.floor(Number(q.get("seed") ?? 1)) || 1;
  const scene = SCENES[sceneId];
  const rnd = mulberry32(seed * 7919 + sceneId * 104729 + 13);
  Math.random = mulberry32(seed * 31 + sceneId + 5);
  saved.mute = true;
  const moments: Moment[] = [];
  const stats: Record<string, number> = { rounds: 0, cards: 0 };
  const rec = { ready: false, canvas: null as HTMLCanvasElement | null, scene, scenes: SCENES, seed, moments, stats };
  (window as unknown as { __record: typeof rec }).__record = rec;

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  document.body.style.cssText = "margin:0;overflow:hidden";

  const players = [4, 3, 4, 3, 6][sceneId];
  const core = new RoomCore(newRoom("DEMO", 0));
  const s = core.s;
  const me = "me";
  s.members.push({ pid: me, name: NAMES[0], bot: false, on: true, wins: 0 });
  const names = NAMES.slice(1).sort(() => rnd() - 0.5);
  for (let i = 1; i < players; i++) s.members.push({ pid: `bot:${i}`, name: names[i - 1], bot: true, on: true, wins: 0 });
  s.host = me;
  s.phase = "play";
  s.seats = s.members.map((m) => m.pid);

  /** Takes a card of this kind out of the deck or someone's hand and returns it. */
  function take(g: Game, pred: (c: Card) => boolean): Card | null {
    let i = g.deck.findIndex(pred);
    if (i >= 0) return g.deck.splice(i, 1)[0];
    for (const pl of g.players) {
      i = pl.hand.findIndex(pred);
      if (i >= 0) return pl.hand.splice(i, 1)[0];
    }
    return null;
  }
  function trim(g: Game, p: number, n: number) {
    const hand = g.players[p].hand;
    while (hand.length > n) g.deck.unshift(hand.pop()!);
  }
  function fill(g: Game, p: number, n: number) {
    const hand = g.players[p].hand;
    while (hand.length < n && g.deck.length) hand.push(g.deck.pop()!);
  }
  const kind = (k: Kind) => (c: Card) => c.k === k;

  function deal(round: number) {
    const g = newGame(players, Math.floor(rnd() * 2 ** 31));
    s.game = g; s.round++; s.result = null; s.phase = "play";
    stats.rounds = round + 1;
    switch (sceneId) {
      case 1: {
        // A heavy hand with a swap and a dice card against two nearly empty hands.
        g.turn = 0;
        fill(g, 0, 10);
        trim(g, 1, 4); trim(g, 2, 5);
        const sw = take(g, kind("swap")); if (sw) g.players[0].hand[0] = sw;
        const dc = take(g, kind("dice")); if (dc) g.players[0].hand[1] = dc;
        // Someone else holds a swap too: the hands keep moving.
        const sw2 = take(g, kind("swap")); if (sw2) g.players[1].hand[0] = sw2;
        g.players.forEach((pl, i) => { pl.energy = i === 0 ? 1 : 2; });
        break;
      }
      case 2: {
        // Full energy and short hands of matching cards: shields and turbo turns right away.
        g.turn = 0;
        const sp = take(g, (c) => c.k === "spike"); if (sp) { g.players[1].hand[0] = sp; }
        for (let p = 0; p < players; p++) {
          g.players[p].energy = p === 0 ? MAX_ENERGY : 3 + Math.floor(rnd() * 4);
          trim(g, p, 4); fill(g, p, 4);
        }
        // Make most of my cards fit the pile so the turbo turn can play two in a row.
        const suit = g.suit;
        for (let i = 0; i < 3; i++) {
          const c = take(g, (x) => x.k === "num" && x.s === suit && !g.players[0].hand.includes(x));
          if (c) g.deck.unshift(g.players[0].hand.splice(i, 1, c)[0]);
        }
        break;
      }
      case 3: {
        // A sprint: two or three cards each.
        for (let p = 0; p < players; p++) {
          trim(g, p, 3); if (p % 2 === 1) trim(g, p, 2);
          g.players[p].energy = 1 + Math.floor(rnd() * 4);
        }
        const cx = take(g, (c) => c.s === null && c.k !== "prism"); if (cx) g.players[0].hand[0] = cx;
        break;
      }
      case 4: {
        for (let p = 0; p < players; p++) g.players[p].energy = Math.floor(rnd() * 3);
        break;
      }
      default:
        for (let p = 0; p < players; p++) g.players[p].energy = Math.floor(rnd() * 2);
    }
    s.tkey = ""; s.deadline = Date.now() + 18000;
  }

  let startAt = -1;
  const now = () => performance.now() / 1000;
  const since = () => (startAt < 0 ? 0 : now() - startAt);
  let nextId = 0;
  let log: Line[] = [];
  let banner = "";
  let setView: ((v: View) => void) | null = null;
  let latest: View | null = null;
  let setBanner: ((b: string) => void) | null = null;

  function publish(ev: ReturnType<RoomCore["flush"]>) {
    const v = core.view(me, ev, Date.now());
    const g = v.game!;
    const lines: Line[] = [];
    for (const e of ev) {
      const text = describe(v, e);
      if (text) lines.push({ id: ++nextId, text });
      if (e.t === "play" && e.p !== undefined && g.players[e.p].count === 1 && g.winner < 0) {
        lines.push({ id: ++nextId, text: `${v.members[g.players[e.p].m]?.name ?? "?"}: last card!` });
      }
      const who = e.p !== undefined ? v.members[g.players[e.p].m]?.name ?? "?" : "";
      const t = since();
      if (e.t === "swap") moments.push({ t, kind: "swap", text: `${who} swaps hands (${e.n ?? 0} cards difference)` });
      else if (e.t === "dice") moments.push({ t, kind: "dice", text: `${who} rolls ${e.fx}` });
      else if (e.t === "block") moments.push({ t, kind: "shield", text: `${who} blocks with a shield` });
      else if (e.t === "again") moments.push({ t, kind: "turbo", text: `${who} goes again on a turbo turn` });
      else if (e.t === "hit" && (e.n ?? 0) >= 4) moments.push({ t, kind: "spike", text: `${who} draws ${e.n}` });
      else if (e.t === "win") moments.push({ t, kind: "win", text: `${who} wins the round` });
      if (e.t === "play") stats.cards++;
    }
    if (lines.length) log = [...log, ...lines].slice(-30);
    v.members.forEach((m) => { m.on = true; });
    latest = v;
    if (setView) setView(v);
  }

  function Rec() {
    const [view, sv] = useState<View | null>(latest);
    const [b, sb] = useState("");
    useEffect(() => { setView = sv; setBanner = sb; return () => { setView = null; setBanner = null; }; }, []);
    if (!view) return null;
    return (
      <div class="app">
        <Table view={view} send={() => {}} log={log} solo={true} clock={0} onLeave={() => {}} onHelp={() => {}} />
        {b && <div class="rec-win">{b}</div>}
      </div>
    );
  }
  deal(0);
  publish([]);
  render(<Rec />, root);

  function step() {
    const g = s.game!;
    if (g.winner >= 0) {
      const w = s.members[s.seats.indexOf(s.seats[g.winner])];
      banner = `${w.name} wins!`;
      if (setBanner) setBanner(banner);
      setTimeout(() => { banner = ""; if (setBanner) setBanner(""); log = []; deal(s.round); publish([]); setTimeout(step, 700 + rnd() * 300); }, 1700);
      return;
    }
    const seat = g.turn;
    const a = botMove(g, seat, true);
    const err = core.handle(s.seats[seat], { t: "act", a }, Date.now());
    if (err) { core.handle(s.seats[seat], { t: "act", a: g.drew ? { t: "pass" } : { t: "draw" } }, Date.now()); }
    const ev = core.flush();
    const win = g.winner >= 0;
    s.deadline = Date.now() + 18000;
    publish(ev);
    // Quick, but long enough to read: pauses a little longer after big plays.
    const big = ev.some((e) => ["swap", "dice", "hit", "block", "again", "power"].includes(e.t));
    const base = [0.95, 0.85, 0.85, 0.9, 0.8][sceneId];
    setTimeout(step, (base + (big ? 0.35 : 0) + rnd() * 0.25) * 1000);
    void win; void COST;
  }

  // Two frames so the first picture is really there.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    startAt = now();
    rec.ready = true;
    setTimeout(step, 600);
  }));
}
