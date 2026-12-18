// 밤장사 신호등 · 손님 · 사장님 고리(J51 · 12/18 밤 · '손님 알림' 창)
//   가. 골목 불 알림 — 손님이 골목을 골라 켜 두면 그 골목에 불이 켜질 때 알림(웹 푸시 + 지도를 연 동안 위쪽 띠)
//       · 기기당 골목 3곳 · 골목마다 30분에 한 번 묶어서 · 하루 4번 · 밤 12시~오후 4시에는 안 보냄(시연 시계가 켜진 서버는 그 시각 기준)
//       · 테스트 매장 · 체험 · 시연 불은 글 맨 앞에 '테스트 매장' · '[시연]' · 실제 가게 이름은 실제 매장 불일 때만
//   나. [지금 갈게요] 방문 예고 — 번호 · 이름 없이 인원만 · 30분 뒤 사라짐 · 기기당 하나 · 사장님께는 화면 숫자로만(낱개 알림 없음)
//   다. 사장님 쪽 — 이 골목 불 알림을 켠 손님 수 · 지금 일대 사람을 평소 이 시각과 견준 말 · 지금 붐빔 알림(하룻밤 한 번)
//
//   GET  /api/guest/loop?device=열쇠[&after=번호]
//        → {ok, now, max:3, alleys:[{key, label}](고를 수 있는 골목), areas:[켠 골목 키], push_role:'owner|guest|null',
//           news:[{id, area, label, title, body, url, at}](최근 30분 · after 보다 뒤), visit:{store, light, nm, party, left_min, arrived, alley_n(오늘 밤 이 골목에 [지금 갈게요]를 누른 기기 수 · 시연 불이면 null)}|null}
//   POST /api/guest/alley {device, area, on:true|false} → {ok, areas:[…], waiting:그 골목을 켠 기기 수}
//   POST /api/guest/visit {device, store(가게 번호 또는 불 번호), party:'1|2|3-4|5+'} → {ok, visit, moved, kind, note}
//   POST /api/guest/visit/cancel {device} → {ok, canceled}
//   POST /api/guest/visit/arrive {device, store} → {ok, arrived}(가게 앞 30m 안이라는 사실만 · 위치는 받지 않음)
//   GET  /api/guest/owner?device=열쇠[&label=화면이 보고 있는 골목 이름] — label 의 골목이 먼저 · lit · coming 도 그 골목에 켠 내 불만
//        → {ok, area, label, lit, waiting, coming:{teams, people, arrived, window_min:30}, crowd:{place, pct, word, basis, time}|null}
//        reach = {n, enough(n >= 5), window_min:60, note, area:{place, about, words, time}|null} — "지금 켜면 약 N명에게 보여요"(V3 6절)
//          n = 최근 60분에 이 골목 손님 지도를 연 기기 + 이 골목 불 알림을 켠 기기(겹치면 한 번 · 보고 있는 사장님 자신은 뺌) · area = 실시간 도시데이터의 지금 일대 사람(범위의 가운데 · 상봉은 없음)
//   POST /api/guest/look {vid?, device?, area} → {ok, counted} — 손님 지도를 연 기기 세기(기기 · 골목마다 한 줄 · 시각만 새로) · 기기 열쇠가 생기면 방문 번호(vid) 줄을 그쪽으로 옮겨 한 번만 셈
//        · 8765 에서 이 PC 안쪽 요청(중계를 안 거친 것 = 무대 · 촬영 · 점검)은 안 셈
//   GET  /api/ops/guest (x-ops-key) → 오늘 숫자(알림을 켠 기기 · 보낸 묶음 · 방문 예고 · 도착 · 붐빔 알림)
//   POST /api/ops/guest-tick (x-ops-key) → 지금 한 번 돌림(묶는 기다림만 건너뜀 · 30분 · 하루 4번 · 조용한 시간은 그대로)
//
//   표 4개(이 파일이 만듦 · 자리표 SQL · 번호 · 이름 · 위치 · IP 를 담지 않음 · 기기 열쇠도 원문 말고 HMAC dev_h 만): guest_alley · guest_alert_log · guest_visits · guest_looks(2일 뒤 지움)
//   POST 는 JSON 만(415) · Origin 이 우리 주소일 때만(403 · lib/sms.mjs originOk) · IP 한도(lib/limit.mjs) + 기기 한도 + 전체 한도
//   돌리는 때: 8765(예약기와 같은 조건) 또는 NH_GUEST_TICK=1(시험 포트) — 10초마다 · 실패해도 던지지 않고 다음 번에(자동 재시도 없음)
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { activeRows, lightsView, buildStoreIndex } from '../lib/lights.mjs';
import { sendTo, pushReady } from '../lib/push.mjs';
import { guardOps } from '../lib/ops-auth.mjs';
import { limited, limiterOf, tooMany, WIN_10MIN } from '../lib/limit.mjs';
import { inQuiet, underCap } from '../lib/alert-rules.mjs';
import { originOk, clientIp } from '../lib/sms.mjs';
import { piiKeys, macOf } from '../lib/pii.mjs';
import { hmToMin, addDays, dowOfDate, DOWS } from '../lib/clock.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const KST_MS = 9 * 3600 * 1000;
const MON_THU = [0, 1, 2, 3];
const SALT = crypto.randomBytes(32);   // NH_PII_KEY 가 없을 때만 씀(서버를 다시 켜면 바뀜)

export const GUEST_RULE = {
  maxAlleys: 3,            // 기기당 골목
  coolMs: 30 * 60000,      // 골목마다 30분에 한 번
  dayCap: 4,               // 하루 4번
  quietBeforeHour: 16,     // 밤 12시~오후 4시에는 안 보냄
  gatherMs: 15000,         // 거의 같이 켜진 불을 한 묶음으로(첫 불 뒤 이만큼 기다림)
  tickMs: 10000,
  visitMs: 30 * 60000,     // 방문 예고는 30분 뒤 사라짐
  sendCapPerTick: 200,     // 한 번에 몰아 보내지 않기
  totalAlleyRows: 20000,
  visitsPerDay: 5000,
  visitsPerLight: 80,
  busyPct: 15,             // 지금 붐빔 알림 문턱: 평소 이 시각보다 +15% 이상이고 혼잡도가 '여유'가 아닐 때
  busyFromMin: 18 * 60 + 10, busyToMin: 23 * 60,   // 저녁 6시 신호 뒤 ~ 밤 11시
  busyEveryMs: 5 * 60000,
  crowdBand: 10,           // ±10% 안이면 '비슷해요'
  lookMs: 60 * 60000,      // '지금 켜면 약 N명' = 최근 60분에 그 골목 지도를 연 기기
  reachMin: 5,             // 이보다 적으면 화면이 일대 사람 수로 바꿔 씀
  lookRows: 20000,
};
export const PARTY = { 1: 1, 2: 2, '3-4': 3.5, '5+': 5 };
const PARTY_WORD = { 1: '1명', 2: '2명', '3-4': '3~4명', '5+': '5명 넘게' };
// 손님 지도가 한 골목으로 묶어 보여 주는 곳(near.js 와 같은 묶음)
const GROUPS = { seongsu: { keys: ['seongsu_stn', 'seongsu_cafe'], label: '성수역 · 카페거리' } };

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// 'HH:MM'(24:30 꼴 포함) → '밤 11시' · '밤 12시' · '새벽 1시'(lib/card.js timeWords 와 같은 말)
export function timeWords(hhmm) {
  const v = hmToMin(hhmm);
  if (v == null) return '';
  const h = Math.floor(v / 60) % 24; const m = v % 60;
  let word;
  if (v >= 24 * 60) word = h === 0 ? '밤 12시' : `새벽 ${h}시`;
  else if (h < 6) word = `새벽 ${h}시`;
  else if (h < 12) word = `오전 ${h}시`;
  else if (h < 18) word = `오후 ${h - 12 || 12}시`;
  else if (h < 21) word = `저녁 ${h - 12}시`;
  else word = `밤 ${h - 12}시`;
  return m ? `${word} ${m}분` : word;
}

// 새로 켜진 불 묶음 → 알림 글. news = [{nm, kind:'real|trial|seed', test, until}]
//   실제 매장 불(real 이고 test 아님)만 가게 이름을 씀 · 테스트 매장 · 체험 · 시연 불은 수만
export function alleyMessage(label, news, areaKey) {
  const real = news.filter((x) => x.kind === 'real' && !x.test);
  const test = news.filter((x) => x.kind === 'real' && x.test);
  const play = news.filter((x) => x.kind !== 'real');
  const n = news.length;
  // 마감 글: 실제 매장은 '밤 11시까지 열어요' · 테스트 매장 · 체험은 실제로 여는지 모르므로 '불은 밤 11시까지 켜져 있어요'
  const untilOf = (list, shop) => {
    const mins = list.map((x) => hmToMin(x.until || '23:00')).filter((x) => x != null);
    if (!mins.length) return '';
    const lo = Math.min(...mins); const hi = Math.max(...mins);
    const t = timeWords(`${String(Math.floor(hi / 60)).padStart(2, '0')}:${String(hi % 60).padStart(2, '0')}`);
    if (shop) return lo === hi ? `${t}까지 열어요.` : `가장 늦은 곳은 ${t}까지 열어요.`;
    return lo === hi ? `불은 ${t}까지 켜져 있어요.` : `가장 늦은 불은 ${t}까지 켜져 있어요.`;
  };
  // 체험(손님이 1분 체험으로 켬)과 시연(미리 심은 불)은 다른 말로
  const kinds = [play.some((x) => x.kind !== 'seed') ? '체험' : '', play.some((x) => x.kind === 'seed') ? '시연' : ''].filter(Boolean);
  const and = (list) => list.join(list.length === 2 ? '과 ' : ', ');
  let title; let body;
  if (real.length) {
    title = `${label}에 불 ${real.length}곳이 켜졌어요`;
    const names = real.slice(0, 2).map((x) => x.nm).filter(Boolean).join(', ');
    const extra = and([...(test.length ? ['테스트 매장'] : []), ...kinds]);
    body = [names ? `${names}${real.length > 2 ? ` 외 ${real.length - 2}곳` : ''}.` : '', untilOf(real, true),
      extra ? `${extra} 불도 ${n - real.length}곳 켜졌어요.` : ''].filter(Boolean).join(' ');
  } else if (test.length) {
    title = `테스트 매장 ${test.length}곳이 ${label}에 불을 켰어요`;
    body = [untilOf(news), play.length ? `${and(kinds)} 불도 ${play.length}곳 켜졌어요.` : '', '휴대폰 번호만 확인한 테스트 매장이라, 실제로 여는지는 가게에 확인해 주세요.'].filter(Boolean).join(' ');
  } else {
    title = `[시연] ${label}에 ${and(kinds)} 불 ${n}곳이 켜졌어요`;
    body = [untilOf(play), `${kinds.includes('시연') ? `${and(kinds)}용 불이라` : '체험으로 켠 불이라'} 실제 영업과는 상관없어요.`].filter(Boolean).join(' ');
  }
  return { title, body, url: `/near?area=${encodeURIComponent(areaKey)}`, tag: `nh-alley-${areaKey}`.slice(0, 40), n, n_test: n - real.length };
}

// 사람 수 → '2만 9천 명' · '3만 명' · '8,500명'(어림이라 천 · 백 단위)
export function peopleWords(n) {
  const v = Number(n);
  if (!(v > 0)) return '';
  if (v < 9500) return `${(Math.round(v / 100) * 100).toLocaleString('ko-KR')}명`;
  const k = Math.round(v / 1000); const man = Math.floor(k / 10); const rest = k % 10;
  return [man ? `${man}만` : '', rest ? `${rest}천` : ''].filter(Boolean).join(' ') + ' 명';
}

// 지금 값과 평소 값 → 견준 말({pct, word}) · 평소를 모르면 null
export function crowdWords(nowMid, usual, dayLabel, band = GUEST_RULE.crowdBand) {
  if (!(nowMid > 0) || !(usual > 0)) return null;
  const pct = Math.round((nowMid / usual - 1) * 100);
  const word = pct >= band ? `평소 ${dayLabel} 이 시각보다 ${pct}% 많아요`
    : pct <= -band ? `평소 ${dayLabel} 이 시각보다 ${Math.abs(pct)}% 적어요`
      : `평소 ${dayLabel} 이 시각과 비슷해요`;
  return { pct, word };
}

// 평소 이 시각 = 지난 14일 월~목의 같은 시각(±20분) 실측 평균 × 생활인구 그 요일 · 그 시각 비율(월~목이면 1)
//   byTime = Map('YYYY-MM-DD HH:MM' → 가운데 값) · wdHour = livepop wd_hour[요일][시] · 값이 2일 치보다 적으면 null
export function usualAt(byTime, timeStr, wdHour = null) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(String(timeStr || ''));
  if (!m || !byTime) return null;
  const date = m[1]; const h = Number(m[2]); const min = h * 60 + Number(m[3]);
  const vals = [];
  for (let i = 1; i <= 14; i++) {
    const d = addDays(date, -i);
    if (!MON_THU.includes(DOWS.indexOf(dowOfDate(d)))) continue;
    let best = null; let bd = 21;
    for (let k = -20; k <= 20; k += 5) {
      const t = min + k;
      if (t < 0 || t >= 1440) continue;
      const v = byTime.get(`${d} ${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
      if (v != null && Math.abs(k) < bd) { best = v; bd = Math.abs(k); }
    }
    if (best != null) vals.push(best);
  }
  if (vals.length < 2) return null;
  const dow = dowOfDate(date); const di = DOWS.indexOf(dow);
  let ratio = 1; let basis = `최근 월~목 ${vals.length}일 같은 시각 실측 평균`;
  let dayLabel = '평일';
  if (!MON_THU.includes(di)) {
    const mt = MON_THU.map((d) => num(wdHour?.[d]?.[h])).filter((x) => x != null && x > 0);
    const td = num(wdHour?.[di]?.[h]);
    if (td == null || !mt.length) return null;   // 그 요일 비율을 모르면 '평소 금요일'이라고 못 함
    ratio = td / avg(mt);
    basis += ` × 생활인구 ${dow}요일 비율 ${ratio.toFixed(2)}`;
    dayLabel = `${dow}요일`;
  }
  return { usual: avg(vals) * ratio, days: vals.length, ratio, dayLabel, basis };
}

// data/live 하루 파일에서 골목 장소의 실측 인구만(가운데 값) — 파일 크기 · 고친 시각이 같으면 기억한 것
function popOfDay(ctx, ymd, places) {
  const file = path.join(ctx.LIVE_DIR || '.', `citydata_${ymd.replace(/-/g, '')}.jsonl`);
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const key = `guest:pop:${file}`;
  const c = ctx.cache.get(key);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.by;
  const by = new Map();
  let txt = '';
  try { txt = fs.readFileSync(file, 'utf8'); } catch { return null; }
  for (const line of txt.split('\n')) {
    if (!line) continue;
    const m = line.match(/"nm":"([^"]+)"/);
    if (!m || !places.has(m[1])) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    const p = r?.p;
    if (!p || typeof p.time !== 'string' || p.min == null || p.max == null) continue;
    if (!by.has(r.nm)) by.set(r.nm, new Map());
    by.get(r.nm).set(p.time.slice(0, 16), (Number(p.min) + Number(p.max)) / 2);
  }
  ctx.cache.set(key, { size: st.size, mtimeMs: st.mtimeMs, by });
  return by;
}

export function createGuestLoop(ctx, opts = {}) {
  const send = opts.send || sendTo;
  const ready = opts.ready || pushReady;
  const realNow = () => (typeof ctx.realNow === 'function' ? ctx.realNow() : Date.now());
  const clockMs = () => { const d = ctx.clock ? ctx.clock.now() : new Date(realNow()); return d instanceof Date ? d.getTime() : Number(d); };
  const envOf = (k) => ctx.ENV?.[k] ?? process.env[k];
  const R = { ...GUEST_RULE, ...(opts.rule || {}) };
  const gs = Number(envOf('NH_GUEST_GATHER_S'));
  if (Number.isFinite(gs) && gs >= 0 && !opts.rule?.gatherMs) R.gatherMs = gs * 1000;
  const st = { busy: false, timer: null, last: null, busyAt: 0, cleanAt: 0, on: false };
  const bad = (res, msg, status = 400, extra = {}) => ctx.sendJson(res, status, { error: msg, ...extra });
  const noDb = (res) => ctx.sendJson(res, 503, { error: '지금 서버 기록을 열지 못했어요. 잠시 뒤 다시 해 주세요.' });

  // ── 표(이 파일 것 · 칸은 더하기만) ──
  let tablesOk = false;
  function tables() {
    if (tablesOk || !ctx.db) return tablesOk;
    try {
      ctx.db.exec(`
        CREATE TABLE IF NOT EXISTS guest_alley (
          dev_h TEXT, area TEXT, created_at TEXT, created_ms INTEGER, last_sent_ms INTEGER DEFAULT 0,
          PRIMARY KEY (dev_h, area)
        );
        CREATE INDEX IF NOT EXISTS guest_alley_area ON guest_alley (area);
        CREATE TABLE IF NOT EXISTS guest_alert_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dev_h TEXT, area TEXT, biz_date TEXT, at TEXT, at_ms INTEGER,
          n INTEGER, n_test INTEGER, title TEXT, body TEXT, url TEXT, pushed INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS guest_alert_dev ON guest_alert_log (dev_h, biz_date);
        CREATE TABLE IF NOT EXISTS guest_visits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dev_h TEXT, light TEXT, store TEXT, area TEXT, kind TEXT, nm TEXT, party TEXT, people REAL,
          biz_date TEXT, at TEXT, at_ms INTEGER, until_ms INTEGER, canceled_ms INTEGER, arrived_ms INTEGER
        );
        CREATE TABLE IF NOT EXISTS guest_looks (dev_h TEXT, area TEXT, at_ms INTEGER, PRIMARY KEY (dev_h, area));
        CREATE INDEX IF NOT EXISTS guest_looks_area ON guest_looks (area, at_ms);
        CREATE INDEX IF NOT EXISTS guest_visits_light ON guest_visits (light, until_ms);
        CREATE INDEX IF NOT EXISTS guest_visits_dev ON guest_visits (dev_h, until_ms);
      `);
      tablesOk = true;
    } catch (e) { ctx.log(`손님 고리 표 만들기 실패: ${e.message}`); }
    return tablesOk;
  }
  tables();
  const db = () => (ctx.db && tables() ? ctx.db : null);
  // 기기 열쇠는 표에 원문으로 두지 않음(같은 기기 = 같은 값 · 거꾸로 못 풂)
  const mac = (v) => { const k = piiKeys(ctx.ENV); return k ? macOf(k, 'guest-dev', v) : crypto.createHmac('sha256', SALT).update(`guest-dev:${v}`).digest('base64url').slice(0, 32); };
  const macVid = (v) => { const k = piiKeys(ctx.ENV); return k ? macOf(k, 'guest-vid', v) : crypto.createHmac('sha256', SALT).update(`guest-vid:${v}`).digest('base64url').slice(0, 32); };
  // POST 공통: 우리 주소에서 온 JSON 만
  const postOk = (req, res) => {
    if (!originOk(req, ctx)) { bad(res, '이 주소에서 보낸 요청만 받아요', 403); return false; }
    if (!/^application\/json\b/i.test(String(req.headers?.['content-type'] || ''))) { bad(res, 'JSON 으로 보내 주세요', 415); return false; }
    return true;
  };

  // ── 골목(묶음) ──
  function groupOf(key) {
    const k = String(key || '');
    for (const [g, v] of Object.entries(GROUPS)) {
      if (k === g || v.keys.includes(k)) {
        const keys = v.keys.filter((x) => ctx.findTarget(x));
        return keys.length ? { key: g, keys, label: v.label } : null;
      }
    }
    const t = ctx.findTarget(k);
    return t ? { key: t.key, keys: [t.key], label: t.label } : null;
  }
  function alleys() {
    const out = []; const seen = new Set();
    for (const t of ctx.getTargets()) { const g = groupOf(t.key); if (g && !seen.has(g.key)) { seen.add(g.key); out.push({ key: g.key, label: g.label }); } }
    return out;
  }
  const myAreas = (d, device) => d.prepare('SELECT area FROM guest_alley WHERE dev_h = ? ORDER BY created_ms, rowid').all(mac(device)).map((r) => r.area);
  const waitingOf = (d, groupKey) => d.prepare('SELECT COUNT(*) AS n FROM guest_alley WHERE area = ?').get(groupKey).n;

  // ── 방문 예고 ──
  function activeVisit(d, device, now = realNow()) {
    return d.prepare('SELECT * FROM guest_visits WHERE dev_h = ? AND canceled_ms IS NULL AND until_ms > ? ORDER BY id DESC LIMIT 1').get(mac(device), now) || null;
  }
  // 오늘 밤 이 골목의 진짜로 켠 불(테스트 매장 · 체험)에 [지금 갈게요]를 누르고 취소하지 않은 기기 수(시연 불은 안 셈) — 시연 불에 누른 본인에게는 null
  function alleyN(v) {
    const d = v && v.kind !== 'seed' ? db() : null; const g = d ? groupOf(v.area) : null;
    if (!g) return null;
    return d.prepare(`SELECT COUNT(DISTINCT dev_h) AS n FROM guest_visits WHERE biz_date = ? AND kind != 'seed' AND canceled_ms IS NULL AND area IN (${g.keys.map(() => '?').join(', ')})`).get(v.biz_date, ...g.keys).n;
  }
  const visitView = (v, now = realNow()) => (v ? {
    store: v.store || v.light, light: v.light, nm: v.nm, party: v.party, kind: v.kind,
    left_min: Math.max(0, Math.ceil((v.until_ms - now) / 60000)), arrived: v.arrived_ms != null, alley_n: alleyN(v),
  } : null);
  function comingOf(d, lightIds, now = realNow()) {
    const out = { teams: 0, people: 0, arrived: 0, window_min: Math.round(R.visitMs / 60000) };
    let people = 0;
    for (const id of lightIds) {
      for (const v of d.prepare('SELECT people, arrived_ms FROM guest_visits WHERE light = ? AND canceled_ms IS NULL AND until_ms > ?').all(id, now)) {
        if (v.arrived_ms != null) out.arrived++; else { out.teams++; people += Number(v.people) || 0; }
      }
    }
    out.people = Math.round(people);
    return out;
  }
  // 가게 번호 또는 불 번호 → 지금 켜진 불 한 줄
  function findLight(storeOrId) {
    const k = String(storeOrId ?? '');
    if (!k || k.length > 40) return null;
    return activeRows(ctx).find((r) => String(r.store ?? '') === k || r.id === k) || null;
  }

  // ── 지금 일대 사람 · 평소 이 시각 ──
  function wdHourOf(target) {
    const dongs = ctx.buildFile('livepop.json')?.dongs;
    if (!dongs) return null;
    const norm = (s) => String(s || '').replace(/\s/g, '');
    let code = [target.adm_cd, target.dong_cd].find((k) => k && dongs[k]) || null;
    if (!code && target.dong) {
      const cands = Object.keys(dongs).filter((k) => norm(dongs[k].nm) === norm(target.dong));
      code = cands.find((k) => norm(dongs[k].gu) === norm(target.gu)) || cands[0] || null;
    }
    return code ? dongs[code].wd_hour || null : null;
  }
  // 지금 그 일대 사람(90분 안의 값만) → {place, lvl, time, date, mid} | null
  async function liveNow(target) {
    if (typeof opts.liveNow === 'function') return opts.liveNow(target);
    if (!target?.place || typeof ctx.getLive !== 'function') return null;
    let lv;
    try { lv = await ctx.getLive(target); } catch { return null; }
    const p = lv?.ppltn;
    const m = p && /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(String(p.time || ''));
    if (!m || p.min == null || p.max == null || !p.lvl) return null;
    const at = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`);
    // 사장님 화면 줄(owner.js paintNow)과 같은 눈높이: 방금 받은 값은 진짜 시계 · 기록 파일 값은 서버 시각(시연 시계) · 90분 넘게 지났으면 '지금'이라고 못 함
    const ref = lv.src?.ppltn?.from !== 'live' ? clockMs() : Date.now();
    if (!(ref - at <= 90 * 60000) || ref - at < -15 * 60000) return null;
    return { place: target.place, lvl: p.lvl, time: String(p.time).slice(0, 16), date: `${m[1]}-${m[2]}-${m[3]}`, mid: (Number(p.min) + Number(p.max)) / 2 };
  }
  async function crowdOf(target, live) {
    if (typeof opts.crowdOf === 'function') return opts.crowdOf(target);
    const p = live === undefined ? await liveNow(target) : live;
    if (!p) return null;
    const date = p.date;
    const places = new Set(ctx.getTargets().map((t) => t.place).filter(Boolean));
    const byTime = new Map();
    for (let i = 0; i <= 15; i++) {
      const by = popOfDay(ctx, addDays(date, -i), places)?.get(target.place);
      if (by) for (const [k, v] of by) byTime.set(k, v);
    }
    const u = usualAt(byTime, p.time, wdHourOf(target));
    if (!u) return null;
    const mid = p.mid;
    const w = crowdWords(mid, u.usual, u.dayLabel, R.crowdBand);
    if (!w) return null;
    return { place: target.place, lvl: p.lvl, time: p.time, now: Math.round(mid), usual: Math.round(u.usual), pct: w.pct, word: w.word, basis: `대략 · ${u.basis}` };
  }

  // ── 지금 켜면 몇 명에게 보이나 ──
  function reachOf(d, groupKey, selfDevice, live, now = realNow()) {
    const n = groupKey ? d.prepare(`SELECT COUNT(*) AS n FROM (
      SELECT dev_h FROM guest_looks WHERE area = ? AND at_ms > ? UNION SELECT dev_h FROM guest_alley WHERE area = ?) WHERE dev_h != ?`)
      .get(groupKey, now - R.lookMs, groupKey, mac(selfDevice)).n : 0;
    return {
      n, enough: n >= R.reachMin, window_min: Math.round(R.lookMs / 60000), note: '최근 1시간 이 골목 지도를 본 손님 + 알림 켠 손님',
      area: live ? { place: live.place, about: Math.round(live.mid), words: peopleWords(live.mid), time: live.time } : null,
    };
  }

  // ── 가. 골목 불 알림 돌리기 ──
  async function tickAlley({ force = false } = {}) {
    const d = db();
    const out = { subs: 0, batches: 0, pushed: 0, failed: 0, skipped: {} };
    if (!d) return out;
    const skip = (k) => { out.skipped[k] = (out.skipped[k] || 0) + 1; };
    const subs = d.prepare('SELECT * FROM guest_alley ORDER BY created_ms').all();
    out.subs = subs.length;
    if (!subs.length) return out;
    const hour = new Date(clockMs() + KST_MS).getUTCHours();
    if (hour < R.quietBeforeHour) { out.skipped['조용한 시간'] = subs.length; return out; }
    const now = realNow();
    const biz = ctx.bizNow();
    const act = activeRows(ctx, biz);
    if (!act.length) return out;
    const pub = new Map(lightsView(ctx, {}).rows.map((r) => [r.id, r]));
    const byArea = new Map();
    for (const r of act) {
      if (r.kind === 'seed') continue;   // 미리 심은 시연 불은 안 알림([시연 다시 시작] 때 종을 켠 손님 모두에게 가고 하루 4번도 썼음) · 누가 그 불을 체험으로 켜면 kind 가 바뀌어 알림
      const p = pub.get(r.id);
      if (!p) continue;   // 목록에서 빠진 가게
      const t = Date.parse(r.lit_at_real || '') || 0;
      if (!byArea.has(r.area)) byArea.set(r.area, []);
      byArea.get(r.area).push({ id: r.id, t, nm: p.nm, kind: r.kind, test: !!p.test, until: r.until_hm || '23:00' });
    }
    const dayN = new Map();
    // 하루 4번은 진짜 날짜(아침 6시에 바뀜)로 셈 — 시연 시계는 같은 밤을 계속 돌아 그 날짜로 세면 '본선 내내 4번'이 됨
    const dayStart = Date.parse(`${ctx.businessDate()}T06:00:00+09:00`);
    for (const r of d.prepare('SELECT dev_h, COUNT(*) AS n FROM guest_alert_log WHERE at_ms >= ? GROUP BY dev_h').all(dayStart)) dayN.set(r.dev_h, r.n);
    let sends = 0;
    // 알림 구독(push_subs)은 기기 열쇠 원문이라 보낼 때만 HMAC 으로 맞춰 찾음(보낼 묶음이 있을 때 한 번)
    let subMap = null;
    const pushSubsOf = (devH) => {
      if (!subMap) {
        subMap = new Map();
        for (const ps of d.prepare('SELECT * FROM push_subs ORDER BY id').all()) { const h = mac(ps.device); if (!subMap.has(h)) subMap.set(h, []); subMap.get(h).push(ps); }
      }
      return subMap.get(devH) || [];
    };
    for (const s of subs) {
      const g = groupOf(s.area);
      if (!g) continue;
      const since = Math.max(Number(s.created_ms) || 0, Number(s.last_sent_ms) || 0);
      const news = g.keys.flatMap((k) => byArea.get(k) || []).filter((x) => x.t > since);
      if (!news.length) continue;
      if (!force && now - Math.min(...news.map((x) => x.t)) < R.gatherMs) { skip('묶는 중'); continue; }
      if (s.last_sent_ms && now - s.last_sent_ms < R.coolMs) { skip('30분 안'); continue; }
      if ((dayN.get(s.dev_h) || 0) >= R.dayCap) { skip('하루 4번 넘음'); continue; }
      if (sends >= R.sendCapPerTick) { skip('다음 번에'); continue; }
      const msg = alleyMessage(g.label, news, g.key);
      const at = ctx.kstIso(new Date(now));
      // 먼저 적어 둠(도중에 꺼져도 두 번 안 보냄)
      d.prepare('UPDATE guest_alley SET last_sent_ms = ? WHERE dev_h = ? AND area = ?').run(now, s.dev_h, s.area);
      const ins = d.prepare('INSERT INTO guest_alert_log (dev_h, area, biz_date, at, at_ms, n, n_test, title, body, url, pushed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
        .run(s.dev_h, g.key, biz, at, now, msg.n, msg.n_test, msg.title, msg.body, msg.url);
      dayN.set(s.dev_h, (dayN.get(s.dev_h) || 0) + 1);
      out.batches++;
      let ok = 0;
      if (ready()) {
        for (const sub of pushSubsOf(s.dev_h)) {
          sends++;
          const r = await send(d, sub, msg, { kind: 'guest_alley', demo: !!ctx.clock?.on, biz_date: biz, nowIso: at, log: ctx.log });
          if (r?.ok) { ok++; out.pushed++; } else out.failed++;
        }
      }
      if (ok) d.prepare('UPDATE guest_alert_log SET pushed = ? WHERE id = ?').run(ok, Number(ins.lastInsertRowid));
    }
    if (out.batches) ctx.log(`골목 불 알림 — 묶음 ${out.batches} · 푸시 성공 ${out.pushed} · 실패 ${out.failed}`);
    return out;
  }

  // ── 다. 지금 붐빔 알림(사장님 · 하룻밤 한 번) ──
  async function tickBusy({ force = false } = {}) {
    const d = db();
    const out = { owners: 0, sent: 0, failed: 0, skipped: {} };
    if (!d || !ready()) return out;
    const cm = clockMs();
    const k = new Date(cm + KST_MS); const min = k.getUTCHours() * 60 + k.getUTCMinutes();
    if (min < R.busyFromMin || min >= R.busyToMin) return out;
    if (inQuiet(new Date(cm))) return out;
    const now = realNow();
    if (!force && now - st.busyAt < R.busyEveryMs) return out;
    st.busyAt = now;
    const skip = (w) => { out.skipped[w] = (out.skipped[w] || 0) + 1; };
    const biz = ctx.bizNow();
    const idx = buildStoreIndex(ctx);
    const act = activeRows(ctx, biz);
    const litDev = new Set(act.map((r) => r.device).filter(Boolean));
    const litStore = new Set(act.map((r) => r.store).filter(Boolean).map(String));
    let owners = [];
    try { owners = d.prepare('SELECT device, store, area FROM owners').all(); } catch { owners = []; }
    const crowdMemo = new Map();
    for (const o of owners) {
      out.owners++;
      try {
        const areaKey = (o.store && idx.byId.get(String(o.store))?.area) || o.area || null;
        const target = areaKey ? ctx.findTarget(areaKey) : null;
        if (!target) { skip('골목 없음'); continue; }
        if (litDev.has(o.device) || (o.store && litStore.has(String(o.store)))) { skip('이미 켬'); continue; }
        if (d.prepare('SELECT 1 FROM nights WHERE device = ? AND biz_date = ?').get(o.device, biz)) { skip('오늘 밤 정함'); continue; }
        if (d.prepare("SELECT 1 FROM push_log WHERE device = ? AND biz_date = ? AND kind = 'busy_now'").get(o.device, biz)) { skip('오늘 보냄'); continue; }
        const n = d.prepare("SELECT COUNT(*) AS n FROM push_log WHERE device = ? AND biz_date = ? AND kind != 'test'").get(o.device, biz).n;
        if (!underCap(n)) { skip('하루 3번 넘음'); continue; }
        const subs = d.prepare("SELECT * FROM push_subs WHERE device = ? AND COALESCE(role, 'owner') = 'owner' ORDER BY id").all(o.device);
        if (!subs.length) { skip('알림 구독 없음'); continue; }
        if (!crowdMemo.has(target.key)) crowdMemo.set(target.key, await crowdOf(target));
        const c = crowdMemo.get(target.key);
        if (!c) { skip('평소 값 모름'); continue; }
        if (c.pct < R.busyPct || c.lvl === '여유') { skip('평소와 비슷'); continue; }
        const msg = {
          title: `지금 ${c.place} 일대에 사람이 평소보다 ${c.pct}% 많아요`,
          body: '오늘 밤 신호를 다시 봐 주세요. 일대 사람 수이고, 내 가게 매출 예측은 아니에요.',
          url: '/owner', tag: 'nh-busy',
        };
        const at = ctx.kstIso(new Date(now));
        for (const s of subs) {
          const r = await send(d, s, msg, { kind: 'busy_now', demo: !!ctx.clock?.on, biz_date: biz, nowIso: at, log: ctx.log });
          if (r?.ok) out.sent++; else out.failed++;
        }
      } catch (e) { skip('실패'); ctx.log(`지금 붐빔 알림 실패 ${String(o.device).slice(0, 6)} — ${e.message}`); }
    }
    if (out.sent || out.failed) ctx.log(`지금 붐빔 알림 — 보냄 ${out.sent} · 실패 ${out.failed}`);
    return out;
  }

  function clean(now = realNow()) {
    const d = db();
    if (!d || now - st.cleanAt < 3600000) return;
    st.cleanAt = now;
    try {
      d.prepare('DELETE FROM guest_visits WHERE at_ms < ?').run(now - 2 * 86400000);
      d.prepare('DELETE FROM guest_alert_log WHERE at_ms < ?').run(now - 2 * 86400000);
      d.prepare('DELETE FROM guest_looks WHERE at_ms < ?').run(now - 2 * 86400000);
    } catch { /* 다음 번에 */ }
  }

  async function tick(o = {}) {
    if (st.busy) return { busy: true };
    st.busy = true;
    const done = {};
    try {
      try { done.alley = await tickAlley(o); } catch (e) { ctx.log(`골목 불 알림 돌리기 실패 — ${e.message}`); done.alley_error = true; }
      try { done.busy = await tickBusy(o); } catch (e) { ctx.log(`지금 붐빔 알림 돌리기 실패 — ${e.message}`); done.busy_error = true; }
      clean();
    } finally { st.busy = false; }
    st.last = { at: ctx.kstIso(new Date(realNow())), ...done };
    return done;
  }

  // ── 길 ──
  const deviceOf = (v) => (typeof v === 'string' && DEVICE_RE.test(v) ? v : null);

  async function loopGet(req, res, q) {
    const d = db();
    if (!d) return noDb(res);
    // 기기 없이 부르면 '이 길이 있다'와 고를 수 있는 골목만(화면이 그리기 전에 한 번 물어봄 · 기기별 값 없음)
    if (!q.get('device')) return ctx.sendJson(res, 200, { ok: true, on: true, look: true, max: R.maxAlleys, alleys: alleys(), rule: { every_min: Math.round(R.coolMs / 60000), day_cap: R.dayCap, quiet: '밤 12시~오후 4시' } });
    const device = deviceOf(q.get('device'));
    if (!device) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const now = realNow();
    const after = Math.max(0, Math.floor(Number(q.get('after')) || 0));
    const labels = new Map(alleys().map((a) => [a.key, a.label]));
    const news = d.prepare('SELECT id, area, title, body, url, at FROM guest_alert_log WHERE dev_h = ? AND id > ? AND at_ms > ? ORDER BY id LIMIT 5')
      .all(mac(device), after, now - R.coolMs).map((r) => ({ ...r, label: labels.get(r.area) || r.area }));
    let role = null;
    try { role = d.prepare('SELECT role FROM push_subs WHERE device = ? ORDER BY id DESC LIMIT 1').get(device)?.role ?? null; } catch { role = null; }
    ctx.sendJson(res, 200, {
      ok: true, now: ctx.nowIso(), max: R.maxAlleys, alleys: alleys(), areas: myAreas(d, device), push_role: role, push_ready: ready(),
      news, visit: visitView(activeVisit(d, device, now), now),
      rule: { every_min: Math.round(R.coolMs / 60000), day_cap: R.dayCap, quiet: '밤 12시~오후 4시' },
    });
  }

  async function alleyPost(req, res) {
    const d = db();
    if (!d) return noDb(res);
    if (!postOk(req, res)) return;
    if (limited(ctx, res, req, 'guest-alley', 150)) return;
    const b = await ctx.readBody(req, 1024);
    const device = deviceOf(b.device);
    if (!device) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const g = groupOf(typeof b.area === 'string' ? b.area.slice(0, 40) : '');
    if (!g) return bad(res, '모르는 골목이에요', 404);
    const wait = limiterOf(ctx).take(`guest-alley-d|${device}`, 20, WIN_10MIN);
    if (wait) return tooMany(ctx, res, wait);
    const on = b.on !== false;
    if (on) {
      const mine = myAreas(d, device);
      if (!mine.includes(g.key)) {
        if (mine.length >= R.maxAlleys) return bad(res, `골목은 ${R.maxAlleys}곳까지 켤 수 있어요. 다른 골목 알림을 끄고 다시 눌러 주세요.`, 409, { why: 'max_alleys', areas: mine });
        if (d.prepare('SELECT COUNT(*) AS n FROM guest_alley').get().n >= R.totalAlleyRows) return ctx.sendJson(res, 503, { error: '지금은 알림을 더 켤 수 없어요. 잠시 뒤 다시 해 주세요.' });
        const now = realNow();
        d.prepare('INSERT OR IGNORE INTO guest_alley (dev_h, area, created_at, created_ms, last_sent_ms) VALUES (?, ?, ?, ?, 0)').run(mac(device), g.key, ctx.kstIso(new Date(now)), now);
        ctx.log(`골목 불 알림 켬 ${g.key} · ${device.slice(0, 6)}`);
      }
    } else {
      d.prepare('DELETE FROM guest_alley WHERE dev_h = ? AND area = ?').run(mac(device), g.key);
    }
    ctx.sendJson(res, 200, { ok: true, on, area: g.key, label: g.label, areas: myAreas(d, device), waiting: waitingOf(d, g.key), max: R.maxAlleys });
  }

  async function lookPost(req, res) {
    const d = db();
    if (!d) return noDb(res);
    if (!postOk(req, res)) return;
    // 8765 안쪽 요청(중계를 안 거침)은 무대 · 촬영 · 점검 화면이라 안 셈 — 시험 포트는 셈
    const remote = String(req.socket?.remoteAddress || '');
    const inner = ctx.PORT === 8765 && !clientIp(req) && (!remote || /^(127\.|::1$|::ffff:127\.)/.test(remote));
    const b = await ctx.readBody(req, 512);
    const device = deviceOf(b.device); const vid = deviceOf(b.vid);
    if (!device && !vid) return bad(res, '기기 값(device 또는 vid · 22자)이 필요해요');
    const g = groupOf(typeof b.area === 'string' ? b.area.slice(0, 40) : '');
    if (!g) return bad(res, '모르는 골목이에요', 404);
    if (inner) return ctx.sendJson(res, 200, { ok: true, counted: false });
    if (limited(ctx, res, req, 'guest-look', 600)) return;
    const key = device ? mac(device) : macVid(vid);
    if (limiterOf(ctx).take(`guest-look-d|${key}`, 60, WIN_10MIN)) return ctx.sendJson(res, 200, { ok: true, counted: false });
    if (device && vid) d.prepare('UPDATE OR REPLACE guest_looks SET dev_h = ? WHERE dev_h = ?').run(key, macVid(vid));   // 방문 번호로 세던 줄을 기기 열쇠 쪽으로(한 사람이 둘로 안 세어지게)
    const now = realNow();
    const had = d.prepare('SELECT 1 FROM guest_looks WHERE dev_h = ? AND area = ?').get(key, g.key);
    if (!had && d.prepare('SELECT COUNT(*) AS n FROM guest_looks').get().n >= R.lookRows) return ctx.sendJson(res, 200, { ok: true, counted: false });
    d.prepare('INSERT INTO guest_looks (dev_h, area, at_ms) VALUES (?, ?, ?) ON CONFLICT (dev_h, area) DO UPDATE SET at_ms = excluded.at_ms').run(key, g.key, now);
    ctx.sendJson(res, 200, { ok: true, counted: true });
  }

  async function visitPost(req, res) {
    const d = db();
    if (!d) return noDb(res);
    if (!postOk(req, res)) return;
    if (limited(ctx, res, req, 'guest-visit', 150)) return;
    const b = await ctx.readBody(req, 1024);
    const device = deviceOf(b.device);
    if (!device) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const party = Object.prototype.hasOwnProperty.call(PARTY, String(b.party)) ? String(b.party) : null;
    if (!party) return bad(res, "인원(party)은 '1' · '2' · '3-4' · '5+' 가운데 하나예요");
    const light = findLight(b.store);
    if (!light) return bad(res, '지금은 불이 꺼져 있어요. 지도를 새로고침해 주세요.', 404, { why: 'not_lit' });
    const wait = limiterOf(ctx).take(`guest-visit-d|${device}`, 8, WIN_10MIN);
    if (wait) return tooMany(ctx, res, wait);
    const now = realNow();
    const biz = ctx.bizNow();
    const pub = lightsView(ctx, {}).rows.find((r) => r.id === light.id) || null;
    const nm = pub?.nm || '가게';
    const kind = light.kind === 'real' ? (pub?.test ? 'test' : 'real') : light.kind;   // real · test · trial · seed
    const had = activeVisit(d, device, now);
    let moved = false;
    if (had && had.light === light.id && had.arrived_ms == null) {
      d.prepare('UPDATE guest_visits SET party = ?, people = ?, until_ms = ? WHERE id = ?').run(party, PARTY[party], now + R.visitMs, had.id);
    } else {
      if (d.prepare('SELECT COUNT(*) AS n FROM guest_visits WHERE biz_date = ?').get(biz).n >= R.visitsPerDay) return ctx.sendJson(res, 503, { error: '지금은 더 받을 수 없어요. 잠시 뒤 다시 해 주세요.' });
      if (d.prepare('SELECT COUNT(*) AS n FROM guest_visits WHERE light = ? AND canceled_ms IS NULL AND until_ms > ?').get(light.id, now).n >= R.visitsPerLight) return tooMany(ctx, res, 60);
      if (had) { d.prepare('UPDATE guest_visits SET canceled_ms = ? WHERE id = ?').run(now, had.id); moved = had.light !== light.id; }
      d.prepare(`INSERT INTO guest_visits (dev_h, light, store, area, kind, nm, party, people, biz_date, at, at_ms, until_ms, canceled_ms, arrived_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`)
        .run(mac(device), light.id, light.store ?? null, light.area, kind, nm, party, PARTY[party], biz, ctx.kstIso(new Date(now)), now, now + R.visitMs);
      ctx.log(`지금 갈게요 ${light.area} · ${kind} · ${PARTY_WORD[party]} · ${device.slice(0, 6)}`);
    }
    const note = kind === 'seed' ? '시연용 불이라 실제 가게에는 전해지지 않아요.'
      : kind === 'trial' ? '체험으로 켠 불이라 실제 가게에는 전해지지 않아요.'
      : kind === 'test' ? '테스트 매장 사장님께 몇 분이 오시는지만 보여요. 예약 확정이 아니에요.'
        : '사장님께 몇 분이 오시는지만 보여요. 예약 확정이 아니에요.';
    ctx.sendJson(res, 200, { ok: true, visit: visitView(activeVisit(d, device, now), now), moved, moved_from: moved ? had.nm : null, kind, note, coming: comingOf(d, [light.id], now) });
  }

  async function visitCancel(req, res) {
    const d = db();
    if (!d) return noDb(res);
    if (!postOk(req, res)) return;
    if (limited(ctx, res, req, 'guest-visit', 150)) return;
    const b = await ctx.readBody(req, 1024);
    const device = deviceOf(b.device);
    if (!device) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const now = realNow();
    const r = d.prepare('UPDATE guest_visits SET canceled_ms = ? WHERE dev_h = ? AND canceled_ms IS NULL AND until_ms > ?').run(now, mac(device), now);
    ctx.sendJson(res, 200, { ok: true, canceled: Number(r.changes) });
  }

  async function visitArrive(req, res) {
    const d = db();
    if (!d) return noDb(res);
    if (!postOk(req, res)) return;
    if (limited(ctx, res, req, 'guest-visit', 150)) return;
    const b = await ctx.readBody(req, 1024);
    const device = deviceOf(b.device);
    if (!device) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const now = realNow();
    const v = activeVisit(d, device, now);
    const k = String(b.store ?? '');
    if (!v || (k && k !== String(v.store ?? '') && k !== v.light)) return ctx.sendJson(res, 200, { ok: true, arrived: false });
    if (v.arrived_ms == null) d.prepare('UPDATE guest_visits SET arrived_ms = ? WHERE id = ?').run(now, v.id);
    ctx.sendJson(res, 200, { ok: true, arrived: true, first: v.arrived_ms == null });
  }

  async function ownerGet(req, res, q) {
    const d = db();
    if (!d) return noDb(res);
    const device = deviceOf(q.get('device'));
    if (!device) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const now = realNow();
    let own = null;
    try { own = d.prepare('SELECT store, area FROM owners WHERE device = ?').get(device) || null; } catch { own = null; }
    const idx = buildStoreIndex(ctx);
    // 내 불 = 이 기기가 켠 불 · 내 가게로 등록한 가게의 불
    const all = activeRows(ctx).filter((r) => r.device === device || (own?.store && String(r.store ?? '') === String(own.store)));
    // 화면이 보고 있는 골목(label)이 먼저 — 성수에서 1분 체험을 한 기기가 사당1동 예시를 보는데 성수 사람 수가 나오던 것(12/19)
    //   label 이 없으면 등록한 가게의 골목 → 등록 없이 켠 진짜 불의 골목(체험 불로는 골목을 짐작하지 않음)
    const label = String(q.get('label') || '').trim().slice(0, 40);
    const areaKey = (label && ctx.getTargets().find((t) => t.label === label)?.key)
      || (own?.store && idx.byId.get(String(own.store))?.area) || own?.area || all.find((r) => r.kind === 'real')?.area || ctx.targetKey(q) || null;
    const target = areaKey ? ctx.findTarget(areaKey) : null;
    if (!target) return ctx.sendJson(res, 200, { ok: true, area: null, label: null, lit: false, waiting: 0, coming: comingOf(d, [], now), crowd: null, reach: null });
    const g = groupOf(target.key);
    // 답의 모든 값은 이 골목 것만 — 다른 골목에 켠 불은 빼고 · 진짜 불이 있으면 체험 불에 온 손님을 내 손님으로 안 셈
    const here = all.filter((r) => (g ? g.keys : [target.key]).includes(r.area)); const real = here.filter((r) => r.kind === 'real');
    const mine = real.length ? real : here;
    let live = null; let crowd = null;
    try { live = await liveNow(target); } catch { live = null; }
    try { crowd = await crowdOf(target, live); } catch { crowd = null; }
    ctx.sendJson(res, 200, {
      ok: true, area: target.key, label: target.label, lit: mine.length > 0,
      waiting: g ? waitingOf(d, g.key) : 0, coming: comingOf(d, mine.map((r) => r.id), now), crowd,
      reach: reachOf(d, g ? g.key : null, device, live, now),
    });
  }

  async function opsGet(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const d = db();
    if (!d) return noDb(res);
    const biz = ctx.bizNow();
    const one = (sql, ...a) => d.prepare(sql).get(...a).n;
    ctx.sendJson(res, 200, {
      ok: true, biz_date: biz, tick: { on: st.on, last: st.last },
      alley: {
        devices: one('SELECT COUNT(DISTINCT dev_h) AS n FROM guest_alley'), subs: one('SELECT COUNT(*) AS n FROM guest_alley'),
        by_area: Object.fromEntries(d.prepare('SELECT area, COUNT(*) AS n FROM guest_alley GROUP BY area').all().map((r) => [r.area, r.n])),
        batches_today: one('SELECT COUNT(*) AS n FROM guest_alert_log WHERE biz_date = ?', biz),
        pushed_today: one('SELECT COUNT(*) AS n FROM guest_alert_log WHERE biz_date = ? AND pushed > 0', biz),
      },
      looks_60min: one('SELECT COUNT(DISTINCT dev_h) AS n FROM guest_looks WHERE at_ms > ?', realNow() - R.lookMs),
      visits: {
        today: one('SELECT COUNT(*) AS n FROM guest_visits WHERE biz_date = ? AND canceled_ms IS NULL', biz),
        canceled_today: one('SELECT COUNT(*) AS n FROM guest_visits WHERE biz_date = ? AND canceled_ms IS NOT NULL', biz),
        arrived_today: one('SELECT COUNT(*) AS n FROM guest_visits WHERE biz_date = ? AND arrived_ms IS NOT NULL', biz),
        by_kind: Object.fromEntries(d.prepare('SELECT kind, COUNT(*) AS n FROM guest_visits WHERE biz_date = ? AND canceled_ms IS NULL GROUP BY kind').all(biz).map((r) => [r.kind, r.n])),
      },
      busy_today: one("SELECT COUNT(*) AS n FROM push_log WHERE biz_date = ? AND kind = 'busy_now'", biz),
    });
  }

  async function opsTick(req, res) {
    if (!guardOps(ctx, req, res)) return;
    ctx.sendJson(res, 200, { ok: true, ...(await tick({ force: true })) });
  }

  function start() {
    const want = (ctx.PORT === 8765 && !envOf('NH_NO_SCHED')) || envOf('NH_GUEST_TICK') === '1';
    if (!want || !ctx.db) return false;
    st.on = true;
    st.timer = setInterval(() => { tick().catch((e) => ctx.log(`손님 고리 tick 실패: ${e.message}`)); }, R.tickMs);
    st.timer.unref?.();
    ctx.log(`손님 고리 켬 — 골목 불 알림 · 지금 붐빔 알림 · ${R.tickMs / 1000}초마다 확인`);
    return true;
  }
  function stop() { if (st.timer) clearInterval(st.timer); st.timer = null; st.on = false; }

  const routes = [
    ['GET', /^\/api\/guest\/loop$/, loopGet],
    ['POST', /^\/api\/guest\/alley$/, alleyPost],
    ['POST', /^\/api\/guest\/look$/, lookPost],
    ['POST', /^\/api\/guest\/visit$/, visitPost],
    ['POST', /^\/api\/guest\/visit\/cancel$/, visitCancel],
    ['POST', /^\/api\/guest\/visit\/arrive$/, visitArrive],
    ['GET', /^\/api\/guest\/owner$/, ownerGet],
    ['GET', /^\/api\/ops\/guest$/, opsGet],
    ['POST', /^\/api\/ops\/guest-tick$/, opsTick],
  ];
  return { routes, tick, tickAlley, tickBusy, start, stop, crowdOf, rule: R };
}

// 8765(공개 서버)에서는 .env 또는 명령에 NH_GUEST_LOOP=1 이 있을 때만 붙음(길 · 표 · 타이머 모두) — 시험 포트는 늘 붙음
//   스위치가 꺼진 서버는 GET /api/guest/loop 하나만 {on:false} 로 답함(표 · 타이머 · 다른 길 없음) → 화면 조각(lib/guest-loop.js)은 아무것도 그리지 않고 콘솔에 404 도 안 남음
export const guestLoopOn = (port, ENV = {}, penv = process.env) => Number(port) !== 8765 || (penv.NH_GUEST_LOOP ?? ENV.NH_GUEST_LOOP) === '1';

export default (ctx) => {
  if (!guestLoopOn(ctx.PORT, ctx.ENV)) {
    ctx.log('손님 고리 끔 — 8765 는 NH_GUEST_LOOP=1 일 때만 붙어요');
    return [['GET', /^\/api\/guest\/loop$/, async (req, res) => ctx.sendJson(res, 200, { ok: true, on: false })]];
  }
  const g = createGuestLoop(ctx);
  ctx.guestLoop = g;
  g.start();
  return g.routes;
};
