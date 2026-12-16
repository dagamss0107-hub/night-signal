// 밤장사 신호등 · SVG 골목판(svgmap) — 의존성 = ./light.js 하나 · 카카오 SDK · 지도 타일 · 외부 CDN 없음
// createSvgMap(el, {geojson, areaKey|bounds, lights, stores, onTap, zoom, ...}) → {update, select, setZoom, project, destroy}
// - 단순 등장방형 투영(경도 × cos(위도) · 위도) · 영역(areaKey 들의 사각형 + 여백 10%)을 판 크기에 맞춤
// - 바탕 = 우주에서 본 밤 위성 사진 느낌(검푸른 바탕 · 대기 띠 · 비네트는 ui.css .nightmap · 빛가루는 canvas drawDust)
// - 층: 골목 테두리(같이 여는 날 = #FFD58A) → 불 안 켠 가게(1px 어두운 점 · 눌러서 카드) → 역 → 불(light.js) → 내 위치
// - 불은 id 마다 한 번만 그림(2초 폴링에도 숨쉬기 · 플레어가 다시 시작되지 않게) · 새 불 · lit_at 이 바뀐 불만 1.2초 플레어
// - 멀리 보면(zoom < 0.8) 거품만 · 숨쉬는 불 60개 넘으면 모두 멈춤 · 움직임 줄이기면 정지
import { lightLayers, drawLight, applyLimits, drawDust, flagsOf, isReduced, rulesOf, ensureDefs } from './light.js';

const NS = 'http://www.w3.org/2000/svg';
const KX = 111320, KY = 110574;

const CSS = `
.nm-root { position: relative; overflow: hidden; }
.nm-root > canvas.nm-dust, .nm-root > svg.map { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.nm-root > svg.map { z-index: 2; }
.nm-root > .nm-labels { position: absolute; inset: 0; z-index: 3; pointer-events: none; }
.nm-lab { position: absolute; transform: translate(-50%, -100%); white-space: nowrap; font-size: var(--nm-lab, 15px); font-weight: 800; letter-spacing: -.02em;
  color: #f3f5fb; text-shadow: 0 1px 2px #000, 0 0 10px rgba(0,0,0,.9); display: flex; align-items: center; gap: 6px; }
.nm-lab small { font-size: inherit; font-weight: 650; color: #a3abc0; }
.nm-lab.dalbit::before { content: ''; width: .7em; height: .7em; border-radius: 50%; box-shadow: inset -.22em .07em 0 0 #DCE6FF; transform: rotate(-20deg); }
.nm-lab.here::before { content: ''; width: .5em; height: .5em; border-radius: 50%; background: #A99BFF; box-shadow: 0 0 8px #A99BFF; }
.nm-stn { position: absolute; transform: translate(-50%, 6px); font-size: var(--nm-stn, 14px); font-weight: 700; color: #c9d6ff; white-space: nowrap; text-shadow: 0 1px 2px #000, 0 0 8px #000; }
.map .nm-stn-dot { fill: #06080f; stroke: #c9d6ff; stroke-width: 1.5; stroke-opacity: .8; }
.map .nm-shop { fill: #c9d6ff; }
.map .nm-hit { fill: transparent; }
.map .nm-pickshop { fill: none; stroke: #fff; stroke-width: 1.5; }
`;
function injectCss(doc) {
  if (doc.getElementById('nm-css')) return;
  const s = doc.createElement('style'); s.id = 'nm-css'; s.textContent = CSS; doc.head.append(s);
}
function mk(doc, name, attrs, parent) {
  const n = doc.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
  if (parent) parent.append(n);
  return n;
}
// 점마다 숨쉬기 시작을 흩뜨릴 값(같은 id = 같은 값)
function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

/** 지오제이슨 영역들 → {s, n, w, e} */
export function boundsOf(geojson, keys) {
  const want = keys ? new Set([].concat(keys)) : null;
  let s = 90, n = -90, w = 180, e = -180;
  for (const f of (geojson && geojson.features) || []) {
    const p = f.properties || {};
    if (want && !want.has(p.key) && !want.has(p.cd)) continue;
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const poly of polys) for (const [x, y] of poly[0]) { if (y < s) s = y; if (y > n) n = y; if (x < w) w = x; if (x > e) e = x; }
  }
  return s <= n ? { s, n, w, e } : null;
}
/** 두 점 사이 직선 거리(m · 하버사인) */
export function distM(a, b) {
  if (!a || !b) return null;
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * opts = {
 *   geojson, areaKey(문자 · 배열) | bounds{s,n,w,e}, pad(여백 · 기본 0.1),
 *   lights(/api/lights lights[]), stores(/api/stores-all stores[] · 불 안 켠 가게는 어둡게),
 *   onTap({type:'light'|'store', light, store, id}), zoom(불 문법 확대 · 숫자 · <0.8 거품만), rules(/api/legend 응답 또는 규칙),
 *   now(() => 시연 시계 Date), together([골목키] · 없으면 lights flags.promiseDay 로), reduced(없으면 기기 설정),
 *   dust(true) · storeDots(true) · tapStores(true) · lightScale(1) · labels([{area|lat,lng, text, sub, cls}]) · stations([{name, lat, lng}]) · me({lat, lng})
 * }
 */
export function createSvgMap(el, opts = {}) {
  const doc = el.ownerDocument || document;
  injectCss(doc);
  el.classList.add('nm-root');
  if (!el.classList.contains('nightmap')) el.classList.add('nightmap');
  const o = { pad: 0.1, zoom: 1, dust: true, storeDots: true, tapStores: true, lightScale: 1, ...opts };
  let rules = rulesOf(o.rules);
  const reduced = () => (o.reduced ?? isReduced());
  const nowFn = typeof o.now === 'function' ? o.now : () => (o.now ? new Date(o.now) : new Date());

  const cv = doc.createElement('canvas'); cv.className = 'nm-dust'; cv.setAttribute('aria-hidden', 'true');
  const svg = mk(doc, 'svg', { class: 'map', role: 'group', 'aria-label': o.ariaLabel || '불 켜진 골목 지도' });
  const labWrap = doc.createElement('div'); labWrap.className = 'nm-labels';
  el.append(cv, svg, labWrap);
  const gAreas = mk(doc, 'g', { class: 'nm-areas' }, svg);
  const gShops = mk(doc, 'g', { class: 'nm-shops' }, svg);
  const gStn = mk(doc, 'g', { class: 'nm-stns' }, svg);
  const gLights = mk(doc, 'g', { class: 'nm-lights' }, svg);
  const gMe = mk(doc, 'g', { class: 'nm-me' }, svg);
  ensureDefs(doc, rules);

  let W = 0, H = 0, sc = 1, ox = 0, oy = 0;
  let B = o.bounds || boundsOf(o.geojson, o.areaKey) || { s: 37.54, n: 37.55, w: 127.05, e: 127.06 };
  const lat0 = (B.s + B.n) / 2;
  const kx = KX * Math.cos(lat0 * Math.PI / 180);
  // 여백 10%
  { const dy = (B.n - B.s) * o.pad, dx = (B.e - B.w) * o.pad; B = { s: B.s - dy, n: B.n + dy, w: B.w - dx, e: B.e + dx }; }
  const Wm = (B.e - B.w) * kx, Hm = (B.n - B.s) * KY;

  const project = (lat, lng) => [ox + (lng - B.w) * kx * sc, oy + (B.n - lat) * KY * sc];

  let lights = o.lights || [];
  let stores = o.stores || [];
  let storeById = new Map(stores.map((s) => [s.id, s]));
  let shopPts = [];          // [{x, y, s}] 누름 찾기용
  const drawn = new Map();   // id → {g, sig, litAt}
  const seenLit = new Map(); // id → lit_at(처음 그린 뒤 바뀌면 플레어)
  let first = true;
  let pickId = null, pickShop = null;

  function layout() {
    const r = el.getBoundingClientRect();
    W = el.clientWidth || r.width || 390; H = el.clientHeight || r.height || 300;
    sc = Math.min(W / Wm, H / Hm);
    ox = (W - Wm * sc) / 2; oy = (H - Hm * sc) / 2;
    svg.setAttribute('viewBox', `0 0 ${W.toFixed(1)} ${H.toFixed(1)}`);
    svg.setAttribute('preserveAspectRatio', 'none');
  }

  function drawDustLayer() {
    if (!o.dust) { cv.style.display = 'none'; return; }
    const dpr = Math.min(2, (typeof devicePixelRatio === 'number' && devicePixelRatio) || 1);
    cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // 가게 자리 = 아주 옅은 빛가루(밤 위성 사진에서 길을 따라 깔린 불빛처럼)
    const pts = [];
    for (const s of stores) {
      if (s.lat == null) continue;
      const [x, y] = project(s.lat, s.lng);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      pts.push({ x, y, w: 0.035 + (hash(s.id) % 100) / 1600 });
    }
    drawDust(ctx, pts, { seed: 23, scale: Math.max(0.55, Math.min(1.3, sc * 3.2)) });
  }

  function drawAreas() {
    gAreas.textContent = '';
    const tog = new Set(o.together || lights.filter((l) => l.flags && l.flags.promiseDay).map((l) => l.area || l.target));
    for (const f of (o.geojson && o.geojson.features) || []) {
      const key = f.properties && f.properties.key;
      const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
      let d = '';
      for (const poly of polys) for (const ring of poly) d += 'M' + ring.map(([x, y]) => project(y, x).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z';
      mk(doc, 'path', { class: tog.has(key) ? 'together' : 'road main', d, 'data-area': key, 'fill-rule': 'evenodd' }, gAreas);
    }
  }

  function drawShops() {
    gShops.textContent = '';
    shopPts = [];
    if (!o.storeDots) return;
    const litIds = new Set(lights.map((l) => l.store || l.id));
    const frag = doc.createDocumentFragment();
    for (const s of stores) {
      if (s.lat == null || litIds.has(s.id)) continue;
      const [x, y] = project(s.lat, s.lng);
      if (x < 0 || y < 0 || x > W || y > H) continue;
      shopPts.push({ x, y, s });
      frag.append(mk(doc, 'circle', { class: 'nm-shop', cx: x.toFixed(1), cy: y.toFixed(1), r: 0.5, 'fill-opacity': 0.16 }));
    }
    gShops.append(frag);
    if (pickShop) markShop(pickShop);
  }
  function markShop(s) {
    gShops.querySelectorAll('.nm-pickshop').forEach((n) => n.remove());
    if (!s) return;
    const [x, y] = project(s.lat, s.lng);
    mk(doc, 'circle', { class: 'nm-pickshop', cx: x.toFixed(1), cy: y.toFixed(1), r: 6 }, gShops);
  }

  function drawStations() {
    gStn.textContent = '';
    labWrap.querySelectorAll('.nm-stn').forEach((n) => n.remove());
    for (const st of o.stations || []) {
      if (st.lat == null) continue;
      const [x, y] = project(st.lat, st.lng);
      if (x < 0 || y < 0 || x > W || y > H) continue;
      mk(doc, 'circle', { class: 'nm-stn-dot', cx: x.toFixed(1), cy: y.toFixed(1), r: 4.5 }, gStn);
      const t = doc.createElement('div'); t.className = 'nm-stn'; t.textContent = st.name.endsWith('역') ? st.name : st.name + '역';
      // 판 가장자리에서 이름이 잘리지 않게(이름 폭 약 5글자 · 점은 제자리)
      t.style.left = Math.max(44, Math.min(W - 44, x)) + 'px'; t.style.top = y + 'px';
      labWrap.append(t);
    }
  }

  function drawLabels() {
    labWrap.querySelectorAll('.nm-lab').forEach((n) => n.remove());
    for (const lb of o.labels || []) {
      let x, y;
      if (lb.area) {
        const bb = boundsOf(o.geojson, lb.area);
        if (!bb) continue;
        [x] = project(bb.n, (bb.w + bb.e) / 2); [, y] = project(bb.n, bb.w);
        y -= 6;
      } else [x, y] = project(lb.lat, lb.lng);
      const d = doc.createElement('div'); d.className = 'nm-lab ' + (lb.cls || '');
      d.innerHTML = '';
      d.append(lb.text);
      if (lb.sub) { const sm = doc.createElement('small'); sm.textContent = lb.sub; d.append(sm); }
      d.style.left = Math.max(70, Math.min(W - 70, x)) + 'px'; d.style.top = Math.max(26, y) + 'px';
      labWrap.append(d);
    }
  }

  function drawMe() {
    gMe.textContent = '';
    if (!o.me || o.me.lat == null) return;
    const [x, y] = project(o.me.lat, o.me.lng);
    mk(doc, 'circle', { class: 'me-acc', cx: x, cy: y, r: 16 }, gMe);
    mk(doc, 'circle', { class: 'me', cx: x, cy: y, r: 6 }, gMe);
  }

  // 불: 바뀐 것만 다시 그림
  function drawLights(full) {
    const now = nowFn();
    const red = reduced();
    const zoom = o.zoom;
    const items = [];
    for (const l of lights) {
      const id = String(l.id || l.store);
      const store = storeById.get(l.store) || storeById.get(l.id) || null;
      const lat = l.lat ?? (store && store.lat), lng = l.lng ?? (store && store.lng);
      if (lat == null || lng == null) continue;
      const flags = flagsOf(l, { store, now, rules });
      const prev = seenLit.get(id);
      // 플레어는 그릴 때 한 번만: 처음 판에서는 서버가 '방금 켬'이라 한 불 · 그 뒤로는 새로 나타난 불 · lit_at 이 다시 찍힌 불(함께 체험 포함)
      const fresh = prev === undefined ? (first ? !!flags.justLit : true) : prev !== (l.lit_at || '');
      if (!red) flags.justLit = fresh;
      const L = lightLayers(flags, rules);
      items.push({ id, l, store, lat, lng, L, fresh, litAt: l.lit_at || '' });
    }
    applyLimits(items.map((it) => it.L), rules);
    const keep = new Set();
    for (const it of items) {
      keep.add(it.id);
      const [x, y] = project(it.lat, it.lng);
      const sig = JSON.stringify([x.toFixed(1), y.toFixed(1), it.L.body, it.L.inner, it.L.brightness, it.L.ring, it.L.motion, it.L.dot, it.L.badge, it.L.mine, zoom, red, it.l.nm]);
      const old = drawn.get(it.id);
      if (old && old.sig === sig && !full && !it.fresh) { seenLit.set(it.id, it.litAt); continue; }
      if (old) old.g.remove();
      const g = drawLight(gLights, x, y, it.L, {
        zoom, reduced: red, rules, scale: o.lightScale, phase: (hash(it.id) % 240) / 100,
        label: (it.l.nm || (it.store && it.store.nm) || '가게') + (it.l.kind === 'tip' ? ` · 손님 제보 ${it.l.tip_n || 1}명 · 확인 전` : it.l.until ? ` · ${it.l.until}까지` : ''),
        focusable: !!o.onTap,
      });
      g.setAttribute('data-id', it.id);
      g.setAttribute('data-kind', it.L.kind);
      if (it.fresh && it.L.motion === 'justLit') g.setAttribute('data-flare', String(Date.now()));
      mk(doc, 'circle', { class: 'nm-hit', r: (16 / o.lightScale).toFixed(1) }, g);
      if (pickId === it.id) g.classList.add('is-pick');
      drawn.set(it.id, { g, sig });
      seenLit.set(it.id, it.litAt);
    }
    // 목록에서 빠진 불(마감 지남 · 취소) = 0.6초 동안 사라짐
    for (const [id, d] of drawn) {
      if (keep.has(id)) continue;
      drawn.delete(id); seenLit.delete(id);
      if (red) d.g.remove();
      else { d.g.classList.add('is-gone'); setTimeout(() => d.g.remove(), 650); }
    }
    // 불 켠 가게는 위로(새 불이 맨 위)
    first = false;
  }

  function full() {
    layout();
    drawDustLayer(); drawAreas(); drawShops(); drawStations(); drawLabels(); drawMe();
    drawLights(true);
  }

  // 누름: 불이면 그 불 · 아니면 가장 가까운 어두운 가게(16px 안)
  function onClick(ev) {
    if (!o.onTap) return;
    const g = ev.target.closest && ev.target.closest('.lt');
    if (g && g.getAttribute('data-id')) {
      const id = g.getAttribute('data-id');
      const l = lights.find((x) => String(x.id || x.store) === id);
      if (l) { select(id); o.onTap({ type: 'light', id, light: l, store: storeById.get(l.store) || storeById.get(l.id) || null }); }
      return;
    }
    if (!o.tapStores || !shopPts.length) return;
    const r = svg.getBoundingClientRect();
    const kx2 = W / (r.width || W), ky2 = H / (r.height || H);
    const px = (ev.clientX - r.left) * kx2, py = (ev.clientY - r.top) * ky2;
    let best = null, bd = 16 * kx2;
    for (const p of shopPts) { const d = Math.hypot(p.x - px, p.y - py); if (d < bd) { bd = d; best = p; } }
    if (best) { pickShop = best.s; select(null); markShop(best.s); o.onTap({ type: 'store', id: best.s.id, light: null, store: best.s }); }
  }
  function onKey(ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const g = ev.target.closest && ev.target.closest('.lt');
    if (!g) return;
    ev.preventDefault();
    onClick({ target: g });
  }
  svg.addEventListener('click', onClick);
  svg.addEventListener('keydown', onKey);

  function select(id) {
    pickId = id ? String(id) : null;
    gLights.querySelectorAll('.lt.is-pick').forEach((n) => n.classList.remove('is-pick'));
    if (pickId) {
      const d = drawn.get(pickId);
      if (d) { d.g.classList.add('is-pick'); gLights.append(d.g); }
      pickShop = null; markShop(null);
    }
  }

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    let lastW = 0, lastH = 0;
    ro = new ResizeObserver(() => { if (el.clientWidth !== lastW || el.clientHeight !== lastH) { lastW = el.clientWidth; lastH = el.clientHeight; full(); } });
    ro.observe(el);
  }
  full();

  return {
    el, svg,
    /** 새 자료 넣기 — 바뀐 불만 다시 그림 · 가게 목록이 바뀌면 바탕도 다시 */
    update(next = {}) {
      if (next.rules) rules = rulesOf(next.rules);
      if (next.together) o.together = next.together;
      if (next.me !== undefined) { o.me = next.me; drawMe(); }
      if (next.stations) { o.stations = next.stations; drawStations(); }
      if (next.labels) { o.labels = next.labels; drawLabels(); }
      let shopsChanged = false;
      if (next.stores && next.stores !== stores) { stores = next.stores; storeById = new Map(stores.map((s) => [s.id, s])); shopsChanged = true; drawDustLayer(); }
      if (next.lights) {
        const before = new Set(lights.map((l) => l.store || l.id));
        lights = next.lights;
        const after = new Set(lights.map((l) => l.store || l.id));
        if (before.size !== after.size || [...after].some((x) => !before.has(x))) shopsChanged = true;
      }
      if (shopsChanged) drawShops();
      drawAreas();
      drawLights(false);
      return this;
    },
    select,
    setZoom(z) { o.zoom = z; drawLights(true); },
    project,
    /** 화면 위치(판 안 px) → 지도에 보이는지 */
    inView(lat, lng) { const [x, y] = project(lat, lng); return x >= 0 && y >= 0 && x <= W && y <= H; },
    size: () => ({ W, H, scale: sc }),
    redraw: full,
    destroy() { if (ro) ro.disconnect(); svg.removeEventListener('click', onClick); el.textContent = ''; },
  };
}
