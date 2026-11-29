/* DrumPath — app principale. Nessuna dipendenza, nessun server: tutto gira nel browser. */
(() => {
'use strict';

const $ = (s) => document.querySelector(s);
const INST = Object.fromEntries(INSTRUMENTS.map((i) => [i.id, i]));
const SPB = 4;                       // sedicesimi per movimento
const STEPS_PER_BAR = 16;
const VEL = { x: 0.78, X: 1, g: 0.28 };
const STORE_KEY = 'drumpath.v1';

/* ---------- persistenza ---------- */
const defaults = { vol: 0.85, metroVol: 0.5, latency: 0, zoom: 30, left: false, backing: true,
  metro: true, countIn: true, ramp: false, grooveId: 'pop80', custom: [], best: {}, done: {} };
let store;
try { store = Object.assign({}, defaults, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); }
catch { store = { ...defaults }; }
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch {} };

/* ---------- stato ---------- */
const S = {
  groove: null, parsed: null, steps: [], stepIdx: 0, mode: 'watch',
  playing: false, bpm: 100, timeline: [], visEvents: [], expect: [],
  pausedPos: 0, loop: 0, results: new Map(),
  stats: { perfect: 0, good: 0, miss: 0, extra: 0, combo: 0 },
  loopStats: { hits: 0, miss: 0, total: 0 },
};

/* ---------- parsing groove ---------- */
function parseGroove(g) {
  const len = g.bars * STEPS_PER_BAR;
  const notes = [];
  const present = [];
  for (const inst of INSTRUMENTS) {
    const raw = (g.tracks[inst.id] || '').replace(/\|/g, '');
    if (!raw.replace(/\./g, '').length) continue;
    present.push(inst.id);
    for (let i = 0; i < len; i++) {
      const c = raw[i];
      if (c && VEL[c] !== undefined) notes.push({ step: i, inst: inst.id, vel: VEL[c], ghost: c === 'g', accent: c === 'X' });
    }
  }
  assignHands(notes, len);
  const byStep = Array.from({ length: len }, () => []);
  notes.forEach((n) => byStep[n.step].push(n));
  return { len, notes, byStep, present };
}

function assignHands(notes, len) {
  const at = (s, pred) => notes.filter((n) => n.step === ((s + len) % len) && pred(n));
  const isCym = (n) => INST[n.inst].kind === 'cym';
  const isDrum = (n) => INST[n.inst].kind === 'drum';
  // piatti: mano destra, ma in sedicesimi continui si alternano
  for (const n of notes.filter(isCym)) {
    const run = at(n.step - 1, (m) => m.inst === n.inst).length || at(n.step + 1, (m) => m.inst === n.inst).length;
    n.hand = run ? (n.step % 2 === 0 ? 'R' : 'L') : 'R';
  }
  for (const n of notes.filter(isDrum)) {
    const cym = at(n.step, isCym)[0];
    if (cym) { n.hand = cym.hand === 'R' ? 'L' : 'R'; continue; }
    const run = at(n.step - 1, isDrum).length || at(n.step + 1, isDrum).length;
    if (run) n.hand = n.step % 2 === 0 ? 'R' : 'L';
    else n.hand = INST[n.inst].limb;
  }
  for (const n of notes) if (!n.hand) n.hand = INST[n.inst].limb;
  // due note della stessa mano nello stesso istante: sposta la seconda
  for (let s = 0; s < len; s++) {
    const hs = notes.filter((n) => n.step === s && (n.hand === 'R' || n.hand === 'L'));
    if (hs.length === 2 && hs[0].hand === hs[1].hand) hs[1].hand = hs[0].hand === 'R' ? 'L' : 'R';
  }
}

function buildSteps(g, parsed) {
  const steps = [];
  for (const [key, layer] of Object.entries(LAYERS)) {
    const ids = layer.ids.filter((id) => parsed.present.includes(id));
    if (!ids.length) continue;
    steps.push({ key, label: layer.label, ids, color: layer.color,
      tip: (g.tips && g.tips[key]) || autoTip(ids) });
  }
  steps.push({ key: 'all', label: 'Groove completo', ids: parsed.present.slice(), color: '#f2f0ea',
    tip: (g.tips && g.tips.all) || 'Tutto insieme: parti lento e aumenta i BPM solo quando è pulito.' });
  return steps;
}
function autoTip(ids) {
  return ids.map((id) => `${INST[id].name}: ${limbName(INST[id].limb)}`).join(' · ');
}
function limbName(l) { return { R: 'mano destra', L: 'mano sinistra', RF: 'piede destro', LF: 'piede sinistro' }[l]; }

/* ---------- audio (sintesi, nessun campione) ---------- */
let ctx, master, metroGain, noiseBuf;
function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4;
    master = ctx.createGain(); master.gain.value = store.vol;
    metroGain = ctx.createGain(); metroGain.gain.value = store.metroVol;
    master.connect(comp).connect(ctx.destination);
    metroGain.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}
const outLatency = () => (ctx ? (ctx.outputLatency || ctx.baseLatency || 0) : 0);

function env(g, t, peak, decay, attack = 0.002) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}
function noise(t, dur, dest) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.connect(dest); src.start(t, Math.random()); src.stop(t + dur + 0.05);
  return src;
}
function tone(type, f0, f1, t, dur, dest) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.6);
  o.connect(dest); o.start(t); o.stop(t + dur + 0.05);
}
function filt(type, f, q = 0.7) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function metal(t, dur, peak, hp, dest) {
  // 6 onde quadre a rapporti inarmonici: il classico “metallo” delle drum machine
  const g = ctx.createGain(); const h = filt('highpass', hp); const bp = filt('bandpass', 10000, 0.8);
  g.connect(bp).connect(h).connect(dest);
  env(g, t, peak, dur);
  [205.3, 304.4, 369.6, 522.7, 540, 800].forEach((f) => tone('square', f * 1.5, 0, t, dur, g));
}

function voice(id, t, vel = 0.8) {
  const out = ctx.createGain(); out.gain.value = vel; out.connect(master);
  switch (id) {
    case 'kick': {
      const g = ctx.createGain(); g.connect(out); env(g, t, 1.1, 0.42);
      tone('sine', 160, 42, t, 0.42, g);
      const c = ctx.createGain(); c.connect(filt('highpass', 2500)).connect(out); env(c, t, 0.25, 0.012);
      noise(t, 0.02, c); break;
    }
    case 'snare': {
      const n = ctx.createGain(); n.connect(filt('highpass', 1400)).connect(out); env(n, t, 0.75, 0.17);
      noise(t, 0.2, n);
      const b = ctx.createGain(); b.connect(out); env(b, t, 0.55, 0.09);
      tone('triangle', 230, 170, t, 0.1, b); break;
    }
    case 'hhc': metal(t, 0.05, 0.55, 7000, out); { const n = ctx.createGain(); n.connect(filt('highpass', 8000)).connect(out); env(n, t, 0.25, 0.04); noise(t, 0.05, n); } break;
    case 'hhp': metal(t, 0.035, 0.35, 6000, out); break;
    case 'hho': metal(t, 0.38, 0.45, 7000, out); { const n = ctx.createGain(); n.connect(filt('highpass', 7500)).connect(out); env(n, t, 0.25, 0.35); noise(t, 0.4, n); } break;
    case 'crash': {
      metal(t, 1.6, 0.35, 4500, out);
      const n = ctx.createGain(); n.connect(filt('highpass', 4000)).connect(out); env(n, t, 0.55, 1.5); noise(t, 1.6, n); break;
    }
    case 'ride': {
      metal(t, 0.7, 0.22, 6000, out);
      const p = ctx.createGain(); p.connect(out); env(p, t, 0.12, 0.6); tone('sine', 3200, 0, t, 0.6, p);
      const n = ctx.createGain(); n.connect(filt('bandpass', 9000, 1)).connect(out); env(n, t, 0.18, 0.5); noise(t, 0.55, n); break;
    }
    case 'tom1': case 'tom2': case 'floor': {
      const f = { tom1: 210, tom2: 165, floor: 105 }[id];
      const g = ctx.createGain(); g.connect(out); env(g, t, 0.95, id === 'floor' ? 0.5 : 0.36);
      tone('sine', f * 1.6, f, t, 0.45, g);
      const n = ctx.createGain(); n.connect(filt('lowpass', 3000)).connect(out); env(n, t, 0.12, 0.05); noise(t, 0.06, n); break;
    }
  }
}
function click(t, accent) {
  const g = ctx.createGain(); g.connect(metroGain); env(g, t, accent ? 0.7 : 0.4, 0.035, 0.001);
  tone('sine', accent ? 1760 : 1180, 0, t, 0.05, g);
}

/* ---------- scheduler ---------- */
let schedTimer = null, nextStep = 0, nextTime = 0, wakeLock = null;
const stepDur = () => 60 / S.bpm / SPB;
const curStep = () => S.steps[S.stepIdx];
const isActive = (id) => curStep().ids.includes(id);

function start() {
  ensureAudio();
  const len = S.parsed.len;
  const startStep = Math.floor(S.pausedPos > 0 ? S.pausedPos : 0) % len;
  const t0 = ctx.currentTime + 0.1;
  const countSteps = store.countIn ? 4 * SPB : 0;
  nextStep = startStep - countSteps;
  S.countBase = startStep - countSteps;
  S.countEnd = startStep;
  nextTime = t0;
  S.timeline = []; S.visEvents = []; S.expect = [];
  S.loop = 0; S.loopStats = { hits: 0, miss: 0, total: 0 };
  S.playing = true;
  $('#play').textContent = '❚❚'; $('#play').classList.add('playing');
  schedule();
  schedTimer = setInterval(schedule, 25);
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => (wakeLock = w)).catch(() => {});
}
function stop() {
  S.pausedPos = 0;
  S.playing = false;
  clearInterval(schedTimer);
  $('#play').textContent = '▶'; $('#play').classList.remove('playing');
  $('#countIn').textContent = '';
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}
function restartIfPlaying() { if (S.playing) { stop(); start(); } }

function schedule() {
  while (nextTime < ctx.currentTime + 0.12) {
    scheduleStep(nextStep, nextTime);
    S.timeline.push({ n: nextStep, t: nextTime, dur: stepDur() });
    nextTime += stepDur();
    nextStep++;
  }
  const cutoff = ctx.currentTime - 3;
  while (S.timeline.length > 2 && S.timeline[1].t < cutoff) S.timeline.shift();
}

function scheduleStep(n, t) {
  const len = S.parsed.len;
  const isBeat = n % SPB === 0;
  if (n < S.countEnd) {
    if ((n - S.countBase) % SPB === 0) {
      click(t, (n - S.countBase) === 0);
      S.visEvents.push({ t, count: 4 - (n - S.countBase) / SPB });
    }
    return;
  }
  const local = ((n % len) + len) % len;
  if (local === 0 && n > S.countEnd) endOfLoop(t);
  if (store.metro && isBeat) click(t, local % STEPS_PER_BAR === 0);
  if (n === S.countEnd) S.visEvents.push({ t, count: 0 });
  for (const note of S.parsed.byStep[local]) {
    const active = isActive(note.inst);
    let audible;
    if (S.mode === 'watch') audible = active;
    else audible = !active && store.backing;
    if (audible) voice(note.inst, t, note.vel * (active ? 1 : 0.6));
    if (active) {
      S.visEvents.push({ t, note });
      if (S.mode === 'try') S.expect.push({ t, note, loop: S.loop, judged: false });
    }
  }
}

function endOfLoop(t) {
  const ls = S.loopStats;
  const clean = S.mode === 'try' ? ls.total > 0 && ls.miss === 0 && ls.hits >= ls.total * 0.9 : true;
  if (S.mode === 'try' && ls.total > 0) {
    const acc = Math.round((ls.hits / ls.total) * 100);
    if (acc >= 90) { const k = `${S.groove.id}:${curStep().key}`; if (!store.done[k]) { store.done[k] = 1; save(); setTimeout(renderSteps, 0); } }
  }
  if (store.ramp && clean && S.bpm < 220) {
    setTimeout(() => { setBpm(S.bpm + 2, false); toast(`+2 BPM → ${S.bpm}`); }, Math.max(0, (t - ctx.currentTime) * 1000));
  }
  S.loop++;
  S.loopStats = { hits: 0, miss: 0, total: 0 };
}

function posAt(time) {
  const tl = S.timeline;
  if (!tl.length) return S.pausedPos;
  let e = tl[0];
  if (time < e.t) return e.n - (e.t - time) / e.dur;
  for (let i = tl.length - 1; i >= 0; i--) if (tl[i].t <= time) { e = tl[i]; break; }
  return e.n + (time - e.t) / e.dur;
}

/* ---------- input utente (Prova tu) ---------- */
function userHit(id) {
  ensureAudio();
  const t = ctx.currentTime;
  voice(id, t, 0.85);
  flashPiece(id);
  if (!(S.playing && S.mode === 'try')) return;
  const th = t - outLatency() - store.latency / 1000;
  let best = null, bestDt = 1;
  for (const e of S.expect) {
    if (e.judged || e.note.inst !== id) continue;
    const dt = Math.abs(e.t - th);
    if (dt < bestDt) { bestDt = dt; best = e; }
  }
  if (best && bestDt < 0.13) {
    best.judged = true;
    const grade = bestDt < 0.04 ? 'perfect' : 'good';
    S.stats[grade]++; S.stats.combo++; S.loopStats.hits += grade === 'perfect' ? 1 : 0.75; S.loopStats.total++;
    S.results.set(best, grade);
    const early = best.t > th;
    showJudge(grade === 'perfect' ? 'PERFETTO' : early ? 'IN ANTICIPO' : 'IN RITARDO', grade);
  } else {
    S.stats.extra++; S.stats.combo = 0;
    showJudge('FUORI TEMPO', 'miss');
  }
  updateScore();
}
function checkMisses(now) {
  const th = now - outLatency() - store.latency / 1000;
  for (const e of S.expect) {
    if (!e.judged && e.t < th - 0.14) {
      e.judged = true; S.results.set(e, 'miss');
      S.stats.miss++; S.stats.combo = 0; S.loopStats.miss++; S.loopStats.total++;
      showJudge('MANCATA', 'miss'); updateScore();
    }
  }
  while (S.expect.length && S.expect[0].judged && S.expect[0].t < th - 2) { S.results.delete(S.expect[0]); S.expect.shift(); }
}
function resetStats() { S.stats = { perfect: 0, good: 0, miss: 0, extra: 0, combo: 0 }; S.results.clear(); updateScore(); }
function accuracy() {
  const { perfect, good, miss, extra } = S.stats;
  const tot = perfect + good + miss + extra * 0.5;
  return tot ? Math.round(((perfect + good * 0.75) / tot) * 100) : null;
}
function updateScore() {
  const a = accuracy();
  $('#acc').textContent = a === null ? '–' : a + '%';
  $('#combo').textContent = S.stats.combo;
  const k = `${S.groove.id}:${curStep().key}`;
  const tot = S.stats.perfect + S.stats.good + S.stats.miss;
  if (a !== null && tot >= 16 && (!store.best[k] || a > store.best[k])) { store.best[k] = a; save(); }
  $('#best').textContent = store.best[k] ? store.best[k] + '%' : '–';
}
let judgeTimer;
function showJudge(text, cls) {
  const j = $('#judge'); j.textContent = text; j.className = 'judge ' + cls;
  clearTimeout(judgeTimer); judgeTimer = setTimeout(() => { j.textContent = ''; }, 450);
}

/* ---------- kit SVG ---------- */
const GEO = {
  crash: { x: 82, y: 66, rx: 52, ry: 15, cym: true, hit: [96, 66] },
  ride:  { x: 322, y: 80, rx: 56, ry: 16, cym: true, hit: [300, 84] },
  hh:    { x: 58, y: 162, rx: 40, ry: 12, hit: [70, 160] },
  tom1:  { x: 166, y: 116, rx: 33, ry: 13, h: 30, hit: [166, 116] },
  tom2:  { x: 238, y: 116, rx: 33, ry: 13, h: 30, hit: [238, 116] },
  kick:  { x: 204, y: 206, r: 60 },
  snare: { x: 128, y: 206, rx: 42, ry: 15, h: 24, hit: [132, 204] },
  floor: { x: 302, y: 200, rx: 46, ry: 17, h: 56, hit: [298, 198] },
};
const pieceOf = (id) => (id === 'hhc' || id === 'hho' || id === 'hhp' ? 'hh' : id);
const hitPoint = (id) => GEO[pieceOf(id)].hit;
const REST = { R: [88, 176], L: [138, 222] };
const PIVOT = { R: [196, 318], L: [96, 322] };

function buildKit() {
  const svg = $('#kit');
  const c = (id) => INST[id === 'hh' ? 'hhc' : id].color;
  const grad = (id) => `<linearGradient id="sh-${id}" x1="0" x2="1"><stop offset="0" stop-color="${c(id)}" stop-opacity=".35"/><stop offset=".45" stop-color="${c(id)}" stop-opacity=".95"/><stop offset="1" stop-color="${c(id)}" stop-opacity=".3"/></linearGradient>`;
  let defs = `<defs><filter id="blur"><feGaussianBlur stdDeviation="8"/></filter>
    <radialGradient id="cymg" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity=".2"/></radialGradient>
    <radialGradient id="kickg" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></radialGradient>
    ${['tom1', 'tom2', 'snare', 'floor'].map(grad).join('')}</defs>`;
  const floorGrid = Array.from({ length: 9 }, (_, i) => `<line x1="${20 + i * 45}" y1="262" x2="${-40 + i * 60}" y2="330" />`).join('') +
    [270, 290, 312].map((y) => `<line x1="0" y1="${y}" x2="400" y2="${y}"/>`).join('');
  const stand = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#6b6658" stroke-width="2"/>`;
  const cymbal = (id, g) => `<g class="pc" data-piece="${id}" style="color:${c(id)}">
      ${stand(g.x, g.y, g.x - 6, 285)}
      <ellipse class="glow" cx="${g.x}" cy="${g.y}" rx="${g.rx + 6}" ry="${g.ry + 8}" fill="${c(id)}" filter="url(#blur)"/>
      <g class="top"><ellipse cx="${g.x}" cy="${g.y}" rx="${g.rx}" ry="${g.ry}" fill="${c(id)}" fill-opacity=".75" stroke="${c(id)}" stroke-width="1.5"/>
      <ellipse cx="${g.x}" cy="${g.y}" rx="${g.rx}" ry="${g.ry}" fill="url(#cymg)"/>
      <ellipse cx="${g.x}" cy="${g.y - 2}" rx="${g.rx * 0.22}" ry="${g.ry * 0.35}" fill="${c(id)}" stroke="#0004"/></g></g>`;
  const drum = (id, g) => `<g class="pc" data-piece="${id}" style="color:${c(id)}">
      ${id === 'floor' ? stand(g.x - g.rx + 6, g.y + g.h, g.x - g.rx, 285) + stand(g.x + g.rx - 6, g.y + g.h, g.x + g.rx, 285) : id === 'snare' ? stand(g.x, g.y + g.h, g.x, 285) : ''}
      <ellipse class="glow" cx="${g.x}" cy="${g.y + g.h / 2}" rx="${g.rx + 8}" ry="${g.ry + g.h / 2 + 6}" fill="${c(id)}" filter="url(#blur)"/>
      <path d="M${g.x - g.rx},${g.y} v${g.h} a${g.rx},${g.ry} 0 0 0 ${2 * g.rx},0 v${-g.h} z" fill="url(#sh-${id})" stroke="${c(id)}" stroke-opacity=".7"/>
      <g class="top"><ellipse cx="${g.x}" cy="${g.y}" rx="${g.rx}" ry="${g.ry}" fill="${c(id)}" stroke="#ddd" stroke-opacity=".6" stroke-width="2"/>
      <ellipse cx="${g.x}" cy="${g.y}" rx="${g.rx - 3}" ry="${g.ry - 2}" fill="#fff" fill-opacity=".28"/></g></g>`;
  const k = GEO.kick, hh = GEO.hh;
  svg.innerHTML = defs +
    `<g stroke="#3a3550" stroke-width="1" opacity=".5">${floorGrid}</g>` +
    cymbal('crash', GEO.crash) + cymbal('ride', GEO.ride) +
    `<g class="pc" data-piece="kick" style="color:${c('kick')}">
      <ellipse class="glow" cx="${k.x}" cy="${k.y}" rx="${k.r + 10}" ry="${k.r + 10}" fill="${c('kick')}" filter="url(#blur)"/>
      <ellipse cx="${k.x + 8}" cy="${k.y}" rx="${k.r}" ry="${k.r}" fill="${c('kick')}" fill-opacity=".45"/>
      <g class="top"><ellipse cx="${k.x}" cy="${k.y}" rx="${k.r - 4}" ry="${k.r}" fill="${c('kick')}" stroke="#ddd" stroke-opacity=".55" stroke-width="3"/>
      <ellipse cx="${k.x}" cy="${k.y}" rx="${k.r - 4}" ry="${k.r}" fill="url(#kickg)"/>
      <text x="${k.x + 14}" y="${k.y + 4}" text-anchor="middle" font-size="10" font-weight="900" letter-spacing="2" fill="#fff" fill-opacity=".8">DRUMPATH</text></g></g>` +
    drum('tom1', GEO.tom1) + drum('tom2', GEO.tom2) +
    `<g class="pc" data-piece="hh" style="color:${c('hh')}">
      ${stand(hh.x, hh.y, hh.x, 290)}
      <ellipse class="glow" cx="${hh.x}" cy="${hh.y}" rx="${hh.rx + 8}" ry="${hh.ry + 10}" fill="${c('hh')}" filter="url(#blur)"/>
      <ellipse cx="${hh.x}" cy="${hh.y + 5}" rx="${hh.rx}" ry="${hh.ry}" fill="${c('hh')}" fill-opacity=".55"/>
      <g class="top" id="hhTop"><ellipse cx="${hh.x}" cy="${hh.y}" rx="${hh.rx}" ry="${hh.ry}" fill="${c('hh')}" fill-opacity=".8" stroke="${c('hh')}"/>
      <ellipse cx="${hh.x}" cy="${hh.y}" rx="${hh.rx}" ry="${hh.ry}" fill="url(#cymg)"/></g></g>` +
    drum('floor', GEO.floor) + drum('snare', GEO.snare) +
    `<g class="pedal" id="pedLF"><rect x="${hh.x - 9}" y="288" width="18" height="24" rx="4"/><text x="${hh.x}" y="300" class="tiptxt" fill="#bbb">LF</text></g>
     <g class="pedal" id="pedRF"><rect x="${k.x - 10}" y="280" width="20" height="28" rx="4"/><text x="${k.x}" y="294" class="tiptxt" fill="#bbb">RF</text></g>` +
    ['L', 'R'].map((h) => `<g id="stick${h}"><line class="stick" x1="${PIVOT[h][0]}" y1="${PIVOT[h][1]}" x2="${REST[h][0]}" y2="${REST[h][1]}"/>
      <circle class="tipdot" r="8" cx="${REST[h][0]}" cy="${REST[h][1]}"/><text class="tiptxt" x="${REST[h][0]}" y="${REST[h][1]}">${h}</text></g>`).join('');

  svg.querySelectorAll('.pc').forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const p = el.dataset.piece;
      userHit(p === 'hh' ? 'hhc' : p);
    });
  });
  svg.classList.toggle('mirror', !!store.left);
  updateKitDim();
}
function updateKitDim() {
  if (!S.steps.length) return;
  const ids = curStep().ids;
  document.querySelectorAll('#kit .pc').forEach((el) => {
    const p = el.dataset.piece;
    const members = p === 'hh' ? ['hhc', 'hho', 'hhp'] : [p];
    const inGroove = members.some((m) => S.parsed.present.includes(m));
    el.classList.toggle('dim', !members.some((m) => ids.includes(m)) && !(curStep().key === 'all' && inGroove));
  });
}
const hitTimers = {};
function flashPiece(id) {
  const p = pieceOf(id);
  const el = document.querySelector(`#kit .pc[data-piece="${p}"]`);
  if (el) {
    el.classList.remove('hit', 'wob'); void el.getBBox(); el.classList.add('hit', 'wob');
    clearTimeout(hitTimers[p]); hitTimers[p] = setTimeout(() => el.classList.remove('hit'), 110);
  }
  if (id === 'hho') { const top = $('#hhTop'); top.setAttribute('transform', 'translate(0,-7)'); setTimeout(() => top.removeAttribute('transform'), 260); }
  const ped = id === 'kick' ? $('#pedRF') : id === 'hhp' ? $('#pedLF') : null;
  if (ped) { ped.classList.add('on'); setTimeout(() => ped.classList.remove('on'), 110); }
  const limb = INST[id].limb;
  if (limb === 'R' || limb === 'L') {
    const hand = $(store.left ? (limb === 'R' ? '#handL' : '#handR') : (limb === 'R' ? '#handR' : '#handL'));
    hand.classList.add('on'); setTimeout(() => hand.classList.remove('on'), 110);
  }
}

/* bacchette: anticipano il colpo successivo con un arco */
function handNotes() {
  const out = { R: [], L: [] };
  for (const n of S.parsed.notes) if ((n.hand === 'R' || n.hand === 'L') && isActive(n.inst)) out[n.hand].push(n);
  for (const h of ['R', 'L']) out[h].sort((a, b) => a.step - b.step);
  return out;
}
let HN = { R: [], L: [] };
function updateSticks(pos) {
  const len = S.parsed.len;
  for (const h of ['R', 'L']) {
    const list = HN[h];
    let tip = REST[h];
    if (list.length && pos >= S.countEnd - 2 && S.playing) {
      const cyc = Math.floor(pos / len), loc = pos - cyc * len;
      let idx = list.findIndex((n) => n.step > loc);
      const next = idx >= 0 ? { s: list[idx].step + cyc * len, n: list[idx] } : { s: list[0].step + (cyc + 1) * len, n: list[0] };
      const pi = idx >= 0 ? idx - 1 : list.length - 1;
      const prev = pi >= 0 ? { s: list[pi].step + cyc * len, n: list[pi] } : { s: list[list.length - 1].step + (cyc - 1) * len, n: list[list.length - 1] };
      const a = prev.s < S.countEnd ? REST[h] : hitPoint(prev.n.inst);
      const b = hitPoint(next.n.inst);
      const gap = next.s - prev.s;
      let u = Math.min(1, Math.max(0, (pos - prev.s) / gap));
      if (gap > 8) { // pausa lunga: torna a riposo e riparti
        const back = 3 / gap;
        if (u < back) tip = lerp2(a, REST[h], ease(u / back));
        else if (u > 1 - back) { const v = (u - (1 - back)) / back; tip = arc(REST[h], b, v, 18); }
        else tip = REST[h];
      } else tip = arc(a, b, u, Math.min(34, 6 + gap * 5));
    }
    const g = $('#stick' + h);
    const [x, y] = tip;
    g.children[0].setAttribute('x2', x); g.children[0].setAttribute('y2', y);
    g.children[1].setAttribute('cx', x); g.children[1].setAttribute('cy', y);
    g.children[2].setAttribute('x', x); g.children[2].setAttribute('y', y);
  }
}
const lerp2 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
const ease = (u) => u * u * (3 - 2 * u);
function arc(a, b, u, lift) {
  const e = u < 0.5 ? ease(u * 2) * 0.5 : 0.5 + (u - 0.5);
  const p = lerp2(a, b, Math.min(1, e));
  // sale subito dopo il colpo e scende di scatto sul successivo
  const l = Math.sin(Math.PI * Math.pow(u, 0.7)) * lift;
  return [p[0], p[1] - l];
}

/* ---------- notazione a corsie ---------- */
const cv = $('#lanes'), g2 = cv.getContext('2d');
let dpr = 1, laneIds = [];
function sizeLanes() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  laneIds = S.parsed.present.slice();
  const h = 26 + laneIds.length * 30 + 8;
  cv.style.height = h + 'px';
  cv.width = Math.round(cv.clientWidth * dpr);
  cv.height = Math.round(h * dpr);
}
function drawLanes(pos, now) {
  const W = cv.width, H = cv.height, len = S.parsed.len;
  const pps = store.zoom * dpr, px = Math.round(W * 0.22);
  const top = 24 * dpr, lh = 30 * dpr;
  g2.clearRect(0, 0, W, H);
  // corsie
  laneIds.forEach((id, i) => {
    const y = top + i * lh + lh / 2;
    g2.strokeStyle = INST[id].color; g2.globalAlpha = isActive(id) ? 0.35 : 0.12; g2.lineWidth = 1.5 * dpr;
    g2.beginPath(); g2.moveTo(0, y); g2.lineTo(W, y); g2.stroke();
  });
  g2.globalAlpha = 1;
  const k0 = Math.floor(pos - px / pps) - 1, k1 = Math.ceil(pos + (W - px) / pps) + 1;
  g2.font = `700 ${10 * dpr}px ui-monospace,Menlo,monospace`; g2.textAlign = 'center';
  for (let k = k0; k <= k1; k++) {
    const x = px + (k - pos) * pps;
    const local = ((k % len) + len) % len;
    if (k % SPB === 0) {
      const barStart = local % STEPS_PER_BAR === 0;
      g2.strokeStyle = barStart ? '#4a4a5e' : '#26263a'; g2.lineWidth = (barStart ? 1.5 : 1) * dpr;
      g2.beginPath(); g2.moveTo(x, top - 4 * dpr); g2.lineTo(x, H); g2.stroke();
      g2.fillStyle = barStart ? '#bdb9ae' : '#6d6a7a';
      const beat = (local % STEPS_PER_BAR) / SPB + 1;
      g2.fillText(barStart ? `BAR ${Math.floor(local / STEPS_PER_BAR) + 1}` : String(beat), x, 14 * dpr);
    }
    if (k < S.countEnd && S.playing) continue;
    for (const n of S.parsed.byStep[local]) {
      const li = laneIds.indexOf(n.inst); if (li < 0) continue;
      const y = top + li * lh + lh / 2;
      const act = isActive(n.inst);
      const d = k - pos;
      let alpha = act ? 1 : 0.22;
      if (d < -0.3) alpha *= 0.35;
      const near = Math.abs(d) < 0.5 && S.playing;
      drawNote(n, x, y, alpha, near ? 1.35 : 1);
      if (act && S.mode === 'try') {
        const r = resultFor(n, k);
        if (r) { g2.globalAlpha = 1; g2.strokeStyle = r === 'perfect' ? '#5be08a' : r === 'good' ? '#f2c14e' : '#ff5a5a'; g2.lineWidth = 2 * dpr; g2.beginPath(); g2.arc(x, y, 12 * dpr, 0, 7); g2.stroke(); }
      }
      if (act && (n.hand === 'R' || n.hand === 'L') && pps > 22 * dpr) {
        g2.globalAlpha = alpha * 0.8; g2.fillStyle = '#cfcbbf'; g2.font = `700 ${8 * dpr}px system-ui`;
        g2.fillText(handLabel(n.hand), x, y + 14 * dpr);
        g2.font = `700 ${10 * dpr}px ui-monospace,Menlo,monospace`;
      }
    }
  }
  g2.globalAlpha = 1;
  // testina
  g2.strokeStyle = '#fff'; g2.lineWidth = 2 * dpr; g2.beginPath(); g2.moveTo(px, top - 6 * dpr); g2.lineTo(px, H); g2.stroke();
  // etichette
  laneIds.forEach((id, i) => {
    const y = top + i * lh + lh / 2;
    g2.fillStyle = 'rgba(16,16,23,.85)'; g2.fillRect(0, y - 9 * dpr, 30 * dpr, 18 * dpr);
    g2.fillStyle = INST[id].color; g2.globalAlpha = isActive(id) ? 1 : 0.4;
    g2.font = `800 ${9 * dpr}px system-ui`; g2.textAlign = 'left';
    g2.fillText(INST[id].short, 5 * dpr, y + 3 * dpr);
  });
  g2.globalAlpha = 1; g2.textAlign = 'center';
}
function resultFor(n, k) {
  for (const [e, r] of S.results) if (e.note === n && Math.abs(e.t - timeOfStep(k)) < 0.02) return r;
  return null;
}
function timeOfStep(k) {
  const tl = S.timeline; if (!tl.length) return -1;
  for (let i = tl.length - 1; i >= 0; i--) if (tl[i].n <= k) return tl[i].t + (k - tl[i].n) * tl[i].dur;
  return tl[0].t - (tl[0].n - k) * tl[0].dur;
}
const handLabel = (h) => (store.left ? (h === 'R' ? 'L' : 'R') : h);
function drawNote(n, x, y, alpha, scale) {
  const c = INST[n.inst].color, kind = INST[n.inst].kind, s = dpr * scale * (n.ghost ? 0.75 : n.accent ? 1.15 : 1);
  g2.globalAlpha = alpha; g2.fillStyle = c; g2.strokeStyle = c; g2.lineWidth = 1.5 * dpr;
  if (kind === 'cym') {
    g2.beginPath(); g2.ellipse(x, y - 2 * s, 8 * s, 3 * s, 0, 0, 7); g2.fill();
    g2.fillRect(x - 1 * s, y - 2 * s, 2 * s, 9 * s);
    if (n.inst === 'hho') { g2.beginPath(); g2.arc(x, y - 9 * s, 2.5 * s, 0, 7); g2.stroke(); }
    if (n.inst === 'crash') { g2.beginPath(); g2.moveTo(x - 6 * s, y - 8 * s); g2.lineTo(x + 6 * s, y + 4 * s); g2.stroke(); }
  } else if (kind === 'drum') {
    g2.beginPath(); g2.roundRect ? g2.roundRect(x - 8 * s, y - 5 * s, 16 * s, 11 * s, 3 * s) : g2.rect(x - 8 * s, y - 5 * s, 16 * s, 11 * s);
    n.ghost ? g2.stroke() : g2.fill();
    g2.fillStyle = '#ffffff55'; g2.beginPath(); g2.ellipse(x, y - 5 * s, 8 * s, 2.5 * s, 0, 0, 7); g2.fill();
  } else if (kind === 'kick') {
    g2.beginPath(); g2.arc(x, y, 8 * s, 0, 7); g2.stroke(); g2.beginPath(); g2.arc(x, y, 4 * s, 0, 7); g2.fill();
  } else {
    g2.beginPath(); g2.moveTo(x - 7 * s, y + 5 * s); g2.lineTo(x + 7 * s, y + 5 * s); g2.lineTo(x, y - 6 * s); g2.closePath(); g2.fill();
  }
  if (n.accent) { g2.globalAlpha = alpha; g2.fillStyle = '#fff'; g2.font = `900 ${9 * dpr}px system-ui`; g2.fillText('>', x, y - 10 * s); }
}

/* ---------- loop di rendering ---------- */
function frame() {
  requestAnimationFrame(frame);
  if (!S.parsed) return;
  let pos = S.pausedPos;
  if (S.playing && ctx) {
    const vnow = ctx.currentTime - outLatency();
    pos = posAt(vnow);
    while (S.visEvents.length && S.visEvents[0].t <= vnow) {
      const e = S.visEvents.shift();
      if (e.count !== undefined) {
        const el = $('#countIn'); el.textContent = e.count || ''; el.classList.remove('pop'); void el.offsetWidth; if (e.count) el.classList.add('pop');
      } else if (S.mode === 'watch') flashPiece(e.note.inst);
    }
    if (S.mode === 'try') checkMisses(ctx.currentTime);
  }
  drawLanes(pos, 0);
  updateSticks(pos);
}

/* ---------- UI ---------- */
function allGrooves() { return BUILTIN_GROOVES.concat(store.custom); }
function loadGroove(g, keepStep = false) {
  const wasPlaying = S.playing; if (wasPlaying) stop();
  S.groove = g; S.parsed = parseGroove(g); S.steps = buildSteps(g, S.parsed);
  if (!keepStep || S.stepIdx >= S.steps.length) S.stepIdx = 0;
  S.pausedPos = 0;
  store.grooveId = g.id; save();
  setBpm(g.bpm, false);
  $('#grooveTitle').textContent = `${g.name} · ${g.style || ''}`;
  renderSteps(); selectStep(S.stepIdx); sizeLanes(); resetStats();
  if (wasPlaying) start();
}
function renderSteps() {
  const nav = $('#steps'); nav.innerHTML = '';
  S.steps.forEach((st, i) => {
    const b = document.createElement('button');
    const done = store.done[`${S.groove.id}:${st.key}`];
    b.innerHTML = `<span class="dot" style="background:${st.color}"></span>${i + 1}. ${st.label}${done ? '<span class="done">✓</span>' : ''}`;
    b.className = i === S.stepIdx ? 'on' : '';
    b.onclick = () => selectStep(i);
    nav.appendChild(b);
  });
}
function selectStep(i) {
  S.stepIdx = i;
  const st = curStep();
  const badge = $('#stepBadge');
  badge.textContent = st.key === 'all' ? S.groove.name : st.label;
  badge.style.background = st.color; badge.style.color = '#111';
  $('#tip').textContent = st.tip;
  [...$('#steps').children].forEach((b, j) => b.classList.toggle('on', j === i));
  HN = handNotes(); updateKitDim(); renderPads(); resetStats();
  if (S.playing) { stop(); start(); }
}
function renderPads() {
  const wrap = $('#pads'); wrap.innerHTML = '';
  wrap.hidden = S.mode !== 'try';
  for (const id of curStep().ids) {
    const b = document.createElement('button'); b.className = 'pad';
    b.style.background = INST[id].color;
    b.innerHTML = `${INST[id].name}<small>${keyName(INST[id].key)}</small>`;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.classList.add('down'); userHit(id); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => b.classList.remove('down')));
    wrap.appendChild(b);
  }
}
const keyName = (k) => (k === 'SPACE' ? 'Spazio' : k);
function setMode(m) {
  S.mode = m;
  $('#modeWatch').classList.toggle('on', m === 'watch');
  $('#modeTry').classList.toggle('on', m === 'try');
  $('#score').hidden = m !== 'try';
  renderPads(); resetStats();
  if (S.playing) { stop(); start(); }
  if (m === 'try') toast('Suona tu le parti evidenziate: pad, tasti o tocca il kit');
}
function setBpm(v, restart = true) {
  S.bpm = Math.max(40, Math.min(220, Math.round(v)));
  $('#bpm').value = S.bpm; $('#bpmRead').textContent = S.bpm;
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800); }

// transport
$('#play').onclick = () => (S.playing ? stop() : start());
$('#bpm').oninput = (e) => setBpm(+e.target.value);
$('#bpmDown').onclick = () => setBpm(S.bpm - 1);
$('#bpmUp').onclick = () => setBpm(S.bpm + 1);
let taps = [];
$('#tapTempo').onclick = () => {
  const now = performance.now(); taps = taps.filter((t) => now - t < 2500); taps.push(now);
  if (taps.length >= 3) { const iv = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); setBpm(60000 / iv); toast(`${S.bpm} BPM`); }
};
const bindToggle = (sel, key) => {
  const el = $(sel); el.classList.toggle('on', !!store[key]);
  el.onclick = () => { store[key] = !store[key]; el.classList.toggle('on', store[key]); save(); };
};
bindToggle('#tglMetro', 'metro'); bindToggle('#tglCount', 'countIn'); bindToggle('#tglRamp', 'ramp');
$('#tglRamp').addEventListener('click', () => toast(store.ramp ? 'Allenamento velocità: +2 BPM a ogni giro pulito' : 'Velocità fissa'));
$('#modeWatch').onclick = () => setMode('watch');
$('#modeTry').onclick = () => setMode('try');

// tastiera
const keyMap = {};
INSTRUMENTS.forEach((i) => { keyMap[i.key === 'SPACE' ? ' ' : i.key.toLowerCase()] = i.id; });
const held = new Set();
document.addEventListener('keydown', (e) => {
  if (e.target.closest('dialog') || e.metaKey || e.ctrlKey) return;
  if (e.key === 'Enter') { e.preventDefault(); S.playing ? stop() : start(); return; }
  if (e.key === 'ArrowUp') { setBpm(S.bpm + 1); return; }
  if (e.key === 'ArrowDown') { setBpm(S.bpm - 1); return; }
  if (e.key === 'ArrowRight') { selectStep((S.stepIdx + 1) % S.steps.length); return; }
  if (e.key === 'ArrowLeft') { selectStep((S.stepIdx - 1 + S.steps.length) % S.steps.length); return; }
  const id = keyMap[e.key.toLowerCase()];
  if (id) { e.preventDefault(); if (held.has(e.code)) return; held.add(e.code); userHit(id); }
});
document.addEventListener('keyup', (e) => held.delete(e.code));
document.addEventListener('visibilitychange', () => { if (document.hidden && S.playing) stop(); });
window.addEventListener('resize', () => S.parsed && sizeLanes());

// dialoghi
document.querySelectorAll('dialog').forEach((d) => {
  d.addEventListener('click', (e) => { if (e.target === d || e.target.hasAttribute('data-close')) d.close(); });
});

// libreria
function openLibrary() {
  const list = $('#libList'); list.innerHTML = '';
  const add = (g, custom) => {
    const b = document.createElement('button'); b.className = 'item';
    const lv = g.level ? ' · ' + '●'.repeat(g.level) + '○'.repeat(3 - g.level) : '';
    b.innerHTML = `<span><b>${esc(g.name)}</b><small>${esc(g.style || 'Groove personalizzato')}${lv}</small></span><span class="bpm">${g.bpm} BPM</span>`;
    b.onclick = () => { loadGroove(g); $('#dlgLibrary').close(); };
    if (custom) {
      const x = document.createElement('span'); x.className = 'x'; x.textContent = '✕'; x.title = 'Elimina';
      x.onclick = (e) => { e.stopPropagation(); if (confirm(`Eliminare “${g.name}”?`)) { store.custom = store.custom.filter((c) => c.id !== g.id); save(); openLibrary(); } };
      b.appendChild(x);
    }
    list.appendChild(b);
  };
  const h = (t) => { const e = document.createElement('h4'); e.textContent = t; list.appendChild(e); };
  h('Lezioni'); BUILTIN_GROOVES.forEach((g) => add(g, false));
  if (store.custom.length) { h('I tuoi groove'); store.custom.forEach((g) => add(g, true)); }
  if (!$('#dlgLibrary').open) $('#dlgLibrary').showModal();
}
$('#btnLibrary').onclick = openLibrary;
$('#btnImport').onclick = () => $('#fileImport').click();
$('#fileImport').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const g = sanitize(JSON.parse(await f.text())); addCustom(g); loadGroove(g); $('#dlgLibrary').close(); toast('Groove importato'); }
  catch { toast('File non valido'); }
  e.target.value = '';
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function sanitize(o) {
  const bars = Math.max(1, Math.min(4, parseInt(o.bars) || 1));
  const tracks = {};
  for (const i of INSTRUMENTS) {
    const t = String((o.tracks || {})[i.id] || '').replace(/[^xXg.|]/g, '').replace(/\|/g, '');
    if (t.replace(/\./g, '')) tracks[i.id] = t.padEnd(bars * 16, '.').slice(0, bars * 16);
  }
  return { id: 'c' + Date.now().toString(36), name: String(o.name || 'Il mio groove').slice(0, 40),
    style: String(o.style || 'Groove personalizzato').slice(0, 80), bpm: Math.max(40, Math.min(220, parseInt(o.bpm) || 100)),
    bars, tracks, tips: {} };
}
function addCustom(g) { store.custom = store.custom.filter((c) => c.id !== g.id); store.custom.push(g); save(); }

// editor
let ed = null;
function openEditor() {
  const g = S.groove;
  ed = { name: g.name + (g.id.startsWith('c') ? '' : ' (copia)'), bpm: S.bpm, bars: g.bars, id: g.id.startsWith('c') ? g.id : null, tracks: {} };
  for (const i of INSTRUMENTS) ed.tracks[i.id] = ((g.tracks[i.id] || '').replace(/\|/g, '').padEnd(g.bars * 16, '.')).split('');
  $('#edName').value = ed.name; $('#edBpm').value = ed.bpm; $('#edBars').value = ed.bars;
  renderGrid(); $('#dlgEditor').showModal();
}
function renderGrid() {
  const grid = $('#edGrid'); const n = ed.bars * 16;
  grid.style.gridTemplateColumns = `auto repeat(${n}, 26px)`;
  grid.innerHTML = '';
  const cyc = ['.', 'x', 'X', 'g'];
  for (const i of INSTRUMENTS) {
    const row = ed.tracks[i.id];
    while (row.length < n) row.push('.');
    row.length = n;
    const lbl = document.createElement('div'); lbl.className = 'lbl'; lbl.textContent = i.name; lbl.style.color = i.color; grid.appendChild(lbl);
    for (let s = 0; s < n; s++) {
      const c = document.createElement('button'); c.className = 'cell';
      c.style.setProperty('--c', i.color);
      const paint = () => {
        c.classList.remove('v1', 'v2', 'v3');
        const v = row[s]; c.textContent = v === 'X' ? '>' : v === 'g' ? '( )' : '';
        if (v === 'x') c.classList.add('v1'); if (v === 'X') c.classList.add('v2'); if (v === 'g') c.classList.add('v3');
      };
      if (s % 4 === 0) c.classList.add('beat');
      if (s % 16 === 0 && s) c.classList.add('bar');
      c.onclick = () => { row[s] = cyc[(cyc.indexOf(row[s]) + 1) % 4]; paint(); if (row[s] !== '.') { ensureAudio(); voice(i.id, ctx.currentTime, VEL[row[s]]); } };
      paint(); grid.appendChild(c);
    }
  }
}
function editorGroove() {
  const tracks = {};
  for (const i of INSTRUMENTS) { const t = ed.tracks[i.id].join(''); if (t.replace(/\./g, '')) tracks[i.id] = t; }
  return { id: ed.id || 'c' + Date.now().toString(36), name: ($('#edName').value || 'Il mio groove').slice(0, 40),
    style: 'Groove personalizzato', bpm: Math.max(40, Math.min(220, +$('#edBpm').value || 100)), bars: ed.bars, tracks, tips: {} };
}
$('#btnEditor').onclick = openEditor;
$('#edBars').onchange = (e) => { ed.bars = +e.target.value; renderGrid(); };
$('#edClear').onclick = () => { for (const i of INSTRUMENTS) ed.tracks[i.id] = []; renderGrid(); };
$('#edPreview').onclick = () => {
  const g = editorGroove();
  if (!Object.keys(g.tracks).length) return toast('Aggiungi qualche colpo');
  loadGroove(g); S.stepIdx = S.steps.length - 1; selectStep(S.stepIdx); setMode('watch');
  if (!S.playing) start();
};
$('#edSave').onclick = () => {
  const g = editorGroove();
  if (!Object.keys(g.tracks).length) return toast('Aggiungi qualche colpo');
  ed.id = g.id; addCustom(g); loadGroove(g); $('#dlgEditor').close(); toast('Groove salvato');
};
$('#edExport').onclick = () => {
  const g = editorGroove(); const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(g, null, 2)], { type: 'application/json' }));
  a.download = g.name.replace(/[^\w-]+/g, '_') + '.json'; a.click();
};
$('#edShare').onclick = async () => {
  const g = editorGroove();
  const data = btoa(unescape(encodeURIComponent(JSON.stringify({ name: g.name, bpm: g.bpm, bars: g.bars, tracks: g.tracks }))));
  const url = location.origin + location.pathname + '#g=' + data;
  try { await navigator.clipboard.writeText(url); toast('Link copiato'); } catch { prompt('Copia il link', url); }
};

// impostazioni
function openSettings() {
  $('#setVol').value = store.vol; $('#setMetroVol').value = store.metroVol; $('#setLatency').value = store.latency;
  $('#latRead').textContent = store.latency + ' ms'; $('#setZoom').value = store.zoom;
  $('#setLeft').checked = store.left; $('#setBacking').checked = store.backing;
  $('#keyHelp').innerHTML = INSTRUMENTS.map((i) => `<b>${keyName(i.key)}</b> ${i.name}`).join(' · ') +
    '<br><b>Invio</b> play/stop · <b>↑↓</b> BPM · <b>←→</b> passo della lezione';
  $('#dlgSettings').showModal();
}
$('#btnSettings').onclick = openSettings;
$('#setVol').oninput = (e) => { store.vol = +e.target.value; if (master) master.gain.value = store.vol; save(); };
$('#setMetroVol').oninput = (e) => { store.metroVol = +e.target.value; if (metroGain) metroGain.gain.value = store.metroVol; save(); };
$('#setLatency').oninput = (e) => { store.latency = +e.target.value; $('#latRead').textContent = store.latency + ' ms'; save(); };
$('#setZoom').oninput = (e) => { store.zoom = +e.target.value; save(); };
$('#setLeft').onchange = (e) => { store.left = e.target.checked; $('#kit').classList.toggle('mirror', store.left); save(); };
$('#setBacking').onchange = (e) => { store.backing = e.target.checked; save(); };

/* ---------- avvio ---------- */
buildKit();
let initial = allGrooves().find((g) => g.id === store.grooveId) || BUILTIN_GROOVES[0];
const m = location.hash.match(/#g=([A-Za-z0-9+/=]+)/);
if (m) {
  try {
    const g = sanitize(JSON.parse(decodeURIComponent(escape(atob(m[1]))))); addCustom(g); initial = g;
    history.replaceState(null, '', location.pathname); setTimeout(() => toast(`Groove ricevuto: ${g.name}`), 300);
  } catch {}
}
// parametri nel link: ?groove=funk&step=all&mode=try&bpm=90
const qp = new URLSearchParams(location.search);
const qg = qp.get('groove') && allGrooves().find((g) => g.id === qp.get('groove'));
if (qg) initial = qg;
loadGroove(initial);
const qs = (qp.get('step') || qp.get('passo') || '').toLowerCase();
if (qs) {
  const alias = { completo: 'all', tutto: 'all', full: 'all', piatti: 'cym', base: 'base', tom: 'toms' };
  const key = alias[qs] || qs;
  let i = S.steps.findIndex((s) => s.key === key);
  if (i < 0 && /^\d+$/.test(qs)) i = Math.min(S.steps.length, +qs) - 1;
  if (i >= 0) selectStep(i);
}
const qm = (qp.get('mode') || '').toLowerCase();
if (qm === 'try' || qm === 'prova') setMode('try');
if (+qp.get('bpm')) setBpm(+qp.get('bpm'));
requestAnimationFrame(frame);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
