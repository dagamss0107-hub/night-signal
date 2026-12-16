// 서울 실시간 도시데이터 모으기 — 121장소 인구 · 12시간 예측 · 상권 결제(30분마다) + 대상 상권 6곳 날씨 · 행사(2026-12-14)
// 왜: 본선 전 며칠의 '평소 같은 시간' 기준선과 '예측이 맞았나(신호 적중률)' 근거를 미리 쌓는다
// 쓰는 법: node tools\collect_citydata.mjs   (예약 작업이 30분마다 부름 · 결과 = data\live\citydata_YYYYMMDD.jsonl)
// 키는 프로젝트 .env 의 SEOUL_API_KEY — 출력 · 기록하지 않는다. 실패는 기록만 하고 다시 시도하지 않는다
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = path.join(ROOT, 'data', 'live');
fs.mkdirSync(LIVE, { recursive: true });

const env = Object.fromEntries(
  fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]),
);
const KEY = env.SEOUL_API_KEY;
const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'build', 'places-121.json'), 'utf8'));
// 날씨 · 행사까지 받는 곳(전체 citydata · 무거움) = 대상 상권이 드는 121장소
const FULL = new Set(['성수카페거리', '뚝섬역', '건대입구역', '사당역', '가로수길', '창동 신경제 중심지']);

// 한국 시각 문자열(YYYYMMDD · ISO 꼴)
const kst = (d = new Date()) => new Date(d.getTime() + 9 * 3600 * 1000).toISOString().replace('Z', '+09:00');
const now = new Date();
const stamp = kst(now);
const outFile = path.join(LIVE, `citydata_${stamp.slice(0, 10).replace(/-/g, '')}.jsonl`);
const logFile = path.join(LIVE, 'collect_log.txt');

const num = (v) => (v === undefined || v === null || v === '' ? null : Number(String(v).replace(/,/g, '')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(svc, name) {
  const url = `http://openapi.seoul.go.kr:8088/${KEY}/json/${svc}/1/5/${encodeURIComponent(name)}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    return await r.json();
  } finally { clearTimeout(t); }
}

function pickPpltn(j) {
  const v = (j?.['SeoulRtd.citydata_ppltn'] || [])[0];
  if (!v) return null;
  return {
    time: v.PPLTN_TIME, lvl: v.AREA_CONGEST_LVL, min: num(v.AREA_PPLTN_MIN), max: num(v.AREA_PPLTN_MAX),
    r20: num(v.PPLTN_RATE_20), r30: num(v.PPLTN_RATE_30), nonres: num(v.NON_RESNT_PPLTN_RATE),
    fcst: (v.FCST_PPLTN || []).map((f) => ({ t: f.FCST_TIME, lvl: f.FCST_CONGEST_LVL, min: num(f.FCST_PPLTN_MIN), max: num(f.FCST_PPLTN_MAX) })),
  };
}

function pickCmrcl(c) {
  if (!c || typeof c !== 'object') return null;
  return {
    time: c.CMRCL_TIME, lvl: c.AREA_CMRCL_LVL, cnt: num(c.AREA_SH_PAYMENT_CNT),
    amin: num(c.AREA_SH_PAYMENT_AMT_MIN), amax: num(c.AREA_SH_PAYMENT_AMT_MAX),
    rsb: (c.CMRCL_RSB || []).map((x) => ({
      l: x.RSB_LRG_CTGR, m: x.RSB_MID_CTGR, lvl: x.RSB_PAYMENT_LVL, cnt: num(x.RSB_SH_PAYMENT_CNT),
      amin: num(x.RSB_SH_PAYMENT_AMT_MIN), amax: num(x.RSB_SH_PAYMENT_AMT_MAX), mct: num(x.RSB_MCT_CNT),
    })),
  };
}

function pickWeather(w) {
  const v = (w || [])[0];
  if (!v) return null;
  return {
    time: v.WEATHER_TIME, temp: num(v.TEMP), rain: v.PRECIPITATION, ptype: v.PRECPT_TYPE, msg: v.PCP_MSG,
    f24: (v.FCST24HOURS || []).map((f) => ({ t: f.FCST_DT, temp: num(f.TEMP), rain: f.PRECIPITATION, ptype: f.PRECPT_TYPE, chance: num(f.RAIN_CHANCE), sky: f.SKY_STTS })),
  };
}

let ok = 0, bad = 0;
const errs = [];
const lines = [];
for (const p of places) {
  const row = { ts: stamp, cd: p.cd, nm: p.nm };
  try {
    if (FULL.has(p.nm)) {
      const j = await getJson('citydata', p.nm);
      const c = j?.CITYDATA;
      row.p = pickPpltn({ 'SeoulRtd.citydata_ppltn': c?.LIVE_PPLTN_STTS });
      row.c = pickCmrcl(c?.LIVE_CMRCL_STTS);
      row.w = pickWeather(c?.WEATHER_STTS);
      row.e = (c?.EVENT_STTS || []).map((e) => ({ nm: e.EVENT_NM, period: e.EVENT_PERIOD, place: e.EVENT_PLACE, x: e.EVENT_X, y: e.EVENT_Y }));
    } else {
      row.p = pickPpltn(await getJson('citydata_ppltn', p.nm));
      await sleep(120);
      const cj = await getJson('citydata_cmrcl', p.nm);
      row.c = pickCmrcl(cj?.LIVE_CMRCL_STTS);
    }
    if (row.p) ok++; else { bad++; errs.push(`${p.nm}: 인구 없음`); }
  } catch (e) {
    bad++; errs.push(`${p.nm}: ${String(e?.message || e).slice(0, 80)}`);
  }
  lines.push(JSON.stringify(row));
  await sleep(120);
}
fs.appendFileSync(outFile, lines.join('\n') + '\n');
const sec = Math.round((Date.now() - now.getTime()) / 1000);
fs.appendFileSync(logFile, `${stamp} 성공 ${ok} 실패 ${bad} ${sec}초${errs.length ? ' | ' + errs.slice(0, 5).join(' / ') : ''}\n`);
console.log(`성공 ${ok} 실패 ${bad} ${sec}초`);
