'use strict';
// Kahaan? A daily guess-the-district game. No libraries, no network calls except its own data files.
(() => {
  const MAX_GUESSES = 6;
  const SITE_URL = location.origin + location.pathname;
  const STORE_KEY = 'kahaan:v1';
  const $ = s => document.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };

  // ---------- dates (the puzzle day follows India time for everyone) ----------
  const istToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const prettyDate = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  // ---------- storage ----------
  const store = (() => {
    let s;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { s = {}; }
    s.daily ||= {}; s.practice ||= {}; s.lang ||= 'en';
    return {
      get: () => s,
      save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch {} },
    };
  })();

  // ---------- geometry ----------
  const R = 6371, rad = x => x * Math.PI / 180;
  function haversine(a, b) {
    const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function bearing(a, b) {
    const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
    const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  const ARROWS = ['⬆️', '↗️', '➡️', '↘️', '⬇️', '↙️', '⬅️', '↖️'];
  const arrowFor = deg => ARROWS[Math.round(deg / 45) % 8];
  function band(km, correct) {
    if (correct) return { cls: 'g-good', sq: '🟩' };
    if (km < 250) return { cls: 'g-near', sq: '🟨' };
    if (km < 600) return { cls: 'g-mid', sq: '🟧' };
    return { cls: 'g-far', sq: '🟥' };
  }

  // ---------- state ----------
  let MAP, PUZ, SCHED, byCode = new Map(), puzzleById = new Map();
  let game = null;          // { mode, date, num, puzzle, rec }
  let selected = null;      // census code currently picked
  let svg, vb, home;

  async function load() {
    const get = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
    [MAP, PUZ, SCHED] = await Promise.all([get('data/map.json'), get('data/puzzles.json'), get('data/schedule.json')]);
    for (const d of MAP.districts) byCode.set(d.c, d);
    for (const p of PUZ) puzzleById.set(p.id, p);
  }

  const puzzleNumber = date => dayDiff(SCHED.start, date) + 1;
  function puzzleFor(date) {
    const i = dayDiff(SCHED.start, date);
    if (i < 0 || i >= SCHED.days.length) return null;
    return puzzleById.get(SCHED.days[i]) || null;
  }

  // ---------- map ----------
  function buildMap() {
    const NS = 'http://www.w3.org/2000/svg';
    svg = document.createElementNS(NS, 'svg');
    home = { x: MAP.viewBox[0] - 10, y: MAP.viewBox[1] - 10, w: MAP.viewBox[2] + 20, h: MAP.viewBox[3] + 20 };
    const g = document.createElementNS(NS, 'g');
    let html = '';
    for (const d of MAP.districts) html += `<path class="d" data-c="${d.c}" d="${d.d}"/>`;
    html += `<path class="states" d="${MAP.states}"/>`;
    g.innerHTML = html;
    svg.append(g);
    $('#map').append(svg);
    fitHome();
    enablePanZoom();
  }
  function setVB(v) {
    const r = $('#map').getBoundingClientRect();
    const aspect = r.width && r.height ? r.width / r.height : 1;
    // keep the viewBox the same shape as the box so taps map cleanly
    if (v.w / v.h > aspect) { const nh = v.w / aspect; v.y -= (nh - v.h) / 2; v.h = nh; }
    else { const nw = v.h * aspect; v.x -= (nw - v.w) / 2; v.w = nw; }
    vb = v;
    svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
  }
  const fitHome = () => setVB({ ...home });
  function zoomBy(f, cx, cy) {
    const minW = 25, maxW = home.w * 1.3;
    let w = Math.min(maxW, Math.max(minW, vb.w * f));
    const k = w / vb.w;
    if (cx == null) { cx = vb.x + vb.w / 2; cy = vb.y + vb.h / 2; }
    vb = { x: cx - (cx - vb.x) * k, y: cy - (cy - vb.y) * k, w, h: vb.h * k };
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  }
  function zoomToCodes(codes, pad = 1.8) {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const c of codes) {
      const p = svg.querySelector(`path[data-c="${c}"]`); if (!p) continue;
      const b = p.getBBox();
      x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.width); y2 = Math.max(y2, b.y + b.height);
    }
    if (!isFinite(x1)) return;
    const w = Math.max(60, (x2 - x1) * pad * 2), h = Math.max(60, (y2 - y1) * pad * 2);
    setVB({ x: (x1 + x2) / 2 - w / 2, y: (y1 + y2) / 2 - h / 2, w, h });
  }
  function toSvg(clientX, clientY) {
    const r = svg.getBoundingClientRect();
    return { x: vb.x + (clientX - r.left) / r.width * vb.w, y: vb.y + (clientY - r.top) / r.height * vb.h };
  }
  function enablePanZoom() {
    const pts = new Map();
    let start = null, moved = false, pinch = null;
    svg.addEventListener('pointerdown', e => {
      svg.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, vb: { ...vb }, target: e.target }; moved = false; }
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), vb: { ...vb }, mid: toSvg((a.x + b.x) / 2, (a.y + b.y) / 2) };
        moved = true;
      }
    });
    svg.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = svg.getBoundingClientRect();
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        vb = { ...pinch.vb };
        zoomBy(pinch.d / d, pinch.mid.x, pinch.mid.y);
      } else if (pts.size === 1 && start) {
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
        if (moved) {
          vb = { ...start.vb, x: start.vb.x - dx / r.width * start.vb.w, y: start.vb.y - dy / r.height * start.vb.h };
          svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
        }
      }
    });
    const end = e => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        if (!moved && start && e.type === 'pointerup') {
          const t = document.elementFromPoint(e.clientX, e.clientY);
          if (t && t.dataset && t.dataset.c) pick(+t.dataset.c, false);
        }
        start = null;
      } else if (pts.size === 1) {
        const [p] = [...pts.values()];
        start = { x: p.x, y: p.y, vb: { ...vb } }; moved = true;
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', e => {
      e.preventDefault();
      const p = toSvg(e.clientX, e.clientY);
      zoomBy(Math.exp(e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });
    svg.addEventListener('mousemove', e => {
      if (start) return;
      const c = e.target.dataset && e.target.dataset.c;
      showLabel(c ? +c : selected);
    });
    svg.addEventListener('mouseleave', () => showLabel(selected));
    $('#zoom-in').onclick = () => zoomBy(0.6);
    $('#zoom-out').onclick = () => zoomBy(1 / 0.6);
    $('#zoom-reset').onclick = fitHome;
    window.addEventListener('resize', () => setVB({ ...vb }));
  }
  const dname = d => `${d.n}, ${d.s}`;
  function showLabel(code) {
    const L = $('#map-label');
    const d = code != null && byCode.get(code);
    if (!d) { L.hidden = true; return; }
    L.textContent = dname(d); L.hidden = false;
  }
  function paintMap() {
    for (const p of svg.querySelectorAll('path.d')) p.setAttribute('class', 'd');
    if (!game) return;
    for (const g of game.rec.guesses) {
      const p = svg.querySelector(`path[data-c="${g.c}"]`);
      if (p) p.classList.add(band(g.km, g.ok).cls);
    }
    if (game.rec.done) for (const c of game.puzzle.codes) svg.querySelector(`path[data-c="${c}"]`)?.classList.add('answer');
    if (selected != null) svg.querySelector(`path[data-c="${selected}"]`)?.classList.add('sel');
  }

  // ---------- picking and guessing ----------
  function pick(code, fromSearch) {
    if (!game || game.rec.done) return;
    selected = code;
    const d = byCode.get(code);
    $('#search').value = d ? dname(d) : '';
    $('#suggest').hidden = true;
    const already = game.rec.guesses.some(g => g.c === code);
    $('#btn-guess').disabled = !d || already;
    $('#pick-hint').textContent = already ? 'You already guessed that district.' : d ? `Tap Guess to lock in ${d.n}.` : '';
    showLabel(code);
    paintMap();
    if (fromSearch) zoomToCodes([code], 3);
  }

  function guess() {
    if (!game || game.rec.done || selected == null) return;
    if (game.rec.guesses.some(g => g.c === selected)) return;
    const gd = byCode.get(selected);
    const ok = game.puzzle.codes.includes(selected);
    let best = null;
    for (const c of game.puzzle.codes) {
      const t = byCode.get(c); if (!t) continue;
      const km = haversine(gd, t);
      if (!best || km < best.km) best = { km, deg: bearing(gd, t) };
    }
    const km = ok ? 0 : Math.round(best.km);
    game.rec.guesses.push({ c: selected, km, deg: ok ? null : Math.round(best.deg), ok });
    if (ok) { game.rec.done = true; game.rec.won = true; }
    else if (game.rec.guesses.length >= MAX_GUESSES) { game.rec.done = true; game.rec.won = false; }
    if (game.rec.done) game.rec.finishedAt = Date.now();
    store.save();
    selected = null;
    $('#search').value = '';
    $('#btn-guess').disabled = true;
    $('#pick-hint').textContent = '';
    showLabel(null);
    render(true);
    if (game.rec.done) { zoomToCodes(game.puzzle.codes, 2.5); setTimeout(() => $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' }), 350); }
  }

  // ---------- search ----------
  let suggestions = [], sIdx = -1;
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '');
  function suggest() {
    const q = norm($('#search').value.trim());
    const ul = $('#suggest');
    if (q.length < 2 || !game || game.rec.done) { ul.hidden = true; return; }
    suggestions = MAP.districts
      .map(d => ({ d, n: norm(d.n), s: norm(d.s) }))
      .filter(x => x.n.includes(q) || (q.length > 3 && x.s.startsWith(q)))
      .sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || a.n.localeCompare(b.n))
      .slice(0, 8).map(x => x.d);
    sIdx = -1;
    ul.replaceChildren(...suggestions.map((d, i) => el('li', { onmousedown: ev => { ev.preventDefault(); pick(d.c, true); } },
      d.n, ' ', el('small', { text: d.s }))));
    ul.hidden = suggestions.length === 0;
  }
  function suggestKey(e) {
    const ul = $('#suggest');
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!ul.hidden && suggestions.length) pick(suggestions[Math.max(0, sIdx)].c, true);
      else if (selected != null) guess();
      return;
    }
    if (ul.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sIdx = (sIdx + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
      [...ul.children].forEach((li, i) => li.classList.toggle('on', i === sIdx));
    } else if (e.key === 'Escape') ul.hidden = true;
  }

  // ---------- rendering ----------
  const clueText = c => (store.get().lang === 'hi' && c.hi) ? c.hi : c.en;
  function render(justGuessed) {
    const p = game.puzzle, rec = game.rec;
    const wrong = rec.guesses.filter(g => !g.ok).length;
    const shown = rec.done ? p.clues.length : Math.min(p.clues.length, wrong + 1);
    const box = $('#clues'); box.replaceChildren();
    const cards = [];
    for (let i = 0; i < shown; i++) {
      cards.push(el('article', { class: 'clue' + (!rec.done && i === shown - 1 && justGuessed && i > 0 ? ' new' : '') },
        el('div', { class: 'n', text: `Clue ${i + 1} of ${p.clues.length}` }), el('p', { text: clueText(p.clues[i]) })));
    }
    // newest clue on top while playing; older ones fold away so the map stays in view
    if (!rec.done) {
      cards.reverse();
      box.append(cards[0]);
      if (cards.length > 1) {
        const det = el('details', { class: 'older' }, el('summary', { text: `Earlier clues (${cards.length - 1})` }), ...cards.slice(1));
        box.append(det);
      }
      if (shown < p.clues.length) box.append(el('div', { class: 'clues-more', text: `A new clue appears after each wrong guess. ${MAX_GUESSES - rec.guesses.length} guesses left.` }));
    } else {
      box.append(el('div', { class: 'clues-more', text: 'All the clues are below, with their stories.' }));
    }

    const list = $('#guesses'); list.replaceChildren();
    rec.guesses.forEach((g, i) => {
      const d = byCode.get(g.c), b = band(g.km, g.ok);
      list.append(el('li', {},
        el('span', { text: b.sq }),
        el('span', { class: 'nm' }, d ? d.n : '?', ' ', el('small', { text: d ? d.s : '' })),
        el('span', { class: 'km', text: g.ok ? 'Found it!' : `${g.km.toLocaleString('en-IN')} km` }),
        el('span', { class: 'dir', text: g.ok ? '📍' : arrowFor(g.deg), title: g.ok ? '' : 'Direction to the answer' })));
    });

    $('#guess-bar').hidden = rec.done;
    $('#pick-hint').hidden = rec.done;
    paintMap();
    renderResult();
  }

  function shareText() {
    const rec = game.rec, n = game.mode === 'daily' ? `#${game.num}` : `practice #${game.num}`;
    const score = rec.won ? rec.guesses.length : 'X';
    const line = rec.guesses.map(g => g.ok ? '🟩📍' : band(g.km, false).sq + arrowFor(g.deg)).join(' ');
    return `Kahaan? ${n} ${score}/${MAX_GUESSES}\n${line}\n${SITE_URL}`;
  }
  async function share() {
    const text = shareText();
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Copied. Paste it anywhere.'); }
    catch { prompt('Copy your result:', text); }
  }
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } };

  function renderResult() {
    const box = $('#result'), rec = game.rec, p = game.puzzle;
    if (!rec.done) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false;
    const hi = store.get().lang === 'hi';
    const head = el('div', {},
      el('h2', { text: rec.won ? `Shabaash! It was ${p.name}.` : `It was ${p.name}.` }),
      el('p', { class: 'lead', text: `${p.state}. ` + (rec.won ? `You found it in ${rec.guesses.length} ${rec.guesses.length === 1 ? 'guess' : 'guesses'}.` : 'Better luck tomorrow.') }));

    const sharePanel = el('div', { class: 'panel' },
      el('pre', { class: 'grid-preview', text: shareText().split('\n').slice(0, 2).join('\n') }),
      el('div', { class: 'row' },
        el('button', { class: 'primary', onclick: share, text: 'Share result' }),
        game.mode === 'daily'
          ? el('span', { class: 'lead' }, 'Next puzzle in ', el('span', { class: 'countdown', id: 'countdown' }))
          : el('button', { class: 'secondary', onclick: () => go(''), text: "Back to today's puzzle" })));

    const stories = el('ol', { class: 'stories' }, ...p.clues.map(c => el('li', {},
      el('div', { text: hi && c.hi ? c.hi : c.en }),
      el('div', { class: 'meta' }, (c.y ? c.y + ' · ' : ''), el('a', { href: c.src, target: '_blank', rel: 'noopener noreferrer', text: `Read the story on ${host(c.src)}` })))));
    const storyPanel = el('div', { class: 'panel' }, el('h3', { text: 'The real stories' }), stories);

    let factPanel = null;
    if (p.fact) {
      const f = p.fact, dl = el('dl');
      const add = (k, v) => { if (v != null && v !== '') dl.append(el('dt', { text: k }), el('dd', { text: v })); };
      add('Headquarters', f.hq);
      add('People (Census 2011)', f.population ? f.population.toLocaleString('en-IN') : null);
      add('Area', f.area_km2 ? `${Math.round(f.area_km2).toLocaleString('en-IN')} km²` : null);
      factPanel = el('div', { class: 'panel fact' }, el('h3', { text: `About ${p.name}` }),
        el('p', { text: hi && f.fact_hi ? f.fact_hi : f.fact }), dl,
        f.source ? el('a', { class: 'src', href: f.source, target: '_blank', rel: 'noopener noreferrer', text: `Source: ${host(f.source)}` }) : null);
    }
    box.replaceChildren(head, sharePanel, factPanel || '', storyPanel);
    tickCountdown();
  }
  let cdTimer;
  function tickCountdown() {
    clearInterval(cdTimer);
    const run = () => {
      const c = $('#countdown'); if (!c) return clearInterval(cdTimer);
      const now = Date.now() + 5.5 * 3600e3, next = Math.ceil(now / 864e5) * 864e5;
      let s = Math.max(0, Math.floor((next - now) / 1000));
      if (s === 0 && game.mode === 'daily' && game.date !== istToday()) { clearInterval(cdTimer); start(); return; }
      const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); s %= 60;
      c.textContent = `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
    };
    run(); cdTimer = setInterval(run, 1000);
  }

  // ---------- stats ----------
  function stats() {
    const daily = store.get().daily;
    const dates = Object.keys(daily).filter(d => daily[d].done).sort();
    const played = dates.length, won = dates.filter(d => daily[d].won).length;
    const dist = Array(MAX_GUESSES).fill(0);
    for (const d of dates) if (daily[d].won) dist[daily[d].guesses.length - 1]++;
    let max = 0, run = 0, prev = null;
    for (const d of dates) {
      if (daily[d].won) { run = prev && dayDiff(prev, d) === 1 && daily[prev].won ? run + 1 : 1; max = Math.max(max, run); }
      else run = 0;
      prev = d;
    }
    // current streak: unbroken wins ending today, or yesterday if today isn't finished
    let cur = 0, day = istToday();
    if (!(daily[day] && daily[day].done)) day = addDays(day, -1);
    while (daily[day] && daily[day].won) { cur++; day = addDays(day, -1); }
    return { played, won, dist, max, cur };
  }

  // ---------- dialogs ----------
  function dialog(...kids) {
    $('#dlg-body').replaceChildren(...kids);
    const d = $('#dlg');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  const closeDialog = () => { const d = $('#dlg'); d.close ? d.close() : d.removeAttribute('open'); };
  function showHelp() {
    dialog(el('h2', { text: 'How to play' }),
      el('p', { text: 'Every day, one Indian district hides behind six weird but true local news stories, retold without the place names.' }),
      el('ul', {},
        el('li', { text: 'Read the clue, then tap the district you think it is on the map (pinch or use + to zoom), or type its name. Tap Guess.' }),
        el('li', { text: 'Each wrong guess unlocks a new clue. The clues start vague and get easier.' }),
        el('li', { text: 'After each guess you see how far away the answer is and which way to go.' }),
        el('li', { text: 'You have six guesses. Afterwards, read the real stories and share your score.' })),
      el('div', { class: 'legend' }, el('span', { text: '🟩 found' }), el('span', { text: '🟨 under 250 km' }),
        el('span', { text: '🟧 under 600 km' }), el('span', { text: '🟥 farther' })),
      el('p', { class: 'lead', text: 'The map uses district borders from the 2011 Census. A district formed after 2011 counts as part of the district it came from.' }),
      el('p', {}, el('button', { class: 'primary', onclick: closeDialog, text: 'Play' })));
  }
  function showStats() {
    const s = stats(), top = Math.max(1, ...s.dist);
    const last = game && game.mode === 'daily' && game.rec.won ? game.rec.guesses.length - 1 : -1;
    dialog(el('h2', { text: 'Your stats' }),
      el('div', { class: 'stats-nums' },
        el('div', {}, el('b', { text: s.played }), el('span', { text: 'Played' })),
        el('div', {}, el('b', { text: s.played ? Math.round(100 * s.won / s.played) : 0 }), el('span', { text: 'Win %' })),
        el('div', {}, el('b', { text: s.cur }), el('span', { text: 'Streak' })),
        el('div', {}, el('b', { text: s.max }), el('span', { text: 'Best streak' }))),
      el('h3', { text: 'Guesses needed' }),
      el('div', { class: 'dist' }, ...s.dist.map((n, i) => el('div', {}, el('span', { text: i + 1 }),
        el('i', { class: i === last ? 'hl' : '', style: `width:${Math.max(8, 100 * n / top)}%`, text: n })))),
      el('p', { class: 'lead', text: 'Stats count daily puzzles only and are kept in this browser. Clearing your browser data resets them.' }));
  }
  function showPractice() {
    const today = istToday(), n = dayDiff(SCHED.start, today);
    const items = [];
    for (let i = n - 1; i >= 0; i--) {
      const date = addDays(SCHED.start, i), p = puzzleFor(date); if (!p) continue;
      const done = store.get().daily[date]?.done || store.get().practice[date]?.done;
      const won = store.get().daily[date]?.won || store.get().practice[date]?.won;
      items.push(el('li', {}, el('button', { onclick: () => { closeDialog(); go('#p/' + date); } },
        el('span', { text: `#${i + 1} · ${prettyDate(date)}` }),
        el('small', { text: done ? (won ? `${p.name} ✓` : `${p.name} ✗`) : 'Not played' }))));
    }
    dialog(el('h2', { text: 'Practice past puzzles' }),
      el('p', { class: 'lead', text: 'Replay any earlier day. Practice games don’t change your streak.' }),
      items.length ? el('ul', { class: 'plist' }, ...items)
        : el('p', { text: 'The first puzzle is today, so there is nothing to practise yet. Come back tomorrow.' }));
  }
  let toastT;
  function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => e.hidden = true, 2200); }

  // ---------- modes ----------
  function go(hash) {
    if (hash && location.hash !== hash) { location.hash = hash; return; } // hashchange calls start()
    if (!hash) history.replaceState(null, '', location.pathname + location.search);
    start();
  }
  function start() {
    const today = istToday();
    const m = location.hash.match(/^#p\/(\d{4}-\d{2}-\d{2})$/);
    let mode = 'daily', date = today;
    if (m && m[1] < today && puzzleFor(m[1])) { mode = 'practice'; date = m[1]; }
    const puzzle = puzzleFor(date);
    selected = null;
    if (!puzzle) { $('#subtitle').textContent = 'No puzzle scheduled for today.'; $('#clues').replaceChildren(el('p', { text: 'Check back soon.' })); return; }
    const bucket = mode === 'daily' ? store.get().daily : store.get().practice;
    // a practice replay of a day already finished as a daily starts fresh
    bucket[date] ||= { guesses: [], done: false };
    game = { mode, date, num: puzzleNumber(date), puzzle, rec: bucket[date] };
    $('#subtitle').textContent = `${mode === 'daily' ? 'Daily' : 'Practice'} #${game.num} · ${prettyDate(date)}`;
    const banner = $('#mode-banner');
    if (mode === 'practice') {
      banner.hidden = false;
      banner.replaceChildren(el('span', { text: `Practice: ${prettyDate(date)}` }), el('button', { onclick: () => go(''), text: "Today's puzzle →" }));
    } else banner.hidden = true;
    $('#search').value = ''; $('#btn-guess').disabled = true; $('#pick-hint').textContent = ''; showLabel(null);
    fitHome();
    render(false);
    if (game.rec.done) zoomToCodes(game.puzzle.codes, 2.5);
  }

  function setLang(l) {
    store.get().lang = l; store.save();
    $('#btn-lang').textContent = l === 'hi' ? 'EN' : 'हिं';
    $('#btn-lang').setAttribute('aria-label', l === 'hi' ? 'Show clues in English' : 'हिंदी में सुराग दिखाएँ');
    if (game) render(false);
  }

  async function init() {
    try { await load(); }
    catch (e) { $('#subtitle').textContent = 'Could not load the game data. Please refresh.'; return; }
    buildMap();
    $('#btn-guess').onclick = guess;
    $('#search').addEventListener('input', suggest);
    $('#search').addEventListener('keydown', suggestKey);
    $('#search').addEventListener('blur', () => setTimeout(() => $('#suggest').hidden = true, 150));
    $('#btn-help').onclick = showHelp;
    $('#btn-stats').onclick = showStats;
    $('#btn-practice').onclick = showPractice;
    $('#btn-lang').onclick = () => setLang(store.get().lang === 'hi' ? 'en' : 'hi');
    $('#dlg-close').onclick = closeDialog;
    $('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg') closeDialog(); });
    window.addEventListener('hashchange', start);
    setLang(store.get().lang);
    start();
    if (!store.get().seenHelp) { store.get().seenHelp = true; store.save(); showHelp(); }
  }
  init();
})();
