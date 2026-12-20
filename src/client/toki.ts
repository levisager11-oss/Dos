// Everything Dos does with Toki (https://playtoki.app): high scores, achievements, stats moments,
// inviting friends into a room and the player's name. Outside Toki these calls do nothing.

interface TokiApi {
  score?(n: number, board?: string): void;
  achievement?(id: string): void;
  event?(name: string): void;
  room?(code: string | null): void;
  onHost?(fn: () => void): void;
  onName?(fn: (name: string) => void): void;
  name?: string | null;
}
const api = (): TokiApi | undefined => (window as unknown as { toki?: TokiApi }).toki;

export const inToki = window.parent !== window;

export const toki = {
  achievement(id: string) { api()?.achievement?.(id); },
  /** A stats moment (see the list in README.md). */
  event(name: string) { api()?.event?.(name); },
  /** "" is the main list (best round). */
  score(n: number, board = "") { if (board) api()?.score?.(n, board); else api()?.score?.(n); },
  room(code: string | null) { api()?.room?.(code); },
  onHost(fn: () => void) { api()?.onHost?.(fn); },
  onName(fn: (name: string) => void) { api()?.onName?.(fn); },
};

/** The room code of an invite link (?room=CODE). */
export function inviteCode(): string {
  const c = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : "";
}
