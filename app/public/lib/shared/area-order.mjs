// 골목 순서 · 혼잡도 말 — 손님 지도(/near)의 '덜 붐비는 골목부터'(기획안 '반드시' ③ · 인파 나누기)
// 값 = /api/lights areas[].congest {lvl, rank 1~4, time}(서울시 실시간 도시데이터 · 실제 지금) · 모르는 골목은 null(지어내지 않음)
// 골목 한 줄 = {key, congest, n(불 켜진 가게 수)}
const rankOf = (a) => (a && a.congest && Number.isFinite(a.congest.rank) ? a.congest.rank : null);

/** 덜 붐비는 골목부터: 불 켜진 골목 먼저 → 혼잡도 낮은 순(모르면 뒤) → 불 많은 순 · 원본은 안 바꿈 */
export function lessCrowdedFirst(list) {
  return (list || []).slice().sort((a, b) =>
    (b.n > 0 ? 1 : 0) - (a.n > 0 ? 1 : 0)
    || (rankOf(a) ?? 9) - (rankOf(b) ?? 9)
    || (b.n || 0) - (a.n || 0));
}

/** 지금 골목보다 덜 붐비고 불도 켜진 골목 하나(없으면 null) — 지금 골목 값을 모르면 '여유' 골목만 권함 */
export function calmerThan(list, key) {
  const cur = (list || []).find((a) => a.key === key);
  const limit = rankOf(cur) ?? 2;
  const best = lessCrowdedFirst(list).find((a) => a.key !== key && a.n > 0 && rankOf(a) != null);
  return best && rankOf(best) < limit ? best : null;
}

/** 골목 여럿을 한 칸으로 묶을 때(성수 2곳) 혼잡도 = 값이 있는 것 가운데 더 붐비는 쪽 */
export function mergeCongest(parts) {
  const has = (parts || []).filter((c) => c && Number.isFinite(c.rank));
  return has.length ? has.reduce((m, c) => (c.rank > m.rank ? c : m)) : null;
}

/** '2026-12-16 16:35' → '16:35' · 못 읽으면 빈 글자 */
export const congestTime = (c) => ((c && String(c.time || '').match(/(\d{2}:\d{2})/)) || [])[1] || '';
