// 서울 밤 지도 밑그림 만들기 — 구 경계 + 한강 → app/public/stage-data/seoul-base.json(오프닝 · 무대가 같이 씀)
// 쓰는 법: node data/scripts/build_seoul_base.mjs <시군구 geojson> <한강 overpass json>
//   시군구 = 서울 열린데이터광장 '서울시 행정구역 시군구 정보'(OA-11677 · JUSO 2015 · github southkorea/seoul-maps 의 줄인 판)
//   한강   = © OpenStreetMap contributors(ODbL) · relation 152336 · 3769500(본류) · 강 안의 섬(안쪽 고리)도 함께
// 하는 일: 점을 줄이고(Douglas–Peucker) [경도, 위도] 소수 5자리로 · 한강은 서울 둘레 조금 밖까지만 잘라 둠
import fs from 'node:fs';
const [guFile, hanFile] = process.argv.slice(2);
const r5 = (n) => Math.round(n * 1e5) / 1e5;
const kx = Math.cos(37.56 * Math.PI / 180);
function dp(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let m = 0, k = -1; const [x1, y1] = pts[a], [x2, y2] = pts[b]; const dx = (x2 - x1) * kx, dy = y2 - y1, L = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) { const px = (pts[i][0] - x1) * kx, py = pts[i][1] - y1; const d = L ? Math.abs(px * dy - py * dx) / L : Math.hypot(px, py); if (d > m) { m = d; k = i; } }
    if (m > eps && k > 0) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// 닫힌 고리는 둘로 나눠 줄임(처음 = 끝 점이라 한 번에 줄이면 무너짐)
const ring = (p, eps) => { const h = p.length >> 1; return [...dp(p.slice(0, h + 1), eps), ...dp(p.slice(h), eps).slice(1)].map(([x, y]) => [r5(x), r5(y)]); };

// ── 구 ──
const gu = JSON.parse(fs.readFileSync(guFile, 'utf8')).features.map((f) => {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const big = polys.map((p) => p[0]).sort((a, b) => b.length - a.length);
  return { nm: f.properties.SIG_KOR_NM || f.properties.name || '', rings: big.filter((x, i) => i === 0 || x.length > 30).map((x) => ring(x, 0.00045)) };
});

// ── 서울 바깥 둘레: 구 경계를 촘촘한 칸에 칠한 뒤 바깥 테두리를 따라감(구끼리 살짝 어긋난 틈을 메움) ──
const bx0 = 126.755, bx1 = 127.195, by0 = 37.42, by1 = 37.71, NX = 900, NY = Math.round(NX * (by1 - by0) / ((bx1 - bx0) * kx));
const grid = new Uint8Array((NX + 2) * (NY + 2)); const at = (i, j) => grid[(j + 1) * (NX + 2) + i + 1];
const fillRing = (rg) => { for (let j = 0; j < NY; j++) { const y = by1 - (j + 0.5) / NY * (by1 - by0); const xs = []; for (let a = 0, b = rg.length - 1; a < rg.length; b = a++) { const [xa, ya] = rg[a], [xb, yb] = rg[b]; if ((ya > y) !== (yb > y)) xs.push(xa + (y - ya) / (yb - ya) * (xb - xa)); } xs.sort((p, q) => p - q); for (let k = 0; k + 1 < xs.length; k += 2) { const i0 = Math.max(0, Math.floor((xs[k] - bx0) / (bx1 - bx0) * NX - 0.5)), i1 = Math.min(NX - 1, Math.ceil((xs[k + 1] - bx0) / (bx1 - bx0) * NX - 0.5)); for (let i = i0; i <= i1; i++) grid[(j + 1) * (NX + 2) + i + 1] = 1; } } };
gu.forEach((g) => g.rings.forEach(fillRing));
let si = -1, sj = -1; outer: for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) if (at(i, j)) { si = i; sj = j; break outer; }
// 칸 모서리를 따라 도는 테두리 따라가기(오른손 규칙)
const trace = []; { let x = si, y = sj, d = 0; const D = [[1, 0], [0, 1], [-1, 0], [0, -1]]; const inside = (a, b) => a >= 0 && b >= 0 && a < NX && b < NY && at(a, b);
  const L = (d) => ({ 0: [x, y - 1], 1: [x, y], 2: [x - 1, y], 3: [x - 1, y - 1] }[d]); const Rr = (d) => ({ 0: [x, y], 1: [x - 1, y], 2: [x - 1, y - 1], 3: [x, y - 1] }[d]);
  let n = 0; do { trace.push([bx0 + x / NX * (bx1 - bx0), by1 - y / NY * (by1 - by0)]); if (inside(...L(d))) d = (d + 3) % 4; else if (!inside(...Rr(d))) d = (d + 1) % 4; x += D[d][0]; y += D[d][1]; } while ((x !== si || y !== sj) && ++n < 60000); trace.push(trace[0]); }
const outline = ring(trace, 0.0006);

// ── 한강 ──
const els = JSON.parse(fs.readFileSync(hanFile, 'utf8')).elements.filter((e) => e.type === 'relation' && [152336, 3769500].includes(e.id));
const join = (ways) => { const left = ways.map((w) => w.geometry.map((p) => [p.lon, p.lat])); const out = []; const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  while (left.length) { let c = left.shift(); let go = true; while (go && !same(c[0], c.at(-1))) { go = false; for (let i = 0; i < left.length; i++) { const w = left[i]; if (same(c.at(-1), w[0])) c = c.concat(w.slice(1)); else if (same(c.at(-1), w.at(-1))) c = c.concat(w.slice(0, -1).reverse()); else if (same(c[0], w.at(-1))) c = w.concat(c.slice(1)); else if (same(c[0], w[0])) c = w.slice().reverse().concat(c.slice(1)); else continue; left.splice(i, 1); go = true; break; } } out.push(c); } return out; };
const CL = { x0: 126.70, x1: 127.235, y0: 37.46, y1: 37.64 };
const clip = (p) => { let o = p; for (const [ax, lim, gt] of [[0, CL.x0, 1], [0, CL.x1, 0], [1, CL.y0, 1], [1, CL.y1, 0]]) { const inn = (q) => gt ? q[ax] >= lim : q[ax] <= lim; const n = []; for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; const A = inn(a), B = inn(b); if (A) n.push(a); if (A !== B) { const t = (lim - a[ax]) / (b[ax] - a[ax]); n.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); } } o = n; if (!o.length) break; } return o; };
const river = [], isle = [];
for (const e of els) {
  for (const c of join(e.members.filter((m) => m.role !== 'inner' && m.geometry))) { const p = clip(c); if (p.length > 8) river.push(ring([...p, p[0]], 0.0004)); }
  for (const c of join(e.members.filter((m) => m.role === 'inner' && m.geometry))) { const p = clip(c); if (p.length > 8) { const xs = p.map((q) => q[0]); if (Math.max(...xs) - Math.min(...xs) > 0.003) isle.push(ring([...p, p[0]], 0.0003)); } }
}
const out = { note: '서울 밤 지도 밑그림 · [경도, 위도]', src: '구 경계 = 서울 열린데이터광장 서울시 행정구역 시군구 정보(OA-11677) · 한강 = © OpenStreetMap contributors(ODbL)', outline, gu, river, isle };
fs.writeFileSync('app/public/stage-data/seoul-base.json', JSON.stringify(out));
console.log('구', gu.length, gu.map((g) => g.nm).join(' ').slice(0, 120), '· 둘레 점', outline.length, '· 한강 고리', river.map((r) => r.length), '· 섬', isle.map((r) => r.length), '· 크기', fs.statSync('app/public/stage-data/seoul-base.json').size);
