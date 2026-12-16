// 알림 보낼지 정하는 규칙 — 순수 함수(파일 읽기 · 네트워크 · 전역 상태 없음)
// 기준 = plan-v2-1214.json plan.alerts '오늘 밤 신호' · '공통 규칙'

const KST_MS = 9 * 3600 * 1000;
const DOWS = ['월', '화', '수', '목', '금', '토', '일'];

export const ALERT_RULE = {
  always: ['금', '토'], // 늘 보내는 요일
  iLow: 0.9, // 자르기 전 I 가 이보다 낮거나
  iHigh: 1.1, // 이보다 높으면 '평소와 다름'
  coldTemp: -5,
  eventKm: 2,
  eventFrom: '21:00', // 이 사이에 끝나는 행사(21~23시 = 21:00 ~ 23:59)
  eventTo: '23:59',
  quiet: ['22:30', '10:00'], // 조용한 시간(보내지 않음)
  cap: 3, // 사장님 하루 최대
};

const hmMin = (hm) => {
  const m = String(hm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
function normDow(dow) {
  if (typeof dow === 'number' && dow >= 0 && dow <= 6) return DOWS[dow];
  const s = String(dow ?? '').trim().replace(/요일$/, '');
  return DOWS.includes(s) ? s : null;
}
const pct = (x) => {
  const p = Math.round((x - 1) * 100);
  return p > 0 ? `+${p}%` : `−${Math.abs(p)}%`;
};

// 2km 안 · 21~23시에 끝나는 행사
export function eventsEndingTonight(events, { maxKm = ALERT_RULE.eventKm, fromHm = ALERT_RULE.eventFrom, toHm = ALERT_RULE.eventTo } = {}) {
  const from = hmMin(fromHm); const to = hmMin(toHm);
  return (events || []).filter((e) => {
    const end = hmMin(e?.end_hm);
    return end != null && Number(e.dist_km) <= maxKm && end >= from && end <= to;
  });
}

// 18:00 '오늘 밤 신호' 알림을 보낼지
// 금 · 토는 늘 · 일~목은 매일 받기 · 사람 0.9 밑 / 1.1 위 · 21~23시 비 · 눈 · 영하 5도 · 2km 안 21~23시에 끝나는 행사 · 같이 여는 날 중 하나일 때만
export function shouldSend18({ dow, I_raw = null, weather = null, events = [], promiseDay = false, daily = false } = {}) {
  const d = normDow(dow);
  if (ALERT_RULE.always.includes(d)) return { send: true, why: '금 · 토는 늘 보내요', reasons: ['weekend'] };
  const reasons = []; const why = [];
  if (daily) { reasons.push('daily'); why.push('매일 받기를 켜셨어요'); }
  const ir = Number(I_raw);
  if (I_raw != null && Number.isFinite(ir) && (ir < ALERT_RULE.iLow || ir > ALERT_RULE.iHigh)) {
    reasons.push('people'); why.push(`골목 사람이 평소보다 ${pct(ir)}`);
  }
  if (weather?.rainOrSnow21_23) { reasons.push('rain'); why.push('21~23시 비 · 눈 예보'); }
  const t = weather?.tempMin;
  if (t != null && Number.isFinite(Number(t)) && Number(t) <= ALERT_RULE.coldTemp) { reasons.push('cold'); why.push('영하 5도 이하'); }
  const evs = eventsEndingTonight(events);
  if (evs.length) { reasons.push('event'); why.push(`2km 안 ${evs[0].title} ${evs[0].end_hm} 끝${evs.length > 1 ? ` 외 ${evs.length - 1}건` : ''}`); }
  if (promiseDay) { reasons.push('promise'); why.push('같이 여는 날'); }
  if (!reasons.length) return { send: false, why: `평소와 비슷한 ${d ?? ''}요일이라 보내지 않아요`.replace(' 요일', ' 날'), reasons };
  return { send: true, why: why.join(' · '), reasons };
}

// 한국 시각 분(0~1439)
function kstMinutes(nowDate) {
  const t = nowDate instanceof Date ? nowDate.getTime() : new Date(nowDate ?? Date.now()).getTime();
  const k = new Date(t + KST_MS);
  return k.getUTCHours() * 60 + k.getUTCMinutes();
}

// 조용한 시간(22:30 ~ 다음 날 10:00)인지
export function inQuiet(nowDate, [fromHm, toHm] = ALERT_RULE.quiet) {
  const m = kstMinutes(nowDate);
  const from = hmMin(fromHm); const to = hmMin(toHm);
  return from > to ? m >= from || m < to : m >= from && m < to;
}

// 오늘 보낸 수가 하루 최대보다 적은지
export function underCap(countToday, cap = ALERT_RULE.cap) {
  return (Number(countToday) || 0) < cap;
}
