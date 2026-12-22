# Dos

A fast card game for [Toki](https://www.playtoki.app): get rid of your cards by matching suits and
numbers, throw chaos cards, and spend energy on powers. Online with up to 6 players, or solo
against bots.

## The rules in short

- Play a card with the same suit or number as the top of the pile, or draw one.
- **Stun** skips the next player, **Flip** turns the direction, **Spike** makes the next player
  draw 2 (they can answer with their own Spike and pass the pile on).
- Chaos cards go on anything: **Prism** (pick a suit), **Lock** (only one suit until your next
  turn), **Swap** (trade hands), **Gift** (hand a card over), **Dice** (a random event).
- Every card you play gives energy. Spend it on **Trade** (1), **Shield** (2) or **Turbo** (3).
- The first player without cards wins and scores what the others still hold.

## New players, looks and the daily table (2.0)

- **Guided first game.** A new player's Play button starts a short stacked game against two bots
  (`src/shared/tutorial.ts`): match a suit, match a number (a Spark), draw, a chaos card (Prism),
  an action card (Stun) and a Turbo finish, one step per turn, then a win. Only the coached move is
  allowed; the bots' moves are fixed. Players from 1.0 skip it (they have played before); "How to
  play" can start it again.
- **Looks** (`src/client/looks.ts`, `dress.tsx`): 40 card backs, tables, avatars and frames,
  unlocked by what the player did (rounds, wins, streaks, chaos cards, Sparks, shield blocks,
  online rounds, daily tables). Ids are stored in saves and sent to rooms: never rename one. In a
  room each player's look travels as `back.table.avatar.frame` (`look` in the join address,
  `members[].look` in the view): everyone sees each player's card back and avatar, and the table of
  the host. Unknown ids show the default, so older and newer games can share a room. Bots get looks
  from their names.
- **Daily table** (`src/shared/daily.ts`): the same deal for everyone each UTC day (seed from the
  date, changes at 00:00 UTC) with one of six twists (hand size, number of bots, starting energy).
  The bots' few random choices use the same dice on every try.
- Solo games have no turn clock. Short screens (a phone on its side, Toki's small box) put the
  opponents into the top bar and the pile beside the words, so the hand always fits.
- Toki's small box (`(max-height: 480px) and (max-width: 560px)` in `style.css`, about 390x291 and
  320x291): from 3 opponents the names go and a raised shield sits on the avatar's corner; with 4 or 5
  the card count is a badge on the avatar, so a table of 6 fits next to the Leave, sound and help
  buttons (on phones up to 360 wide, 2 opponents get shorter names and, below 340, 3 opponents show
  no energy pips, so the sound button keeps its place). The suit and player pop-ups fit without
  scrolling. Check it in an iframe of that size with real taps.
- On every short screen (Toki's small box and phones held sideways) a room's player list scrolls inside
  the panel, so Start and Leave stay on screen.
- Phones held sideways narrower than 844 px (667x375, 740x360, 812x375, 568x320): at tables of 5 and 6
  (and of 4 below 600 px) the opponents' names go; each chip is the avatar with the card count and a
  raised shield on its corners and the energy beside it. The name and the small card back stay in the
  layout unseen, so the chips and the top bar keep their height. 844x390 and wider keep the names.

## How it is built

| Part | Where |
| --- | --- |
| Rules, bots, room logic (shared by browser and server) | `src/shared/` |
| Guided first game, daily table | `src/shared/tutorial.ts`, `src/shared/daily.ts` |
| The game's screens (Preact + Vite) | `src/client/` (`app.tsx` screens and table, `dress.tsx` looks screen) |
| Saves, stats, unlocks, what goes to Toki | `src/client/store.ts`, `progress.ts`, `looks.ts`, `toki.ts` |
| Online rooms (Cloudflare Worker + Durable Object) | `server/worker.ts`, `wrangler.toml` |
| Toki details (title, achievements, high-score lists) | `toki.json` |

```bash
npm install
npm run server:dev   # the room server on localhost:8787
npm run dev          # the game on localhost:5173
npm test
```

`npm run build` writes the game to `dist/`. For the game in dev mode to use a room server on
another port: `VITE_SERVER=ws://localhost:8791 npm run dev` with `npx wrangler dev --port 8791`. The address of the room server is set in
`.env.production` (`VITE_SERVER`); `npm run server:deploy` puts the server on Cloudflare.

## Toki

- High scores: the points of a won round go to the main list, the number of wins to "Total wins",
  the best win streak to "streak", a won daily table to "daily" (a daily list). The guided game sends
  no scores (it is the same for everyone).
- Achievements: see `toki.json`; `tests/looks.test.ts` checks that it lists exactly the ids the
  code sends.
- Stats moments (`toki.event`, counted once per player and day):

  | Name | When |
  | --- | --- |
  | `title` | The game opened (title screen). |
  | `tut-start` | The guided first game started. |
  | `tut-suit`, `tut-number`, `tut-draw`, `tut-chaos`, `tut-action`, `tut-turbo` | Each step of the guided game done. |
  | `tut-done` | The guided game won (finished). |
  | `tut-skip` | The guided game skipped. |
  | `solo-start` | A round against bots started. |
  | `daily-start` | The daily table started. |
  | `daily-won` | The daily table won. |
  | `round-won`, `round-lost` | A round ended with a win or a loss. |
  | `rounds-5`, `rounds-20` | The 5th and the 20th round played to the end. |
  | `look-on` | The player put on a look. |
  | `room-open`, `room-join` | A room was opened, or joined with a code or link. |

- Play together: the game tells Toki its room code, reads `?room=CODE` from invite links and
  opens a room when Toki asks for one.
- Pushes to `main` publish the game on Toki (`.github/workflows/toki.yml`).
