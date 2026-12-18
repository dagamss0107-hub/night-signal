// 골목 8곳 근처 문화행사 다시 받기(12/18) — 서울 열린데이터광장 '서울시 문화행사 정보'(OA-15486 · culturalEventInfo) → data/build/events-8.json
// 쓰는 법: node data/scripts/build_events_8.mjs [시작일 YYYY-MM-DD] [끝일] [--dry]
//   기본 = 오늘 ~ 12/31 과 기간이 겹치는 행사 · 상권 중심에서 2km 안 · 한 행사가 여러 상권 근처면 상권마다 한 줄
//   칸은 12/14 판과 같음(id title place kind lng lat dist_m start end days end_time end_min start_time time_text fee url cd) — 앱(app/lib/gather.mjs · reasons.mjs)이 그대로 읽음
//   앞 판은 data/build/events-8.prev.json 으로 남김 · 열쇠는 .env 의 SEOUL_API_KEY 를 읽어 쓰고 찍지 않음 · 한 번에 1,000줄 · 다시 하지 않음
//   주의: 데이터 주인은 메인 — 여기서 다시 만든 뒤 메인 data/build 에도 같은 파일을 둬야 다음 pull 이 옛 것으로 덮지 않음
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const KEY = env.SEOUL_API_KEY; if (!KEY) { console.log('SEOUL_API_KEY 없음'); process.exit(1); }
const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const DRY = process.argv.includes('--dry');
const FROM = args[0] || today; const TO = args[1] || '2026-12-31'; const NEAR = 2000;
const page = async (a, b) => { const r = await fetch(`http://openapi.seoul.go.kr:8088/${encodeURIComponent(KEY)}/json/culturalEventInfo/${a}/${b}/`, { signal: AbortSignal.timeout(30000) }); const j = await r.json(); if (!j.culturalEventInfo) throw new Error((j.RESULT && j.RESULT.MESSAGE) || '답 꼴이 다름'); return j.culturalEventInfo; };
let total = 0; const all = [];
try { const f = await page(1, 1000); total = f.list_total_count; all.push(...f.row); for (let a = 1001; a <= total; a += 1000) all.push(...(await page(a, Math.min(a + 999, total))).row); }
catch (e) { console.log('못 받음:', String(e.message).split(KEY).join('***')); process.exit(1); }

const tj = JSON.parse(fs.readFileSync('data/build/targets.json', 'utf8')); const targets = tj.targets || tj;
const rad = (d) => (d * Math.PI) / 180;
const dist = (a, b) => { const R = 6371000; const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const hm = (h, m) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
// 시간 글에서 끝나는 시각(범위가 여럿이면 가장 늦은 것) · 가장 늦은 시작 시각 — 범위가 없으면 끝나는 시각은 null
function times(text) {
  const s = String(text || ''); let end = null, start = null;
  for (const m of s.matchAll(/(\d{1,2})\s*[:시]\s*(\d{2})?\s*분?\s*[~\-–∼]\s*(\d{1,2})\s*[:시]\s*(\d{2})?/g)) {
    const a = Number(m[1]) * 60 + Number(m[2] || 0); let b = Number(m[3]) * 60 + Number(m[4] || 0);
    if (Number(m[1]) > 24 || Number(m[3]) > 30) continue;
    if (b <= a) b += 1440;                         // 밤을 넘김
    if (end == null || b > end) end = b; if (start == null || a > start) start = a;
  }
  for (const m of s.matchAll(/(\d{1,2}):(\d{2})\s*까지/g)) { const b = Number(m[1]) * 60 + Number(m[2]); if (Number(m[1]) <= 24 && (end == null || b > end)) end = b; }   // '20:00 까지'
  if (start == null && end == null) for (const m of s.matchAll(/(?<![\d.])(\d{1,2}):(\d{2})(?!\d)/g)) { const a = Number(m[1]) * 60 + Number(m[2]); if (Number(m[1]) <= 24 && (start == null || a > start)) start = a; }
  return { end_min: end, end_time: end == null ? null : hm(Math.floor((end % 1440) / 60), end % 60), start_time: start == null ? null : hm(Math.floor(start / 60), start % 60) };
}
const day = (v) => String(v || '').slice(0, 10);
const rows = []; let inPeriod = 0, noCoord = 0; const uniq = new Set();
for (const r of all) {
  const start = day(r.STRTDATE), end = day(r.END_DATE); if (!start || !end || end < FROM || start > TO) continue;
  inPeriod++;
  let x = Number(r.LOT), y = Number(r.LAT); if (x < 90 && y > 90) [x, y] = [y, x];       // 이 자료는 경도 · 위도 칸이 바뀌어 오는 줄이 있음
  if (!(x > 120 && x < 135 && y > 30 && y < 45)) { noCoord++; continue; }
  const id = (String(r.HMPG_ADDR || '').match(/cultcode=(\d+)/) || [])[1] || null; if (!id) continue;
  const t = times(r.PRO_TIME);
  for (const g of targets) {
    const c = Array.isArray(g.center) ? { lat: g.center[0], lng: g.center[1] } : null; if (!c) continue;
    const d = dist(c, { lat: y, lng: x }); if (d > NEAR) continue;
    uniq.add(id);
    rows.push({ id, title: String(r.TITLE || '').trim(), place: String(r.PLACE || '').trim(), kind: r.CODENAME || null, lng: x, lat: y, dist_m: d, start, end, days: Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1, end_time: t.end_time, end_min: t.end_min, start_time: t.start_time, time_text: String(r.PRO_TIME || '').trim(), fee: r.IS_FREE || null, url: r.HMPG_ADDR || null, cd: String(g.trdar_cd) });
  }
}
rows.sort((a, b) => a.cd.localeCompare(b.cd) || a.dist_m - b.dist_m);
const per = {}; for (const g of targets) { const mine = rows.filter((e) => e.cd === String(g.trdar_cd)); per[g.trdar_cd] = { key: g.key, label: g.label, count: mine.length, night: mine.filter((e) => e.end_min != null && e.end_min >= 19 * 60).length }; }
const old = JSON.parse(fs.readFileSync('data/build/events-8.json', 'utf8'));
const meta = { ...old.meta, fetched: today, period: `${FROM} ~ ${TO} 과 기간이 겹치는 행사`, api_total: total, received: all.length, in_period: inPeriod, no_coord_in_period: noCoord, rows: rows.length, unique_events: uniq.size, per_area: per, built_by: 'data/scripts/build_events_8.mjs', errors: [] };
const perf = rows.filter((e) => /콘서트|클래식|뮤지컬|무용|국악|축제|연극/.test(e.kind || ''));
console.log(`받음 ${all.length}/${total} · 기간 안 ${inPeriod} · 2km 안 ${rows.length}줄(행사 ${uniq.size}개) · 앞 판 ${old.events.length}줄(${old.meta.fetched} 받음)`);
for (const g of targets) console.log(`  ${g.label}: ${per[g.trdar_cd].count}건 · 밤 7시 뒤까지 ${per[g.trdar_cd].night}건`);
console.log('공연 · 축제:'); for (const e of perf) console.log(`  [${targets.find((g) => String(g.trdar_cd) === e.cd).key}] ${e.kind} · ${e.title.slice(0, 36)} · ${e.place.slice(0, 20)} · ${e.dist_m}m · ${e.start}~${e.end} · ${e.time_text.slice(0, 26)}`);
if (DRY) { console.log('(--dry · 파일은 안 바꿈)'); process.exit(0); }
fs.copyFileSync('data/build/events-8.json', 'data/build/events-8.prev.json');
fs.writeFileSync('data/build/events-8.json', JSON.stringify({ meta, events: rows }, null, 1));
console.log('씀 data/build/events-8.json · 앞 판 events-8.prev.json');
