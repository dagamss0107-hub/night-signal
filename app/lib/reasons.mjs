// 근거 문장 틀 — AI 안 씀. 숫자만 끼워 넣어요(발표: "숫자는 공개된 식, 문장은 틀")
// 파일 읽기 · 네트워크 · 전역 상태 없음

const MINUS = '−'; // 화면 글 빼기 표시(U+2212)

// ─── 숫자 글 ─────────────────────────────────────────────
// 218,161원
export function won(v) {
  if (v == null || !Number.isFinite(Number(v))) return '?원';
  const n = Math.round(Number(v));
  return `${n < 0 ? MINUS : ''}${Math.abs(n).toLocaleString('en-US')}원`;
}
// 부호 붙은 원(+81,805원 · −16,125원)
export function wonSigned(v) {
  const n = Math.round(Number(v));
  return n > 0 ? `+${won(n)}` : won(n);
}
// 만 원 단위 한 자리(218,161 → '21.8만' · 60,000 → '6만' · 8,875 → '0.9만')
export function man(v) {
  if (v == null || !Number.isFinite(Number(v))) return '?';
  const t = Math.round(Math.abs(Number(v)) / 1000) / 10;
  const s = Number.isInteger(t) ? String(t) : t.toFixed(1);
  return `${Number(v) < 0 && t !== 0 ? MINUS : ''}${s}만`;
}
export function manSigned(v) {
  const s = man(v);
  return Number(v) > 0 && s !== '0만' ? `+${s}` : s;
}
// 알림용 짧은 만(1만 넘으면 정수 · 안 되면 한 자리) — +8만 · −2만 · +0.9만
export function manShort(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '?';
  const a = Math.abs(n);
  const t = a >= 10000 ? Math.round(a / 10000) : Math.round(a / 1000) / 10;
  const sign = t === 0 ? '' : n < 0 ? MINUS : '+';
  return `${sign}${t}만`;
}
// 재료비 같은 비율 글: 0.35 → '35' · 0.407 → '40.7'(소수 한 자리까지)
export function rateText(x) {
  const v = Math.round(Number(x) * 1000) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}
// 1.0857 → '+9%' · 0.92 → '−8%'
export function pctText(x) {
  const p = Math.round((Number(x) - 1) * 100);
  return p > 0 ? `+${p}%` : p < 0 ? `${MINUS}${Math.abs(p)}%` : '0%';
}

// ─── 시각 글 ─────────────────────────────────────────────
// 22 → '밤 10시' · 24 → '밤 12시' · 25 → '새벽 1시'
export function hourText(h) {
  const n = Number(h);
  if (!Number.isFinite(n)) return '?시';
  const hh = Math.floor(n);
  const mm = Math.round((n - hh) * 60);
  const tail = mm ? ` ${mm}분` : '';
  if (hh >= 25) return `새벽 ${hh - 24}시${tail}`;
  if (hh >= 21) return `밤 ${hh - 12}시${tail}`;
  if (hh >= 18) return `저녁 ${hh - 12}시${tail}`;
  if (hh >= 12) return `오후 ${hh === 12 ? 12 : hh - 12}시${tail}`;
  if (hh >= 6) return `오전 ${hh}시${tail}`;
  return `새벽 ${hh}시${tail}`;
}
// 'HH:MM'(24:xx 허용) → '밤 10시' · '밤 10시 30분' · '새벽 1시'
export function hmText(hm) {
  const m = String(hm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(hm ?? '');
  let h = Number(m[1]);
  if (h < 6) h += 24; // 새벽에 끝나는 행사 · 막차
  return hourText(h + Number(m[2]) / 60);
}
// 수집 시각(ISO '2026-12-18T16:00:02.3+09:00' 꼴) → '12/18 오후 4시' · '12/18 오후 4시 30분'(12/18 처음 온 사람 길 점검 · '12-18 16:00' 이 기계 글로 읽힘)
export function tsText(ts) {
  const m = String(ts ?? '').match(/^\d{4}-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return '';
  return `${Number(m[1])}/${Number(m[2])} ${hourText(Number(m[3]) + Number(m[4]) / 60)}`;
}
// 'HH:MM'(24:xx 허용) → 시계 글 '0:22' · '23:50'(24 넘으면 0시부터)
export function clockText(hm) {
  const m = String(hm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(hm ?? '');
  return `${Number(m[1]) % 24}:${m[2]}`;
}
const hmMin = (hm) => {
  const m = String(hm ?? '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// 추정매출 업종 → 화면 짧은 이름
const IND_SHORT = {
  한식음식점: '한식', 중식음식점: '중식', 일식음식점: '일식', 양식음식점: '양식', 제과점: '제과',
  패스트푸드점: '패스트푸드', 치킨전문점: '치킨', 분식전문점: '분식', '호프-간이주점': '호프', '커피-음료': '카페',
};
export const indShort = (ind) => IND_SHORT[ind] || (ind ? String(ind) : '외식');

const SRC_TEXT = {
  alley: '골목 평균 · 2025',
  food_total: '골목 외식 전체 평균 · 2025',
};

// 걷는 분(직선 × 1.3 ÷ 분당 67m · 5분 단위 반올림 · 막차 기획 F09 와 같은 식)
export function walkMinutes(distKm) {
  const m = Number(distKm) * 1000;
  if (!Number.isFinite(m) || m <= 0) return null;
  return Math.max(5, Math.round((m * 1.3) / 67 / 5) * 5);
}
// 거리 글: 1km 까지 '94m' · 넘으면 '1.2km'
function distText(km) {
  const d = Number(km);
  if (!Number.isFinite(d)) return '';
  if (d <= 1) return `${Math.round(d * 1000)}m`;
  return `${d.toFixed(1)}km`;
}

// ─── 근거 3줄 ────────────────────────────────────────────
// ① '{골목} {업종} 평소 {요일} 밤 한 시간 {B}원({출처})'
export function line1({ area, ind, dow, B }) {
  const what = B.source === 'food_total' ? '외식 전체' : indShort(ind);
  const src = B.source === 'owner'
    ? `사장님 평일 숫자 ${man(B.M)} 원 × ${dow}요일 ${Number(B.r).toFixed(2)}배`
    : SRC_TEXT[B.source] || '골목 평균';
  return `${area} ${what} 평소 ${dow}요일 밤 한 시간 ${man(B.value)} 원(${src})`;
}

// 오늘 밤 사람 글(평소와 비슷 · +12% · −8% · 기준만)
function peopleText(I, dow) {
  if (I.mode === 'forecast') {
    if (I.raw >= 0.95 && I.raw <= 1.05) return '평소와 비슷';
    const clip = I.clipped ? `(계산은 ${I.value.toFixed(2)}배까지만)` : '';
    return `${pctText(I.raw)}${clip}`;
  }
  if (I.mode === 'none') return `평소 ${dow}요일 기준(실시간 인구 자료가 없는 골목)`;
  // 평일 기록은 찼는데 오늘 저녁 6시 예측만 아직이면 그렇게 적음(12/17 · '3밤 · 2밤부터 비교'로 앞뒤가 안 맞던 글)
  if ((I.nights ?? 0) >= 2) return `평소 ${dow}요일 기준(저녁 6시 예측이 오면 비교)`;
  return `평소 ${dow}요일 기준(평일 기록 ${I.nights ?? 0}밤 · 2밤부터 비교)`;
}
function weatherText(W) {
  return (W?.reasons || []).map((r) => ` · ${r}`).join('');
}
// ② '오늘 밤 사람 {평소와 비슷 | +12% | −8%}{ · 비 예보}'
export function line2({ I, W, dow }) {
  return `오늘 밤 사람 ${peopleText(I, dow)}${weatherText(W)}`;
}
// ③ '{E} × (1 − 재료비 {p}%) − 더 여는 데 드는 돈 {cost} = {profit}'
export function line3({ E, ingredient, cost, profit }) {
  const p = rateText(ingredient);
  return `${man(E)} 원 × (1 ${MINUS} 재료비 ${p}%) ${MINUS} 더 여는 데 드는 돈 ${man(cost)} 원 = ${manSigned(profit)} 원`;
}

// 오늘 차이 줄(자르기 전 I 로) — 알림 본문 · 화면 위 한 줄
export function diffLine({ I, dow }) {
  if (I.mode !== 'forecast') return `평소 ${dow}요일 기준`;
  if (I.raw >= 0.95 && I.raw <= 1.05) return `평소 ${dow}요일과 비슷`;
  return `골목 사람이 평소 ${dow}요일보다 ${pctText(I.raw)}`;
}

// 2km 안 · 저녁 7시 뒤 끝나는 행사 줄(곱하지 않음)
export function nightEvents(events, { maxKm = 2, fromHm = '19:00' } = {}) {
  const from = hmMin(fromHm);
  return (events || [])
    .filter((e) => e && e.title && Number(e.dist_km) <= maxKm)
    .map((e) => {
      let end = hmMin(e.end_hm);
      if (end != null && end < 6 * 60) end += 24 * 60; // 새벽에 끝나면 밤을 넘긴 것
      return { ...e, end_min: end };
    })
    .filter((e) => e.end_min != null && e.end_min >= from)
    .sort((a, b) => Number(a.dist_km) - Number(b.dist_km));
}
// '{행사} 밤 10시 끝 외 3건 · 94m 거리 · 계산에는 안 넣어요'(12/18 · '2km 안(94m) · 곱하지 않아요'가 헷갈린다는 점검 → 거리만 · 뜻이 보이는 말로)
export function eventLine(events) {
  const list = nightEvents(events);
  if (!list.length) return null;
  const e = list[0];
  const more = list.length > 1 ? ` 외 ${list.length - 1}건` : '';
  return `${e.title} ${hmText(e.end_hm)} 끝${more} · ${distText(e.dist_km)} 거리 · 계산에는 안 넣어요`;
}

// 'HH:MM' 이 06시 전이면 새벽(24:xx)으로 — 막차 24:22 와 마감 00:30 을 같은 줄에서 견주려고
const nightMin = (hm) => {
  const m = hmMin(hm);
  return m == null ? null : m < 6 * 60 ? m + 24 * 60 : m;
};

// 라스트오더 = min(연장 마감 − 30분, 막차 − 30분)을 5분 단위로 내림(가정 · 12/15 고침)
// closeHm 을 안 주면 막차 − 30분만(옛 꼴) · 막차가 없으면 마감 − 30분만
export function lastOrderHm(t, closeHm = null) {
  const cands = [nightMin(t), nightMin(closeHm)].filter((x) => x != null);
  if (!cands.length) return null;
  const v = Math.floor((Math.min(...cands) - 30) / 5) * 5;
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

// 막차 근거 줄(곱하지 않음) — 막차 · 0시 뒤 매출 · 토요일 안내를 ' · ' 로 이어요
// closeHm = 신호 머리말이 말하는 닫는 시각(초록 = 연장 마감 · 그 밖 = 평소 마감) — 라스트오더가 그보다 늦지 않게
export function lasttrainLine({ lasttrain, night06share, dow, closeHm = null } = {}) {
  const parts = [];
  if (lasttrain && hmMin(lasttrain.t) != null) {
    const st = String(lasttrain.station || '');
    const stn = st && !st.endsWith('역') ? `${st}역` : st;
    const line = lasttrain.line ? `(${lasttrain.line})` : '';
    parts.push(`${stn}${line} ${lasttrain.hub}까지 막차 ${clockText(lasttrain.t)} · 마지막 주문 ${clockText(lastOrderHm(lasttrain.t, closeHm))} 추천(가정)`);
    if (lasttrain.sat || dow === '토') parts.push('토요일은 막차가 약 1시간 빨라요');
  }
  const s = Number(night06share);
  if (night06share != null && Number.isFinite(s) && s >= 0.4) {
    parts.push(`막차 뒤에도 손님이 있는 골목이에요(밤 12시 뒤 매출이 밤 9~12시의 ${Math.round(s * 100)}% · 2025)`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// ─── 알림 · 쉬어요 ───────────────────────────────────────
const COLOR = { green: '초록', yellow: '노랑', red: '빨강', grey: '회색' };

// 18:00 알림 글 — {title, body}
// extra.lit = 오늘 골목에 [엽니다] 누른 수 · extra.area = 골목 이름(있으면 본문 뒤에 붙여요)
export function signalPush(result, extra = {}) {
  const color = COLOR[result?.signal] || '회색';
  if (!result?.ok || result.signal === 'grey') {
    return {
      title: `오늘 밤 신호 · ${color} · 계산 못 해요`,
      body: result?.headline || '이 가게 밤 매출 자료가 없어요',
    };
  }
  const head = String(result.headline || '').replace(/^오늘은\s*/, '');
  const parts = [`${manShort(result.profit)} 원(대략)`, result.diff_line];
  for (const r of result.W?.reasons || []) parts.push(r.replace(/\s*×[\d.]+$/, ''));
  if (extra.lit > 0) parts.push(`${extra.area ? `${extra.area} 골목 ` : '골목 '}오늘 ${extra.lit}곳 열 예정`);
  return { title: `오늘 밤 신호 · ${color} · ${head}`, body: parts.filter(Boolean).join(' · ') };
}

// [오늘은 쉬어요]를 누른 뒤 보이는 한 줄(이번 주 '신호 보고 정한 밤'에 같이 셈)
export function restLine(result) {
  const close = result?.close_h ?? 22;
  const tail = result?.signal === 'red' ? ' · 오늘 신호도 빨강이에요' : '';
  return `오늘은 평소대로 ${hourText(close)}에 닫아요${tail} · 신호를 보고 정한 밤으로 셌어요`;
}
