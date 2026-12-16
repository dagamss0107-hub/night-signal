// 시연 시계 · 한국 시각 도우미 — 서버와 브라우저가 같이 import 해요(node: 모듈 안 씀)
// 파일 읽기 · 네트워크 · 전역 상태 없음. 시계 상태는 createClock 이 돌려준 객체 안에만 있어요.

const KST_MS = 9 * 3600 * 1000;
const MIN = 60 * 1000;
const DOWS = ['월', '화', '수', '목', '금', '토', '일'];
const pad = (n) => String(n).padStart(2, '0');

// Date · ISO 문자열 · 밀리초 아무거나 받아 Date 로
function toDate(d) {
  if (d instanceof Date) return d;
  if (d == null) return new Date();
  return new Date(d);
}

// 한국 시각의 '벽시계' 값(UTC 칸에 한국 시각을 담은 Date)
const wall = (d) => new Date(toDate(d).getTime() + KST_MS);

// 'YYYY-MM-DD'(한국 달력)
function ymdOf(ms) {
  const k = new Date(ms + KST_MS);
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`;
}

// 한국 시각 ISO — '2026-12-18T21:30:00+09:00'
export function kstIso(d) {
  const k = wall(d);
  return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())}`
    + `T${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}:${pad(k.getUTCSeconds())}+09:00`;
}

// 한국 달력 날짜
export function kstDate(d) {
  return ymdOf(toDate(d).getTime());
}

// 밤 장사 날짜 — 새벽 6시 전은 전날 밤으로 쳐요(server-ref businessDate 와 같은 경계)
export function bizDate(d) {
  return ymdOf(toDate(d).getTime() - 6 * 3600 * 1000);
}

// 지하철 운행일 — 새벽 4시 전은 전날 운행으로 쳐요(24:xx 막차가 전날 표에 있음)
export function serviceDay(d) {
  return ymdOf(toDate(d).getTime() - 4 * 3600 * 1000);
}

// 요일 글자('월'~'일') — 한국 달력 기준
export function dowKst(d) {
  return DOWS[(wall(d).getUTCDay() + 6) % 7];
}

// 'YYYY-MM-DD' 의 요일 글자(밤 장사 날짜의 요일을 낼 때)
export function dowOfDate(ymd) {
  const [y, m, dd] = String(ymd).split('-').map(Number);
  return DOWS[(new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7];
}

// 'YYYY-MM-DD' ± n일
export function addDays(ymd, n) {
  const [y, m, dd] = String(ymd).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

// 'HH:MM'(24:xx 허용) → 분. 형식이 틀리면 null
export function hmToMin(hm) {
  const m = String(hm ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]); const mi = Number(m[2]);
  if (h > 47 || mi > 59) return null;
  return h * 60 + mi;
}

// 분 → 'HH:MM'(24 넘으면 24:xx 그대로)
export function minToHm(min) {
  const v = Math.max(0, Math.round(min));
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
}

// 그 밤(밤 장사 날짜 0시)부터 지난 분 — 00:30 은 24:30(=1470분)으로 셈
function nightMinutes(nowDate) {
  const ms = toDate(nowDate).getTime();
  const base = Date.parse(`${bizDate(ms)}T00:00:00+09:00`);
  return (ms - base) / MIN;
}

// 가게 마감 · 막차 같은 'HH:MM' 까지 남은 분(내림 · 지났으면 음수)
// 24:22 처럼 24 넘는 값은 다음 날 새벽, 06시 전으로 적힌 값(01:30)도 새벽으로 봐요
export function minutesLeft(untilHm, nowDate) {
  let u = hmToMin(untilHm);
  if (u == null) return null;
  if (u < 6 * 60) u += 24 * 60;
  return Math.floor(u - nightMinutes(nowDate));
}

// 방금 켠 불인지(켠 뒤 min 분 안) — 시계가 바뀐 직후 1분 앞선 기록도 방금으로 봐요
export function isJustLit(litIso, nowDate, min = 10) {
  const lit = Date.parse(litIso);
  if (!Number.isFinite(lit)) return false;
  const diff = toDate(nowDate).getTime() - lit;
  return diff >= -MIN && diff < min * MIN;
}

// ISO 시각을 min 분 옮긴 한국 시각 ISO
export function shiftIso(iso, min) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return kstIso(new Date(t + Number(min || 0) * MIN));
}

// 시연 시각이 그 밤의 limit(기본 22:30)을 넘었는지 — 넘었으면 앵커를 되감을 때
export function needRewind(nowDate, limitHm = '22:30') {
  const lim = hmToMin(limitHm);
  if (lim == null) return false;
  return nightMinutes(nowDate) > lim;
}

// 시연 시계 — 켜면 앵커(실제 시각 ↔ 시연 시각)부터 1배속으로 흘러요
// realNow 는 시험에서 실제 시각을 바꿔 끼울 때만 넘겨요
export function createClock({
  on = false,
  anchorReal = Date.now(),
  anchorDemo = '2026-12-18T21:30:00+09:00',
  realNow = () => Date.now(),
} = {}) {
  let isOn = !!on;
  let aReal = Number(anchorReal);
  let aDemo = Date.parse(anchorDemo);
  if (!Number.isFinite(aReal)) aReal = realNow();
  if (!Number.isFinite(aDemo)) throw new Error(`시연 시각 형식이 틀려요: ${anchorDemo}`);

  const clock = {
    now() { return new Date(realNow() + (isOn ? aDemo - aReal : 0)); },
    nowIso() { return kstIso(clock.now()); },
    setAnchor(realMs = realNow(), demoIso = anchorDemo) {
      const d = Date.parse(demoIso);
      if (!Number.isFinite(d)) throw new Error(`시연 시각 형식이 틀려요: ${demoIso}`);
      aReal = Number.isFinite(Number(realMs)) ? Number(realMs) : realNow();
      aDemo = d;
      return clock;
    },
    setOn(v) { isOn = !!v; return clock; },
    get on() { return isOn; },
    get offsetMs() { return isOn ? aDemo - aReal : 0; },
    get anchor() { return { real: aReal, demo: kstIso(new Date(aDemo)) }; },
    // 상태 저장용(kv 'demo' 에 그대로 넣었다 createClock 에 다시 넘기면 돼요)
    toJSON() { return { on: isOn, anchorReal: aReal, anchorDemo: kstIso(new Date(aDemo)) }; },
  };
  return clock;
}

export { DOWS };
