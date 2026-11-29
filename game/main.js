// Tumbleworks: an original 2D physics sandbox.
// Written from scratch in vanilla JavaScript. No libraries, no network requests.
// Own physics engine: gravity, AABB and circle bodies, SAT collision,
// sequential-impulse solver with friction and restitution, distance joints,
// stacking, demolition scoring and particles.

'use strict';

const W = 1280, H = 620;
const FLOOR_Y = 560;
const GRAV = 1500;
const DT = 1 / 60;
const SUB = 2;

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const elScore = document.getElementById('score');
const elParts = document.getElementById('parts');
const elTool = document.getElementById('toolname');
const elFrozen = document.getElementById('frozen');
const elBanner = document.getElementById('banner');
const elHelp = document.getElementById('help');
const elCaption = document.getElementById('caption');
const elToolbar = document.getElementById('toolbar');

// ---------- small helpers ----------
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let nextId = 1;

// ---------- tiny synth (WebAudio, created on first gesture) ----------
let AC = null, muted = false;
function audio() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, dur, type, vol, slideTo) {
  if (muted) return;
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, ac.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
  g.gain.setValueAtTime(vol || 0.12, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
  o.connect(g); g.connect(ac.destination);
  o.start(); o.stop(ac.currentTime + dur + 0.02);
}
function thud(strength) {
  if (muted) return;
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(120, ac.currentTime);
  o.frequency.exponentialRampToValueAtTime(45, ac.currentTime + 0.12);
  const v = clamp(0.05 + strength * 0.25, 0.05, 0.3);
  g.gain.setValueAtTime(v, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.14);
  o.connect(g); g.connect(ac.destination);
  o.start(); o.stop(ac.currentTime + 0.16);
}
function chime() { tone(660, 0.12, 'triangle', 0.16); setTimeout(() => tone(880, 0.14, 'triangle', 0.16), 90); setTimeout(() => tone(1320, 0.22, 'triangle', 0.16), 180); }

// ---------- bodies ----------
const bodies = [];
const joints = [];
const parts = []; // dynamic, countable bodies (subset of bodies)

function bodyArea(b) {
  if (b.shape === 'circle') return Math.PI * b.r * b.r;
  return b.w * b.h;
}
function makeBody(o) {
  const b = {
    id: nextId++, shape: o.shape, x: o.x, y: o.y, vx: 0, vy: 0,
    angle: o.angle || 0, av: 0,
    w: o.w || 0, h: o.h || 0, r: o.r || 0,
    stat: !!o.stat, color: o.color || '#888', label: o.label || '',
    rest: o.rest !== undefined ? o.rest : 0.15,
    fric: o.fric !== undefined ? o.fric : 0.6,
    motor: !!o.motor, scored: false, peakY: o.y, settled: false,
  };
  const m = o.stat ? 0 : Math.max(0.4, bodyArea(b) / 2200);
  b.mass = m; b.invMass = m > 0 ? 1 / m : 0;
  if (b.shape === 'circle') b.inertia = 0.5 * m * b.r * b.r;
  else b.inertia = m * (b.w * b.w + b.h * b.h) / 12;
  b.invInertia = b.inertia > 0 ? 1 / b.inertia : 0;
  bodies.push(b);
  return b;
}
function boxVerts(b) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  const hw = b.w / 2, hh = b.h / 2;
  const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  return corners.map(([lx, ly]) => ({ x: b.x + lx * c - ly * s, y: b.y + lx * s + ly * c }));
}
function addPart(b) { parts.push(b); return b; }
function removeBody(b) {
  const i = bodies.indexOf(b); if (i >= 0) bodies.splice(i, 1);
  const j = parts.indexOf(b); if (j >= 0) parts.splice(j, 1);
  for (let k = joints.length - 1; k >= 0; k--) {
    if (joints[k].a === b || joints[k].b === b) joints.splice(k, 1);
  }
}

// Static world: floor, walls, pedestal, ramp base.
function buildWorld() {
  makeBody({ shape: 'box', x: W / 2, y: FLOOR_Y + 30, w: W + 400, h: 60, stat: true, color: '#5d8a4a', label: 'ground' });
  makeBody({ shape: 'box', x: -40, y: H / 2, w: 80, h: H * 2, stat: true, color: '#0000', label: 'wall' });
  makeBody({ shape: 'box', x: W + 40, y: H / 2, w: 80, h: H * 2, stat: true, color: '#0000', label: 'wall' });
  // Star pedestal on the right: two stacked stone blocks.
  makeBody({ shape: 'box', x: 1130, y: FLOOR_Y - 20, w: 120, h: 40, stat: true, color: '#8d99ae', label: 'pedestal' });
  makeBody({ shape: 'box', x: 1130, y: FLOOR_Y - 60, w: 84, h: 40, stat: true, color: '#a8b2c4', label: 'pedestal' });
  // A fixed wooden ramp on the left for rolling fun, sloping down to the right.
  makeBody({ shape: 'box', x: 170, y: FLOOR_Y - 70, w: 260, h: 18, angle: 0.42, stat: true, color: '#b08954', label: 'ramp' });
}

let star = null;
function spawnStar(x, y) {
  star = makeBody({ shape: 'circle', x: x, y: y, r: 26, color: '#ffd23e', label: 'star', rest: 0.35, fric: 0.4 });
  star.seated = true;
  addPart(star);
  return star;
}

// ---------- collision detection ----------
// A contact: {a, b, nx, ny, pen, px, py, jn, jt} (jn/jt accumulate solver impulses).
function circleCircle(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const rr = a.r + b.r, d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr || d2 === 0) return null;
  const d = Math.sqrt(d2);
  return { a, b, nx: dx / d, ny: dy / d, pen: rr - d, px: a.x + dx * 0.5, py: a.y + dy * 0.5, jn: 0, jt: 0 };
}
function circleBox(c, b) {
  const cos = Math.cos(-b.angle), sin = Math.sin(-b.angle);
  const dx = c.x - b.x, dy = c.y - b.y;
  const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
  const hw = b.w / 2, hh = b.h / 2;
  const cx = clamp(lx, -hw, hw), cy = clamp(ly, -hh, hh);
  let px = cx, py = cy;
  let ddx = lx - cx, ddy = ly - cy;
  let d2 = ddx * ddx + ddy * ddy;
  if (d2 > c.r * c.r) return null;
  let nx, ny, pen;
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    // Normal points from the circle (a) into the box (b), matching the solver's a-to-b convention.
    nx = -ddx / d; ny = -ddy / d; pen = c.r - d;
  } else {
    // Center inside the box: push out along the smallest exit axis.
    const ex = hw - Math.abs(lx), ey = hh - Math.abs(ly);
    if (ex < ey) { nx = lx >= 0 ? -1 : 1; ny = 0; pen = ex + c.r; }
    else { nx = 0; ny = ly >= 0 ? -1 : 1; pen = ey + c.r; }
    px = lx; py = ly;
  }
  // Rotate normal back to world space.
  const wnx = nx * Math.cos(b.angle) - ny * Math.sin(b.angle);
  const wny = nx * Math.sin(b.angle) + ny * Math.cos(b.angle);
  const wpx = b.x + (px * Math.cos(b.angle) - py * Math.sin(b.angle));
  const wpy = b.y + (px * Math.sin(b.angle) + py * Math.cos(b.angle));
  return { a: c, b, nx: wnx, ny: wny, pen, px: wpx, py: wpy, jn: 0, jt: 0 };
}
function projectVerts(verts, ax, ay) {
  let mn = Infinity, mx = -Infinity;
  for (const v of verts) { const d = v.x * ax + v.y * ay; if (d < mn) mn = d; if (d > mx) mx = d; }
  return [mn, mx];
}
function boxBox(a, b) {
  const va = boxVerts(a), vb = boxVerts(b);
  const axes = [];
  for (const ang of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2]) {
    axes.push([Math.cos(ang), Math.sin(ang)]);
  }
  let bestPen = Infinity, bestAxis = null;
  for (const [ax, ay] of axes) {
    const [mnA, mxA] = projectVerts(va, ax, ay);
    const [mnB, mxB] = projectVerts(vb, ax, ay);
    const overlap = Math.min(mxA, mxB) - Math.max(mnA, mnB);
    if (overlap <= 0) return [];
    if (overlap < bestPen) { bestPen = overlap; bestAxis = [ax, ay]; }
  }
  let [nx, ny] = bestAxis;
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  // Contact points: the two ends of the tangent overlap interval, so a
  // face-on-face contact resists rotation. One central point cannot do
  // that: the box balances on a pin and any tilt grows until it tips over.
  // Averaging the raw deepest vertices is wrong when one face is much wider
  // than the other, and averaging all vertices puts the point at the body
  // centre, which kills all torque.
  const support = (verts, sx, sy) => {
    let best = -Infinity, pts = [];
    for (const v of verts) {
      const d = v.x * sx + v.y * sy;
      if (d > best + 1e-6) { best = d; pts = [v]; }
      else if (d > best - 1e-6) pts.push(v);
    }
    let x = 0, y = 0;
    for (const p of pts) { x += p.x; y += p.y; }
    return { x: x / pts.length, y: y / pts.length };
  };
  const pA = support(va, nx, ny);
  const pB = support(vb, -nx, -ny);
  const mid = { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 };
  const tx = -ny, ty = nx;
  let lo = -Infinity, hi = Infinity;
  for (const vs of [va, vb]) {
    let mn = Infinity, mx = -Infinity;
    for (const v of vs) { const d = v.x * tx + v.y * ty; if (d < mn) mn = d; if (d > mx) mx = d; }
    lo = Math.max(lo, mn); hi = Math.min(hi, mx);
  }
  if (lo > hi) return [];
  const tMid = mid.x * tx + mid.y * ty;
  const mk = (te) => ({ a, b, nx, ny, pen: bestPen, px: mid.x + (te - tMid) * tx, py: mid.y + (te - tMid) * ty, jn: 0, jt: 0 });
  if (hi - lo < 2) return [mk((lo + hi) / 2)];
  return [mk(lo + 1), mk(hi - 1)];
}
function collide(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') {
    const c = circleCircle(a, b);
    return c ? [c] : [];
  }
  if (a.shape === 'circle' && b.shape === 'box') {
    const c = circleBox(a, b);
    return c ? [c] : [];
  }
  if (a.shape === 'box' && b.shape === 'circle') {
    const c = circleBox(b, a);
    if (!c) return [];
    return [{ a, b, nx: -c.nx, ny: -c.ny, pen: c.pen, px: c.px, py: c.py, jn: 0, jt: 0 }];
  }
  return boxBox(a, b);
}

// ---------- solver (sequential impulses, 10 iterations) ----------
function applyImpulse(b, ix, iy, px, py) {
  if (!b || b.invMass === 0) return;
  b.vx += ix * b.invMass;
  b.vy += iy * b.invMass;
  const rx = px - b.x, ry = py - b.y;
  b.av += b.invInertia * (rx * iy - ry * ix);
}
function pointVel(b, px, py) {
  const rx = px - b.x, ry = py - b.y;
  return { x: b.vx - b.av * ry, y: b.vy + b.av * rx };
}
function solveContact(c, first) {
  const { a, b, nx, ny, px, py } = c;
  const va = pointVel(a, px, py), vb = pointVel(b, px, py);
  const rvx = vb.x - va.x, rvy = vb.y - va.y;
  const vn = rvx * nx + rvy * ny;
  const rax = px - a.x, ray = py - a.y;
  const rbx = px - b.x, rby = py - b.y;
  const rnA = rax * ny - ray * nx, rnB = rbx * ny - rby * nx;
  const kn = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
  if (kn === 0) return;
  // Normal impulse. Restitution only on the first iteration of a hard hit,
  // so the solver does not eat the bounce over later iterations.
  const rest = first && vn < -120 ? Math.max(a.rest, b.rest) : 0;
  let jn = -(vn * (1 + rest)) / kn;
  const jnOld = c.jn;
  c.jn = Math.max(0, c.jn + jn);
  jn = c.jn - jnOld;
  applyImpulse(a, -jn * nx, -jn * ny, px, py);
  applyImpulse(b, jn * nx, jn * ny, px, py);
  // Friction impulse.
  const va2 = pointVel(a, px, py), vb2 = pointVel(b, px, py);
  const tx = -ny, ty = nx;
  const vt = (vb2.x - va2.x) * tx + (vb2.y - va2.y) * ty;
  const rtA = rax * ty - ray * tx, rtB = rbx * ty - rby * tx;
  const kt = a.invMass + b.invMass + a.invInertia * rtA * rtA + b.invInertia * rtB * rtB;
  if (kt === 0) return;
  const mu = Math.sqrt(a.fric * b.fric);
  let jt = -vt / kt;
  const jtOld = c.jt;
  c.jt = clamp(c.jt + jt, -mu * c.jn, mu * c.jn);
  jt = c.jt - jtOld;
  applyImpulse(a, -jt * tx, -jt * ty, px, py);
  applyImpulse(b, jt * tx, jt * ty, px, py);
}
function positional(c) {
  const { a, b, nx, ny, pen } = c;
  const total = a.invMass + b.invMass;
  if (total === 0) return;
  const corr = Math.max(0, pen - 0.5) * 0.8 / total;
  a.x -= nx * corr * a.invMass; a.y -= ny * corr * a.invMass;
  b.x += nx * corr * b.invMass; b.y += ny * corr * b.invMass;
}

// Distance joint: keeps two anchor points at a fixed distance (rods for vehicles).
function addJoint(a, ax, ay, b, bx, by) {
  const wa = { x: a.x + ax, y: a.y + ay };
  const wb = { x: b.x + bx, y: b.y + by };
  const rest = Math.hypot(wb.x - wa.x, wb.y - wa.y);
  joints.push({ a, ax, ay, b, bx, by, rest });
}
function solveJoint(j) {
  const { a, b } = j;
  const ca = Math.cos(a.angle), sa = Math.sin(a.angle);
  const cb = Math.cos(b.angle), sb = Math.sin(b.angle);
  const pax = a.x + j.ax * ca - j.ay * sa, pay = a.y + j.ax * sa + j.ay * ca;
  const pbx = b.x + j.bx * cb - j.by * sb, pby = b.y + j.bx * sb + j.by * cb;
  let dx = pbx - pax, dy = pby - pay;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return;
  const nx = dx / d, ny = dy / d;
  const C = d - j.rest;
  const rax = pax - a.x, ray = pay - a.y;
  const rbx = pbx - b.x, rby = pby - b.y;
  const rnA = rax * ny - ray * nx, rnB = rbx * ny - rby * nx;
  const K = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
  if (K === 0) return;
  const lambda = -C / K * 0.9;
  applyImpulse(a, -lambda * nx, -lambda * ny, pax, pay);
  applyImpulse(b, lambda * nx, lambda * ny, pbx, pby);
}

// ---------- particles ----------
const particles = [];
function burst(x, y, n, color, speed) {
  for (let i = 0; i < n; i++) {
    if (particles.length > 320) return;
    const a = Math.random() * Math.PI * 2, s = (speed || 160) * (0.4 + Math.random() * 0.8);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0.5 + Math.random() * 0.5, max: 1, color: color || '#cbb98a', size: 2 + Math.random() * 3 });
  }
}
function stepParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.vy += 900 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
}

// ---------- physics step ----------
let shake = 0;
function stepWorld(dt) {
  const h = dt / SUB;
  for (let s = 0; s < SUB; s++) {
    for (const b of bodies) {
      if (b.stat) continue;
      b.vy += GRAV * h;
      b.vx *= (1 - 0.02 * h * 60 / 60); // tiny air drag
      b.vx *= 0.999; b.vy *= 0.999; b.av *= 0.985;
      b.x += b.vx * h; b.y += b.vy * h;
      b.angle += b.av * h;
    }
    // Drive wheels: A/Left backwards, D/Right forwards.
    if (drive !== 0) {
      for (const b of bodies) {
        if (b.motor && !b.stat) {
          const target = drive * 9;
          const torque = (target - b.av) * b.inertia * 14 * h;
          b.av += clamp(torque, -3, 3);
        }
      }
    }
    const contacts = [];
    for (let i = 0; i < bodies.length; i++) {
      for (let k = i + 1; k < bodies.length; k++) {
        const cs = collide(bodies[i], bodies[k]);
        for (const c of cs) contacts.push(c);
      }
    }
    for (let it = 0; it < 10; it++) {
      for (const c of contacts) solveContact(c, it === 0);
      for (const j of joints) solveJoint(j);
    }
    for (const c of contacts) {
      positional(c);
      // Impact feedback: dust and sound on hard hits.
      const va = pointVel(c.a, c.px, c.py), vb = pointVel(c.b, c.px, c.py);
      const vn = Math.abs((vb.x - va.x) * c.nx + (vb.y - va.y) * c.ny);
      if (vn > 260 && !c.counted) {
        c.counted = true;
        burst(c.px, c.py, Math.min(10, vn / 60 | 0), '#d8c9a3', 140);
        if (vn > 520) { thud(vn / 1500); shake = Math.min(9, vn / 130); }
      }
    }
  }
  stepParticles(dt);
  if (shake > 0.2) shake *= 0.88; else shake = 0;
  // Track falls for rubble points, and the star.
  for (const b of parts) {
    if (b.y < b.peakY) b.peakY = b.y;
    if (!b.scored && b.y > FLOOR_Y - 46 && b.peakY < FLOOR_Y - 300) {
      b.scored = true;
      addScore(25, 'Rubble +' + 25);
    }
  }
  if (star && star.seated && star.y > FLOOR_Y - 34) {
    star.seated = false;
    addScore(500, 'STAR KNOCKED DOWN! +500');
    burst(star.x, star.y, 40, '#ffd23e', 260);
    burst(star.x, star.y, 24, '#ff8fb3', 200);
    chime();
    showBanner('STAR KNOCKED DOWN! +500', 'Build another tower and smash it again.');
  }
}

// ---------- game state ----------
let score = 0, drive = 0, frozen = false, ghostAngle = 0, hopQueued = false;
let bannerTimer = 0, lastScoreText = '';
let mouse = { x: 640, y: 300, inside: false };
let shotMode = null;

function addScore(n, why) {
  score += n;
  lastScoreText = why || '';
  elScore.textContent = String(score);
}
function showBanner(main, sub) {
  elBanner.innerHTML = main + (sub ? '<small>' + sub + '</small>' : '');
  elBanner.style.display = 'block';
  bannerTimer = 3.2;
}

// ---------- tools ----------
const TOOLS = [
  { id: 'block', name: 'Block', key: '1', color: '#e07b39', sw: '#e07b39' },
  { id: 'beam', name: 'Beam', key: '2', color: '#7fa8c9', sw: '#7fa8c9' },
  { id: 'ball', name: 'Ball', key: '3', color: '#e14b4b', sw: '#e14b4b' },
  { id: 'wheel', name: 'Wheel', key: '4', color: '#3a3f4a', sw: '#3a3f4a' },
  { id: 'ramp', name: 'Ramp', key: '5', color: '#b08954', sw: '#b08954' },
  { id: 'pin', name: 'Pin', key: '6', color: '#8d99ae', sw: '#8d99ae' },
  { id: 'eraser', name: 'Eraser', key: '7', color: '#e8e8e8', sw: '#e8e8e8' },
  { id: 'wreck', name: 'Wrecking Ball', key: '8', color: '#5b5470', sw: '#5b5470' },
];
let tool = TOOLS[0];
const ACTIONS = [
  { id: 'freeze', name: 'Freeze', key: 'Space', hint: 'pause physics' },
  { id: 'demo', name: 'Demo Build', key: 'B', hint: 'starter scene' },
  { id: 'clear', name: 'Clear', key: 'C', hint: 'remove parts' },
  { id: 'help', name: 'Help', key: 'H', hint: 'how to play' },
  { id: 'sound', name: 'Sound: On', key: 'M', hint: 'toggle sound' },
];

function buildToolbar() {
  elToolbar.innerHTML = '';
  for (const t of TOOLS) {
    const d = document.createElement('div');
    d.className = 'tool' + (t === tool ? ' active' : '');
    d.dataset.id = t.id;
    d.innerHTML = '<div class="sw" style="background:' + t.sw + '"></div><div class="nm">' + t.name + '</div><div class="ky">key ' + t.key + '</div>';
    d.addEventListener('click', () => selectTool(t.id));
    elToolbar.appendChild(d);
  }
  for (const a of ACTIONS) {
    const d = document.createElement('div');
    d.className = 'tool act';
    d.dataset.id = a.id;
    d.innerHTML = '<div class="nm">' + a.name + '</div><div class="ky">' + a.hint + ' (' + a.key + ')</div>';
    d.addEventListener('click', () => doAction(a.id));
    elToolbar.appendChild(d);
  }
}
function selectTool(id) {
  const t = TOOLS.find((x) => x.id === id);
  if (!t) return;
  tool = t;
  elTool.textContent = t.name;
  buildToolbar();
}
function setFrozen(v) {
  frozen = v;
  elFrozen.textContent = frozen ? 'FROZEN' : 'RUNNING';
  elFrozen.style.color = frozen ? '#7ee0ff' : '#ffd23e';
}
function doAction(id) {
  if (id === 'freeze') setFrozen(!frozen);
  else if (id === 'demo') buildDemoScene();
  else if (id === 'clear') clearParts();
  else if (id === 'help') elHelp.style.display = elHelp.style.display === 'block' ? 'none' : 'block';
  else if (id === 'sound') {
    muted = !muted;
    const btn = elToolbar.querySelector('[data-id="sound"] .nm');
    if (btn) btn.textContent = muted ? 'Sound: Off' : 'Sound: On';
  }
}
function clearParts() {
  for (let i = parts.length - 1; i >= 0; i--) {
    const b = parts[i];
    if (b !== star) removeBody(b);
  }
  joints.length = 0;
  if (star) { star.x = 1130; star.y = FLOOR_Y - 106; star.vx = 0; star.vy = 0; star.seated = true; star.scored = false; star.peakY = star.y; }
  updatePartsHUD();
}
function updatePartsHUD() { elParts.textContent = String(parts.length); }

// ---------- spawning ----------
const PART_COLORS = ['#e07b39', '#e8a33d', '#d95f4b', '#5f9e6a', '#7fa8c9', '#c96ba8'];
let colorIdx = 0;
function spawnAt(id, x, y) {
  x = clamp(x, 40, W - 40); y = clamp(y, 40, FLOOR_Y - 20);
  let b = null;
  if (id === 'block') {
    b = makeBody({ shape: 'box', x, y, w: 62, h: 62, angle: ghostAngle, color: PART_COLORS[colorIdx++ % PART_COLORS.length], rest: 0.1, fric: 0.7 });
  } else if (id === 'beam') {
    b = makeBody({ shape: 'box', x, y, w: 150, h: 20, angle: ghostAngle, color: '#7fa8c9', rest: 0.1, fric: 0.65 });
  } else if (id === 'ball') {
    b = makeBody({ shape: 'circle', x, y, r: 24, color: '#e14b4b', rest: 0.55, fric: 0.4 });
  } else if (id === 'wheel') {
    b = makeBody({ shape: 'circle', x, y, r: 30, color: '#3a3f4a', rest: 0.25, fric: 0.9, motor: true });
  } else if (id === 'ramp') {
    b = makeBody({ shape: 'box', x, y, w: 170, h: 16, angle: ghostAngle || -0.42, color: '#b08954', rest: 0.05, fric: 0.5, stat: true });
    // Ramps are static scenery, not counted parts.
    updatePartsHUD();
    tone(520, 0.07, 'square', 0.08);
    return b;
  } else if (id === 'pin') {
    b = makeBody({ shape: 'box', x, y, w: 46, h: 46, angle: ghostAngle, color: '#8d99ae', rest: 0.1, fric: 0.8, stat: true });
    updatePartsHUD();
    tone(520, 0.07, 'square', 0.08);
    return b;
  } else if (id === 'wreck') {
    b = makeBody({ shape: 'circle', x, y: 60, r: 44, color: '#5b5470', rest: 0.2, fric: 0.5 });
    b.vx = (x < W / 2 ? 1 : -1) * 120;
    b.peakY = 60;
  }
  if (b) {
    addPart(b);
    burst(x, y, 6, '#ffffff', 90);
    tone(700, 0.06, 'square', 0.07);
    updatePartsHUD();
  }
  return b;
}
function bodyAt(x, y) {
  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i];
    if (b.stat && b.label === 'ground') continue;
    if (b.shape === 'circle') {
      if (Math.hypot(x - b.x, y - b.y) <= b.r + 4) return b;
    } else {
      const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
      const lx = (x - b.x) * c - (y - b.y) * s, ly = (x - b.x) * s + (y - b.y) * c;
      if (Math.abs(lx) <= b.w / 2 + 4 && Math.abs(ly) <= b.h / 2 + 4) return b;
    }
  }
  return null;
}
function eraseAt(x, y) {
  const b = bodyAt(x, y);
  if (b && !b.stat) { burst(b.x, b.y, 10, '#ff9d9d', 150); removeBody(b); tone(240, 0.09, 'square', 0.08); updatePartsHUD(); }
}
function spawnCar(x, y) {
  const chassis = makeBody({ shape: 'box', x, y, w: 130, h: 34, color: '#2f9e6e', rest: 0.15, fric: 0.6 });
  const w1 = makeBody({ shape: 'circle', x: x - 44, y: y + 26, r: 26, color: '#22262e', rest: 0.25, fric: 0.95, motor: true });
  const w2 = makeBody({ shape: 'circle', x: x + 44, y: y + 26, r: 26, color: '#22262e', rest: 0.25, fric: 0.95, motor: true });
  addPart(chassis); addPart(w1); addPart(w2);
  addJoint(chassis, -44, 12, w1, 0, 0);
  addJoint(chassis, 44, 12, w2, 0, 0);
  updatePartsHUD();
  return { chassis, w1, w2 };
}

// Starter scene: a tower, a bridge, a car and balls ready to roll.
function buildDemoScene() {
  clearParts();
  const rng = mulberry32(20261129);
  // Tower of blocks on the left-center.
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 3 - (row % 2); col++) {
      const b = makeBody({ shape: 'box', x: 560 + col * 64 - (row % 2) * 32, y: FLOOR_Y - 31 - row * 64, w: 62, h: 62, color: PART_COLORS[(row + col) % PART_COLORS.length], rest: 0.1, fric: 0.7 });
      addPart(b);
    }
  }
  // Sloped beam bridge from the tower top down to the shorter stack.
  const beam = makeBody({ shape: 'box', x: 784, y: FLOOR_Y - 250, w: 240, h: 20, angle: 0.588, color: '#7fa8c9', rest: 0.1, fric: 0.65 });
  addPart(beam);
  for (let row = 0; row < 3; row++) {
    const b = makeBody({ shape: 'box', x: 880, y: FLOOR_Y - 31 - row * 64, w: 62, h: 62, color: PART_COLORS[(row + 2) % PART_COLORS.length], rest: 0.1, fric: 0.7 });
    addPart(b);
  }
  // Balls at the top of the fixed ramp, ready to roll.
  for (let i = 0; i < 3; i++) {
    const b = makeBody({ shape: 'circle', x: 120 + i * 52, y: FLOOR_Y - 150 - i * 8, r: 24, color: ['#e14b4b', '#ffd23e', '#7ee0ff'][i], rest: 0.55, fric: 0.4 });
    addPart(b);
  }
  spawnCar(340, FLOOR_Y - 60);
  if (star) { star.x = 1130; star.y = FLOOR_Y - 106; star.vx = 0; star.vy = 0; star.seated = true; star.scored = false; star.peakY = star.y; }
  updatePartsHUD();
  showBanner('Demo build ready', 'Drive the car with A / D, or smash the tower with the wrecking ball (key 8).');
}

// ---------- rendering ----------
const clouds = [];
for (let i = 0; i < 6; i++) clouds.push({ x: 80 + i * 210, y: 46 + (i % 3) * 42, s: 0.8 + (i % 3) * 0.25, v: 6 + i * 2 });

function drawBody(b) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  if (b.shape === 'circle') {
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
    ctx.fillStyle = b.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.stroke();
    if (b.label === 'star') {
      // Golden star on the ball.
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? b.r * 0.85 : b.r * 0.38;
        const a = -Math.PI / 2 + i * Math.PI / 5;
        ctx[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    } else {
      // Hub and spoke so spin is visible.
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(b.r * 0.85, 0);
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = b.color;
    ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
    if (b.label === 'pedestal') {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(-b.w / 2 + 5, -b.h / 2 + 4, b.w - 10, 5);
    } else if (b.w >= 60 && b.h >= 20) {
      // Wood grain / plank lines.
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-b.w / 2 + 6, 0); ctx.lineTo(b.w / 2 - 6, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -b.h / 2 + 5); ctx.lineTo(0, b.h / 2 - 5);
      ctx.stroke();
    }
  }
  ctx.restore();
}
function render() {
  ctx.save();
  if (shake > 0.3) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  // Sky.
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#6fb7e8');
  sky.addColorStop(0.65, '#a5d6f2');
  sky.addColorStop(1, '#d9edf9');
  ctx.fillStyle = sky;
  ctx.fillRect(-12, -12, W + 24, H + 24);
  // Sun.
  ctx.beginPath(); ctx.arc(1120, 78, 42, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe27a'; ctx.fill();
  ctx.beginPath(); ctx.arc(1120, 78, 54, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,226,122,0.3)'; ctx.fill();
  // Clouds drift slowly.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const c of clouds) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 46 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + 34 * c.s, c.y + 4, 34 * c.s, 13 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant hills.
  ctx.fillStyle = '#7fb069';
  ctx.beginPath();
  ctx.moveTo(0, FLOOR_Y);
  ctx.quadraticCurveTo(240, FLOOR_Y - 130, 520, FLOOR_Y);
  ctx.quadraticCurveTo(760, FLOOR_Y - 90, 1020, FLOOR_Y);
  ctx.quadraticCurveTo(1160, FLOOR_Y - 60, 1280, FLOOR_Y);
  ctx.lineTo(1280, FLOOR_Y); ctx.closePath(); ctx.fill();
  // Ground.
  ctx.fillStyle = '#5d8a4a';
  ctx.fillRect(-12, FLOOR_Y, W + 24, H - FLOOR_Y + 12);
  ctx.fillStyle = '#6fa055';
  ctx.fillRect(-12, FLOOR_Y, W + 24, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  for (let x = 20; x < W; x += 90) ctx.fillRect(x, FLOOR_Y + 26, 34, 4);
  // Star pedestal glow and label.
  ctx.fillStyle = 'rgba(255,210,62,0.18)';
  ctx.beginPath(); ctx.arc(1130, FLOOR_Y - 110, 74, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a2b12';
  ctx.font = 'bold 13px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('KNOCK THE STAR DOWN  +500', 1130, FLOOR_Y - 168);
  // Joints as steel rods.
  ctx.strokeStyle = '#2b2f38';
  ctx.lineWidth = 5;
  for (const j of joints) {
    const ca = Math.cos(j.a.angle), sa = Math.sin(j.a.angle);
    const cb = Math.cos(j.b.angle), sb = Math.sin(j.b.angle);
    ctx.beginPath();
    ctx.moveTo(j.a.x + j.ax * ca - j.ay * sa, j.a.y + j.ax * sa + j.ay * ca);
    ctx.lineTo(j.b.x + j.bx * cb - j.by * sb, j.b.y + j.bx * sb + j.by * cb);
    ctx.stroke();
  }
  for (const b of bodies) {
    if (b.label === 'wall') continue;
    drawBody(b);
  }
  // Particles.
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
  // Ghost preview of the part about to be placed.
  if (mouse.inside && tool && tool.id !== 'eraser' && !shotMode) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.translate(mouse.x, mouse.y);
    ctx.rotate(ghostAngle);
    ctx.fillStyle = tool.color;
    if (tool.id === 'ball' || tool.id === 'wheel' || tool.id === 'wreck') {
      ctx.beginPath(); ctx.arc(0, 0, tool.id === 'wreck' ? 44 : tool.id === 'wheel' ? 30 : 24, 0, Math.PI * 2); ctx.fill();
    } else if (tool.id === 'beam') ctx.fillRect(-75, -10, 150, 20);
    else if (tool.id === 'ramp') ctx.fillRect(-85, -8, 170, 16);
    else if (tool.id === 'pin') ctx.fillRect(-23, -23, 46, 46);
    else ctx.fillRect(-31, -31, 62, 62);
    ctx.restore();
  }
  // Score flash text, kept clear of the banner at the top.
  if (lastScoreText && bannerTimer <= 0) {
    ctx.font = 'bold 20px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#3a2b12';
    ctx.fillText(lastScoreText, W / 2 + 2, 202);
    ctx.fillStyle = '#ffd23e';
    ctx.fillText(lastScoreText, W / 2, 200);
  }
  ctx.restore();
}

// ---------- input ----------
function canvasPos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
}
cv.addEventListener('mousemove', (e) => { const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; mouse.inside = true; });
cv.addEventListener('mouseleave', () => { mouse.inside = false; });
cv.addEventListener('mousedown', (e) => {
  audio();
  const p = canvasPos(e);
  if (e.button === 2) { eraseAt(p.x, p.y); return; }
  if (tool.id === 'eraser') eraseAt(p.x, p.y);
  else if (tool.id === 'wreck') spawnAt('wreck', p.x, p.y);
  else if (tool.id === 'ramp' || tool.id === 'pin') spawnAt(tool.id, p.x, p.y);
  else spawnAt(tool.id, p.x, p.y);
});
cv.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); doAction('freeze'); }
  else if (k >= '1' && k <= '8') selectTool(TOOLS[Number(k) - 1].id);
  else if (k === 'r') { ghostAngle += Math.PI / 12; }
  else if (k === 'c') doAction('clear');
  else if (k === 'b') doAction('demo');
  else if (k === 'h') doAction('help');
  else if (k === 'm') doAction('sound');
  else if (k === 'g') spawnAt('wreck', mouse.x, mouse.y);
  else if (k === 'a' || k === 'arrowleft') drive = -1;
  else if (k === 'd' || k === 'arrowright') drive = 1;
  else if (k === 'w' || k === 'arrowup') {
    for (const b of bodies) if (b.motor && !b.stat) b.vy -= 260;
  }
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if ((k === 'a' || k === 'arrowleft') && drive === -1) drive = 0;
  if ((k === 'd' || k === 'arrowright') && drive === 1) drive = 0;
});

// ---------- deterministic screenshot scenes ----------
function stepN(n) { for (let i = 0; i < n; i++) stepWorld(DT); }
function setCaption(text) {
  elCaption.textContent = text;
  elCaption.style.display = 'block';
}
function sceneMotion() {
  // Bridge, rolling balls, a driving wheel: built parts in motion.
  clearParts();
  // Three stone supports with level beams resting exactly on their tops.
  makeBody({ shape: 'box', x: 380, y: FLOOR_Y - 60, w: 90, h: 120, stat: true, color: '#8d99ae', label: 'pedestal' });
  makeBody({ shape: 'box', x: 610, y: FLOOR_Y - 60, w: 90, h: 120, stat: true, color: '#8d99ae', label: 'pedestal' });
  makeBody({ shape: 'box', x: 860, y: FLOOR_Y - 60, w: 90, h: 120, stat: true, color: '#8d99ae', label: 'pedestal' });
  const b1 = makeBody({ shape: 'box', x: 500, y: FLOOR_Y - 130, w: 240, h: 20, angle: 0, color: '#7fa8c9' });
  const b2 = makeBody({ shape: 'box', x: 720, y: FLOOR_Y - 130, w: 240, h: 20, angle: 0, color: '#7fa8c9' });
  const b3 = makeBody({ shape: 'box', x: 500, y: FLOOR_Y - 171, w: 62, h: 62, color: '#e07b39' });
  addPart(b1); addPart(b2); addPart(b3);
  // Balls at the top of the fixed ramp, rolling down to the right.
  for (let i = 0; i < 3; i++) {
    const ball = makeBody({ shape: 'circle', x: 70 + i * 46, y: FLOOR_Y - 168 - i * 4, r: 24, color: ['#e14b4b', '#ffd23e', '#7ee0ff'][i], rest: 0.55 });
    ball.vx = 50 + i * 25;
    addPart(ball);
  }
  const wheel = makeBody({ shape: 'circle', x: 1020, y: FLOOR_Y - 40, r: 30, color: '#3a3f4a', rest: 0.3, fric: 0.9, motor: true });
  wheel.vx = -160; wheel.av = -5;
  addPart(wheel);
  stepN(75);
  updatePartsHUD();
  setCaption('Built parts in motion: beam bridge, rolling balls and a wheel');
}
function sceneCollapse() {
  // Tall tower smashed by a wrecking ball, captured mid-topple.
  clearParts();
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 2; col++) {
      const b = makeBody({ shape: 'box', x: 700 + col * 64, y: FLOOR_Y - 31 - row * 64, w: 62, h: 62, color: PART_COLORS[(row + col) % PART_COLORS.length], rest: 0.08, fric: 0.7 });
      addPart(b);
    }
  }
  const cap = makeBody({ shape: 'box', x: 732, y: FLOOR_Y - 480, w: 200, h: 20, color: '#7fa8c9' });
  addPart(cap);
  const wreck = makeBody({ shape: 'circle', x: 480, y: 300, r: 44, color: '#5b5470', rest: 0.2 });
  wreck.vx = 620; wreck.vy = 60;
  addPart(wreck);
  stepN(42);
  updatePartsHUD();
  setCaption('Mid-collapse: the wrecking ball smashes a 7-storey tower');
}
function sceneFlight() {
  // A player-built car flies off the ramp: toolbar plus mid-flight vehicle.
  clearParts();
  const car = spawnCar(360, FLOOR_Y - 60);
  car.chassis.vx = 540; car.chassis.vy = -640; car.chassis.av = 0.25;
  car.w1.vx = 540; car.w1.vy = -640;
  car.w2.vx = 540; car.w2.vy = -640;
  const ball = makeBody({ shape: 'circle', x: 700, y: 200, r: 24, color: '#e14b4b', rest: 0.55 });
  ball.vx = 200; ball.vy = 100;
  addPart(ball);
  stepN(28);
  updatePartsHUD();
  setCaption('Build toolbar below: a player-built car mid-flight off the ramp');
}
function sceneResult() {
  // The payoff: star knocked down, score banner, rubble, a house still standing.
  clearParts();
  score = 500;
  elScore.textContent = '500';
  if (star) { star.x = 1060; star.y = FLOOR_Y - 28; star.vx = 0; star.vy = 0; star.angle = 0.6; star.seated = false; star.scored = true; }
  // Rubble pile where the tower stood: a neat 3x3 stack that settles in place.
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const b = makeBody({ shape: 'box', x: 560 + col * 64, y: FLOOR_Y - 31 - row * 64, w: 62, h: 62, angle: (row + col) % 2 === 0 ? 0.06 : -0.05, color: PART_COLORS[(row * 3 + col) % PART_COLORS.length], rest: 0.1, fric: 0.7 });
      addPart(b);
    }
  }
  // A small house that survived, built from blocks and a beam roof, clear of the rubble.
  const h1 = makeBody({ shape: 'box', x: 950, y: FLOOR_Y - 31, w: 62, h: 62, color: '#e07b39' });
  const h2 = makeBody({ shape: 'box', x: 1012, y: FLOOR_Y - 31, w: 62, h: 62, color: '#5f9e6a' });
  const h3 = makeBody({ shape: 'box', x: 981, y: FLOOR_Y - 93, w: 62, h: 62, color: '#e8a33d' });
  const roof = makeBody({ shape: 'box', x: 981, y: FLOOR_Y - 134, w: 170, h: 20, angle: 0, color: '#7fa8c9' });
  addPart(h1); addPart(h2); addPart(h3); addPart(roof);
  stepN(60);
  updatePartsHUD();
  showBanner('STAR KNOCKED DOWN! +500', 'The tower is rubble, the little house still stands.');
  setCaption('Visible result: star knocked down, +500 points, rubble and a standing house');
}

// ---------- main loop ----------
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) { elBanner.style.display = 'none'; lastScoreText = ''; } }
  for (const c of clouds) { c.x += c.v * dt; if (c.x > W + 80) c.x = -80; }
  if (!frozen && !shotMode) {
    acc += dt;
    while (acc >= DT) { stepWorld(DT); acc -= DT; }
  }
  render();
  if (!shotMode) requestAnimationFrame(frame);
}

// ---------- boot ----------
buildWorld();
spawnStar(1130, FLOOR_Y - 106);
buildToolbar();
buildDemoScene();
updatePartsHUD();
showBanner('Welcome to Tumbleworks', 'Build with the toolbar, drive with A / D, smash with the wrecking ball.');

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) {
  shotMode = shot;
  elHelp.style.display = 'none';
  if (shot === '1') sceneMotion();
  else if (shot === '2') sceneCollapse();
  else if (shot === '3') sceneFlight();
  else if (shot === '4') sceneResult();
  render();
  window.__shotReady = true;
} else {
  requestAnimationFrame(frame);
}
