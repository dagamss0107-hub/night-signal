// 밤장사 신호등 · SVG 골목판(svgmap) — 의존성 = ./light.js 하나 · 카카오 SDK · 지도 타일 · 외부 CDN 없음
// createSvgMap(el, {geojson, areaKey|bounds, lights, stores, onTap, zoom, ...}) → {update, select, setZoom, project, destroy}
// - 단순 등장방형 투영(경도 × cos(위도) · 위도) · 영역(areaKey 들의 사각형 + 여백 10%)을 판 크기에 맞춤
// - 바탕 = 우주에서 본 밤 위성 사진 느낌(검푸른 바탕 · 대기 띠 · 비네트는 ui.css .nightmap · 빛가루는 canvas drawDust)
// - 층: 골목 빛(같이 켠 가게 3 · 5 · 10곳마다 한 단계 · J9 12/18) → 길 · 길 이름 · 장소 이름(streets · OSM · 12/18 다감님 "어딘지 정도는 알아 볼 수 있어야") → 골목 테두리(같이 여는 날 = #FFD58A) → 불 안 켠 가게(1px 어두운 점 · 눌러서 카드) → 역 → 불(light.js) → 내 위치
// - 불은 id 마다 한 번만 그림(2초 폴링에도 숨쉬기 · 플레어가 다시 시작되지 않게) · 새 불 · lit_at 이 바뀐 불만 1.2초 플레어
// - 멀리 보면(zoom < 0.8) 거품만 · 숨쉬는 불 60개 넘으면 모두 멈춤 · 움직임 줄이기면 정지
import { lightLayers, drawLight, applyLimits, drawDust, flagsOf, isReduced, rulesOf, ensureDefs, areaGlowStep } from './light.js';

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
/* 길(OSM) — 큰길 · 골목길 · 샛길 · 밤 지도에 묻히는 어두운 남색 · 이름은 14px(글자 크기 기준) */
.map .st-w { fill: none; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.map .st-M { stroke: var(--st-major, #4a5a80); stroke-width: var(--st-mw, 2.4px); stroke-opacity: var(--st-op, .85); }
.map .st-m { stroke: var(--st-minor, #2f3a57); stroke-width: 1.1px; stroke-opacity: var(--st-op, .85); }
.map .st-s { stroke: #252e46; stroke-width: .8px; stroke-opacity: var(--st-op, .85); }
.map .st-n { font-size: 14px; font-weight: 650; fill: var(--st-name, #9aa6c4); paint-order: stroke; stroke: #05070d; stroke-width: 3.5px; stroke-linejoin: round; pointer-events: none; letter-spacing: -.01em; }
.nm-poi { position: absolute; transform: translate(-50%, -50%); white-space: nowrap; font-size: 14px; font-weight: 700; color: #c4cde3; text-shadow: 0 1px 2px #000, 0 0 8px #000, 0 0 3px #000; display: flex; align-items: center; gap: 5px; pointer-events: none; }
.nm-poi::before { content: ''; width: 7px; height: 7px; border-radius: 2px; background: #7d8bb0; flex: none; }
.nm-poi.uni::before, .nm-poi.shop::before, .nm-poi.mkt::before { background: #a7b4d6; }
.nm-poi.park::before { background: #5f8f7a; border-radius: 50%; }
.nm-attr { position: absolute; right: 8px; font-size: 14px; font-weight: 600; color: rgba(201, 214, 255, .62); text-shadow: 0 1px 2px #000; pointer-events: none; white-space: nowrap; }
/* 골목 빛: 단계가 오르는 순간 한 번 부풀었다 가라앉음(깜빡임 아님 · 움직임 줄이기면 없음) */
.map .nm-glow { pointer-events: none; transform-box: fill-box; transform-origin: center; }
.map .nm-glow.up { animation: nmGlowUp var(--nm-glow-sec, 1.2s) cubic-bezier(.2, .8, .2, 1) 1; }
@keyframes nmGlowUp { 0% { transform: scale(.82); } 45% { transform: scale(1.14); } 100% { transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .map .nm-glow.up { animation: none; } }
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

// '23:00' · '24:30' · '01:00' → '밤 11시' · '밤 12시 30분' · '새벽 1시'(card.js timeWords 와 같은 말 · 화면 읽기 프로그램용 이름)
function hmWords(hm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
  if (!m) return String(hm || '');
  let h = Number(m[1]); const mm = Number(m[2]);
  if (h < 6) h += 24;
  const tail = mm ? ` ${mm}분` : '';
  if (h >= 25) return `새벽 ${h - 24}시${tail}`;
  if (h === 24) return `밤 12시${tail}`;
  if (h >= 21) return `밤 ${h - 12}시${tail}`;
  if (h >= 18) return `저녁 ${h - 12}시${tail}`;
  if (h >= 12) return `오후 ${h === 12 ? 12 : h - 12}시${tail}`;
  return `오전 ${h}시${tail}`;
}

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
 *   glowCounts({골목키: 같이 켠 수} · 없으면 lights 에서 제보 빼고 셈) · promiseCounts({골목키: 오늘 약속 참여 수}) — 둘 중 큰 쪽으로 골목 빛 단계,
 *   dust(true) · storeDots(true) · tapStores(true) · lightScale(1) · labels([{area|lat,lng, text, sub, cls}]) · stations([{name, lat, lng}]) · me({lat, lng})
 *   inset({top, bottom} px 또는 그 값을 돌려주는 함수 · 판을 덮는 띠 높이 · 바뀌면 redraw())
 *   streets({ways:[{c:'M'|'m'|'s', n?, p:[[lng,lat]…]}], pois:[{n, k, lat, lng}]} · OSM · 길 선 + 큰길 이름 + 장소 이름) · streetOpts({names: 큰길 이름 최대 수, pois: 장소 최대 수})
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
  const gGlow = mk(doc, 'g', { class: 'nm-glows', 'aria-hidden': 'true' }, svg);
  const gStreets = mk(doc, 'g', { class: 'nm-streets', 'aria-hidden': 'true' }, svg);
  const gAreas = mk(doc, 'g', { class: 'nm-areas' }, svg);
  const gShops = mk(doc, 'g', { class: 'nm-shops' }, svg);
  const gStn = mk(doc, 'g', { class: 'nm-stns' }, svg);
  const gLights = mk(doc, 'g', { class: 'nm-lights' }, svg);
  const gMe = mk(doc, 'g', { class: 'nm-me' }, svg);
  ensureDefs(doc, rules);

  let W = 0, H = 0, sc = 1, ox = 0, oy = 0;
  let B = o.bounds || boundsOf(o.geojson, o.areaKey) || { s: 37.54, n: 37.55, w: 127.05, e: 127.06 };
  // fitPoints = 골목 밖이어도 판에 꼭 들어와야 할 점(골목 대표역 · 12/18 '어딘지 알아보게') — 사각형을 그 점까지 넓힘
  for (const p of o.fitPoints || []) { if (p && p.lat != null && p.lng != null) B = { s: Math.min(B.s, p.lat), n: Math.max(B.n, p.lat), w: Math.min(B.w, p.lng), e: Math.max(B.e, p.lng) }; }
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
    // inset = 판 위아래를 덮는 띠(손님 지도 위 칩 줄 · 아래 목록) 높이 — 골목을 그 사이 보이는 칸에 맞춤(J9-다 · 12/18 · 아래 목록 글 위로 골목 테두리가 겹치던 것)
    const ins = (typeof o.inset === 'function' ? o.inset() : o.inset) || {};
    const t = Math.max(0, Number(ins.top) || 0), bt = Math.max(0, Number(ins.bottom) || 0);
    const avail = H - t - bt >= H * 0.2 ? H - t - bt : H;   // 보이는 칸이 판의 20% 아래면 예전처럼 판 전체(작은 휴대폰 + 목록 줄이 많을 때 · 12/18 30% → 20%)
    const top = avail === H ? 0 : t;
    sc = Math.min(W / Wm, avail / Hm);
    ox = (W - Wm * sc) / 2; oy = top + (avail - Hm * sc) / 2;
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

  // 골목 빛 — 골목마다 타원 하나(불 수와 상관없이 골목 수만큼) · 단계가 바뀔 때만 다시 그림
  const glowSeen = new Map();   // 골목키 → 지난 단계(처음 그릴 때는 부풀지 않음)
  let glowSig = '';
  function glowCountOf(key) {
    let n;
    if (o.glowCounts && o.glowCounts[key] != null) n = Number(o.glowCounts[key]) || 0;
    else { n = 0; for (const l of lights) if (l.kind !== 'tip' && (l.area || l.target) === key) n++; }
    const p = o.promiseCounts && Number(o.promiseCounts[key]);
    return Math.max(n, p || 0);
  }
  function drawGlow(force) {
    const feats = (o.geojson && o.geojson.features) || [];
    const items = feats.map((f) => { const key = f.properties && f.properties.key; return { key, g: areaGlowStep(glowCountOf(key), rules) }; });
    const sig = JSON.stringify([W, H, items.map((it) => it.g.step)]);
    if (!force && sig === glowSig) return;
    glowSig = sig;
    gGlow.textContent = '';
    const red = reduced();
    for (const it of items) {
      const prev = glowSeen.get(it.key);
      glowSeen.set(it.key, it.g.step);
      if (!it.g.step) continue;
      const bb = boundsOf(o.geojson, it.key);
      if (!bb) continue;
      const [x0, y0] = project(bb.n, bb.w), [x1, y1] = project(bb.s, bb.e);
      const up = prev !== undefined && it.g.step > prev && !red;
      const e = mk(doc, 'ellipse', {
        class: 'nm-glow s' + it.g.step + (up ? ' up' : ''), 'data-area': it.key, 'data-step': it.g.step,
        cx: ((x0 + x1) / 2).toFixed(1), cy: ((y0 + y1) / 2).toFixed(1),
        rx: Math.max(28, ((x1 - x0) / 2) * it.g.r).toFixed(1), ry: Math.max(28, ((y1 - y0) / 2) * it.g.r).toFixed(1),
        fill: 'url(#lt-area)', opacity: it.g.opacity,
      }, gGlow);
      if (up) e.style.setProperty('--nm-glow-sec', it.g.pulseSec + 's');
    }
  }

  // 길 · 길 이름 · 장소 이름(OSM) — 판 크기가 바뀔 때만 다시 그림(불 폴링과 상관없음)
  // 이름은 겹치지 않게 앞에서부터 자리를 잡음(큰길 이름 → 장소) · 역 이름 · 골목 이름표 자리는 비움
  function drawStreets() {
    gStreets.textContent = '';
    labWrap.querySelectorAll('.nm-poi, .nm-attr').forEach((n) => n.remove());
    const st = o.streets;
    if (!st || !Array.isArray(st.ways) || !st.ways.length) return;   // 받지 못한 골목(길 0)은 출처 글도 안 그림
    const so = { names: 6, pois: 6, ...(o.streetOpts || {}) };
    const ins = (typeof o.inset === 'function' ? o.inset() : o.inset) || {};
    const top = Math.max(0, Number(ins.top) || 0), bot = H - Math.max(0, Number(ins.bottom) || 0);
    const inY = (y) => y > top + 10 && y < bot - 10;
    const frag = doc.createDocumentFragment();
    const byName = new Map();   // 이름 → 가장 긴 조각(이름 자리)
    for (const w of st.ways) {
      if (!w.p || w.p.length < 2) continue;
      let d = ''; let best = null;
      for (let i = 0; i < w.p.length; i++) {
        const [x, y] = project(w.p[i][1], w.p[i][0]);
        d += (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1);
        if (i && w.n && w.c === 'M') {
          const [x0, y0] = project(w.p[i - 1][1], w.p[i - 1][0]);
          const len = Math.hypot(x - x0, y - y0);
          const mx = (x + x0) / 2, my = (y + y0) / 2;
          if (len > 40 && mx > 30 && mx < W - 30 && inY(my) && (!best || len > best.len)) best = { len, x: mx, y: my, a: Math.atan2(y - y0, x - x0) * 180 / Math.PI };
        }
      }
      frag.append(mk(doc, 'path', { class: 'st-w st-' + (w.c || 's'), d }));
      if (best) { const o2 = byName.get(w.n); if (!o2 || best.len > o2.len) byName.set(w.n, best); }
    }
    gStreets.append(frag);
    // 자리 잡기(겹침 막기 · 대략 상자)
    const boxes = [];
    for (const n of labWrap.querySelectorAll('.nm-stn, .nm-lab')) { const r = n.getBoundingClientRect(), R0 = el.getBoundingClientRect(); boxes.push([r.left - R0.left - 4, r.top - R0.top - 4, r.right - R0.left + 4, r.bottom - R0.top + 4]); }
    const free = (b) => !boxes.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);
    // 출처 글 자리: 오른쪽 아래 → 왼쪽 아래 → 오른쪽 위 가운데 역 이름 · 골목 이름표와 안 겹치는 곳 · 이름들은 그 자리를 피함
    const AW = 150;
    const spots = [[W - AW - 8, bot - 30], [8, bot - 30], [W - AW - 8, top + 6]];
    const spot = spots.find(([x, y]) => free([x, y, x + AW, y + 24])) || spots[0];
    boxes.push([spot[0], spot[1], spot[0] + AW, spot[1] + 24]);
    let nn = 0;
    for (const [name, b] of [...byName.entries()].sort((a, c) => c[1].len - a[1].len)) {
      if (nn >= so.names) break;
      const wpx = name.length * 13.5 + 8;
      if (wpx > b.len * 1.6) continue;   // 길 조각보다 많이 긴 이름은 안 씀
      if (/\d+길$/.test(name)) continue;   // '아차산로36길' 같은 번호 길은 이름을 안 붙임(어수선 · 어딘지 알아보는 데는 큰길 이름이면 됨)
      let a = b.a; if (a > 90) a -= 180; if (a < -90) a += 180;
      const half = Math.abs(Math.cos(a * Math.PI / 180)) * wpx / 2 + 10, halfH = Math.abs(Math.sin(a * Math.PI / 180)) * wpx / 2 + 10;
      const bx = [b.x - half, b.y - halfH, b.x + half, b.y + halfH];
      if (!free(bx)) continue;
      boxes.push(bx); nn++;
      const t = mk(doc, 'text', { class: 'st-n', x: b.x.toFixed(1), y: b.y.toFixed(1), 'text-anchor': 'middle', 'dominant-baseline': 'central', transform: `rotate(${a.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)})` });
      t.textContent = name;
      gStreets.append(t);
    }
    const RANK = { uni: 0, shop: 1, mkt: 1, spot: 1, park: 2, hos: 3, etc: 4 };
    let np = 0;
    for (const p of [...(st.pois || [])].sort((a, c) => (RANK[a.k] ?? 4) - (RANK[c.k] ?? 4))) {
      if (np >= so.pois) break;
      if (p.k === 'hos' && !/대학교?병원|의료원/.test(p.n)) continue;
      const [x, y] = project(p.lat, p.lng);
      if (x < 40 || x > W - 40 || !inY(y)) continue;
      const wpx = p.n.length * 14 + 20;
      const bx = [x - wpx / 2, y - 11, x + wpx / 2, y + 11];
      if (!free(bx)) continue;
      boxes.push(bx); np++;
      const d = doc.createElement('div'); d.className = 'nm-poi ' + (p.k || '');
      d.textContent = p.n;
      d.style.left = Math.max(wpx / 2 + 4, Math.min(W - wpx / 2 - 4, x)) + 'px'; d.style.top = y + 'px';
      labWrap.append(d);
    }
    const at = doc.createElement('div'); at.className = 'nm-attr'; at.textContent = '© OpenStreetMap';
    at.style.top = (spot[1] + 4) + 'px'; at.style.right = 'auto'; at.style.left = spot[0] + 'px'; at.style.width = AW + 'px'; at.style.textAlign = spot[0] < W / 2 ? 'left' : 'right';
    labWrap.append(at);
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
      if (l.test && flags.kind === 'real') flags.kind = 'trial';   // 테스트 매장 불(J44) = 체험처럼 보라 점 · 실제 매장 불과 구분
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
        label: (it.l.nm || (it.store && it.store.nm) || '가게') + (it.l.kind === 'tip' ? ` · 손님 제보 ${it.l.tip_n || 1}명 · 확인 전` : it.l.until ? ` · ${hmWords(it.l.until)}까지` : ''),   // 문구 점검 69: '23:00' 대신 '밤 11시' 꼴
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
    drawDustLayer(); drawGlow(true); drawAreas(); drawShops(); drawStations(); drawLabels(); drawStreets(); drawMe();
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
      if (next.glowCounts) o.glowCounts = next.glowCounts;
      if (next.promiseCounts) o.promiseCounts = next.promiseCounts;
      if (next.me !== undefined) { o.me = next.me; drawMe(); }
      if (next.stations) { o.stations = next.stations; drawStations(); }
      if (next.labels) { o.labels = next.labels; drawLabels(); }
      if (next.streets !== undefined) { o.streets = next.streets; if (next.streetOpts) o.streetOpts = next.streetOpts; drawStreets(); }
      let shopsChanged = false;
      if (next.stores && next.stores !== stores) { stores = next.stores; storeById = new Map(stores.map((s) => [s.id, s])); shopsChanged = true; drawDustLayer(); }
      if (next.lights) {
        const before = new Set(lights.map((l) => l.store || l.id));
        lights = next.lights;
        const after = new Set(lights.map((l) => l.store || l.id));
        if (before.size !== after.size || [...after].some((x) => !before.has(x))) shopsChanged = true;
      }
      if (shopsChanged) drawShops();
      drawGlow(false);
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
