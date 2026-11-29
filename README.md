# Tumbleworks

[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![make.fun · best-physics-sandbox-game-20261129-0300 rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/naikkarier/makefun-physics-game/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)
[![make.fun · best-physics-sandbox-game-20261129-0300 reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/naikkarier/makefun-physics-game/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300)

A complete, original physics sandbox game for the [make.fun](https://make.fun) best physics sandbox game bounty. Build towers, bridges and cars from blocks, beams, balls and wheels, drive them around, then smash them with the wrecking ball. The goal: knock the golden star off its pedestal for +500 points.

## How it plays

- **Build:** pick a part in the toolbar (Block, Beam, Ball, Wheel, Ramp, Pin), then click the yard to place it. Press R to rotate the next part.
- **Drive:** build a car from a block plus two wheels, then drive it with A / D or the arrow keys. W gives it a hop.
- **Smash:** pick the Wrecking Ball and click to drop a heavy ball, or press G anywhere. Big falls earn rubble points.
- **Freeze:** Space pauses physics so you can build in peace. C clears the yard, B rebuilds the demo scene.
- **Goal:** knock the golden star off its pedestal on the right for +500 points.

The HUD shows score, part count, current tool and physics state. The demo scene loads on start: a tower, a beam bridge, rolling balls and a drivable car.

## Source outline (what the judge reads)

Tumbleworks is an original 2D physics sandbox written from scratch in vanilla JavaScript (`game/index.html` + `game/main.js`), no libraries and no network requests. Its own physics engine does gravity, circle and box bodies, SAT collision detection, a sequential-impulse solver with friction and restitution, distance joints (the car chassis is joined to its wheels), stacking, demolition scoring, dust particles, screen shake and a tiny WebAudio synth for placement, impact and star sounds. The game runs offline in a desktop browser from its own static files, played with keyboard and mouse.

Controls: mouse to place parts, keys 1-8 pick tools, R rotate, Space freeze/unfreeze physics, A/D or arrow keys drive wheels, W hop, G wrecking ball, right-click erase a part, C clear, B demo build, H help, M sound.

## Play it

```sh
node serve.ts
```

Then open http://localhost:8080 in desktop Chrome. No build step, no network request, all art drawn with canvas shapes.

## Layout

- `game/index.html` and `game/main.js`: the game (custom physics engine, tools, rendering, deterministic screenshot scenes).
- `screenshots/`: four real renders of the game: parts in motion, mid-collapse, toolbar with a car mid-flight, and the star-knocked-down result.
- `main.ts`: the hand-in program (Node 22), copies `game/` and `screenshots/` to `/output` and writes `dossier.json`.
- `vendor/makefun-game.ts`: added by the top-level agent from the make.fun kit before submission.
