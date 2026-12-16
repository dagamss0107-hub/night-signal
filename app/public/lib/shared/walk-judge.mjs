// 밤장사 신호등 · 걷기 안내 판단(순수 함수 · 브라우저 · node 둘 다 · 의존성 0)
//   distM · bearingDeg · compass8 · walkMinutes · metresText · createWalkJudge
//   신호 두 번: ① 가게 쪽으로 걷는 중(가장 멀었던 곳보다 APPROACH_M 넘게 가까워짐) 1번 ② ARRIVE_M 안에 들어옴(도착) 1번
//   위치 정확도가 나쁜 값(acc > MAX_ACC_M)은 거리만 보여 주고 신호 판단에는 쓰지 않음(튀는 값으로 잘못 울리지 않게)
//   위치는 이 휴대폰 안에서만 셈(서버로 안 보냄)

export const ARRIVE_M = 30;      // 도착으로 보는 직선 거리(m)
export const APPROACH_M = 20;    // 이만큼 가까워지면 '맞는 방향'
export const AWAY_M = 30;        // 가장 가까웠던 곳보다 이만큼 멀어지면 '멀어지는 중'
export const MAX_ACC_M = 80;     // 이보다 부정확한 위치는 신호 판단에서 뺌
const WALK_M_PER_MIN = 67;       // 카드 · 막차와 같은 식: 걷는 분 = 직선 × 1.3 ÷ 67m/분

const rad = (d) => (d * Math.PI) / 180;
const ok = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** 두 점 사이 직선 거리(m · 하버사인) — 좌표가 없으면 null */
export function distM(a, b) {
  if (!ok(a) || !ok(b)) return null;
  const R = 6371000;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** a 에서 b 를 보는 방위(도 · 북 0 · 동 90 · 0 이상 360 미만) — 좌표가 없으면 null */
export function bearingDeg(a, b) {
  if (!ok(a) || !ok(b)) return null;
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const COMPASS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
/** 방위(도) → '북동' 같은 8방위 글 */
export function compass8(deg) {
  if (!Number.isFinite(deg)) return '';
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/** 걷는 분(직선 × 1.3 ÷ 67m/분 · 올림 · 최소 1분) */
export function walkMinutes(m) {
  return Number.isFinite(m) ? Math.max(1, Math.ceil((m * 1.3) / WALK_M_PER_MIN)) : null;
}

/** 거리 글: 100m 아래는 5m 단위 · 1km 아래는 10m 단위 · 그 위는 0.1km */
export function metresText(m) {
  if (!Number.isFinite(m)) return '';
  if (m < 100) return `${Math.max(0, Math.round(m / 5) * 5)}m`;
  if (m < 1000) return `${Math.round(m / 10) * 10}m`;
  return `${(m / 1000).toFixed(1)}km`;
}

/**
 * 걷기 판단기 — step(위치) 를 위치가 올 때마다 부름
 *   target {lat, lng} · opts {arriveM, approachM, awayM, maxAccM}
 *   step({lat, lng, acc}) → {dist, bearing, trend:'start|closer|away|same|arrived', event:null|'approach'|'arrive', weak(정확도 나쁨), approached, arrived}
 *   event 는 종류마다 딱 한 번만 나옴 · 도착하면 그 뒤로는 event 없음 · 처음부터 도착 거리 안이면 'arrive' 만
 */
export function createWalkJudge(target, opts = {}) {
  const arriveM = opts.arriveM ?? ARRIVE_M;
  const approachM = opts.approachM ?? APPROACH_M;
  const awayM = opts.awayM ?? AWAY_M;
  const maxAccM = opts.maxAccM ?? MAX_ACC_M;
  let hi = null;          // 방향이 바뀐 뒤 가장 멀었던 거리
  let lo = null;          // 방향이 바뀐 뒤 가장 가까웠던 거리
  let dir = 'none';       // 'none' | 'closer' | 'away' — 조금 튀는 값에 흔들리지 않게 문턱을 넘어야 바뀜
  let approached = false;
  let arrived = false;
  let fixes = 0;

  function step(pos) {
    const dist = distM(pos, target);
    const bearing = bearingDeg(pos, target);
    if (dist == null) return { dist: null, bearing: null, trend: 'same', event: null, weak: true, approached, arrived };
    const weak = Number.isFinite(pos.acc) && pos.acc > maxAccM;
    if (arrived) return { dist, bearing, trend: 'arrived', event: null, weak, approached, arrived };
    if (weak) return { dist, bearing, trend: dir === 'none' ? (fixes ? 'same' : 'start') : dir, event: null, weak, approached, arrived };
    fixes += 1;
    let event = null;
    if (hi == null || dist > hi) hi = dist;
    if (lo == null || dist < lo) lo = dist;
    if (dist <= arriveM) {
      arrived = true;
      return { dist, bearing, trend: 'arrived', event: 'arrive', weak, approached, arrived };
    }
    if (dir !== 'closer' && hi - dist >= approachM) {
      dir = 'closer'; hi = dist; lo = dist;
      if (!approached) { approached = true; event = 'approach'; }
    } else if (dir !== 'away' && dist - lo >= awayM) {
      dir = 'away'; hi = dist; lo = dist;
    }
    const trend = dir === 'none' ? (fixes === 1 ? 'start' : 'same') : dir;
    return { dist, bearing, trend, event, weak, approached, arrived };
  }
  return { step, get approached() { return approached; }, get arrived() { return arrived; } };
}

/** 신호 수단 글(무엇으로 알렸는지 그대로 적음) — used = {torch, vibrate, screen} */
export function signalWords(used = {}) {
  const how = [];
  if (used.torch) how.push('손전등');
  if (used.vibrate) how.push('진동');
  if (used.screen) how.push('화면 번쩍');
  return how.length ? how.join(' + ') : '신호를 못 냈어요';
}
