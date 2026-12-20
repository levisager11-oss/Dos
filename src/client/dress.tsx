// How looks are shown: avatars with their frames, and the looks screen where players pick what
// they wear.
import { useEffect, useState } from "preact/hooks";
import { View } from "../shared/room";
import { CardView, Face, Icon } from "./cards";
import { t } from "./i18n";
import { DEFAULT, KINDS, LOOKS, LookDef, LookKind, botLook, isOpen, key, ownLook, readLook, stat } from "./looks";
import type { Look } from "./store";
import { save, saved } from "./store";
import { sound } from "./sound";
import { toki } from "./toki";

/** What member `i` of a room wears. */
export function lookOf(v: View, i: number): Look {
  const m = v.members[i];
  if (!m) return DEFAULT;
  if (m.bot) return botLook(m.name);
  if (i === v.you) return ownLook(saved);
  return readLook(m.look);
}

const COLORS = ["#ff6a3d", "#19b5e6", "#86d43a", "#a877ff", "#ffd23f", "#ff5fa2"];

export function Avatar({ name, i, bot, look = DEFAULT }: { name: string; i: number; bot?: boolean; look?: Look }) {
  const face = bot ? <Icon name="bot" size={18} /> : look.a === "letter" ? (name[0] || "?").toUpperCase() : <Face id={look.a} size={18} />;
  return <span class={`avatar fr-${look.f}`} style={{ background: COLORS[((i % 6) + 6) % 6] }}>{face}</span>;
}

/** Text for what a look asks for. */
export function needText(d: LookDef): string {
  if (d.n === 1 && ["wins", "online", "daily"].includes(d.need)) return t(`need_${d.need}1`);
  return t(`need_${d.need}`, { n: d.n });
}

function Tile({ d }: { d: LookDef }) {
  switch (d.kind) {
    case "b": return <CardView back look={d.id} />;
    case "t": return <span class={`swatch tbl-${d.id}`} />;
    case "a": return <Avatar name={saved.name || "P"} i={0} look={{ ...ownLook(saved), a: d.id }} />;
    default: return <Avatar name={saved.name || "P"} i={2} look={{ ...ownLook(saved), f: d.id }} />;
  }
}

/** The looks screen: four tabs, everything there is, what it takes to unlock the rest. */
export function Locker({ onClose }: { onClose(): void }) {
  const fresh = new Set(saved.fresh);
  const firstNew = KINDS.find((k) => LOOKS.some((d) => d.kind === k && fresh.has(key(d))));
  const [tab, setTab] = useState<LookKind>(firstNew ?? "b");
  const [, redraw] = useState(0);
  const wearing = ownLook(saved);
  // What the player has seen is no longer new.
  useEffect(() => {
    const seen = new Set(LOOKS.filter((d) => d.kind === tab).map(key));
    if (saved.fresh.some((k) => seen.has(k))) save({ fresh: saved.fresh.filter((k) => !seen.has(k)) });
  }, [tab]);

  const wear = (d: LookDef) => {
    if (!isOpen(saved, d)) return;
    save({ look: { ...saved.look, [d.kind]: d.id } });
    sound("power");
    toki.event("look-on");
    if (d.need !== "start") toki.achievement("first-look");
    redraw((n) => n + 1);
  };

  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class={`modal looks tbl-${wearing.t}`}>
        <div class="look-head">
          <Avatar name={saved.name || "P"} i={0} look={wearing} />
          <h3 class="grow">{t("looks")}</h3>
          <CardView back look={wearing.b} />
        </div>
        <div class="tabs" role="tablist">
          {KINDS.map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} class={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
              {t(`kind_${k}`)}
              {LOOKS.some((d) => d.kind === k && fresh.has(key(d))) && <i class="dot" />}
            </button>
          ))}
        </div>
        <div class="look-grid">
          {LOOKS.filter((d) => d.kind === tab).map((d) => {
            const open = isOpen(saved, d), on = wearing[d.kind] === d.id;
            return (
              <button key={d.id} class={`look-item ${open ? "" : "locked"} ${on ? "on" : ""}`} onClick={() => wear(d)} disabled={!open}>
                <span class="look-tile"><Tile d={d} /></span>
                <b>{t(`look_${d.kind}_${d.id}`)}</b>
                {on ? <small class="gold"><Icon name="check" size={11} /> {t("inUse")}</small>
                  : open ? (fresh.has(key(d)) ? <small class="gold">{t("newTag")}</small> : <small>&nbsp;</small>)
                  : <small><Icon name="lock" size={10} /> {needText(d)} {d.n > 1 && `(${Math.min(stat(saved, d.need), d.n)}/${d.n})`}</small>}
              </button>
            );
          })}
        </div>
        <button class="btn primary" onClick={onClose}>{t("done")}</button>
      </div>
    </div>
  );
}

/** The looks a round unlocked, on the end screen. */
export function Unlocks({ list, onSee }: { list: LookDef[]; onSee?(): void }) {
  if (!list.length) return null;
  return (
    <div class="unlocks">
      <b>{t("newLooks")}</b>
      <div class="unlock-row">
        {list.slice(0, 4).map((d) => (
          <span key={key(d)} class="unlock">
            <span class="look-tile"><Tile d={d} /></span>
            <small>{t(`look_${d.kind}_${d.id}`)}</small>
          </span>
        ))}
      </div>
      {onSee && <button class="btn small" onClick={onSee}>{t("seeLooks")}</button>}
    </div>
  );
}
