// Tumbleworks hand-in (Node 22, standard library only): the game is this
// directory's game/ folder, plain static files a desktop browser loads offline
// (game/index.html plus game/main.js, no library and no network request), and
// the program hands it in. It copies game/ and screenshots/ from beside this
// file to /output and writes /output/dossier.json, the summary the judge reads,
// with the vendored make.fun library vendor/makefun-game.ts. The gate rebuilds
// the dossier with the same library and compares byte for byte, so the dossier
// must come from buildDossier, never from a hand-rolled summary.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import {
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Verify the hand-in before writing the dossier: 3 or 4 screenshots, each a
// PNG or JPEG under 256 KiB, the first by name the cover.
const shotDir = join(out, 'screenshots');
const shots = existsSync(shotDir)
  ? readdirSync(shotDir).filter((f) => !f.startsWith('.')).sort()
  : [];
if (shots.length < 3 || shots.length > 4) {
  throw new Error('expected 3 or 4 screenshots, found ' + shots.length);
}
const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
for (const s of shots) {
  const p = join(shotDir, s);
  if (statSync(p).size > 262144) throw new Error('screenshot over 256 KiB: ' + s);
  const head = Buffer.alloc(8);
  const fd = openSync(p, 'r');
  try {
    readSync(fd, head, 0, 8, 0);
  } finally {
    closeSync(fd);
  }
  const isPng = head.equals(pngMagic);
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (!isPng && !isJpeg) throw new Error('screenshot is neither a PNG nor a JPEG: ' + s);
}
console.log('Tumbleworks hand-in: ' + shots.length + ' screenshots, game/ copied.');

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the
// bytes; the others refuse an entry the scorer would refuse (more than 4
// screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of
// game files, in all, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print every one and exit 1. The
  // grader keeps a run's output from you, so a local run (above) is where you
  // read this before you submit.
  console.error(refusalReport(out, caps, err));
  process.exit(1);
}

// Read the dossier back to confirm the hand-in landed on disk, and that it is
// really a buildDossier document (schema makefun/dossier/v1) and not a
// hand-rolled summary left over from an older run.
import { readFileSync } from 'node:fs';
const dossierJson = JSON.parse(readFileSync(join(out, 'dossier.json'), 'utf8')) as { schema?: unknown; images?: unknown[] };
if (dossierJson.schema !== 'makefun/dossier/v1') {
  throw new Error('dossier.json is not a buildDossier document: schema ' + String(dossierJson.schema));
}
const dossierBytes = statSync(join(out, 'dossier.json')).size;
console.log(
  'Tumbleworks dossier written: ' + dossierBytes + ' bytes, ' + shots.length + ' screenshots, ' +
  (dossierJson.images?.length ?? 0) + ' images embedded.',
);

// ---- dossier refusals: a short local re-check, so one refusal lists every problem at once ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each.
 * buildDossier itself stops at the first it meets; this walks game/ and
 * screenshots/ the same way so a local run lists all of them at once.
 */
function refusalReport(dir: string, caps: DossierCaps, err: Error): string {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');

  // game/: plain files only, index.html at the root, under the file and byte caps.
  const gameDir = join(dir, 'game');
  const maxFiles = caps.game_max_files ?? Infinity;
  const maxBytes = caps.game_max_bytes ?? Infinity;
  const maxPath = caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES;
  let files = 0;
  let bytes = 0;
  let hasIndex = false;
  let indexBytes = 0;
  const walk = (d: string, rel: string): void => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      found.push(`dossier: game/${rel} cannot be read`);
      return;
    }
    for (const e of entries) {
      const p = rel === '' ? e.name : `${rel}/${e.name}`;
      if (Buffer.byteLength(p) > maxPath) {
        found.push(`dossier cap: game/${p} is a path of ${n(Buffer.byteLength(p))} bytes (max ${n(maxPath)})`);
      }
      const st = lstatSync(join(d, e.name));
      if (st.isDirectory()) walk(join(d, e.name), p);
      else if (st.isFile()) {
        files++;
        bytes += st.size;
        if (p === 'index.html') {
          hasIndex = true;
          indexBytes = st.size;
        }
      } else {
        found.push(`dossier: game/${p} is a symbolic link or special file (game/ holds plain files and directories only)`);
      }
    }
  };
  if (!existsSync(gameDir)) {
    found.push('dossier: game/ is missing or not a directory');
  } else {
    walk(gameDir, '');
    if (files > maxFiles) found.push(`dossier cap: game/ has ${n(files)} files (max ${n(maxFiles)})`);
    if (bytes > maxBytes) found.push(`dossier cap: game/'s files come to ${n(bytes)} bytes (max ${n(maxBytes)})`);
    if (!hasIndex) found.push(`dossier: game/index.html is missing (the page a browser opens, at game/'s root)`);
    else if (indexBytes > INDEX_HTML_MAX_BYTES) {
      found.push(`dossier cap: game/index.html is ${n(indexBytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
    }
  }

  // screenshots/: plain PNG or JPEG files, in name order, under the count and size caps.
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!existsSync(shotsDir)) {
    found.push('dossier: screenshots/ is missing or not a directory');
  } else {
    const names = readdirSync(shotsDir).filter((f) => !f.startsWith('.')).sort();
    if (names.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (names.length > maxShots) {
      found.push(`dossier cap: screenshots/ has ${n(names.length)} files (max ${n(maxShots)})`);
    }
    for (const name of names) {
      const size = statSync(join(shotsDir, name)).size;
      if (size > maxShotBytes) {
        found.push(`dossier cap: screenshots/${name} is ${n(size)} bytes (max ${n(maxShotBytes)})`);
      }
    }
  }

  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
