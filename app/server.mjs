// 밤장사 신호등 · 본선 MVP 서버 — Node 24 내장 모듈(http · fs · path · url)만 쓴다
// 실행: node app/server.mjs   (포트 = 환경변수 PORT 또는 8765 · 카카오 지도 키가 http://localhost:8765 만 허용)
// 키는 프로젝트 .env 에서 읽고, 브라우저로는 공개 값(PUBLIC_ENV · 카카오 JS 키 · VAPID 공개 키 · 주체)만 내보낸다
// 바깥 호출이 실패하면 다시 시도하지 않고 기록만 한 뒤 캐시(data/live) → 'offline' 순으로 버틴다
// 다른 일꾼이 만드는 data/build/*.json 이 없거나 쓰는 중이어도 죽지 않고 '데이터 준비 중'으로 답한다
// 12/15 A06: 예약기(ctx.scheduler · routes/ops.mjs 가 켬 · 8765 만) · /api/health scheduler 칸
// 12/15 A04: 시연 시계(ctx.clock · kv demo) · /api/config now · demo · service_day
// 12/15 A02: 앱 DB(data/app/nh.db · app/lib/db.mjs) · API 플러그인(app/routes/*.mjs) · 화면 경로 재작성 · ?area= 별칭
import http from 'node:http';
import { NOT_FOUND_HTML } from './lib/not-found.mjs';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClock, bizDate, serviceDay } from './lib/clock.mjs';
import { promiseView as promView, openPromises } from './lib/promises.mjs';
import { cacheControlFor } from './lib/cache-policy.mjs';
import { parseRange } from './lib/byte-range.mjs';
import { testPortSmsMode } from './lib/sms.mjs';
import { publicError, asObject, securityHeaders, isLoopback } from './lib/http-safe.mjs';
import { safeEvents } from './lib/text-guard.mjs';

// ─── 자리 ───────────────────────────────────────────────
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(APP_DIR, '..');
const PUBLIC_DIR = path.join(APP_DIR, 'public');
// 시험할 때만 바꾼다(NH_BUILD_DIR · NH_LIVE_DIR · NH_APP_DIR) — 평소엔 프로젝트 data 폴더
const pickDir = (name, def) => (process.env[name] ? path.resolve(process.env[name]) : def);
const BUILD_DIR = pickDir('NH_BUILD_DIR', path.join(ROOT, 'data', 'build'));
const LIVE_DIR = pickDir('NH_LIVE_DIR', path.join(ROOT, 'data', 'live'));
const APPDATA_DIR = pickDir('NH_APP_DIR', path.join(ROOT, 'data', 'app'));
const PORT = Number(process.env.PORT) || 8765;
const VERSION = '2026-12-19.a39';
fs.mkdirSync(APPDATA_DIR, { recursive: true });

// ─── 키(.env) · 비밀값 가리기 ────────────────────────────
function readEnv() {
  const out = {};
  try {
    for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  } catch { /* .env 가 없으면 바깥 호출은 건너뛰고 캐시만 쓴다 */ }
  return out;
}
const ENV = readEnv();
// 시험 서버(8765 가 아닌 포트)는 실제 문자 모드를 .env 에서 물려받지 않음(12/18 보안 · lib/sms.mjs testPortSmsMode) — 일부러 NH_SMS_MODE=main 을 붙여 띄운 때만 실제 발송
{
  const forced = testPortSmsMode(PORT, ENV.NH_SMS_MODE, process.env.NH_SMS_MODE);
  if (forced) { process.env.NH_SMS_MODE = forced; console.log(`[시험 포트 ${PORT}] 문자는 ${forced}(실제로 안 나감) — 실제 발송은 8765 또는 명령 앞에 NH_SMS_MODE=main`); }
}
const KEYS = {
  seoul: ENV.SEOUL_API_KEY || '',
  datago: ENV.DATA_GO_KR_KEY || '',
  kakaoJs: ENV.KAKAO_JS_KEY || '',
};
// 브라우저로 나가도 되는 값(가리기 예외 · 약속 12/15 A02) — 나머지 .env 값은 응답 · 로그에서 '***'
const PUBLIC_ENV = ['KAKAO_JS_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_SUBJECT'];
const SECRETS = Object.entries(ENV).filter(([k, v]) => !PUBLIC_ENV.includes(k) && v && v.length >= 6).map(([, v]) => v);
// 로그 · 오류 문구에 키가 섞여 나가지 않게 가린다
function scrub(s) {
  let t = String(s ?? '');
  for (const v of SECRETS) t = t.split(v).join('***').split(encodeURIComponent(v)).join('***');
  return t;
}

// ─── 한국 시각 ──────────────────────────────────────────
const KST_MS = 9 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const kstNow = () => new Date(Date.now() + KST_MS);
const kstIso = (d = new Date()) => new Date(d.getTime() + KST_MS).toISOString().replace('Z', '+09:00');
function kstDate(d = new Date()) {
  const k = new Date(d.getTime() + KST_MS);
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`;
}
// 밤 장사 날짜 — 새벽 6시 전은 전날 밤으로 친다(00:30 에 누른 '불 켰음'은 전날 밤 것)
const businessDate = () => kstDate(new Date(Date.now() - 6 * 3600 * 1000));
// 요일 번호 0=월 … 6=일 (baseline · livepop 과 같은 순서)
function dowOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
function daysBetween(a, b) {
  const p = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86400000);
}
const validDate = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

function log(...a) { console.log(scrub(`[${kstIso().slice(11, 19)}] ${a.join(' ')}`)); }

// ─── 정한 값(화면 · README 에 그대로 공개) ───────────────
const DOWS = ['월', '화', '수', '목', '금', '토', '일'];
const INDUSTRIES = ['한식음식점', '중식음식점', '일식음식점', '양식음식점', '제과점', '패스트푸드점', '치킨전문점', '분식전문점', '호프-간이주점', '커피-음료'];
const RULE = {
  green: 30000,          // 남는 돈 ≥ 3만 원 → 초록
  yellow: -10000,        // 남는 돈 ≥ −1만 원 → 노랑 · 그 밖 빨강
  clip: [0.6, 1.6],      // 오늘 밤 지수 자르는 범위
  rain: 0.9,             // 21~24시 비 · 눈 예보
  rainChance: 60,        // 강수확률 60% 이상이면 비 예보로 봄
  cold: 0.95,            // 21~24시 기온 −5℃ 이하
  coldTemp: -5,
  event: 1,              // 오늘 그 장소 행사 — 곱하지 않고 근거 줄로만(12/14 결정 4)
  defaultCost: 60000,    // 연장 비용을 안 넣었을 때(기획안 설명용 가정)
  defaultIngredient: 0.35,
};
const CONGEST_RANK = { '여유': 1, '보통': 2, '약간 붐빔': 3, '붐빔': 4 };
const SRC = {
  citydata: '서울 열린데이터광장 · 서울시 실시간 도시데이터(OA-21285)',
  selng: '서울 열린데이터광장 · 서울시 상권분석서비스 추정매출-상권(OA-15572) · 점포-상권(OA-15577)',
  livepop: '서울 열린데이터광장 · 행정동별 서울 생활인구(OA-23016)',
  event: '서울 열린데이터광장 · 서울시 문화행사 정보(OA-15486)',
  kopis: '(재)예술경영지원센터 공연예술통합전산망(KOPIS · www.kopis.or.kr)',
  stores: '공공데이터포털 · 소상공인시장진흥공단 상가(상권)정보(15012005)',
};
const LIVE_TTL = 5 * 60 * 1000;   // 실시간 5분 캐시
const FAIL_TTL = 60 * 1000;       // 실패한 호출은 1분 동안 다시 부르지 않는다(자동 재시도 아님)

const num = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/[,\s원]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const r1000 = (n) => Math.round(n / 1000) * 1000;
const won = (n) => `${n < 0 ? '−' : ''}${Math.abs(r1000(n)).toLocaleString('ko-KR')}원`;
const ppl = (n) => `${Math.round(n).toLocaleString('ko-KR')}명`;
const round = (n, d = 3) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ─── data/build 파일 읽기(바뀌면 다시 읽음 · 쓰는 중이라 깨졌으면 이전 것) ──
const fileCache = new Map();
function loadJsonFile(p) {
  let st;
  try { st = fs.statSync(p); } catch { return null; }
  const c = fileCache.get(p);
  if (c && c.mtimeMs === st.mtimeMs && c.size === st.size) return c.data;
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
    fileCache.set(p, { mtimeMs: st.mtimeMs, size: st.size, data });
    return data;
  } catch (e) {
    log(`읽기 실패 ${path.basename(p)} — ${e.message} (이전 것을 씀)`);
    return c?.data ?? null;
  }
}
const buildFile = (name) => loadJsonFile(path.join(BUILD_DIR, name));
function getTargets() {
  const t = buildFile('targets.json');
  const list = Array.isArray(t) ? t : Array.isArray(t?.targets) ? t.targets : [];
  return list.filter((x) => x && x.key);
}
const findTarget = (key) => getTargets().find((t) => t.key === key) || null;
const trdarOf = (t) => (Array.isArray(t?.trdar_cd) ? t.trdar_cd[0] : t?.trdar_cd) || null;
function readyFlags() {
  return {
    targets: getTargets().length > 0,
    baseline: !!buildFile('baseline.json')?.areas,
    livepop: !!buildFile('livepop.json')?.dongs,
    areas: !!buildFile('areas.geojson')?.features,
    live: liveIdx.latest.size > 0,
  };
}

// ─── data/live 누적 줄 색인(새로 붙은 바이트만 읽음) ─────────
// latest: 장소 이름 → 가장 최근 줄 / night: 장소 이름 → (관측 시각 → 21~23시 실측 인구)
const liveIdx = { files: new Map(), latest: new Map(), night: new Map(), latestWeather: null, checkedAt: 0 };
function ingestRow(r) {
  if (!r?.nm || !r.ts) return;
  const prev = liveIdx.latest.get(r.nm);
  if (r.p && (!prev || r.ts >= prev.ts)) liveIdx.latest.set(r.nm, r);
  if (r.w && (!liveIdx.latestWeather || r.ts >= liveIdx.latestWeather.ts)) liveIdx.latestWeather = { ts: r.ts, nm: r.nm, w: r.w };
  const t = r.p?.time;
  if (typeof t === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}/.test(t) && r.p.min != null && r.p.max != null) {
    const h = Number(t.slice(11, 13));
    if (h >= 21 && h <= 23) {
      if (!liveIdx.night.has(r.nm)) liveIdx.night.set(r.nm, new Map());
      const date = t.slice(0, 10);
      liveIdx.night.get(r.nm).set(t, { pop: (r.p.min + r.p.max) / 2, date, dow: dowOf(date), h });
    }
  }
}
function refreshLiveIndex() {
  if (Date.now() - liveIdx.checkedAt < 20000) return;
  liveIdx.checkedAt = Date.now();
  let names = [];
  try { names = fs.readdirSync(LIVE_DIR).filter((f) => /^citydata_\d{8}\.jsonl$/.test(f)).sort(); } catch { return; }
  for (const f of names) {
    const p = path.join(LIVE_DIR, f);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    const rec = liveIdx.files.get(f) || { offset: 0 };
    if (st.size < rec.offset) rec.offset = 0; // 파일이 새로 쓰였으면 처음부터(시각 키라 겹쳐도 같음)
    if (st.size === rec.offset) continue;
    let buf;
    try {
      const fd = fs.openSync(p, 'r');
      buf = Buffer.alloc(st.size - rec.offset);
      fs.readSync(fd, buf, 0, buf.length, rec.offset);
      fs.closeSync(fd);
    } catch (e) { log(`live 읽기 실패 ${f}: ${e.message}`); continue; }
    const lastNl = buf.lastIndexOf(0x0a);
    if (lastNl < 0) continue; // 아직 한 줄도 다 안 써짐
    rec.offset += lastNl + 1;
    liveIdx.files.set(f, rec);
    for (const line of buf.subarray(0, lastNl).toString('utf8').split('\n')) {
      if (!line.trim()) continue;
      try { ingestRow(JSON.parse(line)); } catch { /* 깨진 줄은 건너뜀 */ }
    }
  }
}

// ─── 바깥 호출 ──────────────────────────────────────────
async function fetchJson(url, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } catch (e) {
    throw new Error(scrub(e?.name === 'AbortError' ? `시간 초과(${ms / 1000}초)` : (e?.cause?.code || e?.message || e)));
  } finally { clearTimeout(timer); }
}
const seoulUrl = (svc, a, b, ...rest) =>
  `http://openapi.seoul.go.kr:8088/${encodeURIComponent(KEYS.seoul)}/json/${svc}/${a}/${b}/${rest.map((x) => encodeURIComponent(x)).join('/')}`;
const apiMsg = (j) => j?.RESULT?.MESSAGE || j?.RESULT?.['RESULT.MESSAGE'] || j?.RESULT?.CODE || j?.RESULT?.['RESULT.CODE'] || '자료 없음';

// 같은 키는 ttl 동안 같은 결과(진행 중인 호출도 나눠 씀) · 실패는 FAIL_TTL 동안 그대로 실패
const memo = new Map();
function cached(key, ttlOk, ttlFail, fn) {
  const c = memo.get(key);
  if (c && Date.now() - c.at < (c.failed ? ttlFail : ttlOk)) return c.promise;
  const entry = { at: Date.now(), failed: false, promise: null };
  entry.promise = Promise.resolve().then(fn).catch((e) => { entry.failed = true; throw e; });
  entry.promise.catch(() => {}); // 기다리는 사람이 없을 때의 경고 막기
  memo.set(key, entry);
  return entry.promise;
}

// 실시간 도시데이터 꼴 줄이기(tools/collect_citydata.mjs 와 같은 꼴)
function pickPpltn(v) {
  if (!v) return null;
  return {
    time: v.PPLTN_TIME, lvl: v.AREA_CONGEST_LVL, min: num(v.AREA_PPLTN_MIN), max: num(v.AREA_PPLTN_MAX),
    fcst: (v.FCST_PPLTN || []).map((f) => ({ t: f.FCST_TIME, lvl: f.FCST_CONGEST_LVL, min: num(f.FCST_PPLTN_MIN), max: num(f.FCST_PPLTN_MAX) })),
  };
}
function pickCmrcl(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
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
const pickEvents = (e) => (Array.isArray(e) ? e : []).map((x) => ({ nm: x.EVENT_NM, period: x.EVENT_PERIOD, place: x.EVENT_PLACE, x: x.EVENT_X, y: x.EVENT_Y }));

async function fetchLivePlace(place) {
  if (process.env.NH_LIVE_OFFLINE === '1') throw new Error('실시간 끔(촬영용 NH_LIVE_OFFLINE=1 · 기록 폴더의 마지막 줄을 씀)');   // J36: 밤늦게 찍어도 얼려 둔 21시대 기록으로
  if (!KEYS.seoul) throw new Error('SEOUL_API_KEY 없음');
  const [pr, cr] = await Promise.allSettled([
    fetchJson(seoulUrl('citydata_ppltn', 1, 5, place)),
    fetchJson(seoulUrl('citydata_cmrcl', 1, 5, place)),
  ]);
  const out = { at: kstIso(), p: null, c: null, errs: [] };
  if (pr.status === 'fulfilled') {
    out.p = pickPpltn((pr.value?.['SeoulRtd.citydata_ppltn'] || [])[0]);
    if (!out.p) out.errs.push(`인구: ${apiMsg(pr.value)}`);
  } else out.errs.push(`인구: ${pr.reason.message}`);
  if (cr.status === 'fulfilled') {
    out.c = pickCmrcl(cr.value?.LIVE_CMRCL_STTS);
    if (!out.c) out.errs.push(`결제: ${apiMsg(cr.value)}`);
  } else out.errs.push(`결제: ${cr.reason.message}`);
  if (!out.p && !out.c) throw new Error(out.errs.join(' / '));
  if (out.errs.length) log(`실시간 일부 실패 ${place}: ${out.errs.join(' / ')}`);
  return out;
}
async function fetchFullPlace(place) {
  if (process.env.NH_LIVE_OFFLINE === '1') throw new Error('실시간 끔(촬영용 NH_LIVE_OFFLINE=1 · 기록 폴더의 마지막 줄을 씀)');   // J36: 밤늦게 찍어도 얼려 둔 21시대 기록으로
  if (!KEYS.seoul) throw new Error('SEOUL_API_KEY 없음');
  const j = await fetchJson(seoulUrl('citydata', 1, 5, place), 12000);
  const c = j?.CITYDATA;
  if (!c) throw new Error(apiMsg(j));
  return { at: kstIso(), w: pickWeather(c.WEATHER_STTS), e: pickEvents(c.EVENT_STTS), p: pickPpltn((c.LIVE_PPLTN_STTS || [])[0]), c: pickCmrcl(c.LIVE_CMRCL_STTS) };
}

// 그 곳의 실시간: 바깥 API(5분 캐시) → data/live 최신 줄 → offline
async function getLive(target, { weather = false } = {}) {
  refreshLiveIndex();
  const place = target.place || null;
  const out = {
    target: target.key, area: target.key, label: target.label, place, mode: 'offline', asked_at: kstIso(),
    ppltn: null, cmrcl: null, weather: null, events: [],
    src: { ppltn: null, cmrcl: null, weather: null, events: null },
    errors: [], source: SRC.citydata, cache_rule: '바깥 API 는 5분 캐시 · 실패하면 data/live 에 30분마다 모은 최신 줄',
  };
  if (place) {
    const cacheRow = liveIdx.latest.get(place) || null;
    const jobs = [cached(`live:${place}`, LIVE_TTL, FAIL_TTL, () => fetchLivePlace(place))];
    if (weather) jobs.push(cached(`full:${place}`, LIVE_TTL, FAIL_TTL, () => fetchFullPlace(place)));
    const [lr, fr] = await Promise.allSettled(jobs);
    if (lr.status === 'fulfilled') {
      const v = lr.value;
      if (v.p) { out.ppltn = v.p; out.src.ppltn = { from: 'live', at: v.at }; }
      if (v.c) { out.cmrcl = v.c; out.src.cmrcl = { from: 'live', at: v.at }; }
      out.errors.push(...v.errs);
    } else out.errors.push(`실시간 인구 · 결제: ${lr.reason.message}`);
    if (fr) {
      if (fr.status === 'fulfilled') {
        const v = fr.value;
        if (v.w) { out.weather = v.w; out.src.weather = { from: 'live', at: v.at, place }; }
        out.events = v.e; out.src.events = { from: 'live', at: v.at, place };
        if (!out.ppltn && v.p) { out.ppltn = v.p; out.src.ppltn = { from: 'live', at: v.at }; }
        if (!out.cmrcl && v.c) { out.cmrcl = v.c; out.src.cmrcl = { from: 'live', at: v.at }; }
      } else out.errors.push(`날씨 · 행사: ${fr.reason.message}`);
    }
    if (!out.ppltn && cacheRow?.p) { out.ppltn = cacheRow.p; out.src.ppltn = { from: 'cache', at: cacheRow.ts }; }
    if (!out.cmrcl && cacheRow?.c) { out.cmrcl = cacheRow.c; out.src.cmrcl = { from: 'cache', at: cacheRow.ts }; }
    if (weather && !out.weather && cacheRow?.w) { out.weather = cacheRow.w; out.src.weather = { from: 'cache', at: cacheRow.ts, place }; }
    if (weather && !out.src.events && cacheRow?.e) { out.events = cacheRow.e; out.src.events = { from: 'cache', at: cacheRow.ts, place }; }
  } else {
    out.errors.push('121장소 밖 골목 — 실시간 인구 없음(생활인구 요일 효과로 대신)');
  }
  // 날씨는 서울 전체가 거의 같다 — 그 곳 날씨가 없으면 가장 최근에 모은 다른 장소 날씨를 쓰고 표시한다
  if (weather && !out.weather && liveIdx.latestWeather) {
    out.weather = liveIdx.latestWeather.w;
    out.src.weather = { from: 'cache', at: liveIdx.latestWeather.ts, place: liveIdx.latestWeather.nm, note: '그 곳 날씨가 없어 다른 장소 날씨로 대신' };
  }
  out.mode = out.src.ppltn?.from || 'offline';
  return out;
}

// ─── 신호 계산 ──────────────────────────────────────────
function getBase(target, industry, dow) {
  const bl = buildFile('baseline.json');
  const cd = trdarOf(target);
  if (!bl?.areas) return { ok: false, why: '기준선(baseline.json) 데이터 준비 중' };
  const area = bl.areas[cd];
  if (!area) return { ok: false, why: `기준선에 상권 ${cd} 가 없음` };
  const has = industry && area.ind?.[industry];
  const rec = has ? area.ind[industry] : area.food;
  const v = num(rec?.night_hour?.[dow]);
  const out = {
    ok: v != null, value: v, trdar_cd: cd, trdar_nm: area.nm, se: area.se,
    industry_asked: industry || '외식 전체', industry_used: has ? industry : '외식 전체', fallback_food: !!industry && !has,
    stores: rec?.stores ?? null, day_sales: rec?.day?.[dow] ?? null, share_21_24: rec?.share?.['21_24'] ?? null,
    night_hour_week: rec?.night_hour || null,
    how: bl.meta?.formula || 'night_hour = 요일 하루 매출(점포당) × 21~24시 비중 ÷ 3',
    period: bl.meta?.period || null, source: bl.meta?.source || SRC.selng,
  };
  if (!out.ok) out.why = '이 상권 · 업종 · 요일의 밤 매출 값이 없음';
  return out;
}

function livepopEffect(target, dow) {
  const lp = buildFile('livepop.json');
  const dongs = lp?.dongs;
  if (!dongs) return { ok: false, why: '생활인구(livepop.json) 데이터 준비 중' };
  const norm = (s) => String(s || '').replace(/\s/g, '');
  let code = [target.adm_cd, target.dong_cd, target.dong].find((k) => k && dongs[k]) || null;
  if (!code && target.dong) {
    const cands = Object.keys(dongs).filter((k) => norm(dongs[k].nm) === norm(target.dong));
    code = cands.find((k) => norm(dongs[k].gu) === norm(target.gu)) || cands[0] || null;
  }
  if (!code) return { ok: false, why: `생활인구에 ${target.gu || ''} ${target.dong || ''} 이 없음` };
  const wh = dongs[code].wd_hour;
  const night = (d) => avg([21, 22, 23].map((h) => num(wh?.[d]?.[h])).filter((x) => x != null));
  const week = [0, 1, 2, 3, 4, 5, 6].map(night);
  const valid = week.filter((x) => x != null && x > 0);
  if (week[dow] == null || !valid.length) return { ok: false, why: '생활인구 21~23시 값이 비어 있음' };
  const mean7 = avg(valid);
  return {
    ok: true, code, nm: dongs[code].nm, gu: dongs[code].gu, effect: week[dow] / mean7,
    night_dow: Math.round(week[dow]), night_avg7: Math.round(mean7), week: week.map((x) => (x == null ? null : Math.round(x))),
    months: lp.meta?.months || null, source: lp.meta?.source || SRC.livepop,
  };
}

function computeIndex(target, date, dow, live) {
  const today = kstDate();
  const out = { value: 1, raw: null, clipped: false, method: 'none', forecast: null, usual: null, livepop: null, notes: [] };
  // ① 오늘 21~23시 예측(실시간 도시데이터 FCST_PPLTN 12시간) — 달력상 오늘일 때만
  if (live?.ppltn && date === today) {
    const hours = [];
    for (const h of [21, 22, 23]) {
      const t = `${date} ${pad(h)}:00`;
      const f = (live.ppltn.fcst || []).find((x) => x.t === t);
      if (f && f.min != null && f.max != null) hours.push({ h, t, kind: '예측', min: f.min, max: f.max, mid: (f.min + f.max) / 2 });
      else {
        // 이미 그 시간이 됐으면 예측 대신 지금 실측
        const pt = live.ppltn.time || '';
        if (pt.startsWith(date) && Number(pt.slice(11, 13)) === h && live.ppltn.min != null) {
          hours.push({ h, t: pt, kind: '실측', min: live.ppltn.min, max: live.ppltn.max, mid: (live.ppltn.min + live.ppltn.max) / 2 });
        }
      }
    }
    if (hours.length) out.forecast = { hours, mean: avg(hours.map((x) => x.mid)), from: live.src.ppltn?.from, at: live.src.ppltn?.at, base_time: live.ppltn.time };
    else out.notes.push('지금 받은 12시간 예측에 오늘 21~23시가 없음(아침이거나 자정 넘음)');
  } else if (date !== today) {
    out.notes.push('오늘이 아닌 날은 실시간 예측이 없어 생활인구 요일 효과만 씀');
  }
  // ② 평소 = data/live 에 쌓인 같은 장소 21~23시 실측(같은 요일이 있으면 같은 요일, 없으면 모든 날) · 그 날 자신은 뺌
  if (target.place) {
    const m = liveIdx.night.get(target.place);
    const all = m ? [...m.values()].filter((s) => s.date !== date) : [];
    const same = all.filter((s) => s.dow === dow);
    const use = same.length ? same : all;
    if (use.length) {
      out.usual = {
        mean: avg(use.map((s) => s.pop)), samples: use.length, days: new Set(use.map((s) => s.date)).size,
        same_dow: same.length > 0, from: 'data/live 누적 실측(30분마다 모음)',
      };
    } else out.notes.push('data/live 에 이 장소 21~23시 실측이 아직 없음');
  }
  // ③ 생활인구 요일 효과(실측 평소가 없거나 121장소 밖일 때)
  out.livepop = livepopEffect(target, dow);
  if (out.forecast && out.usual) {
    out.raw = out.forecast.mean / out.usual.mean; out.method = 'forecast_vs_usual';
  } else if (out.livepop?.ok) {
    out.raw = out.livepop.effect; out.method = 'livepop_weekday';
  } else {
    out.raw = 1; out.method = 'none';
    out.notes.push('인구 지수를 낼 자료가 없어 1.0(평소와 같음)으로 둠');
  }
  const [lo, hi] = RULE.clip;
  out.value = Math.min(hi, Math.max(lo, out.raw));
  out.clipped = out.value !== out.raw;
  return out;
}

function eventOn(e, date) {
  const m = String(e?.period || '').match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1] <= date && date <= m[2];
  const one = String(e?.period || '').match(/(\d{4}-\d{2}-\d{2})/);
  return one ? one[1] === date : false;
}
function computeAdjust(date, live) {
  const ymd = date.replace(/-/g, '');
  const hrs = (live?.weather?.f24 || []).filter((f) => String(f.t || '').slice(0, 8) === ymd && ['21', '22', '23'].includes(String(f.t).slice(8, 10)));
  const items = [];
  if (!hrs.length) {
    items.push({ key: 'rain', name: '비 · 눈 예보', factor: 1, applied: false, why: '그 날 21~24시 예보가 아직 없음(보정 안 함)' });
    items.push({ key: 'cold', name: '한파', factor: 1, applied: false, why: '그 날 21~24시 예보가 아직 없음(보정 안 함)' });
  } else {
    const wet = hrs.filter((f) => (f.chance ?? 0) >= RULE.rainChance || (f.ptype && f.ptype !== '없음'));
    items.push({
      key: 'rain', name: '비 · 눈 예보', factor: wet.length ? RULE.rain : 1, applied: wet.length > 0,
      why: wet.length
        ? `${wet.map((f) => `${f.t.slice(8, 10)}시 ${f.ptype && f.ptype !== '없음' ? f.ptype : '강수'} ${f.chance ?? '?'}%`).join(' · ')}`
        : `21~23시 강수확률 ${hrs.map((f) => `${f.chance ?? '?'}%`).join(' · ')} · 강수 없음`,
    });
    const minT = Math.min(...hrs.map((f) => f.temp).filter((x) => x != null));
    const cold = Number.isFinite(minT) && minT <= RULE.coldTemp;
    items.push({ key: 'cold', name: '한파', factor: cold ? RULE.cold : 1, applied: cold, why: Number.isFinite(minT) ? `21~23시 가장 낮은 기온 ${minT}℃` : '기온 예보 없음' });
  }
  const evs = (live?.events || []).filter((e) => eventOn(e, date));
  items.push({
    key: 'event', name: '그 장소 행사', factor: evs.length ? RULE.event : 1, applied: evs.length > 0,
    why: evs.length ? evs.slice(0, 3).map((e) => e.nm).join(' · ') : (live?.place ? '오늘 행사 없음' : '121장소 밖이라 행사 정보 없음'),
    events: evs.slice(0, 5),
  });
  const factor = items.reduce((p, x) => p * x.factor, 1);
  return { factor, items, weather_from: live?.src?.weather || null, hours: hrs };
}

const HEAD = {
  green: '오늘은 한 시간 더 여세요',
  yellow: '평소대로 — 더 열어도 크게 남지 않아요',
  red: '오늘은 일찍 닫아도 괜찮아요',
};

async function computeSignal(target, q) {
  const date = validDate(q.date) || kstDate();
  const dow = dowOf(date);
  const industry = INDUSTRIES.includes(q.industry) ? q.industry : null;
  const assumptions = [];
  let cost = num(q.cost);
  if (cost == null) { cost = RULE.defaultCost; assumptions.push(`연장 비용을 안 넣어 ${won(cost)}(기획안 설명용 가정)으로 계산`); }
  let ing = num(q.ingredient);
  if (ing == null) { ing = RULE.defaultIngredient; assumptions.push('재료비율을 안 넣어 35%(기획안 설명용 가정)로 계산'); }
  if (ing > 1) ing /= 100; // 35 처럼 넣어도 35%로
  ing = Math.min(0.95, Math.max(0, ing));

  const live = await getLive(target, { weather: true });
  const base = getBase(target, industry, dow);
  const mysales = num(q.mysales);
  if (mysales != null && mysales > 0 && mysales < 1e8) {
    base.area_value = base.value; base.value = mysales; base.ok = true; base.personal = true;
  }
  const index = computeIndex(target, date, dow, live);
  const adjust = computeAdjust(date, live);

  const res = {
    ok: false, target: { key: target.key, label: target.label, gu: target.gu, dong: target.dong, place: target.place },
    date, dow: DOWS[dow], industry: industry || '외식 전체', signal: null, headline: null, lines: [],
    calc: { base, index, adjust, ingredient: ing, cost, expected: null, after_ingredient: null, profit: null, thresholds: { green: RULE.green, yellow: RULE.yellow } },
    formula: [
      '기대 매출 = 기준(점포당 평소 밤 시간당 매출) × 오늘 밤 지수 × 보정',
      '남는 돈 = 기대 매출 × (1 − 재료비율) − 연장 비용',
      `신호 = 남는 돈 ${RULE.green.toLocaleString()}원 이상 초록 · ${RULE.yellow.toLocaleString()}원 이상 노랑 · 그 밖 빨강`,
      '기준 = 추정매출-상권 2025 그 요일 하루 매출 × 21~24시 비중 ÷ 3시간 ÷ 점포 수',
      `오늘 밤 지수 = 오늘 21~23시 예측 인구 평균 ÷ 평소 같은 시간 실측 평균 (${RULE.clip[0]}~${RULE.clip[1]}로 자름) · 평소 실측이 없으면 생활인구 요일 효과`,
      `보정(가정) = 21~24시 비 · 눈 예보(강수확률 ${RULE.rainChance}% 이상 또는 강수형태 있음) × ${RULE.rain} · 기온 ${RULE.coldTemp}℃ 이하 × ${RULE.cold} · 오늘 그 장소 행사 × ${RULE.event}`,
    ],
    assumptions,
    live: { mode: live.mode, src: live.src, errors: live.errors, ppltn_now: live.ppltn ? { time: live.ppltn.time, lvl: live.ppltn.lvl, min: live.ppltn.min, max: live.ppltn.max } : null },
    sources: [SRC.selng, SRC.citydata, SRC.livepop],
    computed_at: kstIso(),
  };

  // 근거 ② 문장(인구) — 신호를 못 내도 보여 준다
  let line2;
  const idxTxt = index.value.toFixed(2);
  const clipTxt = index.clipped ? `(계산값 ${index.raw.toFixed(2)} → ${RULE.clip[0]}~${RULE.clip[1]}로 자름)` : '';
  if (index.method === 'forecast_vs_usual') {
    line2 = `오늘 21~23시 예상 인구는 평소의 ${idxTxt}배(${ppl(index.forecast.mean)} / ${ppl(index.usual.mean)})${clipTxt}`;
  } else if (index.method === 'livepop_weekday') {
    line2 = `이 동네(${index.livepop.nm}) ${DOWS[dow]}요일 밤 21~23시 생활인구는 7요일 평균의 ${idxTxt}배(${ppl(index.livepop.night_dow)} / ${ppl(index.livepop.night_avg7)} · 요일 효과만)${clipTxt}`;
  } else {
    line2 = '오늘 밤 인구 자료가 아직 없어 평소와 같다고(1.00배) 봄';
  }
  const adjTxt = adjust.items.filter((x) => x.applied && x.factor !== 1).map((x) => (
    x.key === 'rain' ? '비 · 눈 예보로 10% 낮춤' : x.key === 'cold' ? '한파로 5% 낮춤' : '근처 행사로 5% 높임'
  ));
  if (adjTxt.length) line2 += ` · ${adjTxt.join(' · ')}`;

  if (!base.ok) {
    res.why = base.why;
    res.lines = [`기준선 없음 — ${base.why}`, line2, '기준선이 준비되면 남는 돈과 신호를 계산합니다'];
    return res;
  }
  const expected = base.value * index.value * adjust.factor;
  const after = expected * (1 - ing);
  const profit = after - cost;
  const signal = profit >= RULE.green ? 'green' : profit >= RULE.yellow ? 'yellow' : 'red';
  Object.assign(res.calc, { expected: Math.round(expected), after_ingredient: Math.round(after), profit: Math.round(profit) });
  res.ok = true;
  res.signal = signal;
  res.headline = HEAD[signal];
  const fb = base.fallback_food ? `(이 골목에 ${base.industry_asked} 자료가 없어 외식 전체)` : '';
  res.lines = [
    `평소 ${DOWS[dow]}요일 밤 이 골목 ${base.industry_used} 한 곳당 시간당 약 ${won(base.value)}${fb}`,
    line2,
    `한 시간 더 열면 재료비 ${Math.round(ing * 100)}% · 비용 ${won(cost)}을 빼고 약 ${won(Math.abs(profit))} ${profit >= 0 ? '남음' : '모자람'}`,
  ];
  return res;
}

// ─── 문화행사(하루 1번 캐시) · 같이 열기 좋은 날 ─────────────
const EVENTS_FILE = path.join(APPDATA_DIR, 'events_cache.json');
function toEvent(r) {
  let lat = num(r.LAT), lng = num(r.LOT);
  if (lat != null && lng != null && lat > 100 && lng < 100) [lat, lng] = [lng, lat]; // 위도 · 경도가 뒤바뀐 줄
  if (!(lat > 33 && lat < 39 && lng > 124 && lng < 132)) { lat = null; lng = null; }
  return {
    title: r.TITLE, cat: r.CODENAME, gu: r.GUNAME, place: r.PLACE,
    start: String(r.STRTDATE || '').slice(0, 10), end: String(r.END_DATE || '').slice(0, 10),
    lat, lng, free: r.IS_FREE, time: r.PRO_TIME || '', link: r.HMPG_ADDR || r.ORG_LINK || '',
  };
}
function getEvents() {
  const day = kstDate();
  return cached(`events:${day}`, 24 * 3600 * 1000, 10 * 60 * 1000, async () => {
    try {
      const j = JSON.parse(fs.readFileSync(EVENTS_FILE, 'utf8'));
      if (j?.date === day && Array.isArray(j.rows)) return { ...j, from: 'cache' };
    } catch { /* 캐시 없음 */ }
    if (!KEYS.seoul) throw new Error('SEOUL_API_KEY 없음');
    // 목록은 시작일 늦은 순 — 앞으로 3주에 걸친 행사만 남기고, 시작일이 120일 전보다 앞서면 멈춘다(최대 8쪽)
    const until = addDays(day, 20), stopBefore = addDays(day, -120);
    const rows = [];
    let total = null, pages = 0;
    for (let i = 0; i < 8; i++) {
      const a = i * 1000 + 1;
      const j = await fetchJson(seoulUrl('culturalEventInfo', a, a + 999), 20000);
      const c = j?.culturalEventInfo;
      if (!c?.row?.length) { if (i === 0) throw new Error(apiMsg(j)); break; }
      total = c.list_total_count; pages++;
      for (const r of c.row) {
        const e = toEvent(r);
        if (!e.start || !e.end || e.end < day || e.start > until) continue;
        rows.push(e);
      }
      const last = String(c.row.at(-1)?.STRTDATE || '').slice(0, 10);
      if (c.row.length < 1000 || (last && last < stopBefore)) break;
    }
    const out = { date: day, fetched_at: kstIso(), total, pages, rows, source: SRC.event };
    try { fs.writeFileSync(EVENTS_FILE, JSON.stringify(out)); } catch (e) { log(`행사 캐시 쓰기 실패: ${e.message}`); }
    log(`문화행사 받음 ${pages}쪽 · 앞으로 3주 ${rows.length}건`);
    return { ...out, from: 'live' };
  });
}
function distKm(a, b) {
  const R = 6371, toR = (x) => (x * Math.PI) / 180;
  const dLat = toR(b[0] - a[0]), dLng = toR(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function goodDays(target) {
  // 오늘 = 다른 API(/api/alley · /api/lights)와 같은 '지금' — 시연 시계가 켜져 있으면 시연 시계의 운행일(A12)
  const today = bizDate(clock.now());
  const bl = buildFile('baseline.json');
  const area = bl?.areas?.[trdarOf(target)];
  const nh = (area?.food?.night_hour || []).map(num);
  const nhValid = nh.filter((x) => x != null && x > 0);
  const strength = nh.length === 7 && nhValid.length === 7 ? nh.map((x) => x / avg(nhValid)) : null;

  let ev;
  try { ev = { ok: true, ...(await getEvents()) }; } catch (e) { ev = { ok: false, error: e.message, rows: [] }; }
  const center = Array.isArray(target.center) && target.center.length === 2 ? target.center : null;
  // 제목 지킴(12/18 밤 · lib/text-guard.mjs): 자살을 떠올리게 하거나 성인 · 비속한 제목의 행사는 목록 · 근거 줄에서 뺌
  const near = safeEvents(ev.rows).map((e) => ({ ...e, dist: center && e.lat != null ? distKm(center, [e.lat, e.lng]) : null }))
    .filter((e) => (e.dist != null ? e.dist <= 1.5 : !!e.gu && e.gu === target.gu));
  // 공연(KOPIS · 12/18) — 콘서트 · 뮤지컬 · 연극 등 예매처 공연 · 같은 상권 줄만 · 1.5km 안 · 문화행사와 제목이 같으면 뺌
  const seen = new Set(near.map((e) => String(e.title || '').replace(/\s+/g, '')));
  const kop = safeEvents(buildFile('shows-kopis.json')?.events)
    .filter((e) => String(e.cd) === String(trdarOf(target)) && e.dist_m != null && e.dist_m <= 1500 && !seen.has(String(e.title || '').replace(/\s+/g, '')))
    .map((e) => ({ title: e.title, cat: e.kind, gu: target.gu, place: e.place, start: e.start, end: e.end, lat: e.lat, lng: e.lng, free: null, time: e.time_text, link: e.url, dist: e.dist_m / 1000, src: 'KOPIS', seats: e.seats ?? null }));
  near.push(...kop);
  const span = (e) => daysBetween(e.start, e.end) + 1;
  const promised = new Set(openPromises(state, clock.on).filter((p) => p.target === target.key).map((p) => p.date));

  const days = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    const dow = dowOf(d);
    const evs = near.filter((e) => e.start <= d && e.end >= d);
    const short = evs.filter((e) => span(e) <= 3);
    const long = evs.length - short.length;
    const evScore = Math.min(short.length * 5 + long * 1, 20);
    const wdPct = strength ? Math.round((strength[dow] - 1) * 100) : null;
    const score = (wdPct ?? 0) + evScore;
    const parts = [];
    if (wdPct != null) parts.push(`${DOWS[dow]}요일 밤(21~24시) 외식 매출이 이 골목 평소보다 ${Math.abs(wdPct)}% ${wdPct >= 0 ? '높음' : '낮음'}`);
    else parts.push('요일 매출 기준선 준비 중');
    if (evs.length) {
      const pick = [...short, ...evs.filter((e) => span(e) > 3)].sort((a, b) => (a.dist ?? 9) - (b.dist ?? 9))[0];
      parts.push(`${center ? '1.5km 안' : `${target.gu} 안`} 행사 ${evs.length}건${short.length ? `(1~3일짜리 ${short.length}건)` : ''} · ${pick.title}`);
    } else parts.push(ev.ok ? '가까운 행사 없음' : '행사 정보 못 받음');
    days.push({
      date: d, dow: DOWS[dow], score, wd_pct: wdPct, ev_score: evScore, events_n: evs.length, short_n: short.length,
      has_promise: promised.has(d), reason: parts.join(' · '),
      events: [...short, ...evs.filter((e) => span(e) > 3)].slice(0, 3).map((e) => ({
        title: e.title, place: e.place, cat: e.cat, start: e.start, end: e.end, time: e.time,
        dist_km: e.dist == null ? null : round(e.dist, 2), link: e.link, src: e.src || null, seats: e.seats ?? null,
      })),
    });
  }
  const picks = [...days].sort((a, b) => b.score - a.score || a.date.localeCompare(b.date)).slice(0, 3);
  return {
    target: target.key, area: target.key, label: target.label, today, picks, days,
    rule: '점수 = 요일 세기(그 요일 21~24시 외식 매출 ÷ 7요일 평균 − 1, %) + 행사 점수(1.5km 안 1~3일짜리 행사 1건 5점 · 4일 이상 1건 1점 · 최대 20점) · 좌표가 없으면 같은 자치구 행사',
    baseline_ok: !!strength,
    events: { ok: ev.ok, from: ev.from || null, fetched_at: ev.fetched_at || null, near_n: near.length, kopis_n: kop.length, error: ev.error || null, source: SRC.event },
    sources: kop.length ? [SRC.selng, SRC.event, SRC.kopis] : [SRC.selng, SRC.event],
  };
}

// ─── 소상공인 상가정보(가게 목록 · 7일 캐시) ─────────────────
function mapIndustry(m, s) {
  m = String(m || '').trim(); s = String(s || '').trim();
  if (m === '한식') return '한식음식점';
  if (m === '중식') return '중식음식점';
  if (m === '일식') return '일식음식점';
  if (m === '서양식') return '양식음식점';
  if (m === '주점') return '호프-간이주점';
  if (m.startsWith('비알코올')) return '커피-음료';
  if (m === '기타 간이') {
    if (/빵|도넛/.test(s)) return '제과점';
    if (/치킨/.test(s)) return '치킨전문점';
    if (/김밥|만두|분식/.test(s)) return '분식전문점';
    if (/버거|피자|토스트|샌드위치/.test(s)) return '패스트푸드점';
  }
  return null; // 나머지(동남아 · 구내식당 등)는 '외식 전체'로 계산
}
function getStores(target) {
  const pre = buildFile('stores-8.json');
  const cd = String(trdarOf(target));
  if (pre?.stores?.length) {
    const stores = pre.stores.filter((x) => String(x.cd) === cd).map((x) => ({
      id: x.id, nm: x.nm, brch: x.br || '', m: x.mc || '', s: x.sc || '', ind: mapIndustry(x.mc, x.sc), lat: num(x.lat), lng: num(x.lng),
    }));
    if (stores.length) return Promise.resolve({ target: target.key, area: target.key, count: stores.length, stores, stdr_ym: pre.meta?.stdrYm || null, rule: pre.meta?.rule || null, source: SRC.stores, from: 'build' });
  }
  const safe = String(target.key).replace(/[^a-zA-Z0-9_-]/g, '_');
  const file = path.join(APPDATA_DIR, `stores_${safe}.json`);
  return cached(`stores:${safe}`, 10 * 60 * 1000, FAIL_TTL, async () => {
    try {
      const st = fs.statSync(file);
      if (Date.now() - st.mtimeMs < 7 * 86400000) return { ...JSON.parse(fs.readFileSync(file, 'utf8')), area: target.key, from: 'cache' };
    } catch { /* 캐시 없음 */ }
    const c = Array.isArray(target.center) ? target.center : null;
    if (!c) throw new Error('이 골목의 중심 좌표가 아직 없음');
    if (!KEYS.datago) throw new Error('DATA_GO_KR_KEY 없음');
    const url = 'https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInRadius'
      + `?serviceKey=${encodeURIComponent(KEYS.datago)}&pageNo=1&numOfRows=200&radius=300&cx=${c[1]}&cy=${c[0]}&type=json&indsLclsCd=I2`;
    const j = await fetchJson(url, 15000);
    if (j?.header?.resultCode !== '00') throw new Error(`상가정보 ${j?.header?.resultMsg || '응답 이상'}`);
    const stores = (j.body?.items || []).map((x) => ({
      id: x.bizesId, nm: x.bizesNm, brch: x.brchNm || '', m: String(x.indsMclsNm || '').trim(), s: String(x.indsSclsNm || '').trim(),
      ind: mapIndustry(x.indsMclsNm, x.indsSclsNm), addr: x.rdnmAdr || x.lnoAdr || '', flr: x.flrNo || '',
      lat: num(x.lat), lng: num(x.lon),
    }));
    const out = {
      target: target.key, fetched_at: kstIso(), radius_m: 300, center: c, total: j.body?.totalCount ?? stores.length,
      stdr_ym: j.header?.stdrYm || null, count: stores.length, stores, source: SRC.stores,
    };
    try { fs.writeFileSync(file, JSON.stringify(out)); } catch (e) { log(`가게 캐시 쓰기 실패: ${e.message}`); }
    log(`가게 목록 받음 ${target.key} ${stores.length}곳(반경 300m 전체 ${out.total})`);
    return { ...out, area: target.key, from: 'live' };
  });
}

// ─── 상태(골목 약속 · 불 켰음) = data/app/state.json ───────────
const STATE_FILE = path.join(APPDATA_DIR, 'state.json');
let state = { promises: [], lights: [] };
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    state = { promises: Array.isArray(s.promises) ? s.promises : [], lights: Array.isArray(s.lights) ? s.lights : [] };
  } catch (e) {
    if (e.code !== 'ENOENT') {
      const bad = STATE_FILE.replace(/\.json$/, `.broken-${Date.now()}.json`);
      try { fs.renameSync(STATE_FILE, bad); } catch { /* 옮기지 못하면 그대로 */ }
      log(`state.json 을 읽지 못해 ${path.basename(bad)} 로 옮기고 새로 시작`);
    }
    saveState();
  }
}
function saveState() {
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  fs.renameSync(tmp, STATE_FILE);
}
// 내보내는 꼴은 lib/promises.mjs(기기 열쇠는 안 내보냄 · 오늘 = 시연 시계를 따르는 운행일)
const promiseView = (p, device = null) => promView(p, bizDate(clock.now()), device);

// ─── HTTP 도우미 ────────────────────────────────────────
// 눌러 보내기(12/16 · 본선 1차 투표 때 여러 사람이 한꺼번에 열어도 행사장 와이파이 올림 속도를 덜 쓰게)
//   · 1KB 넘는 글 답은 브라우저가 받는다고 하면 gzip · 64KB 넘는 답(가게 목록 등)은 누른 것을 다시 쓰고 ETag 로 '안 바뀜(304)'도 답함
const GZ_MIN = 1024;
const GZ_BIG = 64 * 1024;
const gzCache = new Map(); // 본문 지문 → 누른 것(큰 답만 · 8개까지)
// 안 바뀌는 큰 답(가게 목록)은 글로 바꾼 것 · 지문 · 누른 것을 통째로 기억 — 부르는 쪽이 sendJson.stable.add(답) 으로 '이 객체는 안 고친다'고 알려 준 것만
const stableMemo = new WeakMap(); // 답 객체 → {buf, key, gz}
const wantsGzip = (req) => /\bgzip\b/.test(String(req?.headers?.['accept-encoding'] || ''));
function sendJson(res, status, obj) {
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' };
  const req = res.req;
  const memo = status === 200 && obj && typeof obj === 'object' && sendJson.stable.has(obj) ? stableMemo.get(obj) : null;
  if (memo) {
    head.ETag = `"${memo.key}"`;
    head['Cache-Control'] = 'no-cache';
    if (req?.method === 'GET' && req.headers['if-none-match'] === head.ETag) { res.writeHead(304, head); res.end(); return; }
    if (wantsGzip(req)) { head['Content-Encoding'] = 'gzip'; res.writeHead(200, head); res.end(memo.gz); return; }
    res.writeHead(200, head); res.end(memo.buf); return;
  }
  const body = scrub(JSON.stringify(obj));
  if (body.length < GZ_MIN || !wantsGzip(req)) { res.writeHead(status, head); res.end(body); return; }
  const buf = Buffer.from(body);
  let gz;
  if (buf.length >= GZ_BIG && status === 200) {
    const key = crypto.createHash('sha1').update(buf).digest('base64');
    head.ETag = `"${key}"`;
    head['Cache-Control'] = 'no-cache'; // 늘 서버에 물어보되 안 바뀌었으면 본문 없이 304
    if (req.method === 'GET' && req.headers['if-none-match'] === head.ETag) { res.writeHead(304, head); res.end(); return; }
    gz = gzCache.get(key);
    if (!gz) {
      gz = zlib.gzipSync(buf, { level: 6 });
      if (gzCache.size >= 8) gzCache.delete(gzCache.keys().next().value);
      gzCache.set(key, gz);
    }
    if (sendJson.stable.has(obj)) stableMemo.set(obj, { buf, key, gz });
  } else {
    gz = zlib.gzipSync(buf, { level: 5 });
  }
  head['Content-Encoding'] = 'gzip';
  res.writeHead(status, head);
  res.end(gz);
}
sendJson.stable = new WeakSet(); // '다시 고치지 않는 답 객체' 표시(같은 객체를 또 보내면 기억한 것을 그대로 보냄)
function readBody(req, limit = 10 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('본문이 너무 큼'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const txt = Buffer.concat(chunks).toString('utf8');
      if (!txt.trim()) return resolve({});
      try { resolve(asObject(JSON.parse(txt))); } catch { reject(Object.assign(new Error('JSON 꼴이 아님'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
const notReady = (res) => sendJson(res, 503, { error: '데이터 준비 중 — targets.json 이 아직 없음', ready: readyFlags() });
function needTarget(res, key) {
  if (!getTargets().length) { notReady(res); return null; }
  const t = findTarget(key);
  if (!t) { sendJson(res, 404, { error: `모르는 골목: ${clean(key, 40)}`, keys: getTargets().map((x) => x.key) }); return null; }
  return t;
}
// ?target= 와 ?area= 는 같은 뜻(본문도 target · area) — 12/15 A02 · 응답엔 area 와 옛 target · t 를 함께 둠
function targetKey(q, b) {
  const fromQ = q && typeof q.get === 'function' ? (q.get('target') || q.get('area')) : null;
  const fromB = b && typeof b === 'object' ? (b.target || b.area) : null;
  return fromQ || fromB || null;
}

// ─── API ───────────────────────────────────────────────
async function apiTargets(req, res) {
  const bl = buildFile('baseline.json');
  const places = new Set((buildFile('places-121.json') || []).map((p) => p.nm));
  const targets = getTargets().map((t) => {
    const area = bl?.areas?.[trdarOf(t)];
    const f = area?.food;
    const nh = f?.night_hour || null;
    let best = null;
    if (nh) best = nh.reduce((bi, v, i) => (num(v) > num(nh[bi]) ? i : bi), 0);
    return {
      ...t,
      place_ok: t.place ? places.has(t.place) : null,
      base: area ? {
        ok: true, trdar_nm: area.nm, se: area.se, stores: f?.stores ?? null, night_hour: nh, eve_hour: f?.eve_hour || null,
        share_21_24: f?.share?.['21_24'] ?? null, best_dow: best == null ? null : DOWS[best],
        industries: Object.keys(area.ind || {}),
      } : { ok: false, why: bl ? `기준선에 상권 ${trdarOf(t)} 없음` : '기준선 데이터 준비 중' },
    };
  });
  sendJson(res, 200, {
    ready: readyFlags(), targets, industries: INDUSTRIES, dows: DOWS,
    baseline_meta: bl?.meta ? { source: bl.meta.source, period: bl.meta.period, formula: bl.meta.formula, note: bl.meta.note } : null,
    note: targets.length ? null : '데이터 준비 중',
  });
}
async function apiLive(req, res, q) {
  const t = needTarget(res, targetKey(q));
  if (!t) return;
  sendJson(res, 200, await getLive(t, { weather: true }));
}
async function apiSignal(req, res, q) {
  const t = needTarget(res, targetKey(q));
  if (!t) return;
  sendJson(res, 200, await computeSignal(t, Object.fromEntries(q)));
}
async function apiGoodDays(req, res, q) {
  const t = needTarget(res, targetKey(q));
  if (!t) return;
  sendJson(res, 200, await goodDays(t));
}
async function apiPromisesList(req, res, q) {
  const key = targetKey(q);
  const device = q.get('device');
  const list = openPromises(state, clock.on).filter((p) => !key || p.target === key).map((p) => promiseView(p, device))
    .sort((a, b) => (a.past - b.past) || a.date.localeCompare(b.date) || b.created.localeCompare(a.created));
  sendJson(res, 200, { now: clock.nowIso(), today: bizDate(clock.now()), promises: list });
}
// 약속 만들기 · 참여 · 거두기(POST /api/promises · /join · /leave)는 routes/alley.mjs 로 옮김(A12)
async function apiLightsCreate(req, res) {
  const b = await readBody(req);
  const t = needTarget(res, targetKey(null, b));
  if (!t) return;
  const shop = clean(b.shop, 40);
  if (!shop) return sendJson(res, 400, { error: '가게 이름(shop)이 필요해요' });
  const until = /^\d{1,2}:\d{2}$/.test(String(b.until || '')) ? String(b.until) : '23:00';
  const date = businessDate();
  const lat = num(b.lat), lng = num(b.lng);
  const rec = {
    id: `l${newId()}`, target: t.key, area: t.key, date, shop, industry: INDUSTRIES.includes(b.industry) ? b.industry : null, until,
    lat: lat > 33 && lat < 39 ? lat : null, lng: lng > 124 && lng < 132 ? lng : null, at: kstIso(),
  };
  // 같은 날 같은 가게가 다시 누르면 고쳐 씀
  const i = state.lights.findIndex((l) => l.date === date && l.target === t.key && l.shop === shop);
  if (i >= 0) { rec.id = state.lights[i].id; state.lights[i] = rec; } else state.lights.push(rec);
  saveState();
  log(`불 켰음 ${t.key} ${until}`);
  sendJson(res, i >= 0 ? 200 : 201, { light: rec, updated: i >= 0, today_count: state.lights.filter((l) => l.date === date && l.target === t.key).length });
}
async function apiLightsList(req, res, q) {
  const date = businessDate();
  const key = targetKey(q);
  const targets = getTargets().filter((t) => !key || t.key === key);
  const lights = state.lights.filter((l) => l.date === date && (!key || l.target === key)).map((l) => ({ ...l, area: l.target }));
  const proms = openPromises(state, clock.on).filter((p) => (!key || p.target === key)).map((p) => promiseView(p));
  const areas = await Promise.all(targets.map(async (t) => {
    let lv = null;
    try { lv = await getLive(t); } catch { /* getLive 는 던지지 않지만 혹시 */ }
    const next = proms.filter((p) => p.target === t.key && p.date >= date).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
    return {
      key: t.key, area: t.key, label: t.label, gu: t.gu, dong: t.dong, center: t.center || null, place: t.place, dalbit: t.dalbit || null,
      congest: lv?.ppltn ? { lvl: lv.ppltn.lvl, rank: CONGEST_RANK[lv.ppltn.lvl] ?? null, min: lv.ppltn.min, max: lv.ppltn.max, time: lv.ppltn.time, from: lv.src.ppltn?.from } : null,
      lights: lights.filter((l) => l.target === t.key).length,
      promise_today: proms.find((p) => p.target === t.key && p.date === date) || null,
      promise_next: next,
    };
  }));
  // 혼잡도 낮은 곳부터 · 모르는 곳은 뒤
  areas.sort((a, b) => (a.congest?.rank ?? 9) - (b.congest?.rank ?? 9) || (b.lights - a.lights));
  sendJson(res, 200, {
    now: kstIso(), date, lights, promises_today: proms.filter((p) => p.date === date), areas,
    ready: readyFlags(), sources: [SRC.citydata],
  });
}
// 내 가게 찾기(대상 8곳 전체 · 이름 검색은 화면에서)
async function apiStoresAll(req, res) {
  const pre = buildFile('stores-8.json');
  const byCd = new Map(getTargets().map((t) => [String(trdarOf(t)), t]));
  const stores = (pre?.stores || []).map((x) => {
    const t = byCd.get(String(x.cd));
    return t ? { id: x.id, nm: x.nm, br: x.br || '', sc: x.sc || x.mc || '', ind: mapIndustry(x.mc, x.sc), lat: num(x.lat), lng: num(x.lng), t: t.key, area: t.key } : null;
  }).filter(Boolean);
  sendJson(res, 200, { ok: stores.length > 0, count: stores.length, as_of: pre?.meta?.as_of || null, stores, source: SRC.stores });
}
async function apiStores(req, res, q) {
  const t = needTarget(res, targetKey(q));
  if (!t) return;
  try {
    sendJson(res, 200, { ok: true, ...(await getStores(t)) });
  } catch (e) {
    sendJson(res, 200, { ok: false, target: t.key, area: t.key, error: e.message, stores: [], source: SRC.stores });
  }
}
async function apiAreas(req, res, q) {
  const geo = buildFile('areas.geojson');
  const key = targetKey(q);
  const targets = getTargets().filter((t) => !key || t.key === key);
  const want = new Map(targets.map((t) => [String(trdarOf(t)), t.key]));
  const features = (geo?.features || []).filter((f) => want.has(String(f.properties?.cd)))
    .map((f) => ({ ...f, properties: { ...f.properties, target: want.get(String(f.properties.cd)), area: want.get(String(f.properties.cd)) } }));
  sendJson(res, 200, { type: 'FeatureCollection', ready: !!geo, features });
}
async function apiConfig(req, res) {
  // 브라우저로 나가는 키는 공개 값만(카카오 JavaScript 키 · 도메인 제한) — 시연 시계는 A04 에서 칸을 더함
  // 화면은 now − Date.now() 를 차이값으로 들고 NH.now() 로 씀
  // vapidPublicKey = 알림 구독용 공개 키(A03 · PUBLIC_ENV 가리기 예외 · 비밀 키는 서버에만)
  // now = 시연 시계의 지금(A04 · 꺼져 있으면 실제 시각) · business_date(06시 경계) · service_day(지하철 04시 경계)는 시연 시계 기준
  const n = clock.now();
  const a = clock.anchor;
  sendJson(res, 200, {
    kakaoJsKey: KEYS.kakaoJs || null, vapidPublicKey: ENV.VAPID_PUBLIC_KEY || null,
    now: clock.nowIso(), real_now: kstIso(),
    demo: { on: clock.on, anchor_real: kstIso(new Date(a.real)), anchor_demo: a.demo, rewind_at: '22:30' },
    business_date: bizDate(n), service_day: serviceDay(n), version: VERSION,
  });
}
async function apiHealth(req, res) {
  refreshLiveIndex();
  let dbInfo = null;
  if (db && dbLib) {
    try {
      const c = dbLib.tableCounts(db, ['lights', 'owners', 'push_subs', 'nights']);
      dbInfo = { ...c, tables: db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get().n };
    } catch (e) { dbInfo = { error: scrub(e.message) }; }
  }
  sendJson(res, 200, {
    ok: true, now: kstIso(), business_date: businessDate(), port: PORT, ready: readyFlags(),
    keys: { seoul: !!KEYS.seoul, datago: !!KEYS.datago, kakaoJs: !!KEYS.kakaoJs, vapid: !!(ENV.VAPID_PUBLIC_KEY && ENV.VAPID_PRIVATE_KEY), ops: (ENV.OPS_KEY || '').length >= 16 },
    live_files: liveIdx.files.size, live_places: liveIdx.latest.size,
    state: { promises: state.promises.length, lights: state.lights.length },
    db: dbInfo, routes: { core: ROUTES.length, plugins: PLUGIN_ROUTES.length, plugin_files: pluginFiles },
    scheduler: ctx.scheduler?.view?.() ?? { on: false, next: '18:00', last_sent_date: null, alive: false },
    demo: { on: clock.on, now: clock.nowIso() }, version: VERSION,
  });
}

const ROUTES = [
  ['GET', /^\/api\/config$/, apiConfig],
  ['GET', /^\/api\/health$/, apiHealth],
  ['GET', /^\/api\/targets$/, apiTargets],
  ['GET', /^\/api\/live$/, apiLive],
  ['GET', /^\/api\/signal$/, apiSignal],
  ['GET', /^\/api\/good-days$/, apiGoodDays],
  ['GET', /^\/api\/promises$/, apiPromisesList],
  ['GET', /^\/api\/lights$/, apiLightsList],
  ['POST', /^\/api\/lights$/, apiLightsCreate],
  ['GET', /^\/api\/stores$/, apiStores],
  ['GET', /^\/api\/stores-all$/, apiStoresAll],
  ['GET', /^\/api\/areas$/, apiAreas],
];

// ─── 정적 파일(public/) ─────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.mjs': 'text/javascript; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.geojson': 'application/geo+json; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.woff': 'font/woff', '.ttf': 'font/ttf', '.jpeg': 'image/jpeg', // 12/18 첫 화면 배경 영상 · 글꼴 예비
};
// 화면 경로 재작성(약속 · 12/15 A02) — 가게 · 걷기 · 골목 링크는 한 화면 파일이 받고, 화면이 location.pathname 에서 id 를 읽음
// 대상 화면 파일이 아직 없으면(B 가 만드는 중) 404 대신 첫 화면(index.html)을 보여 줌
const REWRITES = [
  [/^\/s\/[A-Za-z0-9]+$/, '/near.html'],
  [/^\/walk\/[A-Za-z0-9]+$/, '/walk.html'],
  [/^\/alley\/[a-z0-9_]+$/, '/alley.html'],
  [/^\/owner\/start$/, '/owner.html'],
];
function rewritePath(p) {
  for (const [re, to] of REWRITES) if (re.test(p)) return to;
  return p;
}
const GZ_TEXT = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.csv', '.geojson', '.webmanifest']);
const staticCache = new Map(); // 파일 → {tag, buf, gz}(4MB 까지 · 300개까지)
function serveStatic(req, res, pathname, fallback = null) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); res.end(); return; }
  if (rel.includes('\u0000')) { res.writeHead(400); res.end(); return; }   // 12/18 보안: 빈 글자(%00)는 400
  if (rel === '/' || rel === '') rel = '/index.html';
  if (!path.extname(rel)) rel += '.html';
  const file = path.resolve(PUBLIC_DIR, `.${rel}`);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); res.end(); return; }
  const ext = path.extname(file).toLowerCase();
  const hit = staticCache.get(file);
  fs.stat(file, (e0, st) => {
    // 안 바뀐 파일은 다시 읽지 않고(지문 = 크기 + 고친 시각) 누른 것을 다시 씀 · 브라우저가 가진 것과 같으면 304
    if (!e0 && st.isFile()) {
      const tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
      // 캐시 시간: .js · .css · stage-data 5분 · 글꼴 · 그림 하루 · HTML 은 늘 물음(12/18 · lib/cache-policy.mjs) · ETag 는 그대로
      const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cacheControlFor(rel), ETag: tag, Vary: 'Accept-Encoding', 'Accept-Ranges': 'bytes' };
      if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); res.end(); return; }
      // 이어 받기(Range · 12/18 첫 화면 배경 영상 — 아이폰 사파리는 206 이 안 되면 영상을 안 틂 · lib/byte-range.mjs)
      //   범위 하나만 206 · 파일 밖이면 416 · 여러 범위 · 틀린 꼴 · If-Range 가 지금 파일과 다르면 통째로 200 · 범위 답은 누르지 않은 원본에서 자름
      const ifRange = req.headers['if-range'];
      const rg = !ifRange || ifRange === tag ? parseRange(req.headers.range, st.size) : null;
      const unfit = () => { res.writeHead(416, { 'Content-Range': `bytes */${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': 0 }); res.end(); };
      if (rg === 'bad') { unfit(); return; }
      const send = (buf, gz) => {
        if (rg) {
          const end = Math.min(rg.end, buf.length - 1);
          if (rg.start > end) { unfit(); return; }
          const part = buf.subarray(rg.start, end + 1);
          res.writeHead(206, { ...head, 'Content-Range': `bytes ${rg.start}-${end}/${buf.length}`, 'Content-Length': part.length });
          res.end(part); return;
        }
        if (gz && wantsGzip(req)) { head['Content-Encoding'] = 'gzip'; head['Content-Length'] = gz.length; res.writeHead(200, head); res.end(gz); return; }
        head['Content-Length'] = buf.length;
        res.writeHead(200, head); res.end(buf);
      };
      if (hit && hit.tag === tag) { send(hit.buf, hit.gz); return; }
      fs.readFile(file, (e1, buf) => {
        if (e1) { res.writeHead(500); res.end(); return; }
        const gz = GZ_TEXT.has(ext) && buf.length >= GZ_MIN ? zlib.gzipSync(buf, { level: 6 }) : null;
        if (buf.length <= 4 * 1024 * 1024) {
          if (staticCache.size >= 300) staticCache.delete(staticCache.keys().next().value);
          staticCache.set(file, { tag, buf, gz });
        }
        send(buf, gz);
      });
      return;
    }
    if (fallback) { serveStatic(req, res, fallback, null); return; }
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(NOT_FOUND_HTML);   // J31: 휴대폰 맞춤 404 화면(app/lib/not-found.mjs)
  });
}

// ─── 시작: 상태 · DB · API 플러그인 ──────────────────────────
loadState();
refreshLiveIndex();

// 앱 DB(data/app/nh.db) — 못 열어도 서버는 뜨고 ctx.db = null(옛 API 는 그대로 돎)
let db = null;
let dbLib = null;
try {
  dbLib = await import('./lib/db.mjs');
  db = dbLib.openDb(path.join(APPDATA_DIR, 'nh.db'));
  const mg = dbLib.migrateStateLights(db, state, saveState, kstIso);
  if (!mg.skipped) log(`state.json 불 ${mg.moved}개를 lights 표로 옮김(kv migrated=1)`);
} catch (e) {
  log(`DB 못 엶(옛 API 만 돎): ${e.message}`);
  db = null;
}

// 시연 시계(A04) — kv 'demo' 에 저장한 앵커로 다시 만듦(서버를 다시 켜도 시연 시각이 이어짐)
let clock = createClock({});
try {
  const saved = db && dbLib ? JSON.parse(dbLib.kvGet(db, 'demo') || 'null') : null;
  if (saved && typeof saved === 'object') {
    clock = createClock({ on: !!saved.on, anchorReal: Number(saved.anchorReal), anchorDemo: saved.anchorDemo || undefined });
    if (clock.on) log(`시연 시계 켜진 채 다시 켬 · 지금 ${clock.nowIso()}`);
  }
} catch (e) { log(`시연 시계 저장값을 못 읽어 꺼진 시계로 시작: ${e.message}`); clock = createClock({}); }
function saveDemo() {
  if (!db || !dbLib) return false;
  try { dbLib.kvSet(db, 'demo', JSON.stringify(clock.toJSON())); return true; } catch (e) { log(`시연 시계 저장 실패: ${e.message}`); return false; }
}

// 플러그인이 받는 도구 모음(약속 · 12/15 A02 · 칸은 더하기만 · A04 = clock · bizNow · nowIso · saveDemo)
const ctx = {
  db, clock, ENV, KEYS, PORT, sendJson, readBody, log, scrub,
  buildFile, getTargets, findTarget, needTarget, getLive,
  kstNow, kstIso, businessDate, num, clean, cache: new Map(),
  get state() { return state; }, saveState,
  BUILD_DIR, LIVE_DIR, ROOT, APPDATA_DIR, PUBLIC_DIR, targetKey,
  bizNow: () => bizDate(clock.now()), nowIso: () => clock.nowIso(), saveDemo,
  loadJson: loadJsonFile, VERSION, // A07 더함: 아무 JSON 파일(mtime 캐시) · 서버 판
};

// app/routes/*.mjs 를 이름 순으로 불러 붙임 — 같은 method + 경로면 플러그인이 옛 ROUTES 보다 먼저(덮어쓰기)
const PLUGIN_ROUTES = [];
const pluginFiles = [];
{
  const dir = path.join(APP_DIR, 'routes');
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs') && !f.startsWith('_')).sort(); } catch { /* routes 폴더 없음 */ }
  for (const f of names) {
    try {
      const mod = await import(pathToFileURL(path.join(dir, f)).href);
      if (typeof mod.default !== 'function') throw new Error('export default (ctx) => [...] 가 아님');
      const list = await mod.default(ctx);
      if (!Array.isArray(list)) throw new Error('목록([[method, RegExp, handler]])을 돌려주지 않음');
      let n = 0;
      for (const r of list) {
        if (!Array.isArray(r) || typeof r[0] !== 'string' || !(r[1] instanceof RegExp) || typeof r[2] !== 'function') {
          log(`플러그인 ${f}: 꼴이 틀린 줄 건너뜀`);
          continue;
        }
        PLUGIN_ROUTES.push([r[0].toUpperCase(), r[1], r[2]]);
        n++;
      }
      pluginFiles.push({ file: f, routes: n });
    } catch (e) {
      pluginFiles.push({ file: f, routes: 0, error: scrub(e.message) });
      log(`플러그인 ${f} 못 붙임(나머지는 뜸): ${e.stack || e.message}`);
    }
  }
}
const ALL_ROUTES = [...PLUGIN_ROUTES, ...ROUTES];

// ─── 서버 ──────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  let u;
  // 모든 답에 붙는 머리줄(12/18 보안 · lib/http-safe.mjs) — writeHead 가 같은 이름을 주면 그쪽이 먼저
  for (const [k, v] of Object.entries(securityHeaders(req.headers.host))) res.setHeader(k, v);
  try { u = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); res.end(); return; }
  try {
    if (u.pathname.startsWith('/api/')) {
      for (const [method, re, fn] of ALL_ROUTES) {
        const m = u.pathname.match(re);
        if (!m) continue;
        if (req.method !== method) continue;
        await fn(req, res, u.searchParams, m);
        if (Date.now() - t0 > 3000) log(`느림 ${req.method} ${u.pathname} ${Date.now() - t0}ms`);
        return;
      }
      return sendJson(res, 404, { error: '없는 API' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    const rp = rewritePath(u.pathname);
    serveStatic(req, res, rp, rp !== u.pathname ? '/index.html' : null);
  } catch (e) {
    log(`오류 ${req.method} ${u.pathname}: ${e.stack || e.message}`);
    const pe = publicError(e);   // 12/18 보안: 코드 속 오류 글 · 경로는 바깥에 안 보냄(위 기록에만)
    if (!res.headersSent) sendJson(res, pe.status, { error: scrub(pe.error) });
    else res.end();
  }
});
// 12/19 보안: 이 PC 안에서 붙은 연결만 받음 — 같은 와이파이의 다른 기기가 노트북 주소:포트로 바로 붙는 길을 닫음
//   공개 주소는 그대로 됨(중계 = Tailscale 이 127.0.0.1 로 넘김 · 12/19 02:30 확인) · 같은 와이파이에서 열어 볼 일이 있으면 NH_LAN=1 로 켬
if ((process.env.NH_LAN ?? ENV.NH_LAN) !== '1') server.on('connection', (s) => { if (!isLoopback(s.remoteAddress)) s.destroy(); });
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') log(`포트 ${PORT} 를 다른 프로그램이 쓰는 중 — PORT=8768 처럼 다른 번호로 띄우세요`);
  else log(`서버 오류: ${e.message}`);
  process.exit(1);
});
process.on('uncaughtException', (e) => log(`잡히지 않은 오류(서버는 계속): ${e.stack || e.message}`));
process.on('unhandledRejection', (e) => log(`잡히지 않은 거부(서버는 계속): ${e?.stack || e}`));
process.on('SIGINT', () => {
  log('끝냄');
  try { db?.close(); } catch { /* 이미 닫힘 */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
});

// 대기 줄(backlog)을 넉넉히 — 한꺼번에 수백 명이 처음 붙어도 연결 거절(ECONNREFUSED)이 안 나게(기본 511 · 12/16 동시 1,300건 시험에서 263건 거절)
server.listen({ port: PORT, backlog: 4096 }, () => {
  const r = readyFlags();
  const plug = pluginFiles.map((p) => `${p.file}:${p.error ? '실패' : p.routes}`).join(' ') || '없음';
  log(`밤장사 신호등 http://localhost:${PORT}  · 데이터 ${Object.entries(r).map(([k, v]) => `${k}${v ? '○' : '×'}`).join(' ')} · DB ${db ? '○' : '×'} · 플러그인 ${plug}`);
});
