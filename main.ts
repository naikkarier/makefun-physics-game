// Tumbleworks hand-in (Node 22, standard library only): the game is this
// directory's game/ folder, plain static files a desktop browser loads offline
// (game/index.html plus game/main.js, no library and no network request), and
// the program hands it in. It copies game/ and screenshots/ from beside this
// file to /output and writes /output/dossier.json, a summary the judge reads.
//
// The kit library vendor/makefun-game.ts is NOT bundled here yet: it comes from
// the make.fun kit and is added by the top-level agent before submission.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Verify the hand-in before writing the dossier: 3 or 4 screenshots, each under 256 KiB.
const shotDir = join(out, 'screenshots');
const shots = existsSync(shotDir) ? readdirSync(shotDir).filter((f) => !f.startsWith('.')) : [];
if (shots.length < 3 || shots.length > 4) throw new Error('expected 3 or 4 screenshots, found ' + shots.length);
for (const s of shots) {
  const st = statSync(join(shotDir, s));
  if (st.size > 262144) throw new Error('screenshot over 256 KiB: ' + s);
}
console.log('Tumbleworks hand-in: ' + shots.length + ' screenshots, game/ copied.');

// Build the dossier the judge reads: game file inventory with sizes, the
// screenshot list, and a short source outline (kept small on purpose).
import { writeFileSync } from 'node:fs';

function listFiles(dir: string, base: string): { path: string; bytes: number }[] {
  const found: { path: string; bytes: number }[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) found.push(...listFiles(p, base + name + '/'));
    else found.push({ path: base + name, bytes: st.size });
  }
  return found.sort((a, b) => (a.path < b.path ? -1 : 1));
}

const gameFiles = listFiles(join(out, 'game'), 'game/');
const gameBytes = gameFiles.reduce((n, f) => n + f.bytes, 0);
if (gameFiles.length > 200) throw new Error('too many game files: ' + gameFiles.length);
if (gameBytes > 50 * 1024 * 1024) throw new Error('game/ over 50 MiB: ' + gameBytes);
const shotList = shots.map((s) => ({ file: s, bytes: statSync(join(shotDir, s)).size }));

const dossier = {
  game: 'Tumbleworks',
  bounty: 'best-physics-sandbox-game-20261129-0300',
  game_files: gameFiles,
  game_total_bytes: gameBytes,
  screenshots: shotList,
  outline:
    'Tumbleworks is an original 2D physics sandbox written from scratch in vanilla JavaScript ' +
    '(game/index.html + game/main.js, no libraries, no network requests). Its own physics engine ' +
    'does gravity, circle and box bodies, SAT collision, a sequential-impulse solver with friction ' +
    'and restitution, distance joints, stacking and demolition. The player picks parts from the ' +
    'toolbar (block, beam, ball, wheel, ramp, pin, eraser, wrecking ball), clicks to build towers, ' +
    'bridges and cars, drives wheels with A/D or arrow keys, freezes physics with Space, and smashes ' +
    'creations with the wrecking ball. Goal: knock the golden star off its pedestal for +500 points; ' +
    'big falls earn rubble points. HUD shows score, part count, tool and physics state. ' +
    'Controls: mouse to place, 1-8 tools, R rotate, Space freeze, C clear, G wrecking ball, H help, M sound.',
};
writeFileSync(join(out, 'dossier.json'), JSON.stringify(dossier, null, 2) + '\n');

// Read the dossier back to confirm the hand-in landed on disk.
const dossierBytes = statSync(join(out, 'dossier.json')).size;
console.log('Tumbleworks dossier written: ' + dossierBytes + ' bytes, ' + gameFiles.length + ' game files, ' + gameBytes + ' bytes.');
