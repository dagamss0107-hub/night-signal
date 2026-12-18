// 밤장사 신호등 · 오프닝 이야기(MM10) — 앱 첫 화면 · 발표 시작용 45~60초 이야기
// 의존성 0 · 외부 CDN 0 · 지도 타일 · 위성 사진 · 남의 그림 없이 우리 데이터(intro-data.json)로 canvas 에 직접 그림
// 모든 장면이 시간 t(초) 하나로 정해짐 → ?t=12 로 그 순간을 똑같이 다시 그림(스크린샷 · 발표 연습)
// 주소 옵션: ?stage=1 무대 큰 글 · ?t=초 그 순간에 멈춤(?play=1 이면 거기서 재생) · ?still=1 움직임 줄이기 강제 · ?roles=1 고르기 열기

import { loadSeoulBase, drawSeoulBase, drawSeoulNames } from '/lib/seoul-base.js';
const Q = new URLSearchParams(location.search);
const STAGE = Q.get('stage') === '1';
const FREEZE = Q.has('t') && Q.get('play') !== '1';
const SEEN_KEY = 'nh_intro_seen';
const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
let REDUCED = mq.matches || Q.get('still') === '1';

// 장면 표 — t0 ~ t1(초) · key = 움직임 줄이기에서 보여 줄 정지 그림 순간 · real = 실제 데이터 장면
const SCENES = [
  { t0: 0, t1: 6, key: 5.4, real: true },
  { t0: 6, t1: 16, key: 15.6, real: true },
  { t0: 16, t1: 24, key: 23.2, real: false },
  { t0: 24, t1: 34, key: 32.8, real: false },
  { t0: 34, t1: 44, key: 43.4, real: false },
  { t0: 44, t1: 54, key: 53.6, real: false },
];
const END = 54;      // 이야기 끝(로고 · 시작하기)
// 보통 손님(주소에 t · stage 가 없음) = 빠른 끝 + 아래 고정 한 줄 · 촬영(?t=) · 무대 오프닝(?stage=1)은 예전 시간 그대로(12/18 J24)
const FAST = !['t', 'stage'].some((k) => Q.has(k));
const FINAL_IN = FAST ? 48.4 : 51.8;   // 끝 화면이 나타나기 시작하는 때
const FINAL_FADE = FAST ? 0.4 : 1.0;   // 서서히 나타나는 시간
const DONE_AT = FAST ? 0.2 : 0.6;      // 나타나기 시작한 뒤 누를 수 있게 되는 때

// ── 작은 도구 ──
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const win = (t, a, b) => clamp((t - a) / (b - a));
const smooth = k => k * k * (3 - 2 * k);
const inOut = k => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const fade = (t, a, b, c = Infinity, d = Infinity) => smooth(win(t, a, b)) * (1 - smooth(win(t, c, d)));
const hash = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const MINUS = '−';
const fmtInt = v => Math.round(Math.abs(v)).toLocaleString('ko-KR');
const $ = id => document.getElementById(id);

if (STAGE) document.body.classList.add('stage');

// ── 데이터 ──
async function loadData() {
  if (window.NH_INTRO_DATA) return window.NH_INTRO_DATA; // file:// 시안판은 데이터를 붙여 넣어 둠
  for (const u of ['/stage-data/intro-data.json', 'data/intro-data.json', 'intro-data.json']) {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) return await r.json(); } catch { /* 다음 주소 */ }
  }
  throw new Error('intro-data.json 없음');
}

// ── 빛 조각(미리 그린 둥근 번짐) ──
function sprite(stops, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const r = size / 2;
  const grd = g.createRadialGradient(r, r, 0, r, r, r);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  return c;
}
const HALO = sprite([[0, 'rgba(255,196,112,1)'], [0.2, 'rgba(255,156,62,.55)'], [0.5, 'rgba(240,110,30,.13)'], [1, 'rgba(220,90,20,0)']]);
const CORE = sprite([[0, 'rgba(255,251,236,1)'], [0.35, 'rgba(255,226,170,.7)'], [1, 'rgba(255,200,120,0)']], 64);
const EMBER = sprite([[0, 'rgba(255,96,48,.95)'], [0.4, 'rgba(210,44,22,.28)'], [1, 'rgba(160,20,10,0)']], 64);
const COOL = sprite([[0, 'rgba(236,245,255,1)'], [0.35, 'rgba(160,196,255,.42)'], [1, 'rgba(120,160,255,0)']], 64);

// ── 상태 ──
let D, A;                    // 데이터 · 서울 가로세로 비
let BASE = null;             // 서울 밑그림(둘레 · 구 경계 · 한강) · 못 받으면 불빛만
let pts = [];                // 서울 상권 빛
let shops = [], edges = [], outlineW = [], cust = [], ENTR = [], FIRST = 0;
let contentC = { X: 0, Y: 0 }, contentBox = null, boxSide = 0, chang = { X: 0, Y: 0 };
let W = 0, H = 0, DPR = 1, PORTRAIT = true, S = 1, K = 1, zAlley = 100;
let anchorSeoul = [0, 0], anchorAlley = [0, 0], camZ = 1;
let stars = [];
const cv = $('sky'); const ctx = cv.getContext('2d');

function prepare(data) {
  D = data; A = D.meta.proj.aspect;
  const al = D.alley;
  // 창동 상권 서울 위 자리(6장면 '다시 켜짐' 물결의 출발점)
  const cd = D.seoul.find(p => p.cd === '3130153') || { x: (al.box[0] + al.box[2]) / 2, y: (al.box[1] + al.box[3]) / 2 };
  chang = { X: cd.x * A, Y: cd.y };
  let maxD = 0;
  for (const p of D.seoul) maxD = Math.max(maxD, Math.hypot(p.x * A - chang.X, p.y - chang.Y));

  // 2장면: 많이 준 상권부터 차례로 어두워짐(실제 비율 n25/n23 그대로)
  const dec = D.seoul.filter(p => p.n23 > 0 && p.n25 < p.n23).sort((a, b) => a.n25 / a.n23 - b.n25 / b.n23);
  const rank = new Map(dec.map((p, i) => [p.cd, i]));
  pts = [];
  D.seoul.forEach((p, i) => {
    const nmax = Math.max(p.n23, p.n25);
    if (nmax <= 0) return; // 밤 외식 매출이 없는 상권은 불이 없음
    const s = Math.min(Math.sqrt(nmax / 1000), 5);
    const r = rank.get(p.cd);
    const td = r !== undefined ? 6.9 + 6.2 * (r / Math.max(1, dec.length - 1)) : 13.4 + 0.8 * hash(i);
    const dist = Math.hypot(p.x * A - chang.X, p.y - chang.Y) / maxD;
    // 빛가루: 상권 한 곳을 작은 알갱이 여러 개로(매출이 클수록 많고 넓게) — 한 점 거품 대신 위성 사진 같은 결
    const m = Math.max(1, Math.min(9, Math.round(1 + 2.1 * s)));
    const spread = 0.003 + 0.0032 * s; // 세계 단위(1 = 서울 남북 약 31km) · 약 70~400m
    const rot = hash(i + 50) * 6.283;
    const grains = [];
    for (let j = 0; j < m; j++) {
      const rr = j === 0 ? 0 : spread * Math.sqrt(j / m) * (0.75 + 0.5 * hash(i * 13 + j));
      const th = rot + j * 2.39996;
      grains.push({ dx: rr * Math.cos(th), dy: rr * Math.sin(th), w: j === 0 ? 1 : 0.55 + 0.35 * hash(i * 7 + j) });
    }
    pts.push({
      X: p.x * A, Y: p.y, n23: p.n23, n25: p.n25, nmax, grains,
      rh: 2.0 + 0.55 * s, rg: 9 + 5 * s, rc: 0.7 + 0.22 * s,
      amp: Math.min(0.6, 0.1 + 0.11 * s), ca: Math.min(0.9, 0.28 + 0.13 * s),
      ta: 0.15 + 1.9 * hash(i + 7),         // 1장면 나타나는 때
      td, dd: 1.5,                          // 2장면 어두워지는 때 · 걸리는 시간
      tr: 45.6 + 4.2 * Math.pow(dist, 0.8) + 0.25 * hash(i + 3), // 6장면 다시 켜지는 때(창동에서 퍼짐)
      ph: hash(i + 11) * 6.28,
    });
  });

  // 골목판(창동역 상점가) — 상자 안 0~1 → 서울 세계 좌표
  const [bx0, by0, bx1, by1] = al.box;
  const X0 = bx0 * A, X1 = bx1 * A, Y0 = by0, Y1 = by1;
  boxSide = X1 - X0;
  const toW = (x, y) => ({ X: X0 + x * (X1 - X0), Y: Y0 + y * (Y1 - Y0) });
  shops = al.shops.map(s => ({ ...toW(s.x, s.y), lit: Infinity, off: -Infinity }));
  outlineW = al.outline.map(([x, y]) => toW(x, y));
  let cx0 = Infinity, cy0 = Infinity, cx1 = -Infinity, cy1 = -Infinity;
  for (const s of shops) { cx0 = Math.min(cx0, s.X); cx1 = Math.max(cx1, s.X); cy0 = Math.min(cy0, s.Y); cy1 = Math.max(cy1, s.Y); }
  contentBox = { x0: cx0, y0: cy0, x1: cx1, y1: cy1 };
  contentC = { X: (cx0 + cx1) / 2, Y: (cy0 + cy1) / 2 };

  // 길 선(가게 점 최소 신장 트리 · 그림용)
  const n = shops.length; const adj = Array.from({ length: n }, () => []);
  edges = [];
  for (const [a, b] of al.tree) {
    adj[a].push(b); adj[b].push(a);
    const len = Math.hypot(shops[a].X - shops[b].X, shops[a].Y - shops[b].Y) / boxSide * al.m_per_unit;
    if (len > 3 && len < 70) edges.push([a, b]);
  }
  FIRST = al.first;
  // 입구: 서쪽 끝(창동역 쪽) + 트리 양 끝
  let west = 0; shops.forEach((s, i) => { if (s.X < shops[west].X) west = i; });
  ENTR = [...new Set([west, ...al.entrances])];

  // 불 켜지는 때 — 첫 불 27.6초 · 5장면 34.6~41.6초에 가까운 차례로 70%
  const order = al.order.filter(i => i !== FIRST);
  const NL = Math.round(order.length * 0.7);
  shops[FIRST].lit = 27.6;
  order.slice(0, NL).forEach((i, k) => { shops[i].lit = 34.6 + 7.0 * (k / Math.max(1, NL - 1)) + (hash(k + 5) - 0.5) * 0.3; });
  // 3장면: 내려가는 동안 남아 있던 불 몇 개가 닫는 시간이라 꺼짐(상상)
  const late = order.filter((_, k) => hash(k + 21) > 0.88).slice(0, 7);
  late.forEach((i, k) => { shops[i].off = 19.9 + 1.7 * (k / Math.max(1, late.length - 1)); });

  // 손님 빛점 — 입구에서 트리 길을 따라 걸어옴
  const parentFrom = ENTR.map(e => {
    const par = new Array(n).fill(-2); par[e] = -1; const q = [e];
    while (q.length) { const u = q.shift(); for (const v of adj[u]) if (par[v] === -2) { par[v] = u; q.push(v); } }
    return par;
  });
  const pathTo = (ei, target) => {
    const par = parentFrom[ei]; const out = []; let u = target;
    while (u !== -1 && u !== -2 && out.length < 400) { out.push(u); u = par[u]; }
    return out.reverse().map(i => shops[i]);
  };
  const speed = 0.11 * boxSide; // 그림 속 걷는 빠르기(실제보다 빠름)
  const mk = (ts, ei, target) => {
    const path = pathTo(ei, target); if (path.length < 2) return;
    const seg = []; let L = 0;
    for (let k = 1; k < path.length; k++) { const l = Math.hypot(path[k].X - path[k - 1].X, path[k].Y - path[k - 1].Y); seg.push(l); L += l; }
    cust.push({ ts, path, seg, L, v: speed, te: ts + L / speed });
  };
  cust = [];
  [29.5, 30.1, 30.9].forEach((ts, i) => mk(ts, i % ENTR.length, FIRST));
  const litOrder = [FIRST, ...order.slice(0, NL)];
  for (let i = 0; i < 30; i++) {
    const ts = 35.0 + 10.5 * Math.pow(i / 30, 0.85) + 0.3 * hash(i + 40);
    const avail = litOrder.filter(j => shops[j].lit < ts - 0.4);
    if (!avail.length) continue;
    mk(ts, i % ENTR.length, avail[Math.floor(hash(i + 70) * avail.length)]);
  }

  // 우주 쪽 별(고정 · 깜빡이지 않음)
  stars = Array.from({ length: 46 }, (_, i) => ({ x: hash(i + 100), y: hash(i + 200), a: 0.18 + 0.4 * hash(i + 300), r: 0.5 + 0.7 * hash(i + 400) }));
}

// ── 화면 크기 · 배율 ──
function layout() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  PORTRAIT = H >= W * 1.05;
  document.body.classList.toggle('land', !PORTRAIT);
  // 아래 고정 한 줄 높이만큼 아래쪽 글 · 출처 · 휴대폰 그림을 올림(12/18 J24)
  document.body.classList.toggle('fast', FAST);
  const dk = document.getElementById('dock'); if (dk) document.documentElement.style.setProperty('--dockh', FAST ? `${dk.offsetHeight}px` : '0px');
  // 글 · 상자 크기 비례(--s): 휴대폰 = 1 · 태블릿 세로 = 폭에 맞춰 · 가로 화면(PC · 무대) = 높이와 폭 가운데 작은 쪽에 맞춰 커짐
  const s = PORTRAIT ? Math.min(W / 390, H / 760) : Math.min(H / 490, W / 870);
  document.documentElement.style.setProperty('--s', Math.max(1, Math.min(s, 3.4)).toFixed(3));
  if (!D) return;
  if (PORTRAIT) { S = Math.min((W / A) * 0.82, H * 0.6); anchorSeoul = [W / 2, H * 0.4]; }   // 세로 화면에서 서울 양 끝이 안 잘리게(폭의 약 99%)
  else { S = Math.min(H * 0.84, (W * 0.56) / A); anchorSeoul = [W * 0.65, H * 0.53]; }
  K = S / 400;
  const cw = contentBox.x1 - contentBox.x0, ch = contentBox.y1 - contentBox.y0;
  if (PORTRAIT) { zAlley = Math.min((W * 0.82) / cw, (H * 0.34) / ch) / S; anchorAlley = [W / 2, H * 0.46]; }
  else { zAlley = Math.min((W * 0.36) / cw, (H * 0.62) / ch) / S; anchorAlley = [W * 0.47, H * 0.5]; }
  snaps.clear();
  seoulCache.key = null;
}

// ── 카메라: 서울 전체 ↔ 창동 골목판 ──
const Z0 = 1.05;
function zoomPath(p) {
  const T = contentC;
  const z = Math.exp(lerp(Math.log(Z0), Math.log(zAlley), p));
  const ax = lerp(anchorSeoul[0], anchorAlley[0], p), ay = lerp(anchorSeoul[1], anchorAlley[1], p);
  // 목표(골목 가운데)가 화면 위에서 곧게 미끄러지도록 중심을 거꾸로 셈
  const s0x = (T.X - A / 2) * S * Z0 + anchorSeoul[0], s0y = (T.Y - 0.5) * S * Z0 + anchorSeoul[1];
  const sx = lerp(s0x, anchorAlley[0], p), sy = lerp(s0y, anchorAlley[1], p);
  return { X: T.X - (sx - ax) / (S * z), Y: T.Y - (sy - ay) / (S * z), z, ax, ay, p };
}
function camAt(t) {
  if (t < 16) return { X: A / 2, Y: 0.5, z: Z0, ax: anchorSeoul[0], ay: anchorSeoul[1], p: 0 };
  if (t < 44) {
    const c = zoomPath(inOut(win(t, 16, 19.8)));
    // 골목판에 닿은 뒤엔 아주 천천히 다가감
    const drift = 1 + 0.06 * smooth(win(t, 19.8, 44));
    if (c.p >= 1) { c.z *= drift; }
    return c;
  }
  return zoomPath(1 - inOut(win(t, 44, 48.2)));
}

// ── 그리기 ──
function draw(g, t) {
  const cam = camAt(t);
  camZ = cam.z;
  const sx = X => (X - cam.X) * S * cam.z + cam.ax;
  const sy = Y => (Y - cam.Y) * S * cam.z + cam.ay;
  const lz = Math.log(cam.z);
  const seoulA = 1 - smooth(win(lz, Math.log(5), Math.log(32)));
  const alleyA = smooth(win(lz, Math.log(zAlley * 0.16), Math.log(zAlley * 0.7)));

  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;

  // 바탕: 우주 · 대기 띠 · 땅(#0a1020 → #05070d)
  const seoulTop = anchorSeoul[1] - S * 0.5 * Z0;
  const limb0 = PORTRAIT ? Math.max(70, seoulTop - H * 0.07) : H * 0.06;
  const limbY = limb0 - lz * H * 0.35;
  const appear = smooth(win(t, 0, 1.6));
  g.fillStyle = '#020309'; g.fillRect(0, 0, W, H);
  const R = Math.max(W, H) * 1.7; const ccx = W * 0.5, ccy = limbY + R;
  if (limbY > -60) {
    for (const s of stars) {
      const y = s.y * (limbY - 14); if (y < 4) continue;
      g.globalAlpha = s.a * appear; g.fillStyle = '#dfe6ff';
      g.beginPath(); g.arc(s.x * W, y, s.r, 0, 6.283); g.fill();
    }
    g.globalAlpha = 1;
  }
  g.save();
  g.beginPath(); g.arc(ccx, ccy, R, 0, 6.283);
  const gr = g.createLinearGradient(0, Math.max(0, limbY), 0, H);
  gr.addColorStop(0, '#0a1020'); gr.addColorStop(1, '#05070d');
  g.fillStyle = gr; g.fill();
  if (limbY > -60) {
    // 얇은 푸른 대기 띠(지구 가장자리)
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.045 * appear; g.lineWidth = 60; g.strokeStyle = '#2a58d0'; g.stroke();
    g.globalAlpha = 0.09 * appear; g.lineWidth = 22; g.strokeStyle = '#3a72f0'; g.stroke();
    g.globalAlpha = 0.16 * appear; g.lineWidth = 7; g.strokeStyle = '#5b8fff'; g.stroke();
    g.globalAlpha = 0.42 * appear; g.lineWidth = 1.2; g.strokeStyle = '#a9c6ff'; g.stroke();
  }
  g.restore();

  g.globalCompositeOperation = 'lighter';
  const grow = Math.min(2.2, Math.pow(cam.z, 0.22)); // 내려갈수록 빛이 조금 커짐(가까워지는 느낌)

  // 서울 밑그림(둘레 · 구 · 한강) — 불빛이 이 지도 위에 켜짐 · 골목으로 내려가면 서서히 사라짐
  const pj = D.meta.proj;
  const at = (lng, lat) => [sx((lng - pj.minLng) / (pj.maxLng - pj.minLng) * A), sy((pj.maxLat - lat) / (pj.maxLat - pj.minLat))];
  const mapA = appear * seoulA;
  if (mapA > 0.003) drawSeoulBase(g, BASE, at, { alpha: mapA, unit: Math.max(0.9, S / 460) });
  g.globalCompositeOperation = 'lighter';

  // 서울 상권 빛가루(움직임이 없는 순간은 미리 그려 둔 판을 그대로 씀)
  if (seoulA > 0.003) {
    const key = cam.p === 0 && seoulA >= 1 ? seoulStill(t) : null;
    if (key && seoulCache.key === key && seoulCache.c.width === cv.width && seoulCache.c.height === cv.height) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(seoulCache.c, 0, 0); g.setTransform(DPR, 0, 0, DPR, 0, 0);
    } else if (key) {
      const c = seoulCache.c; c.width = cv.width; c.height = cv.height;
      const cg = c.getContext('2d'); cg.setTransform(DPR, 0, 0, DPR, 0, 0); cg.globalCompositeOperation = 'lighter';
      drawSeoul(cg, t, sx, sy, seoulA, grow);
      seoulCache.key = key;
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.drawImage(c, 0, 0); g.setTransform(DPR, 0, 0, DPR, 0, 0);
    } else drawSeoul(g, t, sx, sy, seoulA, grow);
    // 이름은 불빛 위에: 한강은 늘 · 구 이름은 넓은 화면 첫 장면에서만
    const nameA = mapA * (cam.p === 0 ? 1 : 0);
    if (nameA > 0.003) {
      drawSeoulNames(g, BASE, at, { alpha: nameA, label: Math.max(14, Math.round(S * 0.03)), gu: 0 });
      if (!PORTRAIT && t < 16) drawSeoulNames(g, BASE, at, { alpha: nameA * (1 - smooth(win(t, 5.2, 7))), label: 0, gu: Math.max(14, Math.round(S * 0.021)) });
      g.globalCompositeOperation = 'lighter';
    }
    // 6장면: 창동에서 퍼지는 빛 물결(아주 흐리게)
    const wv = win(t, 45.6, 50.2);
    if (wv > 0 && wv < 1) {
      const rr = Math.pow(wv, 0.8) * 1.15 * S * cam.z;
      g.globalAlpha = 0.22 * (1 - wv) * seoulA; g.lineWidth = 2 * K + 1; g.strokeStyle = '#ffd58a';
      g.beginPath(); g.arc(sx(chang.X), sy(chang.Y), rr, 0, 6.283); g.stroke();
    }
    // 6장면: 먼저 켜 볼 8개 골목 노란 고리
    const ro = smooth(win(t, 49.4, 50.6)) * seoulA;
    if (ro > 0) {
      g.globalCompositeOperation = 'source-over';
      const rr = (STAGE ? 15 : 10) * Math.max(1, K * 0.8);
      g.lineWidth = STAGE ? 2.4 : 1.8;
      for (const tg of D.targets) {
        const x = sx(tg.x * A), y = sy(tg.y);
        g.globalAlpha = 0.9 * ro; g.strokeStyle = '#ffd58a';
        g.beginPath(); g.arc(x, y, rr, 0, 6.283); g.stroke();
      }
      if (STAGE || !PORTRAIT) drawTargetLabels(g, sx, sy, ro, rr);
      g.globalCompositeOperation = 'lighter';
    }
  }

  // 창동역 상점가 골목판
  if (alleyA > 0.003) {
    const bp = boxSide * S * cam.z;                 // 골목 상자 한 변의 화면 길이
    const u = bp / 340;                              // 1m ≈ u px
    const litK = i => {
      const s = shops[i];
      let l = 0;
      if (i === FIRST) l = smooth(win(t, s.lit, s.lit + 0.7));
      else if (t >= s.lit) l = smooth(win(t, s.lit, s.lit + 0.9));
      if (s.off > 0 && t < s.off + 0.6) l = Math.max(l, 0.75 * (1 - smooth(win(t, s.off, s.off + 0.6))));
      return l;
    };
    const lits = shops.map((_, i) => litK(i));
    const litFrac = lits.reduce((a, b) => a + b, 0) / shops.length;

    // 골목 전체 따뜻한 기운(5장면)
    if (litFrac > 0.02) {
      const rr = bp * 0.5;
      g.globalAlpha = Math.min(0.3, 0.26 * litFrac) * alleyA;
      g.drawImage(HALO, sx(contentC.X) - rr, sy(contentC.Y) - rr, rr * 2, rr * 2);
    }
    // 길 선: 차가운 흐린 선 + 불 켜진 쪽은 따뜻하게
    g.globalCompositeOperation = 'source-over';
    g.lineCap = 'round';
    g.lineWidth = Math.max(3, 4.5 * u);
    g.strokeStyle = 'rgba(140,165,214,1)'; g.globalAlpha = 0.06 * alleyA;
    g.beginPath();
    for (const [a, b] of edges) { g.moveTo(sx(shops[a].X), sy(shops[a].Y)); g.lineTo(sx(shops[b].X), sy(shops[b].Y)); }
    g.stroke();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = '#ff9f45';
    for (const [a, b] of edges) {
      const w = (lits[a] + lits[b]) / 2; if (w < 0.02) continue;
      g.globalAlpha = 0.16 * w * alleyA;
      g.beginPath(); g.moveTo(sx(shops[a].X), sy(shops[a].Y)); g.lineTo(sx(shops[b].X), sy(shops[b].Y)); g.stroke();
    }
    // 상권 경계: 아주 흐리게 → 5장면 '같이 여는 날' 골목 테두리 #FFD58A
    const ob = smooth(win(t, 35.0, 36.6));
    g.globalCompositeOperation = 'source-over';
    g.beginPath();
    outlineW.forEach((p, k) => (k ? g.lineTo(sx(p.X), sy(p.Y)) : g.moveTo(sx(p.X), sy(p.Y))));
    g.closePath();
    g.lineJoin = 'round';
    g.setLineDash([4, 5]); g.lineWidth = 1.2; g.strokeStyle = 'rgba(200,210,235,1)'; g.globalAlpha = 0.1 * alleyA * (1 - ob); g.stroke();
    g.setLineDash([]);
    if (ob > 0) {
      g.globalCompositeOperation = 'lighter';
      g.lineWidth = Math.max(5, 5 * u); g.strokeStyle = '#ffd58a'; g.globalAlpha = 0.1 * ob * alleyA; g.stroke();
      g.lineWidth = Math.max(1.5, 1.1 * u); g.globalAlpha = 0.7 * ob * alleyA; g.stroke();
    }
    // 가게: 꺼진 창(어두운 네모) · 켜진 가게(따뜻한 점 + 큰 번짐)
    g.globalCompositeOperation = 'source-over';
    const sq = Math.max(3, Math.min(10, 3.2 * u));
    for (let i = 0; i < shops.length; i++) {
      const x = sx(shops[i].X), y = sy(shops[i].Y);
      g.globalAlpha = 0.9 * alleyA; g.fillStyle = STAGE ? '#2c3552' : '#252e45';
      g.fillRect(x - sq / 2, y - sq / 2, sq, sq);
      g.globalAlpha = 0.35 * alleyA; g.strokeStyle = 'rgba(150,165,200,.3)'; g.lineWidth = 1;
      g.strokeRect(x - sq / 2 + 0.5, y - sq / 2 + 0.5, sq - 1, sq - 1);
    }
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < shops.length; i++) {
      const l = lits[i]; if (l <= 0.01) continue;
      const x = sx(shops[i].X), y = sy(shops[i].Y);
      let bloom = 1;
      if (i === FIRST) bloom = 0.25 + 0.75 * smooth(win(t, 28.3, 30.4)); // 작게 켜졌다가 따뜻하게 번짐
      const hero = i === FIRST ? 2.6 : 1;
      const rb = Math.max(9, 12 * u) * bloom * hero;
      g.globalAlpha = Math.min(1, 0.5 * l) * alleyA; g.drawImage(HALO, x - rb, y - rb, rb * 2, rb * 2);
      const rb2 = rb * 3;
      g.globalAlpha = Math.min(1, 0.08 * l * bloom * hero) * alleyA; g.drawImage(HALO, x - rb2, y - rb2, rb2 * 2, rb2 * 2);
      g.globalAlpha = Math.min(1, 0.85 * l) * alleyA; g.fillStyle = '#ffbf6e';
      g.fillRect(x - sq / 2, y - sq / 2, sq, sq);
      const rc = sq * 1.3;
      g.globalAlpha = Math.min(1, 0.7 * l) * alleyA; g.drawImage(CORE, x - rc, y - rc, rc * 2, rc * 2);
    }
    // 첫 가게 안 휴대폰 불빛(3~4장면 · 사장님이 들여다보는 중)
    const phoneGlow = fade(t, 20.2, 21.0, 28.0, 28.6);
    if (phoneGlow > 0) {
      const x = sx(shops[FIRST].X) + sq * 0.15, y = sy(shops[FIRST].Y) - sq * 0.1; const r = Math.max(7, 9 * u);
      g.globalAlpha = 0.75 * phoneGlow * alleyA; g.drawImage(COOL, x - r, y - r, r * 2, r * 2);
    }
    // 손님 빛점
    for (const c of cust) {
      if (t < c.ts || t > c.te + 0.7) continue;
      const a = smooth(win(t, c.ts, c.ts + 0.35)) * (1 - smooth(win(t, c.te, c.te + 0.7))) * alleyA;
      for (let k = 3; k >= 0; k--) {
        const tt = t - k * 0.11; if (tt < c.ts) continue;
        const pos = along(c, (tt - c.ts) * c.v);
        const r = Math.max(4, 5 * u) * (k ? 0.65 : 1);
        g.globalAlpha = a * (k ? 0.22 / k : 0.95);
        g.drawImage(COOL, sx(pos.X) - r, sy(pos.Y) - r, r * 2, r * 2);
      }
    }
  }
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  return cam;
}
// 서울 빛가루 한 판 — 매출 수준은 실제 비율대로(2장면 2023 → 2025) · 6장면만 상상으로 다시 켜짐
function drawSeoul(g, t, sx, sy, seoulA, grow) {
  const zk = S * camZ;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const x = sx(p.X), y = sy(p.Y);
    const rg = p.rg * K * grow;
    if (x < -rg * 2 || y < -rg * 2 || x > W + rg * 2 || y > H + rg * 2) continue;
    let n = p.n23, ember = 0;
    if (t >= p.td) {
      n = lerp(p.n23, p.n25, smooth(win(t, p.td, p.td + p.dd)));
      if (p.n25 < p.n23 && t < 44) ember = Math.sin(Math.PI * win(t, p.td, p.td + p.dd * 1.6)) * Math.min(1, (1 - p.n25 / p.n23) * 2.2);
    }
    if (t >= p.tr) n = lerp(p.n25, p.nmax, smooth(win(t, p.tr, p.tr + 1.4)));
    if (n <= 0 && ember <= 0) continue;
    const f = (n / p.nmax) * smooth(win(t, p.ta, p.ta + 0.9)) * seoulA;
    // 넓고 흐린 도시 기운
    g.globalAlpha = Math.min(1, p.amp * 0.11 * f); g.drawImage(HALO, x - rg, y - rg, rg * 2, rg * 2);
    // 알갱이마다 작은 번짐 + 밝은 심
    const rh = p.rh * K * grow, rc = p.rc * K * grow * 2;
    for (const gr of p.grains) {
      const gx = x + gr.dx * zk, gy = y + gr.dy * zk;
      g.globalAlpha = Math.min(1, p.amp * gr.w * f); g.drawImage(HALO, gx - rh, gy - rh, rh * 2, rh * 2);
      g.globalAlpha = Math.min(1, p.ca * gr.w * f); g.drawImage(CORE, gx - rc, gy - rc, rc * 2, rc * 2);
    }
    if (ember > 0.01) {
      const re = (5 + 3 * Math.min(p.rg, 20) / 10) * K * grow;
      g.globalAlpha = Math.min(0.7, ember * 1.6) * seoulA; g.drawImage(EMBER, x - re, y - re, re * 2, re * 2);
    }
  }
}
// 서울 빛가루가 움직이지 않는 구간이면 그 구간 이름(미리 그린 판 재사용) · 아니면 null
const seoulCache = { c: document.createElement('canvas'), key: null };
function seoulStill(t) {
  if (t >= 3.0 && t < 6.85) return 'a';
  if (t >= 15.8 && t < 16) return 'b';
  if (t >= 51.5) return 'c';
  return null;
}
// 손님이 길 위 d 만큼 걸었을 때 자리
function along(c, d) {
  d = Math.min(d, c.L);
  for (let k = 0; k < c.seg.length; k++) {
    if (d <= c.seg[k] || k === c.seg.length - 1) {
      const f = c.seg[k] ? clamp(d / c.seg[k]) : 1; const a = c.path[k], b = c.path[k + 1];
      return { X: lerp(a.X, b.X, f), Y: lerp(a.Y, b.Y, f) };
    }
    d -= c.seg[k];
  }
  return c.path[c.path.length - 1];
}
// 무대 · PC 에서만 8개 골목 이름(가까운 두 쌍은 좌우로 나눔)
function drawTargetLabels(g, sx, sy, ro, rr) {
  const LEFT = new Set(['seongsu_cafe', 'sadang_ogak', 'sangbong']);
  const fs = PORTRAIT ? 15 : Math.max(14, Math.round(Math.min(H * 0.019, W * 0.0108)));   // 골목 이름도 화면에 비례
  g.font = `700 ${fs}px Pretendard, 'Malgun Gothic', sans-serif`;
  g.textBaseline = 'middle';
  for (const tg of D.targets) {
    const x = sx(tg.x * A), y = sy(tg.y);
    const left = LEFT.has(tg.key);
    const DY = { sadang_ogak: 0.9, sadang1: -0.6, seongsu_cafe: 0.7, seongsu_stn: -1.1, kondae: 1.0 };
    const dy = (DY[tg.key] || 0) * fs;
    g.textAlign = left ? 'right' : 'left';
    const tx = left ? x - rr - 6 : x + rr + 6;
    g.globalAlpha = 0.85 * ro; g.fillStyle = 'rgba(5,7,13,.9)';
    g.lineWidth = 4; g.strokeStyle = 'rgba(5,7,13,.85)'; g.strokeText(tg.label, tx, y + dy);
    g.globalAlpha = ro; g.fillStyle = '#ffe9c4'; g.fillText(tg.label, tx, y + dy);
  }
}

// ── 글 · 휴대폰 · 말풍선(DOM) ──
const els = {
  s1: $('s1'), s2: $('s2'), s3: $('s3'), s4: $('s4'), s5: $('s5'), s6: $('s6'),
  bubble: $('bubble'), phone: $('phone'), mark: $('mark'), final: $('final'),
  src1: $('src1'), src3: $('src3'), src4: $('src4'), src6: $('src6'), tagR: $('tagR'), tagI: $('tagI'),
  cnt: $('cnt'), dl: $('dl'), ar: $('ar'), num2: $('num2'), lg: $('lg'), lr: $('lr'), ly: $('ly'), skip: $('skip'),
  bars: [...document.querySelectorAll('.prog b')],
};
const lastOp = new Map();
function setOp(el, v) {
  v = Math.round(v * 1000) / 1000;
  if (lastOp.get(el) === v) return;
  lastOp.set(el, v);
  el.style.opacity = v;
  el.setAttribute('aria-hidden', v < 0.05 ? 'true' : 'false');
}
// 장면 글 불투명도(시간 t 의 함수)
const OPS = [
  ['s1', t => fade(t, 0.8, 1.6, 5.5, 6.0)],
  ['s2', t => fade(t, 6.4, 7.2, 15.5, 16.0)],
  ['s3', t => fade(t, 18.6, 19.6, 23.6, 24.2)],
  ['bubble', t => fade(t, 20.6, 21.4, 24.0, 24.5)],
  ['s4', t => fade(t, 27.6, 28.4, 33.6, 34.1)],
  ['phone', t => fade(t, 24.4, 25.2, 33.4, 34.0)],
  ['s5', t => fade(t, 34.4, 35.2, 43.4, 44.0)],
  ['mark', t => fade(t, 35.6, 36.4, 43.6, 44.2)],
  ['s6', t => (FAST ? fade(t, 45.0, 45.6, 48.0, 48.4) : fade(t, 48.2, 49.0, 51.4, 52.0))],
  ['final', t => smooth(win(t, FINAL_IN, FINAL_IN + FINAL_FADE))],
  ['src1', t => fade(t, 0.8, 1.6, 15.5, 16.0)],
  ['src3', t => fade(t, 18.6, 19.6, 23.6, 24.2)],
  ['src4', t => fade(t, 24.4, 25.2, 43.6, 44.2)],
  ['src6', t => fade(t, 46.0, 46.8, 51.4, 52.0)],
  ['tagR', t => fade(t, 0.8, 1.6, 15.6, 16.0)],
  ['tagI', t => fade(t, 16.0, 16.4, 51.4, 52.0)],
];
function syncDom(t, mix, cam) {
  // mix: 움직임 줄이기에서 [이전 장면 순간, 섞는 비율] — 보통은 null
  for (const [k, fn] of OPS) {
    let v = fn(t);
    if (mix) v = Math.max(v * mix.f, fn(mix.prev) * (1 - mix.f));
    setOp(els[k], v);
  }
  // 2장면 숫자 세어 내려가기
  const N = D.numbers; const kc = smooth(win(t, 7.6, 13.4));
  els.cnt.textContent = `${lerp(N.d23, N.d25, kc).toFixed(3)}조`;
  const pct = lerp(0, N.pct, kc), won = lerp(0, N.won, kc);
  els.dl.textContent = `${MINUS}${Math.abs(pct).toFixed(1)}% · ${MINUS}${fmtInt(won)}억 원`;
  els.ar.style.opacity = smooth(win(t, 10.6, 11.4));
  // 4장면 신호: 회색 → 초록
  const gk = smooth(win(t, 25.8, 26.4));
  els.lg.style.background = gk > 0.5 ? 'var(--go)' : '#262d40';
  els.lg.style.boxShadow = gk > 0.5 ? `0 0 ${Math.round(14 * gk)}px var(--go)` : 'none';
  els.phone.style.transform = PORTRAIT
    ? `translateX(-50%) translateY(${Math.round((1 - smooth(win(t, 24.4, 25.4))) * 40)}px)`
    : `translateY(calc(-50% + ${Math.round((1 - smooth(win(t, 24.4, 25.4))) * 40)}px))`;
  // 말풍선 · '같이 여는 날' 딱지 자리(카메라 따라감)
  if (cam && shops.length) {
    const sxx = X => (X - cam.X) * S * cam.z + cam.ax, syy = Y => (Y - cam.Y) * S * cam.z + cam.ay;
    const fx = sxx(shops[FIRST].X), fy = syy(shops[FIRST].Y);
    const bw = els.bubble.offsetWidth || 260, bh = els.bubble.offsetHeight || 64;
    const bx = clamp(fx - bw / 2, 10, W - bw - 10);
    els.bubble.style.transform = `translate(${Math.round(bx)}px, ${Math.round(fy - bh - 22)}px)`;
    els.bubble.style.setProperty('--tail', `${Math.round(clamp(fx - bx, 18, bw - 18))}px`);
    let top = outlineW[0];
    for (const p of outlineW) if (p.Y < top.Y) top = p;
    const mw = els.mark.offsetWidth || 100;
    els.mark.style.transform = `translate(${Math.round(clamp(sxx(top.X) - mw / 2, 10, W - mw - 10))}px, ${Math.round(Math.max(PORTRAIT ? (els.mark.offsetHeight || 28) * 4.7 : 8, syy(top.Y) - (els.mark.offsetHeight || 28) * 1.35))}px)`;   // 화면 밖 · 장면 글 위로 안 나가게
  }
  // 진행 막대
  SCENES.forEach((s, i) => { els.bars[i].style.width = `${(win(t, s.t0, s.t1) * 100).toFixed(1)}%`; });
  const done = t >= FINAL_IN + DONE_AT;
  els.final.classList.toggle('on', done);
  els.skip.style.visibility = done ? 'hidden' : 'visible';
  // 보통 손님: 끝나면 [시작하기] 없이 네 단추를 바로 · 아래 고정 한 줄은 끝 화면에서 숨김(12/18 J24)
  if (FAST) { if (done && !els.final.classList.contains('roles-on')) { els.final.classList.add('roles-on'); markSeen(); } document.body.classList.toggle('dock-off', done); }
}

// ── 움직임 줄이기: 장면마다 정지 그림 + 서서히 바뀌기 ──
const snaps = new Map();
function snap(k) {
  if (snaps.has(k)) return snaps.get(k);
  const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
  const cam = draw(c.getContext('2d'), SCENES[k].key);
  const v = { c, cam }; snaps.set(k, v); return v;
}
const sceneOf = t => { for (let i = SCENES.length - 1; i >= 0; i--) if (t >= SCENES[i].t0) return i; return 0; };

let T = 0;
function render(t) {
  if (!REDUCED) { const cam = draw(ctx, t); syncDom(t, null, cam); return; }
  const k = sceneOf(t); const cur = snap(k);
  const f = smooth(win(t, SCENES[k].t0, SCENES[k].t0 + 1.4));
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1; ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, cv.width, cv.height);
  if (k > 0 && f < 1) { ctx.drawImage(snap(k - 1).c, 0, 0); ctx.globalAlpha = f; }
  else if (k === 0) ctx.globalAlpha = f;
  ctx.drawImage(cur.c, 0, 0); ctx.globalAlpha = 1;
  syncDom(SCENES[k].key, k > 0 ? { prev: SCENES[k - 1].key, f } : { prev: 0, f }, cur.cam);
}

// ── 시계 · 조작 ──
let playing = !FREEZE; let last = performance.now(); let seenMarked = false;
function markSeen() {
  if (seenMarked) return; seenMarked = true;
  try {
    localStorage.setItem(SEEN_KEY, '1');
    // 끝 화면(사용 방법 글)을 봤으니 첫 화면 사용 방법 팝업은 연달아 또 띄우지 않음(12/18 J22 · guide.js 열쇠)
    const g = String(localStorage.getItem('nh.guide.seen') || '');
    if (g !== 'all' && !g.split(',').includes('home')) localStorage.setItem('nh.guide.seen', g ? `${g},home` : 'home');
  } catch { /* 사생활 모드 */ }
}
function jump(nt) { T = clamp(nt, 0, END + 6); last = performance.now(); if (FREEZE) render(T); }
function next() {
  if (T >= FINAL_IN) return;
  const k = sceneOf(T);
  if (FAST && k + 1 >= SCENES.length) { skip(); return; }   // 마지막 장면에서 누르면 바로 끝 화면(네 단추)
  jump(k + 1 < SCENES.length ? SCENES[k + 1].t0 : FINAL_IN + 0.2);
}
function prev() { const k = sceneOf(T); jump(T - SCENES[k].t0 > 1.2 || k === 0 ? SCENES[k].t0 : SCENES[k - 1].t0); }
function skip() { markSeen(); els.final.classList.add('roles-on'); jump(END); }

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing && !document.hidden) T += dt;
  if (T > END + 30) T = END + 30; // 끝 화면에서 오래 머물러도 값이 커지지 않게
  render(T);
  if (T >= END - 2) markSeen();
  requestAnimationFrame(frame);
}

function bind() {
  els.skip.addEventListener('click', e => { e.stopPropagation(); skip(); });
  $('start').addEventListener('click', e => { e.stopPropagation(); markSeen(); els.final.classList.add('roles-on'); });
  $('again').addEventListener('click', e => { e.stopPropagation(); els.final.classList.remove('roles-on'); seenMarked = true; jump(0); });
  // 누르면 바로 '여는 중' 표시(받는 동안 멈춘 것처럼 안 보이게 · 12/18 J24)
  const press = (a) => { a.classList.add('pressed'); a.setAttribute('aria-busy', 'true'); const g = a.querySelector('.go'); if (g) g.textContent = '여는 중'; };
  document.querySelectorAll('.role').forEach(a => a.addEventListener('click', e => { e.stopPropagation(); markSeen(); press(a); }));
  const dkTry = document.getElementById('dockTry'); if (dkTry) dkTry.addEventListener('click', e => { e.stopPropagation(); markSeen(); dkTry.classList.add('pressed'); dkTry.textContent = '여는 중…'; });
  const dkGo = document.getElementById('dockGo'); if (dkGo) dkGo.addEventListener('click', e => { e.stopPropagation(); skip(); const f = document.querySelector('.role'); if (f) f.focus({ preventScroll: true }); });
  window.addEventListener('pageshow', () => { document.querySelectorAll('.role.pressed').forEach((a) => { a.classList.remove('pressed'); a.removeAttribute('aria-busy'); const g = a.querySelector('.go'); if (g) g.textContent = '›'; }); if (dkTry) { dkTry.classList.remove('pressed'); dkTry.textContent = '1분 체험'; } });
  // 화면을 누르면 다음 장면
  document.addEventListener('click', e => { if (e.target.closest('button, a, .final.on')) return; next(); });
  document.addEventListener('keydown', e => {
    if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { if (e.key === 'Enter' && document.activeElement?.closest('a, button')) return; e.preventDefault(); next(); }
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
    else if (e.key === 'Escape' || ((e.key === 's' || e.key === 'S' || e.key === 'ㄴ' || e.code === 'KeyS') && !e.ctrlKey && !e.metaKey && !e.altKey)) skip();   // S = 건너뛰기(한글 자판이어도)
  });
  window.addEventListener('resize', () => { layout(); if (FREEZE && D) render(T); });
  // 뒤로 가기로 저장본이 되살아난 경우(bfcache)도 끝 화면부터
  window.addEventListener('pageshow', (e) => { if (e.persisted && T < FINAL_IN && !['t', 'stage', 'roles'].some((k) => Q.has(k))) skip(); });
  const onMq = () => { REDUCED = mq.matches || Q.get('still') === '1'; snaps.clear(); };
  if (mq.addEventListener) mq.addEventListener('change', onMq);
}

async function main() {
  layout();
  bind();
  try {
    const [data, base] = await Promise.all([loadData(), loadSeoulBase()]);
    BASE = base; prepare(data);
  } catch (e) {
    // 데이터가 없어도 막히지 않게 바로 고르기 화면
    const p = document.createElement('p'); p.className = 'err'; p.textContent = '이야기를 불러오지 못했어요 · 아래에서 바로 시작해요';
    document.body.appendChild(p);
    els.final.style.opacity = 1; els.final.classList.add('on', 'roles-on'); els.skip.style.visibility = 'hidden'; document.body.classList.add('dock-off');
    window.__nhReady = true; return;
  }
  layout();
  T = Q.has('t') ? clamp(Number(Q.get('t')) || 0, 0, END + 6) : 0;
  if (Q.get('roles') === '1') els.final.classList.add('roles-on');
  // 이미 본 사람 · 뒤로 돌아온 사람은 이야기를 처음부터 다시 틀지 않고 끝 화면(네 기능 단추)부터(12/18 J4)
  //   주소에 t · stage · roles · again 이 있으면 그대로(촬영 · 무대 오프닝 · 첫 화면 '이야기 다시 보기')
  if (!['t', 'stage', 'roles', 'again'].some((k) => Q.has(k))) {
    let seen = false; try { seen = !!localStorage.getItem(SEEN_KEY); } catch { /* 사생활 모드 */ }
    let back = false; try { back = (performance.getEntriesByType('navigation')[0] || {}).type === 'back_forward'; } catch { /* 옛 브라우저 */ }
    if (seen || back) { seenMarked = true; els.final.classList.add('roles-on'); T = END; }
  }
  try { await document.fonts?.load?.("800 20px 'Pretendard'"); } catch { /* 글꼴 없으면 시스템 글꼴 */ }
  if (FREEZE) { render(T); requestAnimationFrame(() => { render(T); window.__nhReady = true; }); return; }
  last = performance.now();
  requestAnimationFrame(frame);
  window.__nhReady = true;
}
main();
