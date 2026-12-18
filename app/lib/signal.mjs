// 오늘 밤 신호 V2 — 순수 계산(파일 읽기 · 네트워크 · 전역 상태 없음) · 메인 MM1(20261215-130317) → A04 옮김(12/15 라스트오더 식 고침)
// 식 = plan-v2-1214.json plan.personal_signal 그대로. 입력은 서버 gatherSignalInput 이 모아 넘겨요.
// 옛 server.mjs 의 livepop_weekday(금요일 효과를 두 번 곱하는 길)는 옮기지 않았어요.

import { dowOfDate, DOWS } from './clock.mjs';
import {
  line1, line2, line3, diffLine, eventLine, lasttrainLine, hourText, won, wonSigned, indShort, rateText,
} from './reasons.mjs';

// 공개 규칙(가정 값은 화면 · 발표에 그대로 밝혀요)
export const RULE = {
  green: 30000, // 남는 돈 이 이상 초록
  yellow: -10000, // 이 이상 노랑 · 그 밖 빨강
  dead: [0.95, 1.05], // 이 안의 I 는 1.00(평소와 비슷)
  clip: [0.8, 1.3], // I 자르는 범위
  minNights: 2, // 평일(월~목) 기록이 이만큼 있어야 비교
  pastDays: 14, // 지난 며칠 안 기록만
  rain: 0.9, // 21~23시 비 · 눈
  cold: 0.95, // 영하 5도 이하
  coldTemp: -5,
  minStores: 3, // 점포 이보다 적으면 외식 전체 평균
  // 재료비 기본값 = 외식업 평균 40.7%(농림축산식품부 · 한국농촌경제연구원 「2025년 외식업체 경영실태조사」 · 2024년 실적 · 전국 외식업체 3,138곳 · 12/18 원문 확인 · 전엔 설명용 35%)
  defaults: { close_h: 22, staff: 2, wage: 25000, util: 10000, ingredient: 0.407 },
};

// 테이블 구간 가운데 값
export const TABLE_MID = { '0~1': 1, '2~3': 2.5, '4~5': 4.5, '6+': 6 };

// 결정 10 추천안 문구
export const HEAD = {
  green: (closeH) => `오늘은 ${hourText(closeH + 1)}까지 여세요`,
  yellow: (closeH) => `평소대로 ${hourText(closeH)}에 닫으세요`,
  red: () => '오늘은 연장하지 마세요',
  grey_midnight: '자정 넘는 연장은 골목 평균이 없어 계산 못 해요',
  grey_nobase: '이 골목 · 업종 밤 매출 자료가 없어 계산 못 해요',
};

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pos = (v) => { const n = num(v); return n != null && n > 0 ? n : null; };
const r2 = (x) => Math.round(x * 100) / 100;
const r4 = (x) => Math.round(x * 10000) / 10000;
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const MON_THU = new Set(['월', '화', '수', '목']);
// 22 → '22:00' · 22.5 → '22:30' · 25 → '25:00'(라스트오더 견주기용)
const hmOfHour = (h) => {
  const n = Number(h);
  if (!Number.isFinite(n)) return null;
  const m = Math.round(n * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// 요일: '금' · '금요일' · 0(=월)~6 · 없으면 날짜에서
export function normDow(dow, date) {
  if (typeof dow === 'number' && dow >= 0 && dow <= 6) return DOWS[dow];
  const s = String(dow ?? '').trim().replace(/요일$/, '');
  if (DOWS.includes(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(date ?? ''))) return dowOfDate(date);
  return null;
}

// 테이블 칸 → 숫자('0~1' · '2~3' · '4~5' · '6+' · '6 이상' · 숫자)
export function tablesValue(t) {
  if (t == null || t === '') return null;
  if (typeof t === 'number') return t > 0 ? t : null;
  const s = String(t).replace(/\s/g, '');
  if (TABLE_MID[s] != null) return TABLE_MID[s];
  if (/^6(\+|이상)$/.test(s)) return 6;
  const n = num(s);
  return n != null && n > 0 ? n : null;
}

const daysBetween = (a, b) => {
  const p = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86400000);
};
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''));

// 오늘 밤 골목 사람 I
export function computeI(index, dow, date) {
  const base = { value: 1, raw: null, mode: 'weekday_fallback', nights: 0, grey: true, label: `평소 ${dow}요일 기준` };
  if (index?.noPlace) return { ...base, mode: 'none', why: '실시간 인구 자료가 없는 골목' };
  if (!index) return { ...base, why: '오늘 밤 인구 자료를 못 받음' };
  // 지난 14일 안 월~목 기록 · 같은 날짜는 한 밤으로 묶음
  const byNight = new Map();
  for (const p of index.past || []) {
    const fc = pos(p?.fc21_23);
    if (fc == null) continue;
    const d = normDow(p.dow, p.date);
    if (!MON_THU.has(d)) continue;
    if (isYmd(p.date) && isYmd(date)) {
      const gap = daysBetween(p.date, date);
      if (gap < 1 || gap > RULE.pastDays) continue;
    }
    const key = isYmd(p.date) ? p.date : `n${byNight.size}`;
    if (!byNight.has(key)) byNight.set(key, []);
    byNight.get(key).push(fc);
  }
  const nights = byNight.size;
  const today = pos(index.today?.fc21_23);
  if (today == null || nights < RULE.minNights) {
    const why = today == null
      ? '오늘 저녁 6시 예측을 아직 못 받음'
      : `평일 기록이 ${nights}밤뿐(${RULE.minNights}밤부터 비교)`;
    return { ...base, nights, why };
  }
  const usual = avg([...byNight.values()].map(avg));
  const lpOk = pos(index.livepopRatio);
  const lp = lpOk ?? 1;
  const raw = today / usual / lp;
  let value = raw >= RULE.dead[0] && raw <= RULE.dead[1] ? 1 : raw;
  value = Math.min(RULE.clip[1], Math.max(RULE.clip[0], value));
  return {
    value: r2(value), raw: r4(raw), mode: 'forecast', nights, grey: false, label: null,
    today: Math.round(today), usual: Math.round(usual), livepopRatio: lpOk == null ? null : r4(lpOk),
    clipped: value !== raw && !(raw >= RULE.dead[0] && raw <= RULE.dead[1]),
    lp_missing: lpOk == null,
  };
}

// 날씨 W
export function computeW(weather) {
  let value = 1;
  const reasons = [];
  if (weather?.rainOrSnow21_23) { value *= RULE.rain; reasons.push(`비 · 눈 예보 ×${RULE.rain}`); }
  const t = num(weather?.tempMin);
  if (t != null && t <= RULE.coldTemp) { value *= RULE.cold; reasons.push(`영하 5도 이하 ×${RULE.cold}`); }
  return { value: r4(value), reasons };
}

export function computeSignalV2(input = {}) {
  const store = input.store || {};
  const base = input.base || {};
  const date = isYmd(input.date) ? input.date : null;
  const assumptions = [];
  let dow = normDow(input.dow, date);
  if (!dow) { dow = '금'; assumptions.push('요일 · 날짜가 없어 금요일로 계산했어요'); }
  const area = store.area || '이 골목';

  // ─ 사장님 값(없으면 예시 값) ─
  const o = input.owner || null;
  const D = RULE.defaults;
  const pick = (k, label) => {
    const v = num(o?.[k]);
    if (v != null && v >= 0) return v;
    if (o) assumptions.push(`${label} 안 넣으셔서 예시 값(${k === 'close_h' ? hourText(D[k]) : k === 'staff' ? `${D[k]}명` : won(D[k])})으로 계산했어요`);
    return D[k];
  };
  if (!o) {
    assumptions.push(`사장님 숫자가 없어 예시 값으로 계산했어요: 마감 ${hourText(D.close_h)} · ${D.staff}명 × ${won(D.wage)} + 전기 · 가스 ${won(D.util)} = ${won(D.staff * D.wage + D.util)} · 재료비 ${rateText(D.ingredient)}%(외식업 평균 · 농식품부 2025 외식업체 경영실태조사)`);
  }
  const close_h = pick('close_h', '평소 닫는 시각을');
  const staff = pick('staff', '같이 남는 사람 수를');
  const wage = pick('wage', '시간당 인건비를');
  const util = pick('util', '전기 · 가스 비용을');
  let ingredient = num(o?.ingredient);
  if (ingredient == null || ingredient < 0) {
    if (o) assumptions.push(`재료비 비율을 안 넣으셔서 외식업 평균 ${rateText(D.ingredient)}%(농식품부 2025 외식업체 경영실태조사)로 계산했어요`);
    ingredient = D.ingredient;
  }
  if (ingredient > 1) ingredient /= 100; // 40.7 처럼 넣어도 40.7%
  ingredient = Math.min(0.95, Math.max(0, ingredient));
  const cost = staff * wage + util;

  // ─ 기준 B ─
  const tables = tablesValue(o?.tables);
  const perTable = pos(o?.per_table);
  const M = tables != null && perTable != null ? tables * perTable : null;
  let r = pos(input.r);
  if (r == null) {
    r = 1;
    if (M != null) assumptions.push('요일 비율 r 이 없어 1.00으로 계산했어요');
  }
  let B = null;
  let source = null;
  let grey = null;
  if (M != null) {
    B = M * r; source = 'owner';
  } else if (close_h >= 24) {
    grey = HEAD.grey_midnight;
  } else {
    const ps = pos(base.perStoreHour);
    const sc = num(base.storesCount);
    const food = pos(base.foodPerStoreHour);
    if (ps != null && (sc == null || sc >= RULE.minStores)) {
      B = ps; source = 'alley';
    } else if (food != null) {
      B = food; source = 'food_total';
      if (ps != null || sc != null) assumptions.push(`이 골목 ${indShort(store.ind)} 가게가 ${RULE.minStores}곳 미만이라 외식 전체 평균으로 계산했어요`);
      else assumptions.push(`이 골목 ${indShort(store.ind)} 자료가 없어 외식 전체 평균으로 계산했어요`);
    } else {
      grey = HEAD.grey_nobase;
    }
    if (B != null) assumptions.push(`테이블 수를 안 넣으셔서 ${area} ${source === 'food_total' ? '외식 전체' : indShort(store.ind)} 가게 평균(2025)으로 계산했어요 · 밤에 일찍 닫은 가게까지 든 평균이라 대부분 낮게(빨강으로) 나와요`);
  }

  const I = computeI(input.index, dow, date);
  if (I.lp_missing) assumptions.push('생활인구 요일 비율이 없어 1.00으로 나눴어요');
  const W = computeW(input.weather);
  if (W.reasons.length) assumptions.push('비 · 눈 ×0.9 · 영하 5도 이하 ×0.95 는 가정이에요');
  assumptions.push(`초록 ${wonSigned(RULE.green)} 이상 · 노랑 ${wonSigned(RULE.yellow)} 이상 기준은 가정이에요(공개)`);

  const Bout = { value: B == null ? null : Math.round(B), source, r: r2(r), M: M == null ? null : Math.round(M), tables, per_table: perTable,
    label: source === 'owner' ? '사장님 숫자 기준' : source === 'food_total' ? '골목 외식 전체 평균 기준' : source === 'alley' ? '골목 평균 기준' : null };
  const event_line = eventLine(input.events);
  // 막차 줄은 신호가 정해진 뒤(라스트오더가 머리말의 닫는 시각보다 늦지 않게 · 12/15)
  const ltLine = (closeH) => lasttrainLine({ lasttrain: input.lasttrain, night06share: input.night06share, dow, closeHm: hmOfHour(closeH) });
  const diff_line = diffLine({ I, dow });

  const out = {
    ok: true, store: { id: store.id ?? null, nm: store.nm ?? null, area: store.area ?? null, ind: store.ind ?? null, kind: store.kind ?? null },
    date, dow, close_h, signal: 'grey', headline: null, profit: null, E: null,
    B: Bout, I, W, cost, staff, wage, util, ingredient,
    lines: [], diff_line, event_line, lasttrain_line: null, formula: [], assumptions,
    rule: { green: RULE.green, yellow: RULE.yellow, dead: RULE.dead, clip: RULE.clip },
  };

  const iTxt = I.mode === 'forecast'
    ? `(오늘 ${I.today.toLocaleString('en-US')} ÷ 평일 ${I.nights}밤 평균 ${I.usual.toLocaleString('en-US')}) ÷ 생활인구 ${dow}요일 비율 ${(I.livepopRatio ?? 1).toFixed(2)} = ${I.raw.toFixed(2)} → ${I.value.toFixed(2)}`
    : `1.00(${I.label} · ${I.why})`;
  const formula = [
    'B(평소 이 요일 밤 한 시간) = 사장님 평일 숫자(테이블 수 × 한 테이블 금액) × 요일 비율 r · 없으면 이 골목 같은 업종 점포당 21~24시 시간당 매출(2025)',
    'I(오늘 밤 골목 사람) = (오늘 18시 기록의 21~23시 예측 평균 ÷ 지난 14일 평일(월~목) 같은 값 평균) ÷ 생활인구 (오늘 요일 ÷ 월~목) 21~23시 비율 · 0.95~1.05는 1.00 · 0.8~1.3으로 자름 · 평일 기록 2밤 전에는 1.00',
    'W(날씨) = 21~23시 비 · 눈 ×0.9 · 영하 5도 이하 ×0.95(가정)',
    'E(오늘 밤 한 시간 매출 · 대략) = B × I × W',
    '남는 돈 = E × (1 − 재료비) − 더 여는 데 드는 돈(같이 남는 사람 × 시간당 인건비 + 전기 · 가스)',
    `신호 = 남는 돈 ${wonSigned(RULE.green)} 이상 초록 · ${wonSigned(RULE.yellow)} 이상 노랑 · 그 밖 빨강(가정 · 공개)`,
    '행사 · 막차는 곱하지 않고 근거 줄로만 보여요',
  ];
  out.formula = formula;

  if (grey) {
    out.headline = grey;
    out.grey_reason = grey;
    out.lines = [
      grey,
      line2({ I, W, dow }),
      close_h >= 24 && M == null ? '평일 마지막 한 시간 테이블 수와 한 테이블 금액을 넣으시면 계산해요' : '자료가 준비되면 남는 돈과 신호를 계산해요',
    ];
    formula.push(`이번 계산: B 없음(${grey})`);
    out.lasttrain_line = ltLine(close_h + 1);
    return out;
  }

  const E = B * I.value * W.value;
  const profit = E * (1 - ingredient) - cost;
  const signal = profit >= RULE.green ? 'green' : profit >= RULE.yellow ? 'yellow' : 'red';
  out.signal = signal;
  out.headline = HEAD[signal](close_h);
  out.E = Math.round(E);
  out.profit = Math.round(profit);
  out.lasttrain_line = ltLine(signal === 'green' ? close_h + 1 : close_h);
  out.lines = [
    line1({ area, ind: store.ind, dow, B: Bout }),
    line2({ I, W, dow }),
    line3({ E, ingredient, cost, profit }),
  ];
  formula.push(
    `이번 계산: B = ${source === 'owner' ? `${won(M)} × r ${r.toFixed(2)} = ${won(B)}` : `${won(B)}(${Bout.label})`}`,
    `이번 계산: I = ${iTxt}`,
    `이번 계산: W = ${W.value}${W.reasons.length ? `(${W.reasons.join(' · ')})` : '(보정 없음)'}`,
    `이번 계산: E = ${won(B)} × ${I.value.toFixed(2)} × ${W.value} = ${won(E)}`,
    `이번 계산: 남는 돈 = ${won(E)} × (1 − ${rateText(ingredient)}%) − ${won(cost)}(${staff}명 × ${won(wage)} + ${won(util)}) = ${wonSigned(profit)} → ${signal === 'green' ? '초록' : signal === 'yellow' ? '노랑' : '빨강'}`,
  );
  return out;
}
