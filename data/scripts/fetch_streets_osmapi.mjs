// 골목 길 자료 받기 — Overpass 가 막힐 때 쓰는 예비 길(12/18 · Overpass 세 곳 502 · 504 · 오류 페이지)
// 같은 OpenStreetMap 자료(© OpenStreetMap contributors · ODbL)를 OSM 공식 API 의 지도 한 칸(map?bbox=)으로 한 번 받아,
// fetch_streets.mjs 와 같은 꼴(길 · 길 이름 · 지하철 출구 · 큰 장소 이름 · 가게 이름 없음)로 바꿔 저장
// 쓰는 법: node data/scripts/fetch_streets_osmapi.mjs 골목키 [골목키 …]   (골목마다 1번 · 4초 간격 · 오류면 그 자리에서 멈춤 · 재시도 없음)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GEO = path.join(ROOT, 'app', 'public', 'stage-data', 'areas-8.geojson');
const OUT = path.join(ROOT, 'app', 'public', 'stage-data', 'streets');
const geo = JSON.parse(fs.readFileSync(GEO, 'utf8'));
const keys = process.argv.slice(2);
const DATE = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

function bbox(k) {
  let s = 90, n = -90, w = 180, e = -180;
  for (const f of geo.features) {
    if (f.properties.key !== k) continue;
    const P = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const p of P) for (const [x, y] of p[0]) { s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x); }
  }
  if (s > n) return null;
  const dy = (n - s) * 0.15, dx = (e - w) * 0.15;
  return { s: s - dy, w: w - dx, n: n + dy, e: e + dx };
}
const unesc = (v) => v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// OSM XML → Overpass 꼴 elements(길은 geometry · 장소 노드는 lat/lon · 장소 길은 center)
function toElements(xml) {
  const nodes = new Map(); const els = [];
  for (const m of xml.matchAll(/<node\b([^>]*?)(\/>|>([\s\S]*?)<\/node>)/g)) {
    const a = m[1]; const id = /\bid="(\d+)"/.exec(a)?.[1]; const lat = +(/\blat="([-\d.]+)"/.exec(a)?.[1]); const lon = +(/\blon="([-\d.]+)"/.exec(a)?.[1]);
    if (!id || !Number.isFinite(lat)) continue;
    nodes.set(id, { lat, lon });
    if (m[3]) { const tags = {}; for (const t of m[3].matchAll(/<tag k="([^"]*)" v="([^"]*)"\s*\/>/g)) tags[unesc(t[1])] = unesc(t[2]); if (Object.keys(tags).length) els.push({ type: 'node', lat, lon, tags }); }
  }
  for (const m of xml.matchAll(/<way\b[^>]*>([\s\S]*?)<\/way>/g)) {
    const body = m[1]; const tags = {};
    for (const t of body.matchAll(/<tag k="([^"]*)" v="([^"]*)"\s*\/>/g)) tags[unesc(t[1])] = unesc(t[2]);
    const pts = [...body.matchAll(/<nd ref="(\d+)"\s*\/>/g)].map((r) => nodes.get(r[1])).filter(Boolean);
    if (pts.length < 2) continue;
    if (tags.highway) els.push({ type: 'way', tags, geometry: pts.map((p) => ({ lat: p.lat, lon: p.lon })) });
    else if (tags.name && (tags.amenity || tags.leisure || tags.shop || tags.tourism)) {
      const c = { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length };
      els.push({ type: 'way', tags, center: c });
    }
  }
  return els;
}
// fetch_streets.mjs 의 줄이기(compact)를 그대로 가져다 씀(같은 꼴 · 같은 규칙)
const src = fs.readFileSync(path.join(ROOT, 'data', 'scripts', 'fetch_streets.mjs'), 'utf8');
const compact = new Function('raw', src.slice(src.indexOf('const MAJOR'), src.indexOf('fs.mkdirSync(OUT')) + '; return compact(raw);');
// 장소는 fetch_streets.mjs 질의와 같은 종류만(가게 이름은 버림)
const KEEP = (t) => t.railway === 'subway_entrance' || /^(university|college|marketplace|hospital)$/.test(t.amenity || '') || /^(park|stadium)$/.test(t.leisure || '') || /^(department_store|mall)$/.test(t.shop || '') || t.tourism === 'attraction';

for (const k of keys) {
  const b = bbox(k);
  if (!b) { console.log('골목 없음', k); continue; }
  const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${b.w.toFixed(5)},${b.s.toFixed(5)},${b.e.toFixed(5)},${b.n.toFixed(5)}`;
  let r;
  try { r = await fetch(url, { headers: { 'user-agent': 'night-signal-hackathon-demo/1.0' } }); } catch (e) { console.log('오류 · 멈춤', k, e.message); break; }
  if (!r.ok) { console.log('오류 · 멈춤', k, r.status); break; }
  const xml = await r.text();
  const els = toElements(xml).filter((e) => (e.tags.highway && e.geometry) || KEEP(e.tags));
  const { ways, pois } = compact({ elements: els });
  const file = path.join(OUT, `${k}.json`);
  fs.writeFileSync(file, JSON.stringify({ note: `OpenStreetMap 길 · 길 이름 · 역 출구 · 큰 장소 이름 · ${DATE} OSM 공식 API(map bbox)로 받음(Overpass 막힘) · 가게 이름 없음`, src: '© OpenStreetMap contributors(ODbL)', date: DATE, area: k, ways, pois }));
  console.log(k, `XML ${(xml.length / 1024).toFixed(0)}KB → 길`, ways.length, '· 이름 길', ways.filter((w) => w.n).length, '· 장소', pois.length, `· ${(fs.statSync(file).size / 1024).toFixed(1)}KB ·`, pois.filter((p) => p.k !== 'exit').map((p) => p.n).slice(0, 6).join(', '));
  await new Promise((res) => setTimeout(res, 4000));
}
