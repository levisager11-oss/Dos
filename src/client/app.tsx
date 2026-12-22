import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { Action, Card, COST, Ev, MAX_ENERGY, Power, SUITS, Suit } from "../shared/game";
import { ClientMsg, GameView, MAX_PLAYERS, TURN_MS, View } from "../shared/room";
import { daily } from "../shared/daily";
import { Allowed, Step, TUT_BOTS, tutorialAllowed, tutorialGame, tutorialPlan, tutorialStep } from "../shared/tutorial";
import { CardView, Icon, IconName, SuitIcon, sortHand } from "./cards";
import { Avatar, Locker, Unlocks, lookOf } from "./dress";
import { LOOKS, unlocked } from "./looks";
import { lang, t } from "./i18n";
import { Conn, online, randomCode, solo } from "./net";
import { RoundEnd, RoundKind, checkUnlocks, end, roundStart, seeEvents, setDailyDay } from "./progress";
import { sound } from "./sound";
import { save, saved } from "./store";
import { inToki, inviteCode, toki } from "./toki";

type Mode = RoundKind;
interface Line { id: number; text: string }
let lineId = 0;

export function seatName(v: View, seat: number): string {
  const g = v.game;
  return (g && v.members[g.players[seat]?.m]?.name) || "?";
}

/** One line for the log, or "" when the event needs no words. */
export function describe(v: View, e: Ev): string {
  const p = e.p !== undefined ? seatName(v, e.p) : "";
  const q = e.q !== undefined ? seatName(v, e.q) : "";
  switch (e.t) {
    case "draw": return (e.n ?? 0) > 1 ? t("e_draw", { p, n: e.n! }) : "";
    case "hit": return t("e_hit", { p, n: e.n ?? 0 });
    case "suit": case "lock": return t(`e_${e.t}`, { p, suit: t(`suit_${e.suit}`) });
    case "dice": return t(`e_dice_${e.fx}`, { p });
    case "power": return t(`e_power_${e.power}`, { p });
    case "stunned": case "block": case "flip": case "unlock": case "swap": case "gift": case "spark": case "again":
      return t(`e_${e.t}`, { p, q });
    default: return "";
  }
}

const EV_SOUND: Partial<Record<Ev["t"], string>> = {
  play: "play", draw: "draw", hit: "hit", block: "block", power: "power", dice: "chaos", swap: "chaos", gift: "chaos",
  stunned: "hit", lock: "chaos",
};

/** The stats moment for each step of the guided game, sent when it is done. */
const STEP_EVENT: Partial<Record<Step, string>> = {
  suit: "tut-suit", number: "tut-number", draw: "tut-draw", chaos: "tut-chaos", action: "tut-action", turbo: "tut-turbo",
};

/** What the guided game shows and allows right now. */
export interface Coach { step: Step; done: Step | null; allowed: Allowed; myTurn: boolean }

export function App() {
  const [view, setView] = useState<View | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [linked, setLinked] = useState(true);
  const [error, setError] = useState("");
  const [log, setLog] = useState<Line[]>([]);
  const [help, setHelp] = useState(false);
  const [locker, setLocker] = useState(false);
  const [, redraw] = useState(0);
  const conn = useRef<Conn | null>(null);
  const modeRef = useRef<Mode | null>(null);
  const round = useRef({ no: -1, wasTurn: false });
  const tut = useRef<{ step: Step; done: Step | null }>({ step: "suit", done: null });
  const clock = useRef(0);

  const leave = useCallback((msg = "") => {
    conn.current?.close();
    conn.current = null;
    modeRef.current = null;
    toki.room(null);
    setView(null); setMode(null); setLog([]); setLinked(true);
    setError(msg);
  }, []);

  const onView = useCallback((v: View) => {
    clock.current = v.now - Date.now();
    const g = v.game;
    const kind = modeRef.current;
    if (g && kind) {
      const r = round.current;
      if (r.no !== v.round) { r.no = v.round; r.wasTurn = false; setLog([]); end.last = null; }
      const lines: Line[] = [];
      for (const e of v.ev) {
        if (EV_SOUND[e.t]) sound(EV_SOUND[e.t]!);
        const text = describe(v, e);
        if (text) lines.push({ id: ++lineId, text });
        if (e.t === "play" && e.p !== undefined && g.players[e.p].count === 1 && g.winner < 0) {
          lines.push({ id: ++lineId, text: t("e_last", { p: seatName(v, e.p) }) });
        }
        if (e.t === "win" && g.me >= 0) sound(e.p === g.me ? "win" : "lose");
      }
      seeEvents(v, kind);
      if (end.last?.unlocks.length) setTimeout(() => sound("unlock"), 700);
      if (lines.length) setLog((old) => [...old, ...lines].slice(-30));
      const myTurn = g.turn === g.me && g.winner < 0;
      if (myTurn && !r.wasTurn) sound("turn");
      r.wasTurn = myTurn;
      // The guided game: count each step the player gets through.
      const tg = kind === "tut" ? conn.current?.core?.s.game : null;
      if (tg) {
        const step = tutorialStep(tg);
        const c = tut.current;
        if (step !== c.step) {
          if (STEP_EVENT[c.step]) toki.event(STEP_EVENT[c.step]!);
          if (["suit", "number", "chaos", "action"].includes(c.step)) c.done = c.step;
          c.step = step;
        }
      }
    }
    setView(v);
  }, []);

  const handlers = {
    view: onView,
    status: setLinked,
    error: (code: string, fatal: boolean) => {
      if (fatal) leave(t(`err_${["no_room", "full", "offline", "lost", "replaced", "closed"].includes(code) ? code : "generic"}`));
    },
  };

  const startSolo = (kind: "solo" | "tut" | "daily") => {
    leave();
    modeRef.current = kind; setMode(kind);
    roundStart(kind);
    if (kind === "tut") {
      tut.current = { step: "suit", done: null };
      conn.current = solo(2, handlers, { deal: () => tutorialGame(), plan: tutorialPlan, think: [1100, 500] }, TUT_BOTS);
    } else if (kind === "daily") {
      const d = daily(Date.now());
      setDailyDay(d.day);
      // Each try deals the same cards and gives the bots the same dice again.
      let dice = d.rnd();
      conn.current = solo(d.twist.bots, handlers, { deal: (n) => { dice = d.rnd(); return d.deal(n); }, rnd: () => dice() });
    } else conn.current = solo(saved.bots, handlers);
  };
  const startOnline = (code: string, create: boolean) => {
    leave();
    modeRef.current = "online"; setMode("online");
    setLinked(false);
    toki.event(create ? "room-open" : "room-join");
    conn.current = online(code, create, handlers);
  };
  const skipTut = () => {
    save({ tut: true });
    toki.event("tut-skip");
    checkUnlocks();
    leave();
  };

  useEffect(() => {
    toki.event("title");
    checkUnlocks();
    // Use the name the player goes by on Toki, unless they typed one here.
    toki.onName((name) => { if (!saved.nameSet && name) { save({ name: name.slice(0, 16) }); redraw((n) => n + 1); } });
    // "Invite friends" on Toki before a room is open: open one.
    toki.onHost(() => { if (modeRef.current !== "online") startOnline(randomCode(), true); });
    const code = inviteCode();
    if (code) startOnline(code, false);
  }, []);

  // Tell Toki which room the player is in, so they can invite friends.
  const code = mode === "online" && view ? view.code : null;
  useEffect(() => { toki.room(code); }, [code]);

  const send = (msg: ClientMsg) => {
    // "Play again" on the daily table deals the same cards again: a new try counts as a new start.
    if (msg.t === "start" && modeRef.current && modeRef.current !== "online") roundStart(modeRef.current);
    conn.current?.send(msg);
  };

  let coach: Coach | undefined;
  const tg = mode === "tut" ? conn.current?.core?.s.game : null;
  if (tg && view?.game) {
    const myTurn = tg.turn === 0 && tg.winner < 0;
    coach = { step: tutorialStep(tg), done: tut.current.done, allowed: myTurn ? tutorialAllowed(tg) : {}, myTurn };
  }

  let screen;
  if (!mode) {
    screen = <Home error={error} onPlay={() => startSolo(saved.tut ? "solo" : "tut")} onDaily={() => startSolo("daily")}
      onCreate={() => startOnline(randomCode(), true)} onJoin={(c) => startOnline(c, false)} onHelp={() => setHelp(true)}
      onLooks={() => setLocker(true)} redraw={() => redraw((n) => n + 1)} />;
  } else if (!view) {
    screen = <div class="center-msg"><div class="spinner" />{t("connecting")}<button class="btn ghost" onClick={() => leave()}>{t("cancel")}</button></div>;
  } else if (view.phase === "lobby" || !view.game) {
    screen = <Lobby view={view} send={send} onLeave={() => leave()} />;
  } else {
    screen = <Table view={view} send={send} log={log} solo={mode !== "online"} clock={clock.current} kind={mode}
      coach={coach} result={end.last} onLeave={mode === "tut" && view.game.winner < 0 ? skipTut : () => leave()} onHelp={() => setHelp(true)}
      onReal={() => startSolo("solo")} onLooks={() => setLocker(true)} />;
  }
  return (
    <div class="app">
      {screen}
      {mode === "online" && view && !linked && <div class="offline-bar">{t("reconnecting")}</div>}
      {help && <Help onClose={() => setHelp(false)} onGuided={() => { setHelp(false); startSolo("tut"); }} />}
      {locker && <Locker onClose={() => { setLocker(false); redraw((n) => n + 1); }} />}
    </div>
  );
}

function Logo() {
  return <div class="logo"><Icon name="bolt" size={40} /><span>DOS</span></div>;
}

function Home(p: {
  error: string; onPlay(): void; onDaily(): void; onCreate(): void; onJoin(code: string): void; onHelp(): void; onLooks(): void; redraw(): void;
}) {
  const [code, setCode] = useState("");
  const [friends, setFriends] = useState(false);
  const ok = /^[A-Z0-9]{4,8}$/.test(code);
  const d = daily(Date.now());
  const best = saved.dailyDay === d.day && saved.dailyBest > 0 ? saved.dailyBest : 0;
  const fresh = saved.fresh.length;
  return (
    <div class="home">
      <div class="home-top">
        <button class="chip" onClick={() => { save({ lang: lang() === "de" ? "en" : "de" }); p.redraw(); }}>{lang() === "de" ? "DE" : "EN"}</button>
        <button class="chip" onClick={() => { save({ mute: !saved.mute }); p.redraw(); }}><Icon name={saved.mute ? "mute" : "sound"} size={16} /></button>
        <button class="chip help-chip" onClick={p.onHelp} aria-label={t("howTo")}>?</button>
      </div>
      <div class="home-body">
        <div class="hero">
          <Logo />
          <p class="tagline">{t("tagline")}</p>
          <div class="fan" aria-hidden="true">
            <CardView card={{ id: -1, k: "num", s: "tide", n: 7 }} />
            <CardView card={{ id: -2, k: "spike", s: "ember", n: 0 }} />
            <CardView card={{ id: -3, k: "dice", s: null, n: 0 }} />
            <CardView card={{ id: -4, k: "num", s: "moss", n: 3 }} />
            <CardView card={{ id: -5, k: "flip", s: "dusk", n: 0 }} />
          </div>
        </div>
        <div class="home-side">
          {p.error && <div class="error">{p.error}</div>}
          {!friends ? (
            <div class="panel">
              <div class="row">
                <button class="btn primary big grow" onClick={p.onPlay}>
                  <span><Icon name="play" size={16} /> {t("play")}</span>
                  {!saved.tut && <small>{t("playSub")}</small>}
                </button>
                {saved.tut && (
                  <label class="stepper" title={t("bots")}>
                    <button onClick={() => { save({ bots: Math.max(1, saved.bots - 1) }); p.redraw(); }} aria-label="−">−</button>
                    <span>{saved.bots} {t("bots")}</span>
                    <button onClick={() => { save({ bots: Math.min(MAX_PLAYERS - 1, saved.bots + 1) }); p.redraw(); }} aria-label="+">+</button>
                  </label>
                )}
              </div>
              <div class="row">
                <button class="btn grow two" onClick={p.onDaily} title={t("dailyAbout")}>
                  <span><Icon name="calendar" size={15} /> {t("daily")}</span>
                  <small>{best ? t("dailyBestShort", { n: best }) : t(`twist_${d.twist.id}`)}</small>
                </button>
                <button class="btn grow two" onClick={p.onLooks}>
                  <span><Icon name="shirt" size={15} /> {t("looks")}</span>
                  <small>{fresh ? <b class="new">{t("newTag")} {fresh}</b> : t("looksCount", { n: unlocked(saved).length, all: LOOKS.length })}</small>
                </button>
              </div>
              <button class="btn" onClick={() => setFriends(true)}><Icon name="friends" size={16} /> {t("friends")}</button>
              <button class="btn ghost how" onClick={p.onHelp}>{t("howTo")}</button>
            </div>
          ) : (
            <div class="panel">
              <label class="field">
                <span>{t("yourName")}</span>
                <input value={saved.name} maxLength={16} placeholder="Player" autocomplete="off"
                  onInput={(e) => { save({ name: (e.target as HTMLInputElement).value, nameSet: true }); p.redraw(); }} />
              </label>
              <button class="btn primary" onClick={p.onCreate}>{t("createRoom")}</button>
              <form class="row" onSubmit={(e) => { e.preventDefault(); if (ok) p.onJoin(code); }}>
                <input class="grow code-input" value={code} maxLength={8} placeholder={t("roomCode")} autocomplete="off" autocapitalize="characters"
                  onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
                <button class="btn" disabled={!ok}>{t("joinRoom")}</button>
              </form>
              <button class="btn ghost" onClick={() => setFriends(false)}><Icon name="back" size={14} /> {t("back")}</button>
            </div>
          )}
          {saved.wins > 0 && <p class="stats">{t("stats", { wins: saved.wins, best: saved.best })}</p>}
        </div>
      </div>
    </div>
  );
}

function Lobby({ view, send, onLeave }: { view: View; send(m: ClientMsg): void; onLeave(): void }) {
  const [copied, setCopied] = useState(false);
  const host = view.you === view.host;
  const link = `${location.origin}${location.pathname}?room=${view.code}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* not allowed here */ }
  };
  return (
    <div class="lobby">
      <Logo />
      <div class="panel">
        <div class="room-code">
          <span>{t("room")}</span>
          <strong>{view.code}</strong>
        </div>
        {!inToki && <button class="btn ghost" onClick={copy}>{copied ? t("copied") : t("copyLink")}</button>}
        <ul class="members">
          {view.members.map((m, i) => (
            <li key={i} class={m.on ? "" : "off"}>
              <Avatar name={m.name} i={i} bot={m.bot} look={lookOf(view, i)} />
              <span class="grow">{m.name}{i === view.you && <em> ({t("you")})</em>}</span>
              {m.wins > 0 && <span class="tag gold"><Icon name="trophy" size={12} /> {m.wins}</span>}
              {i === view.host && <span class="tag">{t("host")}</span>}
              {m.bot && <span class="tag">{t("bot")}</span>}
              {!m.on && <span class="tag">{t("away")}</span>}
              {host && i !== view.you && <button class="x" onClick={() => send({ t: "kick", i })} aria-label="remove"><Icon name="x" size={14} /></button>}
            </li>
          ))}
        </ul>
        {host ? (
          <>
            {view.members.length < MAX_PLAYERS && <button class="btn" onClick={() => send({ t: "bot" })}>+ {t("addBot")}</button>}
            <button class="btn primary" disabled={view.members.length < 2} onClick={() => send({ t: "start" })}>{t("start")}</button>
            {view.members.length < 2 && <p class="hint">{t("needPlayers")}</p>}
          </>
        ) : <p class="hint">{t("waitHost", { name: view.members[view.host]?.name ?? "?" })}</p>}
        <button class="btn ghost" onClick={onLeave}>{t("leave")}</button>
      </div>
    </div>
  );
}

function Timer({ deadline, clock }: { deadline: number; clock: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(id); }, []);
  if (!deadline) return null;
  const left = Math.max(0, Math.min(1, (deadline - (Date.now() + clock)) / TURN_MS));
  return <div class={`timer ${left < 0.25 ? "low" : ""}`}><i style={{ width: `${left * 100}%` }} /></div>;
}

/** A short line on what fits on the pile right now. */
function turnHint(g: GameView): string {
  if (g.pending > 0 && !g.bonus) return "";
  if (g.lock) return t("hint_lock", { suit: t(`suit_${g.lock}`) });
  if (!g.playable.length) return g.drew ? "" : t("hint_draw");
  if (g.drew) return t("hint_drew");
  const top = g.top;
  const what = top.s === null ? "" : top.k === "num" ? String(top.n) : t(`k_${top.k}`);
  const suit = t(`suit_${g.suit}`);
  return what ? t("hint_fits2", { suit, what }) : t("hint_fits1", { suit });
}

/** Bits of paper in the four suit colours when you win. */
function Confetti() {
  return (
    <div class="confetti" aria-hidden="true">
      {Array.from({ length: 28 }, (_, i) => (
        <i key={i} class={`s-${SUITS[i % 4]}`} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * 0.09}s`, animationDuration: `${1.3 + (i % 5) * 0.18}s` }} />
      ))}
    </div>
  );
}

type Ask =
  | { k: "suit"; card: Card }
  | { k: "target"; card: Card }
  | { k: "give"; card: Card; target: number }
  | { k: "recycle" };

export function Table(p: {
  view: View; send(m: ClientMsg): void; log: Line[]; solo: boolean; clock: number; onLeave(): void; onHelp(): void;
  kind?: Mode; coach?: Coach; result?: RoundEnd | null; onReal?(): void; onLooks?(): void;
}) {
  const { view, send, coach } = p;
  const g = view.game!;
  const [ask, setAsk] = useState<Ask | null>(null);
  const [shake, setShake] = useState(0);
  const [, redraw] = useState(0);
  const me = g.me;
  const myTurn = me >= 0 && g.turn === me && g.winner < 0;
  const mine = me >= 0 ? g.players[me] : null;
  const spiked = g.pending > 0 && !g.bonus;
  useEffect(() => { if (!myTurn) setAsk(null); }, [myTurn, g.turn]);
  const allowed = coach?.allowed;

  const n = g.players.length;
  const others: number[] = [];
  for (let i = me >= 0 ? 1 : 0; i < n; i++) others.push(((me >= 0 ? me : 0) + i) % n);

  const act = (a: Action) => {
    send({ t: "act", a });
    setAsk(null);
  };
  const nope = (c: Card) => { setShake(c.id); setTimeout(() => setShake(0), 350); };
  const canTap = (c: Card) => (allowed ? allowed.card === c.id : g.playable.includes(c.id));
  const tap = (c: Card) => {
    if (!myTurn) return;
    if (ask?.k === "recycle") return act({ t: "power", p: "recycle", id: c.id });
    if (!canTap(c)) return nope(c);
    if (g.hand.length > 1) {
      if (c.k === "prism" || c.k === "lock") return setAsk({ k: "suit", card: c });
      if (c.k === "swap" || c.k === "gift") {
        if (others.length === 1 && c.k === "swap") return act({ t: "play", id: c.id, target: others[0] });
        return setAsk({ k: "target", card: c });
      }
    }
    act({ t: "play", id: c.id });
  };
  const canDraw = myTurn && !g.drew && (!allowed || !!allowed.draw);
  const power = (pw: Power) => {
    if (pw === "recycle") return setAsk(ask?.k === "recycle" ? null : { k: "recycle" });
    act({ t: "power", p: pw });
  };

  const hand = sortHand(g.hand);
  // On a tall phone, a big hand goes on two rows so every card stays readable.
  const half = Math.ceil(hand.length / 2);
  const rows = window.innerWidth < 560 && window.innerHeight > 720 && hand.length > 7 ? [hand.slice(0, half), hand.slice(half)] : [hand];
  const host = view.you === view.host;
  const table = lookOf(view, view.host);
  const turnName = seatName(view, g.turn);
  const status = g.winner >= 0 ? "" : myTurn
    ? (spiked ? t("mustAnswer", { n: g.pending }) : g.bonus ? t("bonusTurn") : t("yourTurn"))
    : t("turnOf", { name: turnName });
  const hint = myTurn && !coach ? turnHint(g) : "";
  const res = p.result;
  const won = g.winner >= 0 && g.winner === me;
  const tutDone = coach && g.winner >= 0;

  let coachBox = null;
  if (coach && g.winner < 0) {
    const s = coach.myTurn ? coach.step : null;
    coachBox = s
      ? <div class="coach" key={s}><b>{t(`tut_${s}_t`)}</b><span>{t(`tut_${s}`)}</span></div>
      : <div class="coach wait" key={`w-${coach.done}`}><span>{coach.done ? t(`tut_after_${coach.done}`) : t("tut_wait")}</span></div>;
  }

  return (
    <div class={`table suit-${g.suit} tbl-${table.t} ${myTurn ? "my-turn" : ""} ${coach ? "tut" : ""}`}>
      <header class="bar">
        <button class="chip" onClick={p.onLeave}><Icon name="back" size={14} /> <span class="lbl">{coach ? t("skip") : t("leave")}</span></button>
        {!p.solo && <span class="chip static code">{view.code}</span>}
        <div class={`opponents n${others.length}`}>
          {others.map((seat) => {
            const pl = g.players[seat], m = view.members[pl.m];
            const on = g.turn === seat && g.winner < 0;
            const lk = lookOf(view, pl.m);
            return (
              <div key={seat} class={`opp ${on ? "on" : ""} ${m && !m.on ? "off" : ""}`}>
                <Avatar name={m?.name ?? "?"} i={pl.m} bot={m?.bot} look={lk} />
                <div class="opp-info">
                  <span class="opp-name"><span class="nm">{m?.name ?? "?"}</span>{pl.shield && <b class="state" title={t("p_shield")}><Icon name="shield" size={13} /></b>}</span>
                  <span class="opp-cards"><span class="mini"><CardView back look={lk.b} /></span><b>{pl.count}</b><span class="pips">{Array.from({ length: pl.energy }, (_, k) => <i key={k} />)}</span></span>
                </div>
                {on && <Timer deadline={g.deadline} clock={p.clock} />}
              </div>
            );
          })}
        </div>
        <span class="bar-end">
          <button class="chip" onClick={() => { save({ mute: !saved.mute }); redraw((x) => x + 1); }} aria-label="sound"><Icon name={saved.mute ? "mute" : "sound"} size={16} /></button>
          <button class="chip" onClick={p.onHelp} aria-label={t("howTo")}>?</button>
        </span>
      </header>

      <div class="center">
        <div class="middle">
          <div class="mat">
            <div class="now">
              <SuitIcon suit={g.suit} size={13} />
              <span>{t(`suit_${g.suit}`)}</span>
              {g.lock && <span class="lock"><Icon name="lock" size={12} /> {t("locked")}</span>}
            </div>
            <div class="deck" onClick={() => canDraw && act({ t: "draw" })}>
              <CardView back look={table.b} class={`${canDraw ? "ready" : ""} ${allowed?.draw ? "coach-on" : ""}`} />
              <span class="count">{g.deck}</span>
            </div>
            <div class="pile">
              <CardView key={g.top.id} card={g.top} class="drop" />
              {g.pending > 0 && <span class="badge spike">+{g.pending}</span>}
            </div>
            <div class={`dir ${g.dir === 1 ? "" : "rev"}`} aria-hidden="true"><Icon name="flip" /></div>
          </div>
        </div>

        <div class="status">
          {coachBox ?? (
            <>
              <strong>{status}</strong>
              {hint && <span class="turn-hint">{hint}</span>}
              {p.log.slice(-3).map((l, k, a) => <span key={l.id} class={`event ${k === a.length - 1 ? "new" : ""}`}>{l.text}</span>)}
            </>
          )}
        </div>
      </div>

      {mine && (
        <div class="me">
          <div class="me-bar">
            <div class="energy" title={t("energy")}>
              <span class="bolt"><Icon name="bolt" size={18} /></span>
              {Array.from({ length: MAX_ENERGY }, (_, i) => <i key={i} class={i < mine.energy ? "full" : ""} />)}
              {mine.shield && <b class="state" title={t("p_shield")}><Icon name="shield" size={16} /></b>}
              {g.overdrive && <b class="state" title={t("p_overdrive")}><Icon name="overdrive" size={16} /></b>}
            </div>
            <div class="powers">
              {(["recycle", "shield", "overdrive"] as Power[]).map((pw) => {
                const off = !myTurn || mine.energy < COST[pw] || (pw === "shield" && mine.shield) || (pw === "overdrive" && g.overdrive)
                  || (!!allowed && allowed.power !== pw);
                return (
                  <button key={pw} class={`power ${ask?.k === "recycle" && pw === "recycle" ? "active" : ""} ${allowed?.power === pw ? "coach-on" : ""}`} disabled={off}
                    title={t(`pd_${pw}`)} onClick={() => power(pw)}>
                    <Icon name={pw} size={16} /><span>{t(`p_${pw}`)}</span>
                    <small><Icon name="bolt" size={11} />{COST[pw]}</small>
                  </button>
                );
              })}
            </div>
            <div class="turn-actions">
              {myTurn && !g.drew && (!allowed || allowed.draw) && <button class={`btn small ${allowed?.draw ? "coach-on" : ""}`} disabled={!canDraw} onClick={() => act({ t: "draw" })}>{spiked ? t("drawN", { n: g.pending }) : t("draw")}</button>}
              {myTurn && g.drew && !coach && <button class="btn small" onClick={() => act({ t: "pass" })}>{t("pass")}</button>}
            </div>
          </div>
          {myTurn && <Timer deadline={g.deadline} clock={p.clock} />}
          {ask?.k === "recycle" && <div class="hint strong">{t("pickRecycle")}</div>}
          {rows.map((row, r) => (
            <div key={r} class="hand" style={{ "--n": Math.max(2, row.length) }}>
              {row.map((c) => (
                <CardView key={c.id} card={c} onClick={() => tap(c)}
                  dim={myTurn && ask?.k !== "recycle" && !canTap(c)}
                  lift={myTurn && (ask?.k === "recycle" || canTap(c))}
                  class={`${shake === c.id ? "shake" : ""} ${allowed?.card === c.id ? "coach-on" : ""}`} />
              ))}
            </div>
          ))}
        </div>
      )}
      {!mine && g.winner < 0 && <div class="hint spectate">{t("waitRound")}</div>}

      {ask?.k === "suit" && (
        <Modal title={t(ask.card.k === "lock" ? "pickSuitLock" : "pickSuit")} onClose={() => setAsk(null)}>
          <div class="suit-grid">
            {SUITS.map((s: Suit) => (
              <button key={s} class={`suit-btn s-${s} ${allowed?.suit === s ? "coach-on" : ""}`} disabled={!!allowed?.suit && allowed.suit !== s}
                onClick={() => act({ t: "play", id: ask.card.id, suit: s })}>
                <SuitIcon suit={s} size={36} /><span>{t(`suit_${s}`)}</span>
                <small>{g.hand.filter((c) => c.s === s).length}</small>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {ask?.k === "target" && (
        <Modal title={t(ask.card.k === "gift" ? "pickTargetGift" : "pickTarget")} onClose={() => setAsk(null)}>
          <div class={`target-list n${others.length}`}>
            {others.map((seat) => {
              const pl = g.players[seat], m = view.members[pl.m];
              return (
                <button key={seat} class="btn target" onClick={() =>
                  ask.card.k === "gift" ? setAsk({ k: "give", card: ask.card, target: seat }) : act({ t: "play", id: ask.card.id, target: seat })}>
                  <Avatar name={m?.name ?? "?"} i={pl.m} bot={m?.bot} look={lookOf(view, pl.m)} />
                  <span class="grow"><span class="nm">{m?.name ?? "?"}</span> {pl.shield && <Icon name="shield" size={14} />}</span>
                  <span>{t("cards", { n: pl.count })}</span>
                </button>
              );
            })}
          </div>
        </Modal>
      )}
      {ask?.k === "give" && (
        <Modal title={t("pickGift")} onClose={() => setAsk(null)}>
          <div class="give-grid">
            {hand.filter((c) => c.id !== ask.card.id).map((c) => (
              <CardView key={c.id} card={c} onClick={() => act({ t: "play", id: ask.card.id, target: ask.target, give: c.id })} />
            ))}
          </div>
        </Modal>
      )}

      {g.winner >= 0 && (
        <div class="overlay">
          {won && <Confetti />}
          <div class="modal end">
            <div class="trophy"><Icon name="trophy" size={56} /></div>
            <h2>{tutDone ? t("tutWin") : won ? t("winnerYou") : t("winner", { name: seatName(view, g.winner) })}</h2>
            <p class="points">{t("points", { n: view.result?.points ?? 0 })}</p>
            {tutDone && <p class="end-text">{t("tutWinText")}</p>}
            {res && !tutDone && won && res.streak >= 2 && <p class="end-line gold">{t("streak", { n: res.streak })}</p>}
            {res && p.kind === "daily" && (
              <p class="end-line">{res.record ? <b class="gold">{t("dailyRecord")} </b> : null}{res.dailyBest ? t("dailyBest", { n: res.dailyBest }) : t("dailyAgain")}</p>
            )}
            {res && <Unlocks list={res.unlocks} onSee={tutDone ? undefined : p.onLooks} />}
            {!tutDone && (
              <ul class="members">
                {g.players.map((pl, seat) => (
                  <li key={seat} class={seat === g.winner ? "won" : ""}>
                    <Avatar name={seatName(view, seat)} i={pl.m} bot={view.members[pl.m]?.bot} look={lookOf(view, pl.m)} />
                    <span class="grow">{seatName(view, seat)}</span>
                    <span class={`tag ${seat === g.winner ? "gold" : ""}`}>{seat === g.winner ? <Icon name="trophy" size={12} /> : t("left", { n: pl.count })}</span>
                  </li>
                ))}
              </ul>
            )}
            {tutDone ? (
              <>
                <button class="btn primary" onClick={p.onReal}>{t("playReal")}</button>
                <button class="btn ghost" onClick={p.onLeave}>{t("menu")}</button>
              </>
            ) : (
              <>
                {host ? (
                  <>
                    <button class="btn primary" onClick={() => send({ t: "start" })}>{t("again")}</button>
                    {!p.solo && <button class="btn" onClick={() => send({ t: "lobby" })}>{t("toLobby")}</button>}
                  </>
                ) : <p class="hint">{t("waitHost", { name: view.members[view.host]?.name ?? "?" })}</p>}
                <button class="btn ghost" onClick={p.onLeave}>{t("leave")}</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Modal(p: { title: string; onClose(): void; children: preact.ComponentChildren }) {
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div class="modal">
        <h3>{p.title}</h3>
        {p.children}
        <button class="btn ghost" onClick={p.onClose}>{t("cancel")}</button>
      </div>
    </div>
  );
}

function Help({ onClose, onGuided }: { onClose(): void; onGuided(): void }) {
  const row = (k: string, wild = false) => (
    <li><span class={`sym ${wild ? "wild" : ""}`}>{k === "spike" ? "+2" : <Icon name={k as IconName} size={18} />}</span><span><b>{t(`k_${k}`)}</b> {t(`h_${k}`)}</span></li>
  );
  const pow = (k: "recycle" | "shield" | "overdrive") => (
    <li><span class="sym gold"><Icon name={k} size={18} /></span><span><b>{t(`p_${k}`)}</b> ({COST[k]}) {t(`pd_${k}`)}</span></li>
  );
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="modal help">
        <h3>{t("howTo")}</h3>
        <p><b>{t("h_goal")}</b> {t("h_match")}</p>
        <h4>{t("h_actions")}</h4>
        <ul>{row("stun")}{row("flip")}{row("spike")}</ul>
        <h4>{t("h_chaos")}</h4>
        <ul>{row("prism", true)}{row("lock", true)}{row("swap", true)}{row("gift", true)}{row("dice", true)}</ul>
        <h4>{t("h_energy")}</h4>
        <p>{t("h_energyText")}</p>
        <ul>{pow("recycle")}{pow("shield")}{pow("overdrive")}</ul>
        <p>{t("h_score")}</p>
        <button class="btn primary" onClick={onClose}>{t("close")}</button>
        <button class="btn" onClick={onGuided}><Icon name="play" size={14} /> {t("guided")}</button>
      </div>
    </div>
  );
}
