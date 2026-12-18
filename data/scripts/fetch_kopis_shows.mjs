// 골목 근처 공연(콘서트 · 뮤지컬 · 연극 등) 받기(12/18) — 공연예술통합전산망 KOPIS OpenAPI → data/build/shows-kopis.json
// 쓰는 법: node data/scripts/fetch_kopis_shows.mjs --peek        (키가 되는지 · 답 꼴을 한 줄 봄)
//          node data/scripts/fetch_kopis_shows.mjs [시작 YYYYMMDD] [끝 YYYYMMDD]
//   열쇠 = .env 의 KOPIS_KEY(다감님이 kopis.or.kr 에서 받은 것 · 찍지 않음) · 대상 = 골목 8곳이 있는 구와 그 옆 구의 공연 → 공연장 좌표로 상권 중심 2km 안만
//   칸은 events-8.json 과 같게(id title place kind lng lat dist_m start end days end_time end_min start_time time_text fee url cd) + src:'KOPIS'
//   요청 사이 0.25초 · 오류가 나면 그 자리에서 멈춤(다시 하지 않음) · 12/18 키를 받기 전에 써 둔 것이라 처음엔 --peek 로 칸 이름부터 확인
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const KEY = env.KOPIS_KEY; if (!KEY) { console.log('KOPIS_KEY 가 비어 있어요 — .env 의 KOPIS_KEY= 뒤에 받은 키를 붙여 넣어 주세요'); process.exit(1); }
const BASE = 'http://www.kopis.or.kr/openApi/restful'; const hide = (t) => String(t).split(KEY).join('***');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const getXml = async (p) => { await wait(250); const r = await fetch(`${BASE}${p}${p.includes('?') ? '&' : '?'}service=${encodeURIComponent(KEY)}`, { signal: AbortSignal.timeout(20000) }); const t = await r.text(); if (!r.ok) throw new Error(`${r.status} ${hide(t).slice(0, 160)}`); return t; };
const unent = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)));   // XML 글자 풀기(MU&amp;A → MU&A)
const dbs = (xml) => [...xml.matchAll(/<db>([\s\S]*?)<\/db>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/<(\w+)>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/\1>/g)].map((x) => [x[1], unent(x[2].trim())])));
const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
const now = new Date(Date.now() + 9 * 36e5);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const FROM = args[0] || ymd(now); const TO = args[1] || '20261231';
if (process.argv.includes('--peek')) {
  try { const x = await getXml(`/pblprfr?stdate=${FROM}&eddate=${TO}&cpage=1&rows=3&signgucode=11&signgucodesub=1121`); console.log(hide(x).replace(/\s+/g, ' ').slice(0, 1400)); const one = dbs(x)[0]; if (one) { const d = await getXml(`/pblprfr/${one.mt20id}`); console.log('\n상세:', hide(d).replace(/\s+/g, ' ').slice(0, 1200)); const f = dbs(d)[0]; if (f && f.mt10id) console.log('\n시설:', hide(await getXml(`/prfplc/${f.mt10id}`)).replace(/\s+/g, ' ').slice(0, 900)); } }
  catch (e) { console.log('못 받음:', hide(e.message)); process.exit(1); }
  process.exit(0);
}
// 골목이 있는 구 + 바로 옆 구(2km 원이 걸치는 곳) — KOPIS 구 코드(행정구역 코드 앞 4자리)
const GU = { 성동: '1120', 광진: '1121', 중랑: '1126', 도봉: '1132', 노원: '1135', 동작: '1159', 관악: '1162', 서초: '1165', 강남: '1168', 동대문: '1123' };
const tj = JSON.parse(fs.readFileSync('data/build/targets.json', 'utf8')); const targets = tj.targets || tj;
const rad = (d) => (d * Math.PI) / 180;
const dist = (a, b) => { const R = 6371000; const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
const hm = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dash = (s) => String(s || '').replace(/\./g, '-').slice(0, 10);
const list = new Map();
try {
  for (const [gu, code] of Object.entries(GU)) for (let p = 1; p <= 20; p++) { const rows = dbs(await getXml(`/pblprfr?stdate=${FROM}&eddate=${TO}&cpage=${p}&rows=100&signgucode=11&signgucodesub=${code}`)); for (const r of rows) list.set(r.mt20id, { ...r, gu }); if (rows.length < 100) break; }
} catch (e) { console.log('목록에서 멈춤:', hide(e.message)); process.exit(1); }
console.log(`목록 ${list.size}건(${Object.keys(GU).join(' · ')})`);
const fac = new Map(); const rows = []; let n = 0;
for (const r of list.values()) {
  let d; try { d = dbs(await getXml(`/pblprfr/${r.mt20id}`))[0]; } catch (e) { console.log('상세에서 멈춤:', hide(e.message)); break; }
  if (!d || !d.mt10id) continue;
  if (!fac.has(d.mt10id)) { try { fac.set(d.mt10id, dbs(await getXml(`/prfplc/${d.mt10id}`))[0] || null); } catch (e) { console.log('시설에서 멈춤:', hide(e.message)); break; } }
  const f = fac.get(d.mt10id); const lat = Number(f && f.la), lng = Number(f && f.lo); if (!(lat > 30 && lng > 120)) continue;
  // 공연 시각 글 예: "금요일(20:00), 토요일 ~ 일요일(15:00,19:00)" · 공연 시간 글 예: "2시간 30분"
  const starts = [...String(d.dtguidance || '').matchAll(/(\d{1,2}):(\d{2})/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
  const rt = String(d.prfruntime || ''); const run = (Number((rt.match(/(\d+)\s*시간/) || [])[1]) || 0) * 60 + (Number((rt.match(/(\d+)\s*분/) || [])[1]) || 0);
  const last = starts.length ? Math.max(...starts) : null; const end = last != null && run ? last + run : null;
  const start = dash(d.prfpdfrom || r.prfpdfrom), endDay = dash(d.prfpdto || r.prfpdto);
  for (const g of targets) {
    const c = Array.isArray(g.center) ? { lat: g.center[0], lng: g.center[1] } : null; if (!c) continue; const m = dist(c, { lat, lng }); if (m > 2000) continue;
    rows.push({ id: `K${r.mt20id}`, title: d.prfnm || r.prfnm, place: d.fcltynm || r.fcltynm, kind: d.genrenm || r.genrenm || null, lng, lat, dist_m: m, start, end: endDay, days: Math.round((Date.parse(endDay) - Date.parse(start)) / 864e5) + 1, end_time: end == null ? null : hm(end), end_min: end, start_time: last == null ? null : hm(last), time_text: String(d.dtguidance || '').trim(), fee: d.pcseguidance ? '유료' : null, url: `https://www.kopis.or.kr/por/db/pblprfr/pblprfrView.do?menuId=MNU_00020&mt20Id=${r.mt20id}`, cd: String(g.trdar_cd), src: 'KOPIS', seats: Number(f.seatscale) || null });
  }
  if (++n % 40 === 0) console.log(`  상세 ${n}/${list.size}`);
}
rows.sort((a, b) => a.cd.localeCompare(b.cd) || a.dist_m - b.dist_m);
fs.writeFileSync('data/build/shows-kopis.json', JSON.stringify({ meta: { source: '공연예술통합전산망(KOPIS) OpenAPI · (재)예술경영지원센터', fetched: now.toISOString().slice(0, 10), period: `${FROM} ~ ${TO}`, near: '상권 중심에서 2km 안', gu: Object.keys(GU), list: list.size, rows: rows.length }, events: rows }, null, 1));
for (const g of targets) { const mine = rows.filter((e) => e.cd === String(g.trdar_cd)); console.log(`${g.label}: ${mine.length}건 ·`, mine.slice(0, 4).map((e) => `${e.kind} ${e.title.slice(0, 16)}(${e.place.slice(0, 10)} · ${e.dist_m}m${e.seats ? ' · ' + e.seats + '석' : ''})`).join(' | ')); }
console.log(`씀 data/build/shows-kopis.json · ${rows.length}줄`);
