// 골목 대표역의 밤 승하차 받기(12/18) — 서울 열린데이터광장 '서울시 지하철 호선별 역별 시간대별 승하차 인원'(OA-12252 · CardSubwayTime · 한 달 합계)
// 쓰는 법: node data/scripts/fetch_subway_night.mjs [YYYYMM] [--peek]   → app/public/stage-data/subway-8.json
//   값 = 그 달 21 · 22 · 23시대에 그 역(모든 호선 합)에서 탄 사람 · 내린 사람 ÷ 그 달 날 수 = 하루 평균 · 요일 구분 없음(월 합계 자료)
//   열쇠는 이 폴더 .env 의 SEOUL_API_KEY 를 읽어 쓰고 찍지 않는다 · 한 번에 1,000줄 · 다시 하지 않음
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const KEY = env.SEOUL_API_KEY; if (!KEY) { console.log('SEOUL_API_KEY 없음'); process.exit(1); }
const ym = /^\d{6}$/.test(process.argv[2] || '') ? process.argv[2] : '202611';
const get = async (from, to) => { const r = await fetch(`http://openapi.seoul.go.kr:8088/${encodeURIComponent(KEY)}/json/CardSubwayTime/${from}/${to}/${ym}/`, { signal: AbortSignal.timeout(20000) }); const j = await r.json(); if (!j.CardSubwayTime) throw new Error((j.RESULT && j.RESULT.MESSAGE) || '답 꼴이 다름'); return j.CardSubwayTime; };
const first = await get(1, 1000).catch((e) => { console.log('못 받음:', String(e.message).split(KEY).join('***')); process.exit(1); });
let rows = first.row; if (first.list_total_count > 1000) rows = rows.concat((await get(1001, 2000)).row);
if (process.argv.includes('--peek')) { console.log('줄 수', first.list_total_count, '칸', Object.keys(rows[0]).join(' ')); console.log(JSON.stringify(rows.find((r) => /건대입구/.test(JSON.stringify(r)))).slice(0, 900)); process.exit(0); }
// 골목 → 대표역(역 이름은 이 자료의 표기) · 사당 2곳 · 성수 2곳은 같은 역
const OF = { kondae: '건대입구', sangbong: '상봉', changdong: '창동', sadang1: '사당', sadang_ogak: '사당', sinsa: '신사', seongsu_cafe: '성수', seongsu_stn: '성수' };
const nameOf = (r) => String(r.STTN || r.SBWY_STNS_NM || r.SUB_STA_NM || '').replace(/\(.*?\)/g, '').replace(/역$/, '').trim();
const lineOf = (r) => String(r.SBWY_ROUT_LN_NM || r.LINE_NUM || '');
const num = (r, h, kind) => { const k = Object.keys(r).find((x) => new RegExp(`^HR_${h}_GET_${kind}_NOPE$|^HR_${h}_${kind === 'ON' ? 'RIDE' : 'ALIGHT'}`, 'i').test(x)); return k ? Number(r[k]) || 0 : null; };
const days = new Date(Number(ym.slice(0, 4)), Number(ym.slice(4)), 0).getDate();
const stations = {};
for (const st of new Set(Object.values(OF))) {
  const mine = rows.filter((r) => nameOf(r) === st); if (!mine.length) { console.log('역 못 찾음:', st); continue; }
  let on = 0, off = 0, on0 = 0, off0 = 0;
  for (const r of mine) for (const h of [21, 22, 23]) { const a = num(r, h, 'ON'), b = num(r, h, 'OFF'); if (a == null || b == null) { console.log('칸 이름이 다름 — --peek 로 확인'); process.exit(1); } on += a; off += b; }
  for (const r of mine) { on0 += num(r, 0, 'ON') || 0; off0 += num(r, 0, 'OFF') || 0; }
  stations[st] = { lines: mine.map(lineOf), night: { on: Math.round(on / days), off: Math.round(off / days) }, after0: { on: Math.round(on0 / days), off: Math.round(off0 / days) } };
}
fs.writeFileSync('app/public/stage-data/subway-8.json', JSON.stringify({ meta: { source: '서울 열린데이터광장 · 서울시 지하철 호선별 역별 시간대별 승하차 인원(OA-12252)', month: ym, days, what: '밤 9~12시(21 · 22 · 23시대)에 그 역에서 탄 사람 · 내린 사람 · 모든 호선 합 · 하루 평균', fetched: new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), note: '한 달 합계를 날 수로 나눈 값 · 요일 구분 없음 · 오늘 밤 신호 계산에는 쓰지 않음', of: OF }, stations }, null, 1));
for (const [k, v] of Object.entries(stations)) console.log(k, v.lines.join('+'), '· 밤 9~12시 하루 평균 탄 사람', v.night.on.toLocaleString(), '내린 사람', v.night.off.toLocaleString(), '합', (v.night.on + v.night.off).toLocaleString());
