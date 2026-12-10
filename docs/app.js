'use strict';
const $ = s => document.querySelector(s);
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const norm = s => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const pad = n => String(n).padStart(2, '0');

// ---------- Plex ----------
const SERVER = localStorage.gtmServer || '';
const CID = localStorage.gtmCid || (localStorage.gtmCid = 'gtm-' + Math.random().toString(36).slice(2, 10));
// Platform must be a browser name: device names make Plex apply profiles that break transcodes.
const HDR = { 'X-Plex-Client-Identifier': CID, 'X-Plex-Product': 'Guess the Movie', 'X-Plex-Platform': 'Chrome', ...(localStorage.gtmToken && { 'X-Plex-Token': localStorage.gtmToken }) };
const url = (path, q = {}) => `${SERVER}${path}?${new URLSearchParams({ ...q, ...HDR })}`;
const plex = (path, q) => fetch(url(path, q), { headers: { Accept: 'application/json' } })
  .then(r => { if (!r.ok) throw Error('Plex ' + r.status); return r.json(); }).then(j => j.MediaContainer);

const lib = { movie: [], show: [] };
async function loadLibrary() {
  for (const s of (await plex('/library/sections')).Directory || []) {
    if (s.type !== 'movie' && s.type !== 'show') continue;
    for (const m of (await plex(`/library/sections/${s.key}/all`)).Metadata || []) lib[s.type].push({
      kind: s.type, key: m.ratingKey, guid: m.guid, title: m.title, orig: m.originalTitle || m.title, year: m.year,
      genres: (m.Genre || []).map(g => g.tag), cast: (m.Role || []).map(r => r.tag), duration: m.duration });
  }
}

// Titles in a language from Plex's own metadata service, whatever the library language; cached between visits.
async function loadTitles(lang) {
  const key = 'gtmT_' + lang, cache = JSON.parse(localStorage[key] || '{}'), all = [...lib.movie, ...lib.show];
  const id = x => x.guid?.startsWith('plex://') && x.guid.split('/').pop();
  const ids = [...new Set(all.map(id).filter(i => i && !(i in cache)))];
  await Promise.all(Array.from({ length: Math.ceil(ids.length / 20) }, async (_, n) => {
    const i = n * 20, j = await fetch(`https://metadata.provider.plex.tv/library/metadata/${ids.slice(i, i + 20).join(',')}?X-Plex-Language=${lang === 'en' ? 'en-US' : lang}`,
      { headers: { Accept: 'application/json', 'X-Plex-Token': localStorage.gtmUser || localStorage.gtmToken || '' } }).then(r => r.json()).catch(() => null);
    for (const m of j?.MediaContainer?.Metadata || []) cache[m.guid.split('/').pop()] = m.title;
  }));
  localStorage[key] = JSON.stringify(cache);
  for (const x of all) if (id(x)) (x.t ||= {})[lang] = cache[id(x)];
}

// ---------- settings ----------
// App, title and audio language. First run: the phone's language, or on an English phone the country of its time zone.
const LANGS = [['en', 'ENGLISH'], ['hu', 'MAGYAR'], ['de', 'DEUTSCH'], ['fr', 'FRANÇAIS'], ['it', 'ITALIANO'], ['es', 'ESPAÑOL']];
const ZONES = { Budapest: 'hu', Berlin: 'de', Vienna: 'de', Zurich: 'de', Paris: 'fr', Brussels: 'fr', Rome: 'it', Madrid: 'es' };
const LOCAL = [...(navigator.languages || [navigator.language]).map(l => l.slice(0, 2).toLowerCase()), ZONES[Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop()]]
  .find(l => l !== 'en' && LANGS.some(([c]) => c === l)) || 'en';
const L = (s, ...a) => (I18N[set.ui]?.[s] || s).replace(/\{(\d)\}/g, (_, i) => a[i]);
const OPTIONS = [
  ['content', 'PLAY WITH', [['movie', 'MOVIES'], ['show', 'SERIES'], ['both', 'BOTH']]],
  ['clip', 'CLIP LENGTH', [[5, '5 SEC'], [10, '10 SEC']]],
  ['view', 'CLIP', [['video', 'VIDEO'], ['audio', 'AUDIO ONLY']]],
  ['answer', 'ANSWER WITH', [['choice', '4 CHOICES'], ['search', 'TYPE TITLE']]],
  ['cast', 'CAST ROUND', [[0, 'OFF'], [1, 'ON']]],
  ['players', 'PLAYERS', [[2, '2'], [3, '3'], [4, '4']], 'party'],
  ['rounds', 'ROUNDS', [[5, '5'], [10, '10'], [20, '20']]],
];
const set = { content: 'movie', clip: 5, view: 'video', answer: 'choice', cast: 0, players: 2, rounds: 10, ui: LOCAL, titles: 'en', audio: LOCAL, ...JSON.parse(localStorage.gtmSet || '{}') };
if (![5, 10].includes(set.clip)) set.clip = 5; // older saves had 3 s
if (![2, 3, 4].includes(set.players)) set.players = 2; // older saves had a no-score mode
for (const k of ['ui', 'titles', 'audio']) if (!LANGS.some(([l]) => l === set[k])) set[k] = 'en';
const name = x => x.t?.[set.titles] || x.title;
const pool = () => set.content === 'both' ? [...lib.movie, ...lib.show] : lib[set.content];
let mode = 'solo', game = null;

function show(id) { document.querySelectorAll('section').forEach(s => s.hidden = s.id !== id); scrollTo(0, 0); }

function renderSetup() {
  $('#setupTitle').textContent = L(mode === 'solo' ? 'SOLO' : 'MULTIPLAYER');
  $('#opts').replaceChildren();
  for (const [k, label, vals, only] of OPTIONS) {
    if (only && only !== mode) continue;
    const d = el('div', 'opt'), seg = el('div', 'seg');
    d.append(el('label', 'mono', L(label)), seg);
    for (const [v, text] of vals) {
      const b = el('button', set[k] === v ? 'on' : '', L(text));
      b.onclick = () => { set[k] = v; localStorage.gtmSet = JSON.stringify(set); renderSetup(); };
      seg.append(b);
    }
    $('#opts').append(d);
  }
}

// ---------- clips: two video slots, the next clip loads while the current round runs ----------
const videos = [...document.querySelectorAll('#clip video')], hlsObj = [];
const sess = slot => `${CID}-${slot}`;
const clipMsg = t => { $('#clipMsg').textContent = t; $('#clip').classList.remove('busy'); };
const busy = () => { clipMsg(''); $('#clip').classList.add('busy'); }; // grey shimmer while a clip loads
let stopAt = 0;

function stopSlot(slot) {
  hlsObj[slot]?.destroy(); hlsObj[slot] = null;
  videos[slot].pause(); videos[slot].removeAttribute('src'); videos[slot].load();
  fetch(url('/video/:/transcode/universal/stop', { session: sess(slot) }), { keepalive: true }).catch(() => {});
}

const setAudio = (part, id) => fetch(url(`/library/parts/${part}`, { audioStreamID: id, allParts: 1 }), { method: 'PUT' });

// A game that was left may still be loading; it must not touch the slots the new game uses.
async function prepare(slot) {
  const g = game, live = () => { if (game !== g) throw Error('stale'); };
  for (let tries = 0; tries < 4; tries++) {
    const item = g.order[g.i++ % g.order.length];
    let h = null, restore = null;
    try {
      let path = `/library/metadata/${item.key}`, dur = item.duration, year = item.year, sub = '';
      if (item.kind === 'show') {
        const ep = pick(((await plex(`${path}/allLeaves`)).Metadata || []).filter(e => e.duration));
        live();
        path = ep.key; dur = ep.duration; year = ep.year || item.year; sub = `S${pad(ep.parentIndex)}E${pad(ep.index)} · ${ep.title}`;
      }
      const offset = Math.floor(dur / 1000 * (0.15 + Math.random() * 0.65)); // skip intros and credits
      stopSlot(slot);
      // Plex ignores a track in the request: switch the item's selected track, then put it back once the clip runs.
      const part = (await plex(path)).Metadata[0].Media[0].Part[0], aud = (part.Stream || []).filter(s => s.streamType === 2);
      const want = aud.find(s => s.languageTag === set.audio), was = aud.find(s => s.selected);
      // Always set it explicitly: a track shown as selected can still lose to the account's language preference.
      if (want) { await setAudio(part.id, want.id); if (was && was !== want) restore = () => setAudio(part.id, was.id); }
      live();
      const q = { path, protocol: 'hls', offset, directPlay: 0, directStream: 1, subtitles: 'none', session: sess(slot), 'X-Plex-Session-Identifier': sess(slot) };
      const d = await plex('/video/:/transcode/universal/decision', q); // start.m3u8 fails with 400 without it
      const lang = d.Metadata?.[0]?.Media?.[0]?.Part?.[0]?.Stream?.find(s => s.streamType === 2)?.languageTag;
      live();
      const v = videos[slot], src = url('/video/:/transcode/universal/start.m3u8', q);
      const start = await new Promise((res, rej) => {
        v.addEventListener('canplay', () => res(v.currentTime), { once: true });
        setTimeout(() => rej(Error('timeout')), 20000);
        if (window.Hls?.isSupported()) {
          h = hlsObj[slot] = new Hls({ maxBufferLength: 12 });
          h.on(Hls.Events.ERROR, (e, d) => d.fatal && rej(Error(d.details)));
          h.loadSource(src); h.attachMedia(v);
        } else { v.src = src; v.onerror = () => rej(Error('media')); v.load(); }
      });
      live();
      return { item, year, sub, slot, start, lang };
    } catch (e) {
      if (game !== g) { if (h && hlsObj[slot] === h) stopSlot(slot); throw Error('stale'); }
      console.warn('skipped', item.title, e); stopSlot(slot);
    } finally { restore?.(); }
  }
  throw Error(L("CAN'T LOAD CLIPS FROM PLEX"));
}

// Loudness leveling: an automatic gain steers every clip toward the same loudness, a limiter catches peaks.
let actx, agc;
function leveler() {
  if (actx) return actx.resume();
  if (!window.Hls?.isSupported()) return; // native HLS is cross-origin: routing it through Web Audio would mute it
  actx = new AudioContext();
  agc = new GainNode(actx);
  const meter = new AnalyserNode(actx, { fftSize: 2048 }), buf = new Float32Array(2048);
  const limiter = new DynamicsCompressorNode(actx, { threshold: -6, knee: 0, ratio: 20, attack: 0.002, release: 0.2 });
  agc.connect(limiter).connect(actx.destination);
  videos.forEach(v => { const s = actx.createMediaElementSource(v); s.connect(agc); s.connect(meter); });
  setInterval(() => {
    meter.getFloatTimeDomainData(buf);
    const db = 10 * Math.log10(buf.reduce((p, x) => p + x * x, 0) / buf.length);
    if (db < -60) return; // silence: keep the current gain instead of boosting noise
    const target = Math.min(16, Math.max(0.25, 10 ** ((-20 - db) / 20))); // aim for -20 dB, at most +24 dB
    agc.gain.setTargetAtTime(target, actx.currentTime, 0.4);
  }, 100);
}

function playClip() {
  const c = game.cur, v = videos[c.slot];
  v.currentTime = c.start; stopAt = c.start + set.clip;
  v.play().then(() => { clipMsg(''); $('#wave').classList.add('on'); game.r.t0 ??= performance.now(); })
    .catch(() => clipMsg(L('TAP REPLAY')));
}
videos.forEach(v => v.ontimeupdate = () => {
  if (game?.cur && v === videos[game.cur.slot] && !v.seeking && v.currentTime >= stopAt) { v.pause(); $('#wave').classList.remove('on'); }
});

// ---------- year dial: drag the ruler under a fixed needle ----------
const Y0 = 1920, Y1 = new Date().getFullYear(), PX = 10;
let year = 2000;
const ruler = $('#ruler');
ruler.style.width = (Y1 - Y0) * PX + 2 + 'px';
for (let y = Y0; y <= Y1; y += 10) ruler.insertAdjacentHTML('beforeend', `<span style="left:${(y - Y0) * PX + 1}px">${y}</span>`);
function setYear(y) { year = y; $('#year').textContent = y; ruler.style.transform = `translateX(${-(y - Y0) * PX - 1}px)`; }
$('#dial').onpointerdown = e => {
  const d = e.currentTarget, x0 = e.clientX, y0 = year;
  d.setPointerCapture(e.pointerId);
  d.onpointermove = m => {
    const y = Math.min(Y1, Math.max(Y0, Math.round(y0 - (m.clientX - x0) / PX)));
    if (y !== year) { setYear(y); navigator.vibrate?.(6); }
  };
};
$('#dial').onpointerup = $('#dial').onpointercancel = e => e.currentTarget.onpointermove = null;

// ---------- game ----------
// Pass the phone: players take turns, each plays a normal round; rounds are per player.
const turns = () => mode === 'party' ? set.players : 1;
const player = () => (game.round - 1) % turns();
const showPts = () => $('#pts').textContent = game.scores[player()];
const line = (label, detail, n) => game.r.lines.push([label, detail, n]);
function add(n, label, detail = '') { game.r.pts += n; game.scores[player()] += n; line(label, detail, n); showPts(); }

// Empty the game screen so nothing from the last round shows while the next one loads.
function clearRound() {
  $('#answers').replaceChildren(); $('#result').hidden = true; $('#step').hidden = true; $('#yearLabel').className = 'mono';
  $('#yearbox').hidden = true; $('#yearbox').classList.remove('locked'); $('#lockYear').hidden = false; setYear(2000);
  videos.forEach(v => v.classList.remove('cur')); ask('');
}

async function startGame() {
  if (pool().length < 4) return alert(L('Not enough titles in the library for this choice.'));
  game = { order: shuffle([...pool()]), i: 0, round: 0, scores: [0, 0, 0, 0], log: [] };
  game.next = prepare(0); game.next.catch(() => {});
  clearRound(); busy();
  $('#roundNo').textContent = $('#roundInfo').textContent = ''; $('#pts').textContent = 0;
  if (mode === 'solo') show('game'); // party shows the hand-over screen first
  const g = game;
  await loadTitles(set.titles);
  if (game === g) nextRound();
}

// Hand-over screen: whose turn it is, the standings, and READY to start the clip.
function handover(g) {
  const p = player(), t = $('#turnTitle');
  t.textContent = t.dataset.t = L('PLAYER {0}', p + 1);
  $('#turnRound').textContent = L('ROUND {0} / {1}', pad(Math.ceil(g.round / turns())), pad(set.rounds));
  $('#standings').replaceChildren(...g.scores.slice(0, set.players).map((s, i) => {
    const d = el('div', i === p ? 'row on' : 'row', L('PLAYER {0}', i + 1)); d.append(el('span', '', L('{0} PTS', s))); return d;
  }));
  $('#turnHint').textContent = L('PASS THE PHONE TO PLAYER {0}', p + 1);
  show('turn');
  return new Promise(res => $('#ready').onclick = () => { show('game'); res(); });
}

async function nextRound() {
  if (game.round >= set.rounds * turns()) return endGame();
  const g = game;
  g.round++;
  g.r = { pts: 0, lines: [], film: null, yearDone: false, castDone: false };
  if (mode === 'party') { await handover(g); if (game !== g) return; }
  $('#roundNo').textContent = L('ROUND {0} / {1}', pad(Math.ceil(g.round / turns())), pad(set.rounds));
  $('#roundInfo').textContent = mode === 'party' ? L("PLAYER {0}'S TURN", player() + 1) : `${L(set.clip + ' SEC')} · ${L(set.view === 'audio' ? 'AUDIO' : 'VIDEO')}`;
  showPts();
  clearRound();
  $('#yearLabel').textContent = L('RELEASE YEAR');
  $('#clip').classList.toggle('video', set.view === 'video');
  busy();
  let c;
  try { c = await g.next; } catch (e) { clipMsg(e.message); return; }
  if (game !== g) return; // left the game while loading
  g.cur = c;
  if (c.lang) $('#roundInfo').textContent += ` · ${c.lang.toUpperCase()}`; // audio language actually sent
  g.next = prepare(1 - c.slot); g.next.catch(() => {});
  videos[c.slot].classList.add('cur');
  ask(L(c.item.kind === 'show' ? 'WHICH SERIES?' : 'WHICH MOVIE?'));
  set.answer === 'search' ? renderSearch() : renderChoices();
  playClip();
}

function choices(item) {
  const kids = x => x.genres.some(t => /anim|csal|family|kid|child|gyerek/i.test(t));
  const p = pool().filter(x => x.kind === item.kind && name(x) !== name(item));
  // same lead actors first, then shared genres, then close year; a little noise so decoys vary
  const score = x => 10 * x.cast.filter(c => item.cast.includes(c)).length + 2 * x.genres.filter(t => item.genres.includes(t)).length
    + (Math.abs(x.year - item.year) <= 3 ? 3 : Math.abs(x.year - item.year) <= 8 ? 1 : 0) + Math.random() * 2;
  const ranked = p.filter(x => kids(x) === kids(item)).map(x => [score(x), x]).sort((a, b) => b[0] - a[0]).map(a => a[1]);
  const out = [item];
  for (const x of [...ranked, ...shuffle([...p])]) {
    if (x && !out.some(o => name(o) === name(x))) out.push(x);
    if (out.length === 4) break;
  }
  return shuffle(out);
}

function filmButton(x, i) {
  const b = el('button', 'ans', name(x));
  b.append(el('span', '', 'ABCD'[i] || ''));
  b.onclick = () => {
    const btns = [...$('#answers').querySelectorAll('.ans')];
    btns.forEach(o => { o.disabled = true; o.classList.add(o.film === game.cur.item ? 'ok' : 'dim'); });
    if (x !== game.cur.item) { b.classList.replace('dim', 'bad'); if (!btns.some(o => o.film === game.cur.item)) $('#answers').append(Object.assign(filmButton(game.cur.item, -1), { disabled: true, className: 'ans ok' })); }
    answerFilm(x === game.cur.item);
  };
  b.film = x;
  return b;
}
const renderChoices = () => $('#answers').append(...choices(game.cur.item).map(filmButton));

function renderSearch() {
  const item = game.cur.item, inp = el('input'), sugg = el('div', 'sugg'), skip = el('button', 'wide', L('NO IDEA'));
  inp.placeholder = L('TYPE THE TITLE…');
  inp.oninput = () => {
    const q = norm(inp.value.trim()), seen = new Set();
    sugg.replaceChildren();
    if (q.length < 2) return;
    for (const x of pool()) {
      if (x.kind !== item.kind || seen.has(name(x)) || !norm([x.title, x.orig, ...Object.values(x.t || {})].join(' ')).includes(q)) continue;
      seen.add(name(x)); sugg.append(filmButton(x, -1));
      if (seen.size === 4) break;
    }
  };
  // No idea ends the round with 0 points: no year or cast questions either.
  skip.onclick = () => {
    sugg.replaceChildren(Object.assign(filmButton(item, -1), { disabled: true, className: 'ans ok' }));
    Object.assign(game.r, { yearDone: true, castDone: true });
    answerFilm(false);
  };
  $('#answers').append(inp, sugg, skip);
}

function answerFilm(ok) {
  const r = game.r, inp = $('#answers input'), skip = $('#answers .wide');
  if (r.film !== null) return;
  r.film = ok;
  if (inp) { inp.disabled = true; skip?.remove(); }
  if (ok) {
    add(1, L('TITLE'), L('CORRECT'));
    if ((!r.t0 || performance.now() - r.t0 <= (set.clip + 3) * 1000)) add(1, L('FAST'));
    if (set.clip === 5 || set.view === 'audio') add(1, L('HARD SETTINGS'));
  } else { line(L('TITLE'), L('WRONG'), 0); navigator.vibrate?.(80); }
  next();
}

$('#lockYear').onclick = () => {
  const r = game.r, real = game.cur.year, d = Math.abs(year - real);
  if (r.yearDone) return;
  r.yearDone = true;
  const detail = L(d ? 'YEAR OFF BY {0}' : 'EXACT YEAR', d);
  if (d === 0) add(2, L('YEAR'), detail); else if (d <= 3) add(1, L('YEAR'), detail); else line(L('YEAR'), detail, 0);
  $('#yearLabel').textContent = detail; $('#yearLabel').className = `mono note ${d <= 3 ? 'ok' : 'bad'}`;
  $('#yearbox').classList.add('locked'); $('#lockYear').hidden = true;
  $('#year').innerHTML = `${year}<small>→ ${real}</small>`;
  next();
};

async function renderCast() {
  const r = game.r, item = game.cur.item, real = item.cast.slice(0, 3);
  // The library list only has 3 actors; a fake name must not be anyone from the full cast.
  const full = await plex(`/library/metadata/${item.key}`).then(m => (m.Metadata[0].Role || []).map(x => x.tag), () => item.cast);
  if (game?.r !== r) return;
  const others = shuffle([...new Set(pool().flatMap(x => x.cast.slice(0, 3)))].filter(n => !full.includes(n) && !real.includes(n))).slice(0, 6 - real.length);
  const chips = el('div', 'chips'), check = el('button', 'wide', L('CHECK'));
  for (const n of shuffle([...real, ...others])) { const b = el('button', 'chip', n); b.onclick = () => b.classList.toggle('on'); chips.append(b); }
  check.onclick = () => {
    let all = true;
    for (const b of chips.children) {
      const isReal = real.includes(b.textContent), on = b.classList.contains('on');
      if (on) b.classList.add(isReal ? 'ok' : 'bad'); else if (isReal) b.classList.add('miss');
      if (on !== isReal) all = false;
      b.disabled = true;
    }
    if (all) add(1, L('CAST'), L('CORRECT')); else { line(L('CAST'), L('WRONG'), 0); navigator.vibrate?.(80); }
    r.castDone = true; check.remove(); next();
  };
  ask(L('WHO WAS IN IT?'));
  $('#answers').replaceChildren(el('p', 'mono hint', L('PICK ALL THE ACTORS IN IT.')), chips, check);
}

const ask = t => $('#question').textContent = $('#question').dataset.t = t;

// One step at a time: title, then year, then the optional cast round, then the result. Each step ends with a NEXT button.
function next() {
  if (game.r.film === null) return;
  $('#step').textContent = L('NEXT');
  $('#step').hidden = false;
}

$('#step').onclick = () => {
  const r = game.r;
  $('#step').hidden = true;
  if (!r.yearDone) { $('#answers').replaceChildren(); ask(L('WHAT YEAR?')); $('#yearbox').hidden = false; return; }
  $('#yearbox').hidden = true;
  if (set.cast && !r.castDone && game.cur.item.cast.length >= 2) return renderCast();
  const c = game.cur, res = $('#result');
  game.log.push({ name: name(c.item), year: c.year, pts: r.pts, p: player() });
  $('#answers').replaceChildren(); ask(L('RESULTS'));
  res.hidden = false;
  const film = el('p', 'film', `${name(c.item)} · ${c.year}`), row = (label, detail, n, cls = 'srow') => {
    const d = el('div', cls); d.append(el('b', '', label), el('span', n ? 'ok' : 'bad', detail), el('i', n ? '' : 'zero', n ? `+${n}` : '0')); return d;
  };
  if (c.sub) film.append(el('small', '', c.sub));
  const nb = el('button', 'big', L(game.round >= set.rounds * turns() ? 'RESULTS' : 'NEXT'));
  nb.onclick = nextRound;
  const foot = el('div', 'foot');
  foot.append(row(L('TOTAL'), '', r.pts, 'srow total'), nb);
  res.replaceChildren(film, ...r.lines.map(a => row(...a)), foot);
};

const stopAll = () => { stopSlot(0); stopSlot(1); };

function endGame() {
  const g = game; game = null; stopAll();
  const box = $('#scores'), row = (a, b, cls = 'row') => { const d = el('div', cls, a); d.append(el('span', '', b)); return d; };
  box.replaceChildren();
  if (mode === 'party') {
    g.scores.slice(0, set.players).map((s, i) => [s, i]).sort((a, b) => b[0] - a[0])
      .forEach(([s, i], k) => box.append(row(L('PLAYER {0}', i + 1), L('{0} PTS', s), k ? 'row' : 'row total')));
  } else {
    box.append(row(`${g.scores[0]}`, L('PTS TOTAL'), 'row total'));
    g.log.forEach(l => box.append(row(l.name, `${l.year} · +${l.pts}`)));
  }
  show('end');
}

// ---------- wiring ----------
for (let i = 0; i < 22; i++) $('#wave').insertAdjacentHTML('beforeend', `<i style="animation-delay:-${(i * 0.37) % 0.9}s"></i>`);
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { mode = b.dataset.mode; renderSetup(); show('setup'); });
document.querySelectorAll('[data-home]').forEach(b => b.onclick = () => { stopAll(); game = null; show('home'); });
$('#start').onclick = () => { leveler(); startGame(); };
$('#again').onclick = () => { leveler(); startGame(); };
$('#replay').onclick = () => { if (game?.cur) { leveler(); playClip(); } }; // phones suspend Web Audio while paused
$('#gear').onclick = () => { renderSettings(); show('settings'); };

function applyLang() {
  document.documentElement.lang = set.ui;
  document.querySelectorAll('[data-l]').forEach(e => { e.dataset.l ||= e.textContent; e.textContent = L(e.dataset.l); if (e.classList.contains('echo')) e.dataset.t = e.textContent; });
  if (infoArgs) $('#libinfo').textContent = L(...infoArgs);
}

function renderSettings() {
  $('#langs').replaceChildren(...[['ui', 'APP LANGUAGE'], ['titles', 'TITLES'], ['audio', 'AUDIO']].map(([k, label]) => {
    const d = el('div', 'opt'), sel = el('select', 'pick');
    for (const [v, text] of LANGS) sel.append(Object.assign(el('option', '', text), { value: v, selected: set[k] === v }));
    sel.onchange = () => { set[k] = sel.value; localStorage.gtmSet = JSON.stringify(set); if (k === 'ui') { applyLang(); renderSettings(); } };
    d.append(el('label', 'mono', L(label)), sel);
    return d;
  }));
}
addEventListener('pagehide', stopAll);

// ---------- Plex sign-in (PIN flow) and server discovery ----------
let infoArgs = ['LOADING LIBRARY…'];
const info = (...a) => { infoArgs = a; $('#libinfo').textContent = L(...a); };
const PLEXTV = { Accept: 'application/json', 'X-Plex-Client-Identifier': CID, 'X-Plex-Product': 'Guess the Movie' };

async function signIn() {
  const w = open('', '_blank'); // open now: after an await the browser blocks pop-ups
  const pin = await fetch('https://plex.tv/api/v2/pins?strong=true', { method: 'POST', headers: PLEXTV }).then(r => r.json());
  const auth = `https://app.plex.tv/auth#?${new URLSearchParams({ clientID: CID, code: pin.code, 'context[device][product]': 'Guess the Movie' })}`;
  w ? w.location = auth : open(auth, '_blank');
  info('WAITING FOR PLEX SIGN-IN…');
  for (let i = 0; i < 150; i++) {
    await new Promise(r => setTimeout(r, 2000));
    const p = await fetch(`https://plex.tv/api/v2/pins/${pin.id}`, { headers: PLEXTV }).then(r => r.json());
    if (p.authToken) { w?.close(); return findServer(p.authToken); }
  }
  info('SIGN-IN TIMED OUT');
}

async function findServer(userToken) {
  info('LOOKING FOR YOUR SERVER…');
  const res = await fetch('https://clients.plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', { headers: { ...PLEXTV, 'X-Plex-Token': userToken } }).then(r => r.json());
  const servers = res.filter(r => r.provides.includes('server'));
  // Debug report for the user to copy when nothing is reachable; the plex.direct hash is left out.
  const dbg = [$('.ver').textContent, navigator.userAgent, `RESOURCES ${res.length} SERVERS ${servers.length}`];
  // shortcut: takes the first reachable server, owned ones first; add a picker if several servers are shared with you.
  for (const s of servers.sort((a, b) => b.owned - a.owned)) {
    dbg.push(`SERVER owned=${s.owned} presence=${s.presence} token=${!!s.accessToken} conns=${s.connections.length}`);
    for (const c of [...s.connections].sort((a, b) => a.relay - b.relay || b.local - a.local)) {
      const tag = `${c.uri.replace(/\.[0-9a-f]{32}\./, '.…')} local=${c.local} relay=${c.relay}`;
      if (location.protocol === 'https:' && c.protocol !== 'https') { dbg.push(`  ${tag} SKIP http`); continue; } // https page can't call http
      try {
        const r = await fetch(`${c.uri}/identity?X-Plex-Token=${s.accessToken}`, { signal: AbortSignal.timeout(4000) });
        if (r.ok) { localStorage.gtmServer = c.uri; localStorage.gtmToken = s.accessToken; localStorage.gtmUser = userToken; return location.reload(); }
        dbg.push(`  ${tag} HTTP ${r.status}`);
      } catch (e) { dbg.push(`  ${tag} ${e.name}: ${e.message}`); }
    }
  }
  info('NO REACHABLE PLEX SERVER FOUND');
  const b = $('#debug');
  b.hidden = false;
  b.onclick = () => navigator.clipboard.writeText(dbg.join('\n')).then(() => b.textContent = L('COPIED'), () => prompt('', dbg.join(' | ')));
}

$('#signin').onclick = () => signIn().catch(e => info('SIGN-IN FAILED ({0})', e.message));
$('#signout').onclick = () => { localStorage.removeItem('gtmServer'); localStorage.removeItem('gtmToken'); localStorage.removeItem('gtmUser'); location.reload(); };
$('#signout').hidden = !localStorage.gtmToken;
applyLang();
document.querySelectorAll('[data-mode]').forEach(b => b.disabled = true);
if (!SERVER) { info('SIGN IN TO PLAY'); $('#signin').hidden = false; document.querySelectorAll('[data-mode]').forEach(b => b.hidden = true); }
else loadLibrary().then(() => {
  info('{0} MOVIES · {1} SERIES', lib.movie.length, lib.show.length);
  document.querySelectorAll('[data-mode]').forEach(b => b.disabled = false);
}).catch(e => info("CAN'T REACH PLEX ({0})", e.message));
