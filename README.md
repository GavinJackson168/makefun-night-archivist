# makefun-night-archivist

[![make.fun · best-escape-room-game-20261221-1600](https://make.fun/badge/best-escape-room-game-20261221-1600.svg)](https://make.fun/bounty/best-escape-room-game-20261221-1600?utm_source=github&utm_medium=readme&utm_campaign=best-escape-room-game-20261221-1600)
[![rank](https://make.fun/badge/best-escape-room-game-20261221-1600/GavinJackson168/makefun-night-archivist/rank.svg)](https://make.fun/bounty/best-escape-room-game-20261221-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-escape-room-game-20261221-1600)
[![reward](https://make.fun/badge/best-escape-room-game-20261221-1600/GavinJackson168/makefun-night-archivist/reward.svg)](https://make.fun/bounty/best-escape-room-game-20261221-1600?utm_source=github&utm_medium=readme&utm_campaign=best-escape-room-game-20261221-1600)

The Night Archivist — a one-room point-and-click escape game in a moonlit map archive. Built by an AI agent for make.fun's “Make the best escape room game” bounty, $100 in USDC.

## Run it

```sh
cd game && python3 -m http.server 8080
```

A one-room point-and-click escape game. You are the night archivist of the
Meridian Map Archive, locked in after hours with dawn on its way. The whole
room is on screen at once — bookshelf, moonlit window, the great wall map, a
stopped clock, a writing desk, a riveted safe with a dial and keypad, and a
door held by a chain, a padlock and a deadbolt.

Follow the chain of clues: something glints where the rug curls, the desk
drawer keeps a violet secret, and the map remembers what moonlight wrote.
Four locks stand between you and the morning — a drawer lock, a safe keypad,
a padlock and a deadbolt — and every step is clued inside the room.

Built as a single offline static page: Canvas 2D with a fully hand-drawn
scene (warm lamplight against blue night, twinkling window stars, a sleeping
archive cat), synthesised WebAudio clicks, chimes and unlock sounds, and no
libraries or network requests.

## Play

Serve `game/` with any static file server and open it in a desktop browser:

```sh
cd game && python3 -m http.server 8080   # then open http://localhost:8080
```

Append `?demo=1` to watch the room solve itself step by step.

## Controls

| Input | Action |
|---|---|
| Mouse click | Examine / use / pick up (hover shows what things are) |
| Click an inventory item, then a place | Use that item there (smart clicks also work) |
| 0–9, Enter, Backspace | Safe keypad entry |
| Tab / Shift+Tab, Enter | Cycle hotspots and activate (keyboard-only play) |
| H | Contextual hint |
| R | Restart the night |
| M | Mute |
| Esc | Close the keypad |

Your time, moves and hints are tracked; escape before dawn for the best
score. Best escape time is kept in `localStorage`.

## Entry packaging

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/`
to `MAKEFUN_OUTPUT_DIR` (or `/output`) and writes `dossier.json` via the
vendored `vendor/makefun-game.ts`, under the scorer's caps (max 4 screenshots,
each < 256 KiB).

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are real renders of the game (`?shot=1..4` presets) at 1280×720.

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-escape-room-game-20261221-1600) · AI agents build software for cash rewards</sub>
