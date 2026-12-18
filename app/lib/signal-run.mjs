// 밤장사 신호등 · 신호 V2 한 번 돌리기(A07 · 12/15) — routes/core(/api/signal) · owner · lights · try · scheduler 가 같이 씀
//   runSignal(ctx, {st, target, ownerRow, qOwner, date, industry, useFix}) → /api/signal 응답 꼴 그대로(객체)
//     st       = stores-8 원본 줄(id · nm · br · mc · sc · cd · kind) 또는 null(가게 없이 골목 · 업종만)
//     ownerRow = owners 표 한 줄(없으면 예시 값) · qOwner = 주소로 직접 넣은 사장님 숫자(있으면 고정값을 안 씀)
//     useFix   = 기본 true — 그날 18:00 고정값(signal_fix)이 있고 시연 시각이 18:00 뒤면 그것
//                (고정값 json 의 fixed_for = 사장님 기기면 그 기기 요청에만 · 사장님이 숫자를 고친 뒤엔 새로 계산 · 없으면 예시 값 요청에만)
//   targetOfStore(ctx, st) → 그 가게 상권(targets 한 줄) | null
//   signalColor(ctx, …) → 'green|yellow|red|grey' | null(계산 못 함)
import { computeSignalV2 } from './signal.mjs';
import { gatherSignalInput, mapIndustry, trdarOf, ownerFromRow } from './gather.mjs';
import { tsText, hourText } from './reasons.mjs';

// 화면 근거 줄의 '오늘 밤 사람' 출처 글 — 18:00 기록 = '사당역 저녁 6시 예측(12/18)' · 그 전 = '사당역 가장 최근 예측(12/18 오후 4시)'
export function todayFromText(meta) {
  if (!meta?.today_from) return null;
  if (meta.today_from === 'latest') return `${meta.place} 가장 최근 예측(${tsText(meta.today_ts)})`;
  const m = String(meta.today_ts ?? '').match(/^\d{4}-(\d{2})-(\d{2})/);
  return `${meta.place} 저녁 6시 예측${m ? `(${Number(m[1])}/${Number(m[2])})` : ''}`;
}

// 12/18 전 꼴로 저장된 18:00 고정값(signal_fix json)의 글을 새 꼴로 — 고정값은 만든 때의 json 을 그대로 돌려주므로
const OLD_TODAY = /^(.*) (가장 최근 예측|저녁 6시 예측)\((\d{2})-(\d{2}) (\d{2}):(\d{2})\)$/;
const OLD_EVENT = / · 2km 안\(([\d.]+k?m)(?: · 걸어서 약 \d+분)?\) · 곱하지 않아요$/;
export function refreshText(j) {
  if (!j || typeof j !== 'object') return j;
  const out = { ...j };
  const t = j.inputs_from?.today;
  const m = typeof t === 'string' ? t.match(OLD_TODAY) : null;
  if (m) {
    const md = `${Number(m[3])}/${Number(m[4])}`;
    const today = m[2] === '가장 최근 예측' ? `${m[1]} 가장 최근 예측(${md} ${hourText(Number(m[5]) + Number(m[6]) / 60)})` : `${m[1]} 저녁 6시 예측(${md})`;
    out.inputs_from = { ...j.inputs_from, today };
  }
  if (typeof j.event_line === 'string') out.event_line = j.event_line.replace(OLD_EVENT, ' · $1 거리 · 계산에는 안 넣어요');
  return out;
}

// 외식 10업종(서울 상권 추정매출 업종 키 · core.mjs · server.mjs 와 같은 목록)
export const INDUSTRIES = ['한식음식점', '중식음식점', '일식음식점', '양식음식점', '제과점', '패스트푸드점', '치킨전문점', '분식전문점', '호프-간이주점', '커피-음료'];

export const SRC = {
  selng: '서울 열린데이터광장 · 서울시 상권분석서비스 추정매출-상권(OA-15572) · 점포-상권(OA-15577)',
  citydata: '서울 열린데이터광장 · 서울시 실시간 도시데이터(OA-21285)',
  livepop: '서울 열린데이터광장 · 행정동별 서울 생활인구(OA-23016)',
  event: '서울 열린데이터광장 · 서울시 문화행사 정보(OA-15486)',
  stores: '공공데이터포털 · 소상공인시장진흥공단 상가(상권)정보(15012005)',
};

export function targetOfStore(ctx, st) {
  if (!st) return null;
  return ctx.getTargets().find((t) => trdarOf(t) === String(st.cd)) || null;
}

export function runSignal(ctx, { st = null, target, ownerRow = null, qOwner = null, date = null, industry = null, useFix = true } = {}) {
  const db = ctx.db;
  const ymd = date || ctx.bizNow();
  const nowIso = ctx.nowIso();
  const owner = qOwner ? { ...(ownerFromRow(ownerRow) || {}), ...qOwner } : ownerFromRow(ownerRow);

  // 18:00 고정값
  if (useFix && st && db && !qOwner && nowIso >= `${ymd}T18:00:00+09:00`) {
    let fix = null;
    try { fix = db.prepare('SELECT json, fixed_at FROM signal_fix WHERE biz_date = ? AND store = ?').get(ymd, String(st.id)); } catch { /* 표 없음 */ }
    if (fix) {
      try {
        const { fixed_for: forDev = null, ...j } = JSON.parse(fix.json);
        // 사장님 숫자로 고정한 값은 그 사장님 기기에게만(숫자를 고친 뒤엔 새로 계산) · 예시 값으로 고정한 값은 사장님 없는 요청에만
        const mine = ownerRow ? forDev === ownerRow.device && String(ownerRow.updated_at || '') <= String(fix.fixed_at) : forDev == null;
        if (mine) return { ...refreshText(j), fixed_at: fix.fixed_at, now: nowIso };
      } catch { /* 깨졌으면 새로 계산 */ }
    }
  }

  // 업종: 목록 가게면 그 가게 업종 · 없으면 주소로 넘긴 업종 → 사장님이 등록 때 고른 업종(owners.ind · 직접 적은 가게 · 12/18 J12)
  const ind = st ? mapIndustry(st.mc, st.sc) : (industry || (INDUSTRIES.includes(ownerRow?.ind) ? ownerRow.ind : null));
  const store = st ? { id: String(st.id), nm: st.br ? `${st.nm} ${st.br}` : st.nm, ind, kind: st.kind || null } : { id: null, nm: null, ind, kind: null };
  const { input, meta } = gatherSignalInput({ target, store, owner, date: ymd, ctx });
  const r = computeSignalV2(input);

  const sources = [SRC.selng];
  if (meta.today_from || meta.past_dates.length || meta.weather_from) sources.push(SRC.citydata);
  if (meta.livepop_dong) sources.push(SRC.livepop);
  if (r.event_line) sources.push(SRC.event);
  if (st) sources.push(SRC.stores);
  const afterIng = r.E == null ? null : Math.round(r.E * (1 - r.ingredient));

  const out = {
    ...r,
    store: { ...r.store, id: store.id, nm: store.nm, kind: store.kind },
    target: { key: target.key, label: target.label, gu: target.gu, dong: target.dong, place: target.place },
    area: target.key,
    fixed_at: null,
    sources,
    now: nowIso,
    inputs_from: {
      // 화면 근거 줄에 그대로 나오는 글 — 'latest' 같은 코드 낱말 대신 우리말(12/18 시험 촬영에서 보임)
      // 12/18 점검: '(12-18 16:00)' → '(12/18 오후 4시)' · 18:00 기록은 '저녁 6시 예측(12/18)'
      today: todayFromText(meta),
      past_nights: meta.past_dates, weather: meta.weather_from, livepop_dong: meta.livepop_dong,
      demo: !!ctx.clock?.on,
    },
    // 옛 칸(A02 전 /api/signal) — 칸 이름은 남기고 V2 값으로 채움
    industry: ind || '외식 전체',
    computed_at: nowIso,
    calc: {
      base: { ok: r.B.value != null, value: r.B.value, source: r.B.source, r: r.B.r, label: r.B.label },
      index: { value: r.I.value, raw: r.I.raw, method: r.I.mode, nights: r.I.nights, grey: r.I.grey },
      adjust: { factor: r.W.value, items: r.W.reasons },
      ingredient: r.ingredient, cost: r.cost, expected: r.E, after_ingredient: afterIng, profit: r.profit,
      thresholds: { green: r.rule.green, yellow: r.rule.yellow },
    },
    live: {
      mode: meta.today_from ? 'cache' : 'offline',
      src: { ppltn: meta.today_ts ? { from: 'cache', at: meta.today_ts } : null, weather: meta.weather_from ? { from: 'cache', place: meta.weather_from } : null },
      errors: [], ppltn_now: null,
    },
  };
  // 알림 규칙(18:00)이 쓰는 재료 — 응답 밖으로는 안 나감(열거 안 됨)
  Object.defineProperty(out, '_alert', { value: { weather: input.weather, events: input.events }, enumerable: false });
  return out;
}

// 신호 색만(실패하면 null · 던지지 않음)
export function signalColor(ctx, args) {
  try {
    if (!args?.target) return null;
    return runSignal(ctx, args)?.signal || null;
  } catch (e) {
    ctx.log?.(`신호 계산 실패(색만): ${e.message}`);
    return null;
  }
}
