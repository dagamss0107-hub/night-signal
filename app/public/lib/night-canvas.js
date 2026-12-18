// 밤 지도 + 불 밝히는 순간(12/19 다감님 "밤 지도 느낌 좋음" · "게임처럼 본보기 좋아 그대로 얹어줘") — 본보기 = 디자인 창 nightmap.js(값 그대로) · 의존성 0 · 그림 파일 없음
//   실제 길(OpenStreetMap) + 가게 자리 + 지금 켜진 불. svgmap.js 의 투영 · 누르는 자리는 그대로 쓰고 그 아래에 캔버스 한 장을 깐다
//   createNight(el) → { draw(자료), light(불 id, 끝나면), lit(불 id) 다 밝아진 모습, stop(), FX }
//   밝기 = 얼마나 늦게까지 여는가: 밤 12시까지 또는 더 늦게(late) > 열림(open) > 곧 닫음(soon) · 가까이 모이면 빛이 겹쳐 더 환하고 그 사이 길도 물듦 · 꺼진 가게 = 아주 흐린 점
//   가볍게: 길 · 물든 빛은 한 번만 그려 두고(뒤 그림), 움직이는 1.5초 동안만 다시 얹음
// ── 연출 값(여기만 고치면 됨 · ms) ──
export const FX = {
  tak: 160,            // 누른 뒤 '탁' 켜지는 때(소리 파일은 120 에 틀면 첫 소리가 여기 맞음)
  hush: 0.42,          // 켜지기 직전 이웃 불 · 길이 잠깐 가라앉는 밝기(앞뒤 차이가 손맛)
  pop: [2.0, 1.35],    // 고른 불: 가장 클 때 · 남는 크기(평소 1)
  ring: [1000, 430],   // 빛 고리: 퍼지는 시간 · 끝 반지름 px
  blink: [2.0, 1.18, 340],   // 고리가 닿은 이웃 불: 반짝 밝기 · 남는 밝기 · 잦아드는 시간
  street: 1.75,        // 고리가 지나간 길의 남는 밝기(평소 1)
  all: 1500,           // 전체 길이
};
export const CROWD = { near: 26, from: 4, r: .13, a: .03, min: .15 };   // 이웃이 많은 불은 하나하나를 작게(한 덩어리로 뭉개지지 않고 빛가루처럼) — near = 이웃으로 보는 거리 px · from = 이만큼까지는 그대로 · r · a = 이웃 하나마다 줄이는 정도 · min = 가장 작을 때
export const LEVEL = { late: { r: 1, a: .88 }, open: { r: .78, a: .68 }, soon: { r: .58, a: .46 } };
const DPR = () => Math.min(2, window.devicePixelRatio || 1);
const STOPS = [[0, 'rgba(255,248,225,1)'], [.07, 'rgba(255,226,160,1)'], [.16, 'rgba(255,178,50,.70)'], [.42, 'rgba(255,140,24,.17)'], [1, 'rgba(255,130,20,0)']];
let spr = null;
function sprite() {   // 불 하나(한 번 그려 두고 크기 · 세기만 바꿈)
  if (spr) return spr; spr = document.createElement('canvas'); spr.width = spr.height = 256; const g = spr.getContext('2d'), q = g.createRadialGradient(128, 128, 0, 128, 128, 128); for (const [k, c] of STOPS) q.addColorStop(k, c); g.fillStyle = q; g.fillRect(0, 0, 256, 256); return spr;
}
/** 불 하나 그리기 — 지도 · 읽는 법이 같은 그림(세기 1 넘으면 한 번 더 겹침) */
export function flare(g, x, y, r, a) {
  if (a <= 0) return; const s = sprite(); g.globalAlpha = Math.min(1, a); g.drawImage(s, x - r, y - r, 2 * r, 2 * r); if (a > 1) { g.globalAlpha = Math.min(1, a - 1); g.drawImage(s, x - r, y - r, 2 * r, 2 * r); } g.globalAlpha = 1;
}
const cl = (x) => Math.min(1, Math.max(0, x)), out = (k) => 1 - (1 - cl(k)) ** 3, mix = (a, c, k) => a + (c - a) * k;

export function createNight(el) {
  const cv = document.createElement('canvas'); cv.className = 'nightcv'; cv.setAttribute('aria-hidden', 'true'); const g = cv.getContext('2d');
  let W = 0, H = 0, d = 1, base, warm, tmp, t, L = [], fade = false, raf = 0;
  const layer = () => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return [c, x]; };

  function bake(o) {
    const { project, ways, dust } = o; let b, w; [base, b] = layer(); [warm, w] = layer(); [tmp, t] = layer();
    const k = o.k, hr = 28 * k, div = Math.min(2.2, .75 + L.length * .1), lw = Math.min(1.5, k);   // 가까이 당긴 골목은 빛도 길도 그만큼 크게 · 불이 적으면 물드는 정도를 올림
    const q = b.createLinearGradient(0, 0, 0, H); q.addColorStop(0, '#0A1220'); q.addColorStop(1, '#0B0D12'); b.fillStyle = q; b.fillRect(0, 0, W, H);
    b.globalCompositeOperation = w.globalCompositeOperation = 'lighter';
    const heat = (x, y) => { let s = 0; for (const l of L) { const z = ((x - l.x) ** 2 + (y - l.y) ** 2) / (hr * hr); if (z < 9) s += Math.exp(-z); } return Math.min(1, s / div); };
    const wd = { M: 3.4, m: 2.2, s: 1.5 }, cool = { M: .26, m: .15, s: .10 };
    const line = (x, width, style, A, B) => { x.strokeStyle = style; x.lineWidth = width; x.beginPath(); x.moveTo(A[0], A[1]); x.lineTo(B[0], B[1]); x.stroke(); };
    for (const { c: c0, p } of ways) { const c = wd[c0] ? c0 : 's'; const P = p.map(([lng, lat]) => project(lat, lng)); for (let i = 1; i < P.length; i++) {
      const A0 = P[i - 1], B0 = P[i]; if (Math.max(A0[0], B0[0]) < -9 || Math.min(A0[0], B0[0]) > W + 9 || Math.max(A0[1], B0[1]) < -9 || Math.min(A0[1], B0[1]) > H + 9) continue;
      line(b, wd[c] * lw, `rgba(70,92,140,${cool[c]})`, A0, B0);
      const n = Math.min(90, Math.max(1, Math.ceil(Math.hypot(B0[0] - A0[0], B0[1] - A0[1]) / 6)));
      for (let j = 0; j < n; j++) { const f = (z) => [mix(A0[0], B0[0], z / n), mix(A0[1], B0[1], z / n)], h = heat(...f(j + .5)); if (h > .03) { const A = f(j), B = f(j + 1); line(w, wd[c] * 3.4 * lw, `rgba(255,124,26,${(.07 * h).toFixed(3)})`, A, B); line(w, wd[c] * .8 * lw, `rgba(255,166,70,${(.30 * h).toFixed(3)})`, A, B); } }
    } }
    b.fillStyle = 'rgba(150,150,170,.20)'; for (const s of dust) { const [x, y] = project(s.lat, s.lng); if (x < 0 || y < 0 || x > W || y > H) continue; b.beginPath(); b.arc(x, y, .8 * lw, 0, 7); b.fill(); }
  }
  const start = () => { g.setTransform(d, 0, 0, d, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.drawImage(base, 0, 0, W, H); g.globalCompositeOperation = 'lighter'; };
  const put = (c, a) => { if (a > 0) { g.globalAlpha = Math.min(1, a); g.drawImage(c, 0, 0, W, H); if (a > 1) { g.globalAlpha = Math.min(1, a - 1); g.drawImage(c, 0, 0, W, H); } g.globalAlpha = 1; } };
  const dot = (l, size, a, full) => flare(g, l.x, l.y, (full ? l.R : l.r) * size, l.a * a);
  function edge() {
    if (!fade) return; g.globalCompositeOperation = 'source-over';
    const f = g.createLinearGradient(0, H - 96, 0, H); f.addColorStop(0, 'rgba(13,15,19,0)'); f.addColorStop(1, '#0D0F13'); g.fillStyle = f; g.fillRect(0, H - 96, W, 97);
    const u = g.createLinearGradient(0, 0, 0, 64); u.addColorStop(0, 'rgba(13,15,19,.8)'); u.addColorStop(1, 'rgba(13,15,19,0)'); g.fillStyle = u; g.fillRect(0, 0, W, 64);
  }
  function rest() { start(); put(warm, 1); for (const l of L) l.pick ? dot(l, 1.3, 1.5, true) : dot(l, 1, 1); edge(); }
  function frame(i, ms) {   // 누른 뒤 ms 때의 모습(본보기 식 그대로)
    const s = L[i], on = ms - FX.tak, low = on < 0 ? mix(1, FX.hush, out(ms / FX.tak)) : FX.hush, R = on <= 0 ? 0 : FX.ring[1] * out(on / FX.ring[0]);
    start(); put(warm, low);
    if (R > 0) { t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, W, H); t.drawImage(warm, 0, 0, W, H); t.globalCompositeOperation = 'destination-in'; const q = t.createRadialGradient(s.x, s.y, Math.max(0, R - 70), s.x, s.y, R + 1); q.addColorStop(0, '#000'); q.addColorStop(1, 'rgba(0,0,0,0)'); t.fillStyle = q; t.fillRect(0, 0, W, H); put(tmp, FX.street - low); }
    L.forEach((l, j) => { if (j === i) return; const r = Math.hypot(l.x - s.x, l.y - s.y); if (!(R >= r && on > 0)) return dot(l, 1, low); const when = FX.ring[0] * (1 - Math.cbrt(Math.max(0, 1 - r / FX.ring[1]))), k = out((on - when) / FX.blink[2]); const f = l.r / l.R; dot(l, mix(mix(1, 1.3, f), mix(1, 1.06, f), k), mix(mix(1.15, FX.blink[0], f), mix(1, FX.blink[1], f), k)); });   // 빽빽한 곳(f 가 작음)은 덜 반짝여 한 덩어리로 번지지 않게
    const k = on <= 0 ? 0 : on < 90 ? mix(.25, FX.pop[0], on / 90) : mix(FX.pop[0], FX.pop[1], out((on - 90) / 420)); dot(s, on <= 0 ? .6 : k, on <= 0 ? mix(1, .3, out(ms / FX.tak)) : mix(2, 1.5, out(on / 600)), true);
    for (const [lag, a] of [[0, .85], [130, .35]]) { const z = (on - lag) / FX.ring[0]; if (z <= 0 || z >= 1) continue; const r = FX.ring[1] * out(z); g.strokeStyle = `rgba(255,206,120,${a * (1 - z) ** 1.6})`; g.lineWidth = mix(3.2, .8, z); g.beginPath(); g.arc(s.x, s.y, r, 0, 7); g.stroke(); g.strokeStyle = `rgba(255,160,50,${a * .22 * (1 - z) ** 1.6})`; g.lineWidth = mix(16, 6, z); g.stroke(); }
    edge();
  }
  /** 자료 = { W, H, ppm(1m 에 몇 px), project(lat,lng)→[x,y], ways:[{c,p:[[lng,lat]…]}], dust:[{lat,lng}], lights:[{id,x,y,lv,plus,pick}], fade, keep(자리 · 불이 그대로면 true) } */
  function draw(o) {
    cancelAnimationFrame(raf); d = DPR(); fade = !!o.fade; const k = Math.max(1, Math.min(1.7, Math.sqrt(o.ppm / .335))), few = o.lights.length <= 3 ? 1.35 : o.lights.length <= 6 ? 1.15 : 1;   // few = 불이 적은 골목은 하나하나를 더 크고 밝게(비어 보이지 않게)
    L = o.lights.map((l) => { const v = LEVEL[l.lv] || LEVEL.open; const r = 40 * k * v.r * (l.plus ? 1.18 : 1) * (few > 1 ? 1.12 : 1); return { ...l, r, R: r, a: Math.min(1, v.a * few) }; });
    for (const l of L) { let c = 0; const q = (CROWD.near * k) ** 2; for (const m of L) if (m !== l) c += Math.exp(-((m.x - l.x) ** 2 + (m.y - l.y) ** 2) / q); const x = Math.max(0, c - CROWD.from); l.r = l.R * Math.max(CROWD.min, 1 / (1 + CROWD.r * x)); l.a *= 1 / (1 + CROWD.a * x); }   // 고른 불 · 밝히는 순간의 불은 제 크기(R)로
    if (cv.parentNode !== el) el.prepend(cv);
    const nw = Math.round(o.W * d), nh = Math.round(o.H * d); const same = cv.width === nw && cv.height === nh; W = o.W; H = o.H;
    if (!same) { cv.width = nw; cv.height = nh; cv.style.width = `${W}px`; cv.style.height = `${H}px`; }
    if (!o.keep || !same || !base) bake({ ...o, k });
    rest();
  }
  const idx = (id) => L.findIndex((l) => l.id === id);
  function light(id, end) {
    cancelAnimationFrame(raf); const i = idx(id); if (i < 0 || !base) { if (end) end(); return false; }
    const t0 = performance.now(); (function go(n) { const ms = Math.max(0, n - t0); frame(i, Math.min(ms, FX.all)); if (ms < FX.all) raf = requestAnimationFrame(go); else if (end) end(); })(t0); return true;
  }
  return { draw, light, lit: (id) => { const i = idx(id); if (i >= 0 && base) frame(i, FX.all); }, frame: (id, ms) => { const i = idx(id); if (i >= 0) frame(i, ms); }, stop: () => cancelAnimationFrame(raf), has: (id) => idx(id) >= 0 };
}
