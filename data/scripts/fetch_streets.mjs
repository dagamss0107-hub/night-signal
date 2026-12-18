// 골목 길 · 길 이름 · 역 출구 · 큰 장소 이름 받기(12/18 J9 · 다감님 "실제 카카오 지도를 기준으로 어딘지 정도는 알아 볼 수 있어야")
// 출처 = OpenStreetMap(© OpenStreetMap contributors · ODbL) · Overpass 공개 서버(overpass-api.de)에 골목마다 1번 · 4초 간격 · 429 · 오류면 그 자리에서 멈춤(재시도 없음)
// 받는 것 = 길(큰길 · 골목길 · 샛길 선) · 길 이름 · 지하철 출구 번호 · 큰 장소 이름(대학 · 시장 · 백화점 · 공원 · 큰 병원)뿐 — 가게 이름 같은 개인 자료는 받지 않음
// 쓰는 법: node data/scripts/fetch_streets.mjs [--server https://overpass.private.coffee/api/interpreter] [골목키 …]   (없으면 areas-8.geojson 의 8곳 전부)
//   받지 못한 골목은 빈 파일(길 0 · note '받지 못함')을 둠 — 화면이 404 를 내지 않고 그 골목만 길 없이 보임(이미 받은 파일은 덮지 않음)
//   → app/public/stage-data/streets/<골목키>.json = {note, src, date, ways:[{c:'M'|'m'|'s', n?, p:[[경도, 위도]…]}], pois:[{n, k, lat, lng}]}
//   c = M 큰길(motorway~tertiary) · m 골목길(residential · unclassified · living_street · pedestrian) · s 샛길(service) · 좌표 5자리 · 2.5~3.5m 단순화
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GEO = path.join(ROOT, 'app', 'public', 'stage-data', 'areas-8.geojson');
const OUT = path.join(ROOT, 'app', 'public', 'stage-data', 'streets');
const geo = JSON.parse(fs.readFileSync(GEO, 'utf8'));
const argv = process.argv.slice(2);
const si = argv.indexOf('--server');
const SERVER = si >= 0 ? argv.splice(si, 2)[1] : 'https://overpass-api.de/api/interpreter';
const keys = argv.length ? argv : geo.features.map((f) => f.properties.key);
const DATE = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

// 골목 사각형 + 15% 여백(위도 · 경도)
function bbox(k) {
  let s = 90, n = -90, w = 180, e = -180;
  for (const f of geo.features) {
    if (f.properties.key !== k) continue;
    const P = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const p of P) for (const [x, y] of p[0]) { s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x); }
  }
  if (s > n) return null;
  const dy = (n - s) * 0.15, dx = (e - w) * 0.15;
  return [s - dy, w - dx, n + dy, e + dx].map((v) => v.toFixed(5)).join(',');
}

const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const MINOR = new Set(['residential', 'unclassified', 'living_street', 'pedestrian']);
const KY = 110574, KX = 111320 * Math.cos(37.54 * Math.PI / 180);
// 더글러스-포이커(미터)
function dp(pts, tol) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  let best = -1, bi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const ax = (b[0] - a[0]) * KX, ay = (b[1] - a[1]) * KY, px = (p[0] - a[0]) * KX, py = (p[1] - a[1]) * KY;
    const d = Math.abs(ax * py - ay * px) / (Math.hypot(ax, ay) || 1e-9);
    if (d > best) { best = d; bi = i; }
  }
  if (best <= tol) return [a, b];
  return [...dp(pts.slice(0, bi + 1), tol).slice(0, -1), ...dp(pts.slice(bi), tol)];
}
const koName = (t) => t['name:ko'] || (/[가-힣]/.test(t.name || '') ? t.name : null);
const SKIP = /장례|요양|주차|화장실|파출소|치과|의원$/;
const kindOf = (t) => (t.railway === 'subway_entrance' ? 'exit' : t.amenity === 'university' || t.amenity === 'college' ? 'uni'
  : t.amenity === 'marketplace' ? 'mkt' : t.amenity === 'hospital' ? 'hos' : t.shop ? 'shop' : t.leisure ? 'park' : t.tourism ? 'spot' : 'etc');

function compact(j) {
  const ways = [];
  for (const e of j.elements) {
    if (e.type !== 'way' || !e.geometry || !e.tags || !e.tags.highway) continue;
    const h = e.tags.highway;
    const c = MAJOR.has(h) ? 'M' : MINOR.has(h) ? 'm' : 's';
    const p = dp(e.geometry.map((g) => [g.lon, g.lat]), c === 'M' ? 2.5 : 3.5).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
    const w = { c, p };
    const n = koName(e.tags);
    if (n && c !== 's') w.n = n;
    ways.push(w);
  }
  const seen = new Set(); const pois = [];
  for (const e of j.elements) {
    if (!e.tags || !(e.center || e.lat)) continue;
    const k = kindOf(e.tags);
    let n;
    if (k === 'exit') { const ref = String(e.tags.ref || '').trim(); if (!/^\d{1,2}$/.test(ref)) continue; n = `${ref}번 출구`; }
    else { n = koName(e.tags); if (!n || SKIP.test(n)) continue; if (k === 'hos' && !/대학교?병원|의료원/.test(n)) continue; }
    const c = e.center || { lat: e.lat, lon: e.lon };
    const id = k === 'exit' ? `${n}@${c.lat.toFixed(4)},${c.lon.toFixed(4)}` : n;
    if (seen.has(id)) continue;
    seen.add(id);
    pois.push({ n, k, lat: +c.lat.toFixed(5), lng: +c.lon.toFixed(5) });
  }
  return { ways, pois };
}

fs.mkdirSync(OUT, { recursive: true });
for (const k of keys) {
  const b = bbox(k);
  if (!b) { console.log('골목 없음', k); continue; }
  const q = `[out:json][timeout:40];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|service)$"](${b}););out geom qt;`
    + `(nwr["amenity"~"^(university|college|marketplace|hospital)$"]["name"](${b});nwr["leisure"~"^(park|stadium)$"]["name"](${b});nwr["shop"~"^(department_store|mall)$"]["name"](${b});nwr["tourism"="attraction"]["name"](${b});node["railway"="subway_entrance"](${b}););out center tags qt;`;
  let r;
  try {
    r = await fetch(SERVER, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'night-signal-hackathon-demo/1.0' }, body: 'data=' + encodeURIComponent(q) });
  } catch (e) { console.log('오류 · 멈춤', k, e.message); break; }
  if (r.status === 429) { console.log('429 · 멈춤', k); break; }
  if (!r.ok) { console.log('오류 · 멈춤', k, r.status); break; }
  const txt = await r.text();
  let j;
  try { j = JSON.parse(txt); } catch { console.log('JSON 아님 · 멈춤', k, txt.replace(/\s+/g, ' ').slice(0, 300)); break; }
  const { ways, pois } = compact(j);
  const out = { note: `OpenStreetMap 길 · 길 이름 · 역 출구 · 큰 장소 이름 · ${DATE} Overpass 로 받음 · 가게 이름 없음`, src: '© OpenStreetMap contributors(ODbL)', date: DATE, area: k, bbox: b, ways, pois };
  const file = path.join(OUT, `${k}.json`);
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(k, '길', ways.length, '· 이름 길', ways.filter((w) => w.n).length, '· 장소', pois.length, `· ${(fs.statSync(file).size / 1024).toFixed(1)}KB ·`, pois.filter((p) => p.k !== 'exit').map((p) => p.n).slice(0, 8).join(', '));
  await new Promise((res) => setTimeout(res, 4000));
}
// 받지 못한 골목 = 빈 파일(이미 받은 파일은 그대로)
for (const k of keys) {
  const file = path.join(OUT, `${k}.json`);
  if (fs.existsSync(file)) continue;
  fs.writeFileSync(file, JSON.stringify({ note: `받지 못함(${DATE} · 서버 오류) · 이 골목은 길 없이`, src: '© OpenStreetMap contributors(ODbL)', date: DATE, area: k, ways: [], pois: [] }));
  console.log(k, '빈 파일(받지 못함)');
}
