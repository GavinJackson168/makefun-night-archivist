// The Night Archivist — a one-room point-and-click escape game.
// Single offline static page: Canvas 2D, hand-drawn scene, synthesised
// WebAudio, no libraries, no network requests. Original art, names, sounds.
//
// Puzzle chain (all clued inside the room):
//   1. A brass key glints under the curled corner of the rug.
//   2. The brass key opens the locked desk drawer -> UV torch + archivist's note.
//   3. The UV torch on the great wall map reveals hidden digits (also hinted
//      in plain sight by the map's printed coordinates, 47°N — 19°E).
//   4. The safe keypad takes the code -> iron door key inside.
//   5. The iron key opens the door padlock; slide the deadbolt; dawn.
//
// ?shot=1..4  deterministic scenes for screenshots
// ?demo=1     auto-solve demonstration (also used as a logic self-test)

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const DEMO = params.has('demo');

// ---------- deterministic pseudo-random (stable art between frames) ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------- state ----------
const S = {};
function resetState() {
  Object.assign(S, {
    started: false, won: false, muted: false,
    hasBrass: false, drawerOpen: false, hasUV: false, hasNote: false,
    uvRevealed: false, safeOpen: false, hasIron: false,
    padlockOpen: false, deadboltOpen: false, doorOpen: false,
    keypadOpen: false, keypadEntry: '', keypadShake: 0, keypadFlash: 0,
    selected: null, hover: null, focusIdx: -1,
    moves: 0, hints: 0, startAt: 0, elapsed: 0, frozenTime: null,
    message: 'Locked in. The archive door is chained, padlocked and bolted — and dawn is coming.',
    message2: 'Look around. Hover to see what things are; click to examine.',
    anim: { drawer: 0, safe: 0, door: 0, rug: 0, book: 0, glow: 0 },
    toast: null, toastAt: 0,
  });
}
resetState();

const ITEMS = {
  brass: { name: 'Brass key', desc: 'Small, warm from the rug. Stamped with a tiny drawer.' },
  uv:    { name: 'UV torch', desc: 'A violet torch. Some inks only speak in this light.' },
  note:  { name: "Archivist's note", desc: '“The map remembers what moonlight wrote. Shine violet on the coast.”' },
  iron:  { name: 'Iron door key', desc: 'Heavy and cold. It wants the padlock on the archive door.' },
};
function inventory() {
  const inv = [];
  if (S.hasBrass) inv.push('brass');
  if (S.hasUV) inv.push('uv');
  if (S.hasNote) inv.push('note');
  if (S.hasIron) inv.push('iron');
  return inv;
}
function say(m1, m2 = '') { S.message = m1; S.message2 = m2; }
function toast(text) { S.toast = text; S.toastAt = performance.now(); }

// ---------- audio (synthesised, lazy) ----------
let AC = null;
function audio() {
  if (S.muted || SHOT) return null;
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(freq, t0, dur, type = 'sine', gain = 0.12, slide = 0) {
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, ac.currentTime + t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), ac.currentTime + t0 + dur);
  g.gain.setValueAtTime(0, ac.currentTime + t0);
  g.gain.linearRampToValueAtTime(gain, ac.currentTime + t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t0 + dur);
  o.connect(g).connect(ac.destination); o.start(ac.currentTime + t0); o.stop(ac.currentTime + t0 + dur + 0.05);
}
const sfx = {
  click:  () => tone(660, 0, 0.07, 'triangle', 0.06),
  pick:   () => { tone(880, 0, 0.12, 'sine', 0.1); tone(1318, 0.08, 0.18, 'sine', 0.09); },
  unlock: () => { tone(220, 0, 0.09, 'square', 0.05); tone(440, 0.09, 0.1, 'triangle', 0.1); tone(880, 0.18, 0.22, 'sine', 0.1); },
  deny:   () => { tone(196, 0, 0.16, 'sawtooth', 0.05); tone(185, 0.14, 0.22, 'sawtooth', 0.05); },
  beep:   (n) => tone(520 + n * 40, 0, 0.08, 'sine', 0.07),
  creak:  () => tone(140, 0, 0.5, 'sawtooth', 0.03, 90),
  reveal: () => { tone(1046, 0, 0.3, 'sine', 0.08); tone(1568, 0.12, 0.4, 'sine', 0.07); },
  win:    () => [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.14, 0.55, 'triangle', 0.11)),
  purr:   () => { for (let i = 0; i < 6; i++) tone(72, i * 0.11, 0.09, 'sine', 0.09); },
};

// ---------- hotspots ----------
const HOTSPOTS = [
  { id: 'books',  label: 'Bookshelf — atlases & tide tables', x: 40,  y: 84,  w: 244, h: 452 },
  { id: 'window', label: 'Arched window — moon over the rooftops', x: 322, y: 80, w: 146, h: 252 },
  { id: 'map',    label: 'The great wall map — 47°N, 19°E', x: 496, y: 88, w: 362, h: 268 },
  { id: 'clock',  label: 'Wall clock — stopped at 4:47', x: 884, y: 78, w: 96, h: 96 },
  { id: 'globe',  label: 'Brass globe', x: 392, y: 336, w: 96, h: 108 },
  { id: 'desk',   label: 'Writing desk — charts & ink', x: 512, y: 392, w: 210, h: 92 },
  { id: 'drawer', label: 'Desk drawer — locked', x: 600, y: 486, w: 226, h: 96 },
  { id: 'lamp',   label: 'Reading lamp', x: 742, y: 330, w: 84, h: 130 },
  { id: 'safe',   label: 'Iron safe — dial & keypad', x: 860, y: 398, w: 128, h: 200 },
  { id: 'door',   label: 'Archive door — chain, padlock, deadbolt', x: 1012, y: 74, w: 214, h: 524 },
  { id: 'rug',    label: 'Worn rug — one corner curls up', x: 430, y: 556, w: 380, h: 62 },
  { id: 'cat',    label: 'Miso, the archive cat', x: 300, y: 540, w: 118, h: 66 },
];
const hs = id => HOTSPOTS.find(h => h.id === id);
function hotspotAt(x, y) {
  // later entries win (rug/cat overlap the floor in front of furniture)
  for (let i = HOTSPOTS.length - 1; i >= 0; i--) {
    const h = HOTSPOTS[i];
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}

// ---------- puzzle logic ----------
const CODE = '4719';
function act(id) {
  if (!S.started || S.won) return;
  S.moves++;
  const sel = S.selected;
  switch (id) {
    case 'rug':
      if (!S.hasBrass) {
        S.hasBrass = true; sfx.pick(); toast('+ Brass key');
        say('Under the curled rug corner: a small brass key, glinting in the lamplight.',
            'It is stamped with a tiny drawer. Added to your inventory.');
      } else { sfx.click(); say('Just dust and a cat-shaped dent in the rug now.', 'Miso approves of your thoroughness.'); }
      break;
    case 'books':
      S.anim.book = 1; sfx.click();
      if (!S.hasUV) say('Atlases, tide tables, a cookbook shelved by mistake…', 'Nothing here unlocks anything. The desk drawer, though, is locked.');
      else say('“Coasts of the Violet Hour” — the spine is worn exactly where a thumb would rest.', 'Someone read this one often, by strange light.');
      break;
    case 'window':
      sfx.click();
      say('Moonlight, rooftops, and the first grey hint of dawn in the east.',
          'The window is barred with elegant, immovable brass. The door it is.');
      break;
    case 'clock':
      sfx.click();
      say('The clock stopped at 4:47 — the minute the old archivist retired.',
          'Its hands have pointed at the same numbers for years. 4… 7…');
      break;
    case 'globe':
      sfx.click();
      say('You spin the globe. It settles, as always, with the archive at 47°N, 19°E facing you.',
          'A coastline is circled in faded violet ink.');
      break;
    case 'desk':
      sfx.click();
      say('Charts, a cold cup of tea, and a magnifying glass over the harbour mouth.',
          S.drawerOpen ? 'The drawer below hangs open.' : 'Below the desktop: one drawer, locked.');
      break;
    case 'lamp':
      sfx.click();
      say('Warm, steady lamplight — good for reading, useless for secrets.',
          'Some inks need a different colour of light entirely.');
      break;
    case 'cat':
      sfx.purr();
      say('Miso opens one eye, judges your escape plan, and goes back to sleep.',
          'She has escaped this room a hundred times. She is not telling.');
      break;
    case 'drawer':
      if (S.drawerOpen) {
        sfx.click();
        say('The drawer holds string, sealing wax, and the smell of violet ink.', 'You already took what mattered.');
      } else if (S.hasBrass && (sel === 'brass' || sel === null)) {
        S.drawerOpen = true; S.hasUV = true; S.hasNote = true; S.selected = null;
        sfx.unlock(); toast('+ UV torch   + Archivist’s note');
        say('The brass key turns. Inside: a UV torch and a note in violet ink.',
            '“The map remembers what moonlight wrote. Shine violet on the coast.”');
      } else {
        sfx.deny();
        say('Locked. A small brass keyhole, polished bright by years of thumbs.',
            'Keys in this room tend to hide in plain sight — low down, near the floor.');
      }
      break;
    case 'map':
      if (S.uvRevealed) {
        sfx.click();
        say('In violet light the coast spells it out: 4 – 7 – 1 – 9.',
            'Four digits. The safe keypad is waiting.');
      } else if (S.hasUV && (sel === 'uv' || sel === null)) {
        S.uvRevealed = true; S.selected = null; sfx.reveal(); toast('Hidden digits revealed: 4 · 7 · 1 · 9');
        say('The UV torch wakes the map: glowing digits surface along the coast — 4, 7, 1, 9.',
            'Hidden in plain sight all along, beside the printed 47°N — 19°E.');
      } else if (S.hasUV) {
        sfx.click(); say('The coast is circled in faded violet ink.', 'Try the UV torch on it — select it in your inventory.');
      } else {
        sfx.click();
        say('The great map of the Meridian coast. Printed in the corner: 47°N — 19°E.',
            'A stretch of coastline is circled in ink that looks… unfinished.');
      }
      break;
    case 'safe':
      if (S.safeOpen) {
        sfx.click();
        say('The safe is empty except for a velvet cushion shaped like a key.', 'You have what it guarded.');
      } else {
        S.keypadOpen = true; S.keypadEntry = ''; sfx.click();
        say('The safe keypad blinks awake. Four digits.',
            S.uvRevealed ? 'The map gave you: 4 – 7 – 1 – 9.' : 'Somewhere in this room, four digits are hiding.');
      }
      break;
    case 'door':
      if (S.doorOpen) break;
      if (!S.padlockOpen) {
        if (S.hasIron && (sel === 'iron' || sel === null)) {
          S.padlockOpen = true; S.selected = null; sfx.unlock(); toast('Padlock open — one lock left');
          say('The iron key turns with a deep, satisfying clunk. The padlock falls open.',
              'The chain slackens. Only the deadbolt remains — slide it.');
        } else {
          sfx.deny();
          say('Chain, padlock, deadbolt. The padlock wants a heavy iron key.',
              'Heavy keys live in heavy places. That safe, for instance.');
        }
      } else if (!S.deadboltOpen) {
        S.deadboltOpen = true; S.doorOpen = true; sfx.creak(); setTimeout(() => sfx.win(), 450);
        win();
      }
      break;
  }
}
function pressKey(d) {
  if (!S.keypadOpen || S.safeOpen) return;
  if (d === 'C') { S.keypadEntry = ''; sfx.click(); return; }
  if (d === '⌫') { S.keypadEntry = S.keypadEntry.slice(0, -1); sfx.click(); return; }
  if (d === '↵') { submitCode(); return; }
  if (S.keypadEntry.length >= 4) return;
  S.keypadEntry += d; sfx.beep(Number(d) || 0);
  if (S.keypadEntry.length === 4) setTimeout(submitCode, 260);
}
function submitCode() {
  if (S.keypadEntry === CODE) {
    S.safeOpen = true; S.hasIron = true; S.keypadFlash = 1; S.moves++;
    sfx.unlock(); toast('+ Iron door key');
    say('The safe sighs open. On a velvet cushion: the heavy iron door key.',
        'One padlock stands between you and the morning.');
    setTimeout(() => { S.keypadOpen = false; }, SHOT ? 0 : 900);
  } else {
    S.keypadShake = 1; sfx.deny();
    say('The keypad buzzes red. Wrong code.', 'Four digits, hidden in this room — think coastlines and coordinates.');
    S.keypadEntry = '';
  }
}
function hint() {
  if (!S.started || S.won) return;
  S.hints++; sfx.click();
  if (!S.hasBrass) say('Hint: something small and brass glints low down, where the rug curls.', 'Click the rug.');
  else if (!S.drawerOpen) say('Hint: the brass key fits the desk drawer.', 'Click the drawer (bottom right of the desk).');
  else if (!S.uvRevealed) say('Hint: shine the UV torch on the great wall map.', 'Select the torch in your inventory, then click the map — or just click the map.');
  else if (!S.safeOpen) say('Hint: the safe keypad takes the map’s digits: 4-7-1-9.', 'Click the safe and type the code.');
  else if (!S.padlockOpen) say('Hint: the iron key opens the door padlock.', 'Click the door.');
  else say('Hint: slide the deadbolt. Dawn is right there.', 'Click the door once more.');
}
function elapsedNow() {
  if (S.frozenTime != null) return S.frozenTime;
  if (!S.started) return 0;
  return S.won ? S.elapsed : (performance.now() - S.startAt) / 1000;
}
function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function win() {
  S.won = true;
  S.elapsed = S.frozenTime != null ? S.frozenTime : (performance.now() - S.startAt) / 1000;
  say('The deadbolt slides. Dawn pours in. You are out — with the map, and the morning.',
      `Escaped in ${fmtTime(S.elapsed)} · ${S.moves} moves · ${S.hints} hints. Miso follows, unbothered.`);
  try {
    const best = Number(localStorage.getItem('night-archivist-best') || 0);
    if (!best || S.elapsed < best) localStorage.setItem('night-archivist-best', String(Math.floor(S.elapsed)));
  } catch { /* storage unavailable: fine */ }
}
function startGame() {
  if (S.started) return;
  S.started = true; S.startAt = performance.now(); sfx.click();
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function fillRR(x, y, w, h, r, style) { rr(x, y, w, h, r); ctx.fillStyle = style; ctx.fill(); }
function grad(x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function radial(x, y, r0, r1, stops) {
  const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function text(str, x, y, size, color, align = 'left', weight = 600, font = 'Georgia, "Times New Roman", serif') {
  ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(str, x, y);
}
function shadowEllipse(x, y, rx, ry, a = 0.35) {
  ctx.save(); ctx.fillStyle = `rgba(4,10,18,${a})`;
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}
function woodPanel(x, y, w, h, base, dark) {
  fillRR(x, y, w, h, 4, grad(x, y, x, y + h, [[0, base], [1, dark]]));
  ctx.save(); rr(x, y, w, h, 4); ctx.clip();
  ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1;
  const r = rng(Math.floor(x * 7 + y * 13));
  for (let i = 0; i < h / 9; i++) {
    ctx.beginPath();
    const yy = y + 4 + i * 9 + r() * 3;
    ctx.moveTo(x, yy);
    for (let xx = x; xx <= x + w; xx += 24) ctx.lineTo(xx, yy + Math.sin(xx * 0.05 + i) * 1.6);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.5; rr(x, y, w, h, 4); ctx.stroke();
}

// ---------- the room ----------
function drawRoom(t) {
  // wall
  ctx.fillStyle = grad(0, 52, 0, 628, [[0, '#1d3a4d'], [0.55, '#17303f'], [1, '#12242f']]);
  ctx.fillRect(0, 52, W, 576);
  // wall panelling
  ctx.strokeStyle = 'rgba(190,220,235,.07)'; ctx.lineWidth = 2;
  for (let x = 24; x < W; x += 128) { ctx.strokeRect(x, 70, 104, 400); }
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(0, 470, W, 6); // dado rail shadow
  ctx.fillStyle = '#2a4a5c'; ctx.fillRect(0, 464, W, 5);
  // floor
  ctx.fillStyle = grad(0, 520, 0, 628, [[0, '#4a3421'], [1, '#2e1f13']]);
  ctx.fillRect(0, 520, W, 108);
  const fr = rng(42);
  for (let i = 0; i < 26; i++) {
    const x = i * 52 - 20;
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 90, 520); ctx.lineTo(x, 628); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,210,150,.05)';
    ctx.beginPath(); ctx.moveTo(x + 94, 520); ctx.lineTo(x + 4, 628); ctx.stroke();
    if (fr() > 0.5) { ctx.fillStyle = 'rgba(0,0,0,.15)'; ctx.fillRect(x + 30, 540 + fr() * 70, 40, 3); }
  }
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 518, W, 4);
  drawRug(t);
  drawBookshelf(t);
  drawWindow(t);
  drawMap(t);
  drawClock(t);
  drawSafe(t);
  drawDoor(t);
  drawDesk(t);
  drawCat(t);
  // lamp glow over everything (warm pool vs blue night)
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = radial(782, 392, 10, 430, [[0, 'rgba(255,190,90,.34)'], [0.5, 'rgba(255,160,70,.12)'], [1, 'rgba(255,140,50,0)']]);
  ctx.fillRect(330, 52, 900, 576);
  ctx.fillStyle = radial(392, 190, 10, 330, [[0, 'rgba(150,190,255,.20)'], [1, 'rgba(120,170,255,0)']]);
  ctx.fillRect(60, 52, 660, 500);
  ctx.restore();
  // vignette
  ctx.fillStyle = radial(640, 340, 420, 900, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(2,6,12,.5)']]);
  ctx.fillRect(0, 52, W, 576);
  // dust motes in lamplight
  ctx.save(); ctx.fillStyle = 'rgba(255,225,170,.5)';
  const dr = rng(7);
  for (let i = 0; i < 26; i++) {
    const bx = 560 + dr() * 460, by = 300 + dr() * 260;
    const x = bx + Math.sin(t * 0.0004 + i * 1.7) * 9, y = by + Math.cos(t * 0.0003 + i) * 7;
    ctx.globalAlpha = 0.12 + 0.2 * (0.5 + 0.5 * Math.sin(t * 0.001 + i * 2.3));
    ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawRug(t) {
  shadowEllipse(640, 604, 300, 30, 0.4);
  ctx.save();
  ctx.beginPath(); ctx.ellipse(640, 592, 292, 34, 0, 0, Math.PI * 2);
  ctx.fillStyle = grad(348, 558, 932, 626, [[0, '#6e2434'], [0.5, '#7d2b3d'], [1, '#571c2a']]); ctx.fill();
  ctx.clip();
  ctx.strokeStyle = 'rgba(232,196,124,.75)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(640, 592, 272, 27, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(232,196,124,.4)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(640, 592, 238, 20, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(232,196,124,.5)';
  for (let i = -6; i <= 6; i++) {
    const x = 640 + i * 42;
    ctx.save(); ctx.translate(x, 592); ctx.rotate(Math.PI / 4);
    ctx.fillRect(-5, -5, 10, 10); ctx.restore();
  }
  ctx.restore();
  // curled corner (the clue, in plain sight) + brass glint
  const lift = S.hasBrass ? 4 : 13 + Math.sin(t * 0.002) * 1.5;
  ctx.beginPath();
  ctx.moveTo(392, 606); ctx.quadraticCurveTo(430, 606 - lift * 2, 468, 600);
  ctx.quadraticCurveTo(430, 612, 392, 606); ctx.closePath();
  ctx.fillStyle = '#8a3547'; ctx.fill();
  ctx.strokeStyle = 'rgba(232,196,124,.8)'; ctx.lineWidth = 2; ctx.stroke();
  if (!S.hasBrass) {
    const tw = 0.55 + 0.45 * Math.sin(t * 0.006);
    ctx.save(); ctx.globalAlpha = tw; ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 2.4;
    const gx = 428, gy = 598;
    for (const [dx, dy] of [[0, -11], [0, 11], [-11, 0], [11, 0]]) {
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + dx, gy + dy); ctx.stroke();
    }
    ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(gx, gy, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

const BOOK_COLORS = ['#7a3b2e', '#2e5a6b', '#77683a', '#4a3b63', '#5d6e3a', '#8a5a2b', '#63384a', '#33506e', '#71563a', '#3f6152'];
const BOOK_TITLES = ['TIDES', 'COASTS', 'STARS', 'HARBORS', 'WINDS', 'REEFS', 'CHARTS', 'MOONS', 'RIVERS', 'ISLES'];
function drawBookshelf(t) {
  shadowEllipse(162, 556, 140, 16, 0.45);
  woodPanel(40, 84, 244, 468, '#5a3d24', '#3c2817');
  fillRR(52, 96, 220, 444, 3, '#241708');
  const r = rng(99);
  for (let shelf = 0; shelf < 4; shelf++) {
    const top = 104 + shelf * 112, base = top + 92;
    let x = 60;
    while (x < 252) {
      const bw = 15 + r() * 13, bh = 62 + r() * 28;
      const col = BOOK_COLORS[Math.floor(r() * BOOK_COLORS.length)];
      const lean = (shelf === 1 && x > 210) ? 0.13 : 0;
      ctx.save(); ctx.translate(x + bw / 2, base); ctx.rotate(lean);
      ctx.fillStyle = grad(-bw / 2, -bh, bw / 2, 0, [[0, col], [1, 'rgba(0,0,0,.55)']]);
      ctx.fillRect(-bw / 2, -bh, bw, bh);
      ctx.fillStyle = 'rgba(240,220,170,.85)';
      ctx.fillRect(-bw / 2 + 2, -bh + 7, bw - 4, 2); ctx.fillRect(-bw / 2 + 2, -13, bw - 4, 2);
      if (bw > 21 && r() > 0.35) {
        ctx.save(); ctx.rotate(-Math.PI / 2);
        text(BOOK_TITLES[Math.floor(r() * BOOK_TITLES.length)], bh / 2 - 4, 0, 8.5, 'rgba(245,230,195,.9)', 'center', 700);
        ctx.restore();
      }
      ctx.restore();
      x += bw + 2.5;
      if (r() > 0.93) x += 16; // gap
    }
    // shelf board + occasional prop
    woodPanel(52, base, 220, 10, '#6b4a2c', '#4a3018');
    if (shelf === 0) { // hourglass
      ctx.save(); ctx.translate(248, base - 2);
      ctx.fillStyle = '#c9a35c'; ctx.fillRect(-11, -34, 22, 4); ctx.fillRect(-11, -4, 22, 4);
      ctx.strokeStyle = 'rgba(200,230,255,.8)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-8, -30); ctx.lineTo(8, -30); ctx.lineTo(-8, -8); ctx.lineTo(8, -8); ctx.closePath(); ctx.stroke();
      ctx.fillStyle = '#e8c97a'; ctx.beginPath(); ctx.moveTo(-5, -9); ctx.lineTo(5, -9); ctx.lineTo(0, -16); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    if (shelf === 2) { // stacked horizontal books + candle
      let sy = base;
      for (const [w2, c2] of [[58, '#33506e'], [50, '#7a3b2e'], [42, '#77683a']]) {
        sy -= 11; fillRR(196, sy, w2, 10, 2, c2);
        ctx.fillStyle = 'rgba(245,235,210,.85)'; ctx.fillRect(198, sy + 2, w2 - 6, 6);
      }
    }
  }
  // ladder leaning
  ctx.save(); ctx.strokeStyle = '#7a5636'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(296, 556); ctx.lineTo(262, 150); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(330, 556); ctx.lineTo(296, 150); ctx.stroke();
  ctx.lineWidth = 5;
  for (let i = 0; i < 7; i++) {
    const y = 510 - i * 54, x = 296 - (556 - y) * 0.084;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 34, y); ctx.stroke();
  }
  ctx.restore();
  text('MERIDIAN ARCHIVE', 162, 70, 13, 'rgba(232,212,160,.85)', 'center', 700);
}

function drawWindow(t) {
  const x = 322, y = 80, w = 146, h = 252;
  // curtains
  for (const s of [-1, 1]) {
    ctx.beginPath();
    const cx = s < 0 ? x - 6 : x + w + 6;
    ctx.moveTo(cx, y - 8);
    ctx.quadraticCurveTo(cx + s * 26, y + 90, cx + s * 8, y + h + 16);
    ctx.quadraticCurveTo(cx - s * 14, y + 120, cx - s * 4, y - 8);
    ctx.closePath();
    ctx.fillStyle = grad(cx - 20, y, cx + 20, y, [[0, '#4a2440'], [0.5, '#66314f'], [1, '#3c1c34']]); ctx.fill();
  }
  // arched frame
  ctx.beginPath();
  ctx.moveTo(x, y + h); ctx.lineTo(x, y + 62); ctx.arc(x + w / 2, y + 62, w / 2, Math.PI, 0); ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fillStyle = grad(x, y, x, y + h, [[0, '#0d2242'], [0.6, '#14304f'], [1, '#1d4258']]); ctx.fill();
  ctx.save(); ctx.clip();
  // stars
  const r = rng(1234);
  for (let i = 0; i < 70; i++) {
    const sx = x + r() * w, sy = y + r() * h * 0.8;
    ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(t * 0.001 + i * 1.31));
    ctx.fillStyle = '#eaf2ff'; ctx.fillRect(sx, sy, 1.8, 1.8);
  }
  ctx.globalAlpha = 1;
  // moon + halo
  ctx.fillStyle = radial(x + 102, y + 66, 8, 66, [[0, 'rgba(240,246,255,.55)'], [1, 'rgba(240,246,255,0)']]);
  ctx.fillRect(x, y, w, 150);
  ctx.fillStyle = '#f2ecd8'; ctx.beginPath(); ctx.arc(x + 102, y + 66, 21, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(190,185,160,.55)';
  for (const [dx, dy, rr2] of [[-7, -4, 4.5], [6, 7, 3.4], [2, -11, 2.6]]) {
    ctx.beginPath(); ctx.arc(x + 102 + dx, y + 66 + dy, rr2, 0, Math.PI * 2); ctx.fill();
  }
  // rooftops + lit windows
  ctx.fillStyle = '#0a1a2c';
  ctx.beginPath(); ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + 196); ctx.lineTo(x + 34, y + 176); ctx.lineTo(x + 66, y + 196);
  ctx.lineTo(x + 98, y + 182); ctx.lineTo(x + 126, y + 200); ctx.lineTo(x + w, y + 190); ctx.lineTo(x + w, y + h);
  ctx.closePath(); ctx.fill();
  const r2 = rng(55);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = r2() > 0.35 ? 'rgba(255,205,120,.95)' : 'rgba(120,150,180,.4)';
    ctx.fillRect(x + 8 + r2() * (w - 18), y + 202 + r2() * 40, 5, 7);
  }
  // brass bars + mullions
  ctx.strokeStyle = 'rgba(201,163,92,.9)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(x + w / 2, y - 8); ctx.lineTo(x + w / 2, y + h); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, y + 130); ctx.lineTo(x + w, y + 130); ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(x, y + h); ctx.lineTo(x, y + 62); ctx.arc(x + w / 2, y + 62, w / 2, Math.PI, 0); ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.strokeStyle = '#8a6a3c'; ctx.lineWidth = 7; ctx.stroke();
  ctx.fillStyle = '#5a4023'; ctx.fillRect(x - 12, y + h, w + 24, 10);
  // plant on sill
  ctx.save(); ctx.translate(x + 26, y + h);
  ctx.fillStyle = '#8a4a32'; ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(13, 0); ctx.lineTo(9, -20); ctx.lineTo(-9, -20); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#3f7a4d'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) {
    ctx.beginPath(); ctx.moveTo(0, -18);
    ctx.quadraticCurveTo(Math.sin(a) * 16, -38, Math.sin(a) * 26, -46 + Math.abs(a) * 12); ctx.stroke();
  }
  ctx.restore();
}

function drawMap(t) {
  const x = 496, y = 88, w = 362, h = 268;
  shadowEllipse(x + w / 2, y + h + 8, w / 2, 10, 0.35);
  // parchment with rolled edges
  fillRR(x, y, w, h, 6, grad(x, y, x + w, y + h, [[0, '#e8d5a8'], [0.5, '#dfc896'], [1, '#cdb27e']]));
  ctx.strokeStyle = '#8a6a3c'; ctx.lineWidth = 3; rr(x, y, w, h, 6); ctx.stroke();
  ctx.fillStyle = '#b99a62';
  ctx.fillRect(x - 5, y - 7, w + 10, 12); ctx.fillRect(x - 5, y + h - 5, w + 10, 12);
  ctx.fillStyle = '#7a5c30';
  ctx.beginPath(); ctx.arc(x - 5, y - 1, 7, 0, Math.PI * 2); ctx.arc(x + w + 5, y - 1, 7, 0, Math.PI * 2);
  ctx.arc(x - 5, y + h + 1, 7, 0, Math.PI * 2); ctx.arc(x + w + 5, y + h + 1, 7, 0, Math.PI * 2); ctx.fill();
  ctx.save(); rr(x + 8, y + 10, w - 16, h - 20, 4); ctx.clip();
  // sea tint + grid
  ctx.fillStyle = 'rgba(120,160,170,.28)'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(90,110,120,.35)'; ctx.lineWidth = 1;
  for (let gx = x + 36; gx < x + w; gx += 36) { ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke(); }
  for (let gy = y + 32; gy < y + h; gy += 32) { ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke(); }
  // landmass (original coastline)
  const coast = [[0.08, 0.30], [0.20, 0.16], [0.36, 0.22], [0.44, 0.10], [0.60, 0.16], [0.68, 0.30],
    [0.80, 0.26], [0.92, 0.38], [0.86, 0.54], [0.94, 0.68], [0.80, 0.80], [0.64, 0.72],
    [0.52, 0.86], [0.38, 0.76], [0.24, 0.84], [0.14, 0.68], [0.22, 0.52], [0.10, 0.44]];
  ctx.beginPath();
  coast.forEach(([fx, fy], i) => {
    const px = x + fx * w, py = y + fy * h;
    if (i === 0) ctx.moveTo(px, py);
    else { const [qx, qy] = coast[i - 1]; ctx.quadraticCurveTo(x + qx * w, y + qy * h, (px + x + qx * w) / 2, (py + y + qy * h) / 2); }
  });
  ctx.closePath();
  ctx.fillStyle = grad(x, y, x, y + h, [[0, '#d9c08a'], [1, '#c3a66e']]); ctx.fill();
  ctx.strokeStyle = '#7a5c30'; ctx.lineWidth = 2.4; ctx.stroke();
  // rivers + mountains + towns
  ctx.strokeStyle = 'rgba(70,120,150,.8)'; ctx.lineWidth = 2;
  for (const [sx, sy, ex, ey] of [[0.42, 0.3, 0.3, 0.62], [0.66, 0.34, 0.58, 0.7], [0.3, 0.24, 0.2, 0.5]]) {
    ctx.beginPath(); ctx.moveTo(x + sx * w, y + sy * h);
    ctx.quadraticCurveTo(x + (sx + ex) / 2 * w + 14, y + (sy + ey) / 2 * h, x + ex * w, y + ey * h); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(100,74,40,.85)'; ctx.lineWidth = 1.8;
  const mr = rng(31);
  for (let i = 0; i < 14; i++) {
    const mx = x + (0.3 + mr() * 0.42) * w, my = y + (0.3 + mr() * 0.3) * h, s = 7 + mr() * 6;
    ctx.beginPath(); ctx.moveTo(mx - s, my + s * 0.7); ctx.lineTo(mx, my - s * 0.7); ctx.lineTo(mx + s, my + s * 0.7); ctx.stroke();
  }
  for (const [fx, fy, name] of [[0.30, 0.60, 'Port Lumen'], [0.60, 0.68, 'Vesper Bay'], [0.78, 0.44, 'Cape Miso'], [0.46, 0.36, 'High Archive']]) {
    ctx.fillStyle = '#8a3b2e'; ctx.beginPath(); ctx.arc(x + fx * w, y + fy * h, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f4e8c8'; ctx.lineWidth = 1.4; ctx.stroke();
    text(name, x + fx * w + 8, y + fy * h, 11.5, '#5a4020', 'left', 700);
  }
  // compass rose
  ctx.save(); ctx.translate(x + w - 52, y + 54);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = i % 2 ? 'rgba(122,92,48,.55)' : '#7a5c30';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(4.5, -7); ctx.lineTo(0, -26); ctx.lineTo(-4.5, -7); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#5a4020'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
  text('N', 0, -36, 13, '#5a4020', 'center', 800);
  ctx.restore();
  // title + coordinates (the clue in plain sight)
  text('THE MERIDIAN COAST', x + w / 2, y + 30, 19, '#4a3418', 'center', 800);
  text('surveyed by moonlight · anno 1897', x + w / 2, y + 50, 11.5, 'rgba(90,64,32,.85)', 'center', 600);
  fillRR(x + 18, y + h - 44, 168, 30, 4, 'rgba(244,232,200,.75)');
  ctx.strokeStyle = 'rgba(122,92,48,.7)'; ctx.lineWidth = 1.4; rr(x + 18, y + h - 44, 168, 30, 4); ctx.stroke();
  text('47°N  —  19°E', x + 102, y + h - 28, 17, '#6e2434', 'center', 800);
  // faded violet circle around the coast
  ctx.strokeStyle = S.uvRevealed ? 'rgba(150,90,255,.95)' : 'rgba(130,90,180,.45)';
  ctx.lineWidth = S.uvRevealed ? 3 : 2; ctx.setLineDash([7, 5]);
  ctx.beginPath(); ctx.ellipse(x + w * 0.55, y + h * 0.52, w * 0.34, h * 0.30, -0.08, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  if (S.uvRevealed) {
    // violet wash + glowing hidden digits along the coast
    ctx.fillStyle = 'rgba(110,60,220,.20)'; ctx.fillRect(x, y, w, h);
    const digits = ['4', '7', '1', '9'];
    const spots = [[0.30, 0.42], [0.47, 0.30], [0.64, 0.44], [0.76, 0.62]];
    digits.forEach((d, i) => {
      const px = x + spots[i][0] * w, py = y + spots[i][1] * h;
      ctx.fillStyle = radial(px, py, 2, 34, [[0, 'rgba(190,140,255,.85)'], [1, 'rgba(150,90,255,0)']]);
      ctx.fillRect(px - 36, py - 36, 72, 72);
      ctx.save(); ctx.shadowColor = '#b478ff'; ctx.shadowBlur = 16;
      text(d, px, py, 40, '#f0e2ff', 'center', 800);
      ctx.restore();
    });
  }
  ctx.restore();
}

function drawClock(t) {
  const cx = 932, cy = 126, r = 48;
  shadowEllipse(cx, cy + r + 6, r, 7, 0.35);
  ctx.fillStyle = grad(cx - r, cy - r, cx + r, cy + r, [[0, '#8a6a3c'], [1, '#5a4023']]);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f0e6cc'; ctx.beginPath(); ctx.arc(cx, cy, r - 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(90,64,32,.5)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(cx, cy, r - 13, 0, Math.PI * 2); ctx.stroke();
  const roman = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  roman.forEach((n, i) => {
    const a = i * Math.PI / 6 - Math.PI / 2;
    text(n, cx + Math.cos(a) * (r - 21), cy + Math.sin(a) * (r - 21), n.length > 2 ? 8.5 : 10.5, '#4a3418', 'center', 800);
  });
  // stopped at 4:47 — hour hand near V, minute hand on 47 (between IX and X)
  const hourA = ((4 + 47 / 60) / 12) * Math.PI * 2 - Math.PI / 2;
  const minA = (47 / 60) * Math.PI * 2 - Math.PI / 2;
  ctx.strokeStyle = '#33240f'; ctx.lineCap = 'round';
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(hourA) * 20, cy + Math.sin(hourA) * 20); ctx.stroke();
  ctx.lineWidth = 3.4; ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(minA) * 30, cy + Math.sin(minA) * 30); ctx.stroke();
  // second hand twitches but never advances (stopped clock)
  const secA = (Math.floor(t / 1000) % 2 ? 0.02 : -0.02) - Math.PI / 2 + 2.4;
  ctx.strokeStyle = '#a03a2e'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(secA) * 33, cy + Math.sin(secA) * 33); ctx.stroke();
  ctx.fillStyle = '#8a6a3c'; ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
  text('4:47', cx, cy + r + 16, 12, 'rgba(232,212,160,.8)', 'center', 700);
}

function drawPadlock(cx, cy, s, open, color = '#c9a35c') {
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
  ctx.strokeStyle = '#9aa4ae'; ctx.lineWidth = 6;
  ctx.beginPath();
  if (open) ctx.arc(-4, -12, 13, Math.PI * 0.95, Math.PI * 2.05);
  else ctx.arc(0, -10, 13, Math.PI, 0);
  ctx.stroke();
  fillRR(-17, -12, 34, 30, 5, grad(-17, -12, 17, 18, [[0, color], [1, '#7a5c28']]));
  ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 1.6; rr(-17, -12, 34, 30, 5); ctx.stroke();
  ctx.fillStyle = '#2c1f0c';
  ctx.beginPath(); ctx.arc(0, 1, 4.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-2, 1, 4, 9);
  ctx.restore();
}

function drawSafe(t) {
  const x = 860, y = 398, w = 128, h = 200;
  shadowEllipse(x + w / 2, y + h + 6, w / 2 + 8, 12, 0.5);
  fillRR(x, y, w, h, 10, grad(x, y, x + w, y + h, [[0, '#3d4a55'], [0.5, '#2c3842'], [1, '#1d272f']]));
  ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2; rr(x, y, w, h, 10); ctx.stroke();
  // rivets
  ctx.fillStyle = '#8b98a3';
  for (const [rx, ry] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14], [14, h / 2], [w - 14, h / 2]]) {
    ctx.beginPath(); ctx.arc(x + rx, y + ry, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.arc(x + rx - 1.2, y + ry - 1.2, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8b98a3';
  }
  const openAmt = S.anim.safe;
  if (openAmt > 0.03) {
    // dark interior + velvet cushion (key taken) / key glint before pickup state
    fillRR(x + 16, y + 18, w - 32, h - 36, 8, '#0c1218');
    fillRR(x + 30, y + h - 74, w - 60, 34, 8, grad(x, y + h - 74, x, y + h - 40, [[0, '#7d2b3d'], [1, '#571c2a']]));
    if (!S.hasIron) drawKeyIcon(x + w / 2, y + h - 58, 1.15, '#d8dde2');
    text('empty but for velvet', x + w / 2, y + 52, 11, 'rgba(190,205,220,.75)', 'center', 600);
  }
  // door slab swings (scaleX fake) — draw narrowed when open
  const dw = (w - 24) * (1 - openAmt * 0.82);
  if (dw > 8) {
    const dx = x + 12;
    fillRR(dx, y + 14, dw, h - 28, 8, grad(dx, y, dx + dw, y + h, [[0, '#46545f'], [1, '#28343e']]));
    ctx.strokeStyle = 'rgba(200,220,235,.22)'; ctx.lineWidth = 1.6; rr(dx, y + 14, dw, h - 28, 8); ctx.stroke();
    if (openAmt < 0.4) {
      text('MERIDIAN', x + w / 2, y + 36, 12.5, 'rgba(232,212,160,.9)', 'center', 800);
      text('SAFE Co.', x + w / 2, y + 52, 10, 'rgba(232,212,160,.65)', 'center', 700);
      // combination dial
      const cx = x + w / 2, cy = y + 96;
      ctx.fillStyle = radial(cx - 6, cy - 6, 4, 34, [[0, '#d8c08a'], [0.7, '#a8843f'], [1, '#6e5526']]);
      ctx.beginPath(); ctx.arc(cx, cy, 31, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 2; ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        ctx.strokeStyle = '#3c2c12'; ctx.lineWidth = i % 3 ? 1.6 : 2.6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);
        ctx.lineTo(cx + Math.cos(a) * 29, cy + Math.sin(a) * 29); ctx.stroke();
      }
      const dialA = S.safeOpen ? -0.6 : Math.sin(t * 0.0006) * 0.15 + 2.2;
      ctx.strokeStyle = '#33240f'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(dialA) * 21, cy + Math.sin(dialA) * 21); ctx.stroke();
      ctx.fillStyle = '#5a4023'; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
      // keypad (small, on the safe face — click to zoom)
      const kx = x + w / 2 - 30, ky = y + 140;
      fillRR(kx - 5, ky - 6, 70, 52, 6, '#141d24');
      ctx.strokeStyle = 'rgba(160,200,225,.35)'; ctx.lineWidth = 1.4; rr(kx - 5, ky - 6, 70, 52, 6); ctx.stroke();
      for (let r2 = 0; r2 < 3; r2++) for (let c = 0; c < 3; c++) {
        const bx = kx + c * 21, by = ky + r2 * 15;
        fillRR(bx, by, 17, 12, 3, grad(bx, by, bx, by + 12, [[0, '#54626e'], [1, '#39454f']]));
        text(String(r2 * 3 + c + 1), bx + 8.5, by + 6.5, 9, '#e8f0f6', 'center', 800, 'Arial, sans-serif');
      }
      const led = S.safeOpen ? '#5ee08a' : (Math.sin(t * 0.004) > 0 ? '#ff7a5c' : '#a03a2e');
      ctx.fillStyle = led; ctx.beginPath(); ctx.arc(x + w / 2 + 40, ky + 2, 4, 0, Math.PI * 2); ctx.fill();
    }
  }
  // handle wheel on the side
  ctx.strokeStyle = '#9aa4ae'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(x + w - 4, y + h / 2, 15, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3 + (S.safeOpen ? 1.2 : 0.3);
    ctx.beginPath(); ctx.moveTo(x + w - 4, y + h / 2);
    ctx.lineTo(x + w - 4 + Math.cos(a) * 15, y + h / 2 + Math.sin(a) * 15); ctx.stroke();
  }
}

function drawDoor(t) {
  const x = 1012, y = 74, w = 214, h = 524;
  // frame + architrave
  fillRR(x - 14, y - 14, w + 28, h + 20, 8, grad(x, y, x + w, y, [[0, '#5a4023'], [0.5, '#6e4f2c'], [1, '#4a3418']]));
  ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 2; rr(x - 14, y - 14, w + 28, h + 20, 8); ctx.stroke();
  const openAmt = S.anim.door;
  if (openAmt > 0.02) {
    // dawn beyond
    ctx.save(); rr(x, y, w, h, 4); ctx.clip();
    ctx.fillStyle = grad(x, y, x, y + h, [[0, '#ffe9b8'], [0.45, '#ffc98a'], [0.75, '#ff9e6e'], [1, '#e87a52']]);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = radial(x + w * 0.62, y + h * 0.72, 6, 150, [[0, 'rgba(255,255,240,.95)'], [0.35, 'rgba(255,230,170,.7)'], [1, 'rgba(255,210,140,0)']]);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#fff7dd'; ctx.beginPath(); ctx.arc(x + w * 0.62, y + h * 0.72, 34, 0, Math.PI * 2); ctx.fill();
    // rooftops silhouette + birds
    ctx.fillStyle = 'rgba(90,50,60,.85)';
    ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + h - 74); ctx.lineTo(x + 52, y + h - 104);
    ctx.lineTo(x + 108, y + h - 70); ctx.lineTo(x + 158, y + h - 96); ctx.lineTo(x + w, y + h - 66);
    ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,40,50,.9)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    const br = rng(8);
    for (let i = 0; i < 6; i++) {
      const bx = x + 26 + br() * (w - 52), by = y + 60 + br() * 130 + Math.sin(t * 0.002 + i) * 3, s = 6 + br() * 5;
      ctx.beginPath();
      ctx.moveTo(bx - s, by); ctx.quadraticCurveTo(bx - s / 2, by - s * 0.7, bx, by);
      ctx.quadraticCurveTo(bx + s / 2, by - s * 0.7, bx + s, by); ctx.stroke();
    }
    ctx.restore();
    // light spill across the floor
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    ctx.moveTo(x + 6, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x - 190, 628); ctx.lineTo(x - 320, 628);
    ctx.closePath();
    ctx.fillStyle = grad(x, y + h, x - 260, 628, [[0, `rgba(255,205,130,${0.4 * openAmt})`], [1, 'rgba(255,190,110,0)']]);
    ctx.fill(); ctx.restore();
  }
  // door slab (swings toward viewer-left, fake scaleX from hinge at right)
  const dw = w * (1 - openAmt * 0.86);
  const dx = x + (w - dw);
  if (dw > 10) {
    woodPanel(dx, y, dw, h, '#4f6b52', '#33493a');
    // panels
    const pw = dw - 44;
    if (pw > 30) {
      for (const [py, ph] of [[y + 30, 170], [y + 224, 130], [y + 378, 112]]) {
        fillRR(dx + 22, py, pw, ph, 6, grad(dx, py, dx, py + ph, [[0, '#425c46'], [1, '#2c4032']]));
        ctx.strokeStyle = 'rgba(220,240,215,.20)'; ctx.lineWidth = 2; rr(dx + 22, py, pw, ph, 6); ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,.35)'; rr(dx + 30, py + 8, pw - 16, ph - 16, 5); ctx.stroke();
      }
      // frosted glass slit with moon/dawn glow
      fillRR(dx + 44, y + 52, pw - 44, 74, 8, S.doorOpen ? '#ffe2a8' : grad(dx, y, dx, y + 130, [[0, '#9fc4de'], [1, '#5d84a0']]));
      ctx.strokeStyle = '#2c4032'; ctx.lineWidth = 3; rr(dx + 44, y + 52, pw - 44, 74, 8); ctx.stroke();
      text('ARCHIVE', dx + dw / 2, y + 150, 15, 'rgba(240,230,195,.9)', 'center', 800);
      text('· EST. 1897 ·', dx + dw / 2, y + 170, 10.5, 'rgba(240,230,195,.6)', 'center', 700);
    }
    // knob + keyhole plate
    const kx = dx + 26, ky = y + 300;
    fillRR(kx - 11, ky - 34, 22, 68, 9, grad(kx - 11, ky, kx + 11, ky, [[0, '#c9a35c'], [1, '#7a5c28']]));
    ctx.fillStyle = radial(kx - 3, ky - 14, 2, 13, [[0, '#ffe9a8'], [1, '#8a6a3c']]);
    ctx.beginPath(); ctx.arc(kx, ky - 12, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2c1f0c';
    ctx.beginPath(); ctx.arc(kx, ky + 14, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(kx - 1.8, ky + 14, 3.6, 9);
  }
  if (openAmt < 0.5) {
    // chain across the door
    const sag = S.padlockOpen ? 46 : 22;
    ctx.save(); ctx.strokeStyle = '#aab4be'; ctx.lineWidth = 3.4;
    for (let i = 0; i <= 22; i++) {
      const fx = i / 22;
      const cx = x + 8 + fx * (w - 16);
      const cy = y + 252 + Math.sin(fx * Math.PI) * sag + (S.padlockOpen ? fx * 30 : 0);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.cos(fx * Math.PI) * 0.5 + (i % 2 ? 0.5 : -0.5));
      ctx.beginPath(); ctx.ellipse(0, 0, 7.5, 4.6, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
    // wall plates the chain anchors to
    for (const px of [x + 4, x + w - 4]) {
      fillRR(px - 10, y + 232, 20, 40, 4, '#39454f');
      ctx.fillStyle = '#8b98a3';
      ctx.beginPath(); ctx.arc(px, y + 242, 3, 0, Math.PI * 2); ctx.arc(px, y + 262, 3, 0, Math.PI * 2); ctx.fill();
    }
    drawPadlock(x + w / 2, y + 252 + sag + 16, 1.5, S.padlockOpen);
    if (S.padlockOpen) text('padlock open', x + w / 2, y + 252 + sag + 58, 12, '#9fe8b0', 'center', 700);
    // deadbolt (slides when open)
    const bx = x + 30 + (S.deadboltOpen ? -34 : 0), by = y + 392;
    fillRR(x + 6, by - 17, 30, 34, 4, '#39454f'); // strike plate
    fillRR(bx, by - 12, 96, 24, 5, grad(bx, by - 12, bx, by + 12, [[0, '#8b98a3'], [1, '#4c5862']]));
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.6; rr(bx, by - 12, 96, 24, 5); ctx.stroke();
    ctx.fillStyle = '#2c3842'; ctx.beginPath(); ctx.arc(bx + 74, by, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c9a35c'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bx + 74, by); ctx.lineTo(bx + 74 + (S.deadboltOpen ? -13 : 13), by - 13); ctx.stroke();
    text(S.deadboltOpen ? 'deadbolt open' : 'deadbolt', bx + 48, by + 30, 11.5,
      S.deadboltOpen ? '#9fe8b0' : 'rgba(230,238,245,.85)', 'center', 700);
    // lock status pips
    const locks = [['CHAIN + PADLOCK', S.padlockOpen], ['DEADBOLT', S.deadboltOpen]];
    locks.forEach(([name, open], i) => {
      const ly = y + h - 52 + i * 24;
      fillRR(x + 16, ly - 10, w - 32, 20, 10, 'rgba(8,16,24,.72)');
      ctx.fillStyle = open ? '#5ee08a' : '#ff7a5c';
      ctx.beginPath(); ctx.arc(x + 32, ly, 5, 0, Math.PI * 2); ctx.fill();
      text(`${name} ${open ? 'OPEN' : 'LOCKED'}`, x + w / 2 + 10, ly, 10.5, '#eef3f8', 'center', 800, 'Arial, sans-serif');
    });
  }
}

function drawDesk(t) {
  const x = 360, y = 452, w = 470;
  shadowEllipse(x + w / 2, 604, w / 2 + 16, 18, 0.5);
  // legs + body
  woodPanel(x + 14, y + 34, 26, 118, '#5a3d24', '#3c2817');
  woodPanel(x + w - 40, y + 34, 26, 118, '#5a3d24', '#3c2817');
  woodPanel(x + 40, y + 40, 196, 106, '#4c331e', '#33220f'); // cupboard left
  ctx.strokeStyle = 'rgba(232,212,160,.25)'; ctx.lineWidth = 2; rr(x + 54, y + 54, 168, 78, 5); ctx.stroke();
  ctx.fillStyle = '#c9a35c'; ctx.beginPath(); ctx.arc(x + 214, y + 93, 6, 0, Math.PI * 2); ctx.fill();
  // drawer (right) — slides out when open
  const slide = S.anim.drawer * 44;
  const dx = 600, dy = 486;
  if (S.anim.drawer > 0.03) {
    fillRR(dx + 6, dy + 8, 214, 80, 5, '#1d1207');
    // inside: note + torch resting (until taken — taken instantly, so show wax/string)
    fillRR(dx + 26, dy + 34 + slide * 0.2, 74, 42, 3, '#e8dcc0');
    ctx.strokeStyle = 'rgba(130,90,180,.8)'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(dx + 34, dy + 44 + i * 8 + slide * 0.2); ctx.lineTo(dx + 92, dy + 44 + i * 8 + slide * 0.2); ctx.stroke(); }
    ctx.fillStyle = '#8a3b2e'; ctx.beginPath(); ctx.arc(dx + 140, dy + 56, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,190,.8)'; ctx.beginPath(); ctx.arc(dx + 136, dy + 52, 4, 0, Math.PI * 2); ctx.fill();
    text('sealing wax', dx + 140, dy + 80, 10, 'rgba(232,212,160,.7)', 'center', 600);
  }
  woodPanel(dx, dy + slide, 226, 96 - slide * 0.55, '#654628', '#452d16');
  ctx.strokeStyle = 'rgba(232,212,160,.3)'; ctx.lineWidth = 2;
  rr(dx + 14, dy + slide + 12, 198, 96 - slide * 0.55 - 24, 5); ctx.stroke();
  // drawer pull + keyhole (the drawer lock)
  const py = dy + slide + 34;
  ctx.strokeStyle = '#c9a35c'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(dx + 82, py + 8); ctx.lineTo(dx + 144, py + 8); ctx.stroke();
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(dx + 88, py - 4); ctx.lineTo(dx + 88, py + 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(dx + 138, py - 4); ctx.lineTo(dx + 138, py + 8); ctx.stroke();
  ctx.fillStyle = '#c9a35c';
  ctx.beginPath(); ctx.arc(dx + 88, py - 5, 5, 0, Math.PI * 2); ctx.arc(dx + 138, py - 5, 5, 0, Math.PI * 2); ctx.fill();
  if (!S.drawerOpen) {
    drawPadlock(dx + 113, py + 40, 0.85, false);
    text('drawer locked', dx + 113, py + 72, 11, 'rgba(255,214,170,.9)', 'center', 700);
  } else {
    text('drawer open', dx + 113, py + 44, 11, '#9fe8b0', 'center', 700);
  }
  // desktop slab
  woodPanel(x - 8, y, w + 16, 34, '#77552f', '#54391d');
  ctx.fillStyle = 'rgba(255,225,170,.16)'; ctx.fillRect(x - 8, y, w + 16, 4);
  // charts & papers on top
  ctx.save(); ctx.translate(596, y - 4); ctx.rotate(-0.05);
  fillRR(-86, -26, 172, 30, 3, '#e8dcc0');
  ctx.strokeStyle = 'rgba(122,92,48,.75)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-74, 0); ctx.quadraticCurveTo(-30, -18, 10, -6); ctx.quadraticCurveTo(44, 4, 74, -12); ctx.stroke();
  ctx.strokeStyle = 'rgba(70,120,150,.7)';
  ctx.beginPath(); ctx.moveTo(-74, -8); ctx.quadraticCurveTo(-10, 6, 74, -2); ctx.stroke();
  ctx.fillStyle = '#8a3b2e'; ctx.beginPath(); ctx.arc(38, -8, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save(); ctx.translate(500, y - 2); ctx.rotate(0.1);
  fillRR(-44, -18, 88, 22, 3, '#dfd0ac');
  ctx.strokeStyle = 'rgba(90,64,32,.6)'; ctx.lineWidth = 1.3;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-36, -11 + i * 6); ctx.lineTo(30 - i * 9, -11 + i * 6); ctx.stroke(); }
  ctx.restore();
  // magnifying glass
  ctx.save(); ctx.translate(668, y - 10); ctx.rotate(-0.6);
  ctx.strokeStyle = '#6e4f2c'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(14, 12); ctx.lineTo(38, 34); ctx.stroke();
  ctx.fillStyle = 'rgba(190,225,245,.30)'; ctx.beginPath(); ctx.arc(0, 0, 19, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c9a35c'; ctx.lineWidth = 4; ctx.stroke();
  ctx.restore();
  // inkwell + quill, teacup
  ctx.fillStyle = '#1d2a36'; fillRR(706, y - 18, 24, 18, 4, '#1d2a36');
  ctx.fillStyle = '#0c141c'; ctx.beginPath(); ctx.ellipse(718, y - 18, 10, 3.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f0e6cc'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(718, y - 18); ctx.quadraticCurveTo(736, y - 44, 752, y - 50); ctx.stroke();
  ctx.fillStyle = 'rgba(240,230,204,.9)';
  ctx.beginPath(); ctx.moveTo(752, y - 50); ctx.quadraticCurveTo(736, y - 30, 724, y - 24);
  ctx.quadraticCurveTo(740, y - 28, 752, y - 50); ctx.fill();
  ctx.save(); ctx.translate(452, y - 6);
  ctx.fillStyle = '#dfe8ee'; ctx.beginPath(); ctx.ellipse(0, 0, 21, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f4f8fa'; ctx.beginPath(); ctx.moveTo(-16, -14); ctx.lineTo(16, -14); ctx.lineTo(11, 0); ctx.lineTo(-11, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#6e4526'; ctx.beginPath(); ctx.ellipse(0, -14, 16, 3.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#f4f8fa'; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(19, -8, 6, -1.2, 1.2); ctx.stroke();
  ctx.restore();
  drawGlobe(t);
  drawLamp(t);
}

function drawGlobe(t) {
  const cx = 440, cy = 388, r = 44;
  shadowEllipse(cx, 452, 44, 8, 0.4);
  // stand
  ctx.strokeStyle = '#8a6a3c'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy + r - 2); ctx.lineTo(cx, 444); ctx.stroke();
  ctx.fillStyle = '#6e4f2c'; ctx.beginPath(); ctx.ellipse(cx, 448, 30, 6, 0, 0, Math.PI * 2); ctx.fill();
  // meridian arc
  ctx.strokeStyle = '#c9a35c'; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.arc(cx, cy, r + 7, Math.PI * 0.72, Math.PI * 2.28); ctx.stroke();
  // sphere
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = radial(cx - 16, cy - 18, 6, r * 1.5, [[0, '#7fb2c9'], [0.6, '#4d84a3'], [1, '#2c5670']]);
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  // continents (original blobs)
  ctx.fillStyle = '#c9b078';
  const blobs = [[-24, -18, 17, 12], [-8, 6, 13, 18], [16, -22, 20, 13], [24, 4, 14, 16], [2, 28, 18, 8], [-30, 16, 10, 8]];
  for (const [dx, dy, rx, ry] of blobs) {
    ctx.beginPath(); ctx.ellipse(cx + dx, cy + dy, rx, ry, dx * 0.02, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + dx + rx * 0.5, cy + dy + ry * 0.4, rx * 0.55, ry * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(240,248,255,.35)'; ctx.lineWidth = 1.2;
  for (const f of [-0.66, -0.33, 0, 0.33, 0.66]) {
    ctx.beginPath(); ctx.ellipse(cx, cy, r * Math.cos(f * 1.2), r, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy + f * r, r, r * 0.24, 0, 0, Math.PI * 2); ctx.stroke();
  }
  // circled coast in violet
  ctx.strokeStyle = 'rgba(150,90,255,.9)'; ctx.lineWidth = 2.2; ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.ellipse(cx + 18, cy - 14, 17, 12, -0.4, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.ellipse(cx - 17, cy - 20, 13, 8, -0.7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(20,40,55,.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
}

function drawLamp(t) {
  const x = 784;
  shadowEllipse(x, 452, 34, 7, 0.4);
  ctx.fillStyle = '#6e4f2c'; ctx.beginPath(); ctx.ellipse(x, 448, 27, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a6a3c'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, 446); ctx.quadraticCurveTo(x - 2, 396, x - 20, 356); ctx.stroke();
  // warm light cone onto the desk
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath(); ctx.moveTo(x - 52, 352); ctx.lineTo(x + 6, 338); ctx.lineTo(x + 44, 452); ctx.lineTo(x - 116, 452);
  ctx.closePath();
  ctx.fillStyle = grad(x, 340, x, 452, [[0, 'rgba(255,205,120,.20)'], [1, 'rgba(255,190,100,.02)']]);
  ctx.fill(); ctx.restore();
  const flicker = 1 + Math.sin(t * 0.011) * 0.03 + Math.sin(t * 0.037) * 0.02;
  ctx.save(); ctx.translate(x - 26, 342); ctx.rotate(-0.42);
  ctx.fillStyle = radial(0, 6, 2, 44 * flicker, [[0, 'rgba(255,236,180,.95)'], [0.4, 'rgba(255,205,120,.55)'], [1, 'rgba(255,180,90,0)']]);
  ctx.fillRect(-48, -42, 96, 96);
  ctx.beginPath(); ctx.moveTo(-36, 14); ctx.lineTo(36, 14); ctx.lineTo(19, -28); ctx.lineTo(-19, -28); ctx.closePath();
  ctx.fillStyle = grad(-36, -28, 36, 14, [[0, '#2e6b57'], [0.5, '#46a37e'], [1, '#1f4a3a']]); ctx.fill();
  ctx.strokeStyle = 'rgba(6,20,14,.75)'; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.fillStyle = '#c9a35c'; ctx.fillRect(-19, -32, 38, 5);
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.ellipse(0, 14, 36, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff6d8'; ctx.beginPath(); ctx.arc(0, 10, 7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawCat(t) {
  const x = 356, y = 578;
  shadowEllipse(x, y + 22, 62, 12, 0.45);
  const breathe = Math.sin(t * 0.0016) * 1.6;
  ctx.save(); ctx.translate(x, y);
  // curled body
  ctx.fillStyle = grad(-56, -26, 56, 24, [[0, '#4a4a58'], [1, '#2e2e3a']]);
  ctx.beginPath(); ctx.ellipse(0, 2 + breathe * 0.3, 56, 25 + breathe, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(190,195,215,.35)'; ctx.lineWidth = 3;
  for (const dx of [-30, -8, 16]) {
    ctx.beginPath(); ctx.arc(dx, 0, 17, Math.PI * 1.15, Math.PI * 1.75); ctx.stroke();
  }
  // tail wrapped round
  ctx.strokeStyle = '#3a3a48'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(6, 8, 50, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  ctx.strokeStyle = 'rgba(190,195,215,.5)'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(6, 8, 50, Math.PI * 0.72, Math.PI * 0.85); ctx.stroke();
  // head resting on paws
  ctx.fillStyle = '#43434f';
  ctx.beginPath(); ctx.ellipse(-38, -6 + breathe * 0.4, 25, 19, -0.15, 0, Math.PI * 2); ctx.fill();
  for (const s of [-1, 1]) { // ears
    ctx.beginPath();
    ctx.moveTo(-38 + s * 16, -18); ctx.lineTo(-38 + s * 21, -34); ctx.lineTo(-38 + s * 4, -24);
    ctx.closePath(); ctx.fillStyle = '#43434f'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-38 + s * 14, -20); ctx.lineTo(-38 + s * 18, -30); ctx.lineTo(-38 + s * 7, -23);
    ctx.closePath(); ctx.fillStyle = '#c98a94'; ctx.fill();
  }
  // closed eyes + nose + whiskers
  ctx.strokeStyle = '#1c1c26'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(-38 + s * 10, -8, 5.5, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  }
  ctx.fillStyle = '#c98a94';
  ctx.beginPath(); ctx.moveTo(-41, 1); ctx.lineTo(-35, 1); ctx.lineTo(-38, 5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(230,235,245,.65)'; ctx.lineWidth = 1.3;
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.moveTo(-38 + s * 8, 2 + i * 2);
    ctx.lineTo(-38 + s * 30, -2 + i * 5); ctx.stroke();
  }
  // paws
  ctx.fillStyle = '#3a3a48';
  ctx.beginPath(); ctx.ellipse(-52, 16, 15, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(-24, 18, 15, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // floating Zzz
  ctx.save();
  for (let i = 0; i < 3; i++) {
    const ph = (t * 0.00022 + i / 3) % 1;
    ctx.globalAlpha = Math.sin(ph * Math.PI) * 0.85;
    text('z', x - 58 + ph * 20, y - 34 - ph * 42, 13 + ph * 13, '#cfe0f2', 'center', 800);
  }
  ctx.restore();
}

// ---------- item icons ----------
function drawKeyIcon(cx, cy, s, color) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.5); ctx.scale(s, s);
  ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(-16, 0, 10, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(26, 0); ctx.stroke();
  ctx.lineWidth = 4.4;
  ctx.beginPath(); ctx.moveTo(17, 0); ctx.lineTo(17, 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(26, 13); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-6, -2.4); ctx.lineTo(24, -2.4); ctx.stroke();
  ctx.restore();
}
function drawItemIcon(id, cx, cy, s = 1) {
  ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
  if (id === 'brass') { ctx.translate(0, 2); drawKeyIcon(0, 0, 0.95, '#e3b959'); }
  else if (id === 'iron') { ctx.translate(0, 2); drawKeyIcon(0, 0, 1.1, '#c7ced6'); }
  else if (id === 'uv') {
    ctx.rotate(-0.6);
    ctx.fillStyle = radial(26, 0, 2, 30, [[0, 'rgba(190,140,255,.8)'], [1, 'rgba(150,90,255,0)']]);
    ctx.fillRect(-4, -32, 64, 64);
    fillRR(-24, -8, 34, 16, 5, grad(-24, -8, -24, 8, [[0, '#54626e'], [1, '#2c3842']]));
    fillRR(8, -11, 13, 22, 4, grad(8, -11, 8, 11, [[0, '#8b98a3'], [1, '#4c5862']]));
    ctx.fillStyle = '#c79aff'; ctx.beginPath(); ctx.ellipse(21, 0, 3.4, 8.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e3b959'; ctx.fillRect(-16, -8, 4, 16);
    ctx.strokeStyle = 'rgba(200,160,255,.85)'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (const dy of [-13, 0, 13]) { ctx.beginPath(); ctx.moveTo(26, dy * 0.5); ctx.lineTo(42, dy); ctx.stroke(); }
  } else if (id === 'note') {
    ctx.rotate(-0.08);
    fillRR(-21, -26, 42, 52, 3, grad(-21, -26, 21, 26, [[0, '#f0e4c4'], [1, '#d9c69c']]));
    ctx.strokeStyle = 'rgba(122,92,48,.6)'; ctx.lineWidth = 1.4; rr(-21, -26, 42, 52, 3); ctx.stroke();
    ctx.strokeStyle = 'rgba(130,90,180,.9)'; ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(-14, -15 + i * 9);
      ctx.quadraticCurveTo(0, -18 + i * 9, 14 - (i % 2) * 6, -15 + i * 9); ctx.stroke();
    }
    ctx.fillStyle = '#8a3b2e'; ctx.beginPath(); ctx.arc(11, 17, 7, 0, Math.PI * 2); ctx.fill();
    text('M', 11, 17.5, 9, '#f4e8c8', 'center', 800);
  }
  ctx.restore();
}

// ---------- HUD + inventory ----------
const BTNS = [
  { id: 'hint', label: '💡 Hint  (H)', x: 946, y: 9, w: 104, h: 34 },
  { id: 'reset', label: '↺ Reset  (R)', x: 1060, y: 9, w: 104, h: 34 },
  { id: 'mute', label: '♪ Sound  (M)', x: 1174, y: 9, w: 96, h: 34 },
];
function drawHUD(t) {
  ctx.fillStyle = grad(0, 0, 0, 52, [[0, '#0d1f2e'], [1, '#0a1826']]);
  ctx.fillRect(0, 0, W, 52);
  ctx.fillStyle = 'rgba(232,212,160,.35)'; ctx.fillRect(0, 52, W, 2);
  text('🌙 THE NIGHT ARCHIVIST', 22, 27, 19, '#f0e2bc', 'left', 800);
  text('one room · four locks · escape before dawn', 308, 28, 13, 'rgba(190,210,228,.85)', 'left', 600);
  // locks progress
  const locks = [['Drawer', S.drawerOpen], ['Safe', S.safeOpen], ['Padlock', S.padlockOpen], ['Deadbolt', S.deadboltOpen]];
  locks.forEach(([name, open], i) => {
    const x = 548 + i * 70;
    ctx.fillStyle = open ? '#5ee08a' : '#ff7a5c';
    ctx.beginPath(); ctx.arc(x, 20, 5, 0, Math.PI * 2); ctx.fill();
    text(name, x + 10, 20, 11.5, '#dfe9f2', 'left', 700, 'Arial, sans-serif');
    text(open ? 'OPEN' : 'LOCKED', x + 10, 37, 9, open ? '#9fe8b0' : 'rgba(255,170,150,.9)', 'left', 800, 'Arial, sans-serif');
  });
  text(fmtTime(elapsedNow()), 892, 20, 15, '#f0e2bc', 'center', 800, 'Arial, sans-serif');
  text(`${S.moves} moves · ${S.hints} hints`, 892, 38, 10.5, 'rgba(190,210,228,.85)', 'center', 600, 'Arial, sans-serif');
  for (const b of BTNS) {
    const hov = S.hoverBtn === b.id;
    fillRR(b.x, b.y, b.w, b.h, 8, hov ? '#2a4a63' : '#1a3247');
    ctx.strokeStyle = hov ? '#e8d4a0' : 'rgba(190,215,235,.4)'; ctx.lineWidth = 1.6;
    rr(b.x, b.y, b.w, b.h, 8); ctx.stroke();
    text(b.id === 'mute' && S.muted ? '✕ Muted  (M)' : b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, 13.5, '#eef3f8', 'center', 700, 'Arial, sans-serif');
  }
}
const SLOT = { x: 118, y: 640, w: 72, h: 68, gap: 10 };
function slotRect(i) { return { x: SLOT.x + i * (SLOT.w + SLOT.gap), y: SLOT.y, w: SLOT.w, h: SLOT.h }; }
function drawInventory(t) {
  ctx.fillStyle = grad(0, 628, 0, 720, [[0, '#102636'], [1, '#0a1a29']]);
  ctx.fillRect(0, 628, W, 92);
  ctx.fillStyle = 'rgba(232,212,160,.4)'; ctx.fillRect(0, 628, W, 2);
  text('INVENTORY', 22, 652, 12, 'rgba(232,212,160,.9)', 'left', 800, 'Arial, sans-serif');
  if (S.selected) text(`using: ${ITEMS[S.selected].name}`, 22, 686, 11, '#c79aff', 'left', 700, 'Arial, sans-serif');
  else {
    text('click an item,', 22, 678, 11, 'rgba(190,210,228,.75)', 'left', 600, 'Arial, sans-serif');
    text('then a place', 22, 694, 11, 'rgba(190,210,228,.75)', 'left', 600, 'Arial, sans-serif');
  }
  const inv = inventory();
  for (let i = 0; i < 5; i++) {
    const r = slotRect(i), id = inv[i];
    const sel = id && S.selected === id;
    fillRR(r.x, r.y, r.w, r.h, 10, sel ? '#3a2c55' : '#16293c');
    ctx.strokeStyle = sel ? '#c79aff' : (id ? 'rgba(232,212,160,.65)' : 'rgba(140,170,195,.28)');
    ctx.lineWidth = sel ? 2.6 : 1.6; rr(r.x, r.y, r.w, r.h, 10); ctx.stroke();
    if (id) {
      drawItemIcon(id, r.x + r.w / 2, r.y + 28, 0.92);
      text({ brass: 'Brass key', uv: 'UV torch', note: 'Note', iron: 'Iron key' }[id], r.x + r.w / 2, r.y + r.h - 11, 10.5, '#eef3f8', 'center', 700, 'Arial, sans-serif');
    } else {
      text('·', r.x + r.w / 2, r.y + r.h / 2, 20, 'rgba(140,170,195,.35)', 'center', 700);
    }
  }
  // message / clue panel
  const mx = 548, mw = 712;
  fillRR(mx, 640, mw, 68, 10, 'rgba(244,232,200,.96)');
  ctx.strokeStyle = 'rgba(138,106,60,.8)'; ctx.lineWidth = 1.8; rr(mx, 640, mw, 68, 10); ctx.stroke();
  ctx.fillStyle = '#8a6a3c'; ctx.beginPath(); ctx.arc(mx + 22, 660, 9, 0, Math.PI * 2); ctx.fill();
  text('✦', mx + 22, 661, 12, '#f8efce', 'center', 800);
  wrapText(S.message, mx + 44, 656, mw - 62, 16.5, '#33240f', 700);
  if (S.message2) wrapText(S.message2, mx + 44, 690, mw - 62, 13.5, 'rgba(90,64,32,.95)', 600);
}
function wrapText(str, x, y, maxW, size, color, weight) {
  ctx.font = `${weight} ${size}px Georgia, serif`; ctx.fillStyle = color;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const words = str.split(' '); let line = '', yy = y;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = word; yy += size + 3; }
    else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}
function drawHover(t) {
  const h = S.focusIdx >= 0 ? HOTSPOTS[S.focusIdx] : S.hover;
  if (!h || !S.started || S.won || S.keypadOpen) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,233,168,.95)'; ctx.lineWidth = 2.6; ctx.setLineDash([9, 6]);
  ctx.lineDashOffset = -t * 0.02;
  rr(h.x - 4, h.y - 4, h.w + 8, h.h + 8, 12); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,233,168,.10)'; rr(h.x - 4, h.y - 4, h.w + 8, h.h + 8, 12); ctx.fill();
  // label chip
  ctx.font = '700 14px Arial, sans-serif';
  const tw = ctx.measureText(h.label).width + 26;
  const lx = Math.min(Math.max(h.x + h.w / 2 - tw / 2, 8), W - tw - 8);
  const ly = h.y > 150 ? h.y - 40 : h.y + h.h + 12;
  fillRR(lx, ly, tw, 30, 15, 'rgba(10,24,38,.92)');
  ctx.strokeStyle = 'rgba(255,233,168,.8)'; ctx.lineWidth = 1.6; rr(lx, ly, tw, 30, 15); ctx.stroke();
  text(h.label, lx + tw / 2, ly + 16, 14, '#fdf3d0', 'center', 700, 'Arial, sans-serif');
  ctx.restore();
}
function drawToast(t) {
  if (!S.toast) return;
  const age = t - S.toastAt;
  if (age > 2600 && !SHOT) { S.toast = null; return; }
  const a = SHOT ? 1 : Math.min(1, age / 180) * (age > 2100 ? Math.max(0, 1 - (age - 2100) / 500) : 1);
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = '800 19px Arial, sans-serif';
  const tw = ctx.measureText(S.toast).width + 52;
  fillRR(640 - tw / 2, 66, tw, 42, 21, 'rgba(24,48,38,.94)');
  ctx.strokeStyle = '#5ee08a'; ctx.lineWidth = 2; rr(640 - tw / 2, 66, tw, 42, 21); ctx.stroke();
  text(S.toast, 640, 88, 19, '#d8ffe2', 'center', 800, 'Arial, sans-serif');
  ctx.restore();
}

// ---------- keypad modal ----------
const KP = { x: 440, y: 92, w: 400, h: 508 };
function keypadButtons() {
  const btns = [];
  const labels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'DEL'];
  labels.forEach((label, i) => {
    const c = i % 3, r = Math.floor(i / 3);
    btns.push({ label, key: label === 'DEL' ? '⌫' : label, x: KP.x + 52 + c * 104, y: KP.y + 192 + r * 56, w: 88, h: 47 });
  });
  btns.push({ label: '↵  OPEN', key: '↵', x: KP.x + 52, y: KP.y + 192 + 4 * 56, w: 296, h: 47 });
  return btns;
}
function drawKeypad(t) {
  if (!S.keypadOpen) return;
  ctx.fillStyle = 'rgba(4,10,18,.66)'; ctx.fillRect(0, 52, W, 576);
  const shake = S.keypadShake > 0 ? Math.sin(t * 0.09) * 7 * S.keypadShake : 0;
  ctx.save(); ctx.translate(shake, 0);
  shadowEllipse(KP.x + KP.w / 2, KP.y + KP.h + 14, KP.w / 2, 16, 0.55);
  fillRR(KP.x, KP.y, KP.w, KP.h, 18, grad(KP.x, KP.y, KP.x + KP.w, KP.y + KP.h, [[0, '#3d4a55'], [0.55, '#2c3842'], [1, '#1d272f']]));
  ctx.strokeStyle = 'rgba(200,220,235,.35)'; ctx.lineWidth = 2; rr(KP.x, KP.y, KP.w, KP.h, 18); ctx.stroke();
  ctx.fillStyle = '#8b98a3';
  for (const [rx, ry] of [[18, 18], [KP.w - 18, 18], [18, KP.h - 18], [KP.w - 18, KP.h - 18]]) {
    ctx.beginPath(); ctx.arc(KP.x + rx, KP.y + ry, 5, 0, Math.PI * 2); ctx.fill();
  }
  text('MERIDIAN SAFE Co.', KP.x + KP.w / 2, KP.y + 34, 15, 'rgba(232,212,160,.95)', 'center', 800);
  text('four digits · the room knows them', KP.x + KP.w / 2, KP.y + 56, 12.5, 'rgba(190,210,228,.85)', 'center', 600);
  // display
  const flash = S.keypadFlash > 0;
  fillRR(KP.x + 52, KP.y + 76, KP.w - 104, 62, 10, flash ? '#173d26' : '#0c1a14');
  ctx.strokeStyle = flash ? '#5ee08a' : 'rgba(120,220,170,.5)'; ctx.lineWidth = 2;
  rr(KP.x + 52, KP.y + 76, KP.w - 104, 62, 10); ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const cx = KP.x + 52 + (KP.w - 104) * (i + 0.5) / 4;
    const d = S.keypadEntry[i];
    if (d) text(d, cx, KP.y + 108, 38, flash ? '#9fe8b0' : '#b8ffd2', 'center', 800, 'Arial, sans-serif');
    else {
      ctx.strokeStyle = 'rgba(150,230,185,.45)'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(cx - 15, KP.y + 122); ctx.lineTo(cx + 15, KP.y + 122); ctx.stroke();
    }
  }
  // dial mini + status LED
  const led = S.safeOpen ? '#5ee08a' : '#ff7a5c';
  ctx.fillStyle = led; ctx.beginPath(); ctx.arc(KP.x + KP.w - 74, KP.y + 162, 6, 0, Math.PI * 2); ctx.fill();
  text(S.safeOpen ? 'UNLOCKED' : 'LOCKED', KP.x + KP.w - 118, KP.y + 163, 12, led, 'right', 800, 'Arial, sans-serif');
  text(S.uvRevealed ? 'clue: coast spelled 4·7·1·9' : 'clue: coordinates & violet ink…',
    KP.x + 52, KP.y + 163, 12.5, 'rgba(232,212,160,.9)', 'left', 600);
  for (const b of keypadButtons()) {
    const hov = S.hoverKey === (b.key || b.label);
    const isOpen = b.key === '↵';
    fillRR(b.x, b.y, b.w, b.h, 10,
      isOpen ? grad(b.x, b.y, b.x, b.y + b.h, [[0, hov ? '#3f9e63' : '#2e7d4f'], [1, '#1f5c39']])
             : grad(b.x, b.y, b.x, b.y + b.h, [[0, hov ? '#667684' : '#54626e'], [1, '#333f49']]));
    ctx.strokeStyle = hov ? '#ffe9a8' : 'rgba(0,0,0,.5)'; ctx.lineWidth = hov ? 2.4 : 1.6;
    rr(b.x, b.y, b.w, b.h, 10); ctx.stroke();
    text(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, isOpen ? 19 : 22, '#f2f7fb', 'center', 800, 'Arial, sans-serif');
  }
  text('type 0–9 · Enter to open · Esc to step back', KP.x + KP.w / 2, KP.y + KP.h - 20, 12,
    'rgba(190,210,228,.8)', 'center', 600, 'Arial, sans-serif');
  ctx.restore();
}

// ---------- overlays ----------
function drawIntro(t) {
  if (S.started) return;
  ctx.fillStyle = 'rgba(5,12,20,.45)'; ctx.fillRect(0, 52, W, 576);
  const x = 330, y = 128, w = 620, h = 430;
  shadowEllipse(640, y + h + 12, w / 2, 16, 0.55);
  fillRR(x, y, w, h, 20, grad(x, y, x, y + h, [[0, 'rgba(16,38,54,.97)'], [1, 'rgba(10,26,41,.97)']]));
  ctx.strokeStyle = 'rgba(232,212,160,.75)'; ctx.lineWidth = 2.2; rr(x, y, w, h, 20); ctx.stroke();
  text('🌙', 640, y + 52, 40, '#f0e2bc', 'center', 700);
  text('THE NIGHT ARCHIVIST', 640, y + 102, 42, '#f6ead0', 'center', 800);
  text('a one-room escape · four locks · dawn is coming', 640, y + 136, 15.5, 'rgba(190,210,228,.95)', 'center', 600);
  ctx.strokeStyle = 'rgba(232,212,160,.5)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(x + 90, y + 158); ctx.lineTo(x + w - 90, y + 158); ctx.stroke();
  const lines = [
    'You are the night archivist of the Meridian Map Archive —',
    'locked in after hours. The door is chained, padlocked and',
    'bolted; the safe wants four digits; the great map is hiding',
    'something in plain sight. Everything you need is in this room.',
  ];
  lines.forEach((l, i) => text(l, 640, y + 186 + i * 26, 16.5, '#e6eef6', 'center', 600));
  // lock chips
  const chips = ['◆ drawer lock', '◆ safe keypad', '◆ padlock', '◆ deadbolt'];
  chips.forEach((c, i) => {
    const cx = x + 92 + i * 146;
    fillRR(cx - 66, y + 300, 132, 34, 17, 'rgba(244,232,200,.12)');
    ctx.strokeStyle = 'rgba(232,212,160,.55)'; ctx.lineWidth = 1.4; rr(cx - 66, y + 300, 132, 34, 17); ctx.stroke();
    text(c, cx, y + 318, 13.5, '#f0e2bc', 'center', 700, 'Arial, sans-serif');
  });
  // begin button
  const bx = 640 - 150, by = y + 348;
  const hov = S.hoverBtn === 'begin';
  fillRR(bx, by, 300, 52, 26, grad(bx, by, bx, by + 52, [[0, hov ? '#e8c97a' : '#d9b45e'], [1, '#a8843f']]));
  ctx.strokeStyle = '#f6ead0'; ctx.lineWidth = 2; rr(bx, by, 300, 52, 26); ctx.stroke();
  text('▶  Begin the night', 640, by + 27, 20, '#33240f', 'center', 800, 'Arial, sans-serif');
  text('mouse or keyboard · H for a hint · Tab + Enter works too', 640, y + h - 18, 12,
    'rgba(190,210,228,.8)', 'center', 600, 'Arial, sans-serif');
}
function drawWin(t) {
  if (!S.won) return;
  const x = 356, y = 168, w = 568, h = 316;
  shadowEllipse(640, y + h + 12, w / 2, 15, 0.5);
  fillRR(x, y, w, h, 20, grad(x, y, x, y + h, [[0, 'rgba(38,30,20,.95)'], [1, 'rgba(24,20,14,.95)']]));
  ctx.strokeStyle = 'rgba(255,214,140,.85)'; ctx.lineWidth = 2.2; rr(x, y, w, h, 20); ctx.stroke();
  text('🌅', 640, y + 48, 38, '#ffe2a8', 'center', 700);
  text('YOU ESCAPED BEFORE DAWN', 640, y + 94, 33, '#ffeec4', 'center', 800);
  text('The deadbolt slides, the chain falls, and morning pours in.', 640, y + 128, 15.5, '#e6eef6', 'center', 600);
  text('Miso strolls out first, as if she did all the work.', 640, y + 152, 15.5, '#e6eef6', 'center', 600);
  const stats = [[fmtTime(S.elapsed), 'escape time'], [String(S.moves), 'moves'], [String(S.hints), 'hints used']];
  stats.forEach(([v, l], i) => {
    const cx = x + 110 + i * 174;
    fillRR(cx - 76, y + 182, 152, 66, 12, 'rgba(244,232,200,.12)');
    ctx.strokeStyle = 'rgba(255,214,140,.5)'; ctx.lineWidth = 1.4; rr(cx - 76, y + 182, 152, 66, 12); ctx.stroke();
    text(v, cx, y + 206, 26, '#ffeec4', 'center', 800, 'Arial, sans-serif');
    text(l, cx, y + 232, 12, 'rgba(230,238,246,.9)', 'center', 600, 'Arial, sans-serif');
  });
  let best = 0;
  try { best = Number(localStorage.getItem('night-archivist-best') || 0); } catch { /* ignore */ }
  if (best) text(`best escape: ${fmtTime(best)}`, 640, y + 268, 13.5, 'rgba(255,226,168,.9)', 'center', 700, 'Arial, sans-serif');
  const bx = 640 - 140, by = y + h - 58;
  const hov = S.hoverBtn === 'again';
  fillRR(bx, by, 280, 44, 22, grad(bx, by, bx, by + 44, [[0, hov ? '#e8c97a' : '#d9b45e'], [1, '#a8843f']]));
  ctx.strokeStyle = '#f6ead0'; ctx.lineWidth = 2; rr(bx, by, 280, 44, 22); ctx.stroke();
  text('↺  Play another night', 640, by + 23, 17, '#33240f', 'center', 800, 'Arial, sans-serif');
}

// ---------- input ----------
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
function inRect(x, y, r) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
canvas.addEventListener('mousemove', e => {
  const { x, y } = canvasPos(e);
  S.hoverBtn = null; S.hoverKey = null; S.hover = null;
  if (!S.started) { if (inRect(x, y, { x: 490, y: 476, w: 300, h: 52 })) S.hoverBtn = 'begin'; }
  else if (S.won) { if (inRect(x, y, { x: 500, y: 426, w: 280, h: 44 })) S.hoverBtn = 'again'; }
  if (S.keypadOpen) {
    for (const b of keypadButtons()) if (inRect(x, y, b)) S.hoverKey = b.key || b.label;
  }
  for (const b of BTNS) if (inRect(x, y, b)) S.hoverBtn = b.id;
  if (S.started && !S.won && !S.keypadOpen) S.hover = hotspotAt(x, y);
  canvas.style.cursor = (S.hover || S.hoverBtn || S.hoverKey) ? 'pointer' : 'default';
});
canvas.addEventListener('click', e => {
  canvas.focus();
  const { x, y } = canvasPos(e);
  if (!S.started) { if (inRect(x, y, { x: 490, y: 476, w: 300, h: 52 })) startGame(); return; }
  for (const b of BTNS) if (inRect(x, y, b)) { pressButton(b.id); return; }
  if (S.won) { if (inRect(x, y, { x: 500, y: 426, w: 280, h: 44 })) restart(); return; }
  if (S.keypadOpen) {
    for (const b of keypadButtons()) if (inRect(x, y, b)) { pressKey(b.key || b.label); return; }
    if (!inRect(x, y, KP)) { S.keypadOpen = false; sfx.click(); }
    return;
  }
  // inventory slots
  const inv = inventory();
  for (let i = 0; i < inv.length; i++) {
    if (inRect(x, y, slotRect(i))) {
      const id = inv[i];
      S.selected = S.selected === id ? null : id;
      sfx.click();
      say(`${ITEMS[id].name} — ${ITEMS[id].desc}`,
          S.selected ? 'Now click where to use it.' : 'Put back in your pocket.');
      return;
    }
  }
  const h = hotspotAt(x, y);
  if (h) act(h.id);
});
function pressButton(id) {
  if (id === 'hint') hint();
  else if (id === 'reset') restart();
  else if (id === 'mute') { S.muted = !S.muted; if (!S.muted) sfx.click(); }
}
function restart() {
  const muted = S.muted;
  resetState(); S.muted = muted;
  S.started = true; S.startAt = performance.now();
  say('A new night. The door is chained, padlocked and bolted — again.',
      'You know where things hide now. Beat your best time.');
  sfx.click();
}
window.addEventListener('keydown', e => {
  const k = e.key;
  if (!S.started && (k === 'Enter' || k === ' ')) { startGame(); e.preventDefault(); return; }
  if (S.keypadOpen) {
    if (/^[0-9]$/.test(k)) pressKey(k);
    else if (k === 'Enter') pressKey('↵');
    else if (k === 'Backspace') pressKey('⌫');
    else if (k === 'Escape') { S.keypadOpen = false; sfx.click(); }
    else return;
    e.preventDefault(); return;
  }
  if (k === 'Tab') {
    e.preventDefault();
    const n = HOTSPOTS.length;
    S.focusIdx = ((S.focusIdx + (e.shiftKey ? -1 : 1)) % n + n) % n;
    sfx.click();
  } else if (k === 'Enter' && S.focusIdx >= 0 && !S.won) act(HOTSPOTS[S.focusIdx].id);
  else if (k === 'h' || k === 'H') hint();
  else if (k === 'r' || k === 'R') { if (S.started) restart(); }
  else if (k === 'm' || k === 'M') pressButton('mute');
  else if (k === 'Escape') { S.selected = null; S.focusIdx = -1; }
});

// ---------- deterministic screenshot states + demo ----------
function applyShot(n) {
  S.frozenTime = 754; // 12:34 on the HUD for every shot
  if (n === 1) { S.started = false; S.frozenTime = 0; return; }
  S.started = true; S.moves = 9; S.hints = 1;
  if (n >= 2) { // mid-game: drawer open, UV used, digits glowing
    S.hasBrass = true; S.drawerOpen = true; S.hasUV = true; S.hasNote = true;
    S.uvRevealed = true; S.selected = 'uv'; S.hover = hs('map');
    S.anim.drawer = 1;
    say('The UV torch wakes the map: glowing digits surface along the coast — 4, 7, 1, 9.',
        'Hidden in plain sight all along, beside the printed 47°N — 19°E. Next: the safe keypad.');
    toast('Hidden digits revealed: 4 · 7 · 1 · 9');
  }
  if (n >= 3) { // keypad close-up, two digits in
    S.keypadOpen = true; S.keypadEntry = '47'; S.hover = null; S.toast = null;
    S.moves = 11;
    say('The safe keypad blinks awake. Four digits.', 'The map gave you: 4 – 7 – 1 – 9.');
  }
  if (n >= 4) { // door open, dawn, win panel
    S.keypadOpen = false; S.safeOpen = true; S.hasIron = true;
    S.padlockOpen = true; S.deadboltOpen = true; S.doorOpen = true;
    S.anim.safe = 1; S.anim.door = 1; S.selected = null; S.hover = null; S.toast = null;
    S.moves = 16; S.frozenTime = 754;
    win();
  }
}
if (SHOT) applyShot(Number(SHOT));

const DEMO_STEPS = [
  () => startGame(),
  () => act('rug'), () => act('drawer'), () => act('map'),
  () => act('safe'), () => { S.keypadEntry = CODE; submitCode(); },
  () => { S.keypadOpen = false; act('door'); }, () => act('door'),
];
if (DEMO) {
  let i = 0;
  const step = () => { if (i < DEMO_STEPS.length) { DEMO_STEPS[i++](); setTimeout(step, 1100); } };
  setTimeout(step, 700);
}
// exposed for headless logic tests / curious archivists
window.__game = {
  state: S, act, pressKey, hint,
  solve() { DEMO_STEPS.forEach(fn => fn()); return { won: S.won, moves: S.moves, inventory: inventory() }; },
};

// ---------- main loop ----------
let lastT = performance.now();
function frame(t) {
  const dt = Math.min(50, t - lastT); lastT = t;
  const ease = (cur, target, speed) => cur + (target - cur) * Math.min(1, dt * speed);
  S.anim.drawer = ease(S.anim.drawer, S.drawerOpen ? 1 : 0, 0.006);
  S.anim.safe = ease(S.anim.safe, S.safeOpen ? 1 : 0, 0.005);
  S.anim.door = ease(S.anim.door, S.doorOpen ? 1 : 0, 0.0035);
  if (S.keypadShake > 0) S.keypadShake = Math.max(0, S.keypadShake - dt * 0.0022);
  if (S.keypadFlash > 0) S.keypadFlash = Math.max(0, S.keypadFlash - dt * 0.0009);
  if (SHOT) { // freeze animations at their shot targets
    S.anim.drawer = S.drawerOpen ? 1 : 0;
    S.anim.safe = S.safeOpen ? 1 : 0;
    S.anim.door = S.doorOpen ? 1 : 0;
  }
  ctx.clearRect(0, 0, W, H);
  drawRoom(t);
  drawHover(t);
  drawHUD(t);
  drawInventory(t);
  drawToast(t);
  drawKeypad(t);
  drawIntro(t);
  drawWin(t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
