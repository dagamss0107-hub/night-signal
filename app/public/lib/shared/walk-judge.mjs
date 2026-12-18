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

// ─── 길 안내 불빛(J34 · 12/18): 화면 끝자락 여덟 자리 가운데 가게가 있는 쪽 한 자리 ───
//   relAngle(가게 방위, 휴대폰 방위, 화면 돌린 각) → 0 이상 360 미만(0 = 화면 위쪽이 가게 쪽)
//   edge8(상대 각) → 0~7(0 위 · 1 오른쪽 위 · 2 오른쪽 · 3 오른쪽 아래 · 4 아래 · 5 왼쪽 아래 · 6 왼쪽 · 7 왼쪽 위)
//   createEdgePicker(8) — 칸 경계를 8도 넘게 지나야 옮김(떨림 막기) · createHeadingSmoother(400) — 방위를 0.4초 고르게(사인 · 코사인 평균)
//   compassHeading(방향 센서 값) · pickHeading(방향 센서 → 걷는 방향 → 위가 북쪽) · edgeWords · basisWords
//   방향도 위치처럼 이 휴대폰 안에서만 셈(서버로 안 보냄)
const norm360 = (d) => ((d % 360) + 360) % 360;
const deg = (r) => (r * 180) / Math.PI;

export const EDGE_KEYS = ['t', 'tr', 'r', 'br', 'b', 'bl', 'l', 'tl'];
export const EDGE_MARGIN_DEG = 8;     // 칸 경계(22.5도)를 이만큼 더 지나야 옆 칸으로
export const COMPASS_MAX_AGE_MS = 3000;   // 방향 센서 값이 이보다 오래되면 안 씀
export const COURSE_MAX_AGE_MS = 5000;    // 걷는 방향은 멈춘 뒤 이만큼만 더 씀
export const COURSE_MIN_SPEED = 0.4;      // 걷는 방향으로 치는 속도(m/s)

/** 가게 방위 − 휴대폰(화면 위쪽) 방위 − 화면 돌린 각 → 0 이상 360 미만 · 값이 없으면 null */
export function relAngle(bearing, heading, screenAngle = 0) {
  if (!Number.isFinite(bearing) || !Number.isFinite(heading)) return null;
  return norm360(bearing - heading - (Number.isFinite(screenAngle) ? screenAngle : 0));
}

/** 상대 각(도) → 여덟 칸 번호(0 위 · 시계 방향) */
export function edge8(rel) {
  return Number.isFinite(rel) ? Math.round(norm360(rel) / 45) % 8 : null;
}

/** 떨림 막기: 지금 칸 가운데에서 22.5 + margin 도 넘게 벗어나야 옮김 */
export function createEdgePicker(margin = EDGE_MARGIN_DEG) {
  let cur = null;
  return {
    pick(rel) {
      if (!Number.isFinite(rel)) return cur;
      const r = norm360(rel);
      if (cur == null) { cur = edge8(r); return cur; }
      const off = ((r - cur * 45 + 540) % 360) - 180;   // 지금 칸 가운데에서 벗어난 각(−180~180)
      if (Math.abs(off) > 22.5 + margin) cur = edge8(r);
      return cur;
    },
    get current() { return cur; },
    reset() { cur = null; },
  };
}

/** 방위 고르기: 최근 windowMs 동안의 값을 사인 · 코사인으로 평균(359도와 1도의 평균이 0도가 되게) */
export function createHeadingSmoother(windowMs = 400) {
  const buf = [];
  const value = () => {
    if (!buf.length) return null;
    let s = 0, c = 0;
    for (const b of buf) { s += b.s; c += b.c; }
    if (Math.abs(s) < 1e-9 && Math.abs(c) < 1e-9) return null;
    return norm360(deg(Math.atan2(s, c)));
  };
  return {
    push(d, t = Date.now()) {
      if (Number.isFinite(d)) {
        buf.push({ t, s: Math.sin(rad(d)), c: Math.cos(rad(d)) });
        while (buf.length > 1 && t - buf[0].t > windowMs) buf.shift();
      }
      return value();
    },
    get value() { return value(); },
    reset() { buf.length = 0; },
  };
}

/**
 * 방향 센서 값 → 휴대폰이 가리키는 방위(북 0 · 시계 방향) · 못 구하면 null
 *   아이폰: webkitCompassHeading 그대로 / 안드로이드: deviceorientationabsolute(absolute true)의 alpha · beta · gamma
 *   눕혀 들면 휴대폰 위쪽, 세워 들면 화면 뒤쪽(카메라가 보는 쪽)이 '앞' — 두 방향을 땅(동 · 북)에 눕혀 더해 어떻게 들어도 끊기지 않게
 */
export function compassHeading(ev = {}) {
  if (!ev) return null;
  if (Number.isFinite(ev.webkitCompassHeading)) return ev.webkitCompassHeading < 0 ? null : norm360(ev.webkitCompassHeading);   // 아이폰은 못 잡으면 음수
  if (!ev.absolute || !Number.isFinite(ev.alpha)) return null;
  const a = rad(ev.alpha), b = rad(Number.isFinite(ev.beta) ? ev.beta : 0), g = rad(Number.isFinite(ev.gamma) ? ev.gamma : 0);
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const east = -cB * sA - (cA * sG + cG * sA * sB);
  const north = cA * cB - (sA * sG - cA * cG * sB);
  if (Math.abs(east) < 1e-6 && Math.abs(north) < 1e-6) return null;
  return norm360(deg(Math.atan2(east, north)));
}

/** 방위를 어디서 얻나: 방향 센서(최근 값) → 걷는 방향(조금 전까지 걷던 방향) → 위가 북쪽 */
export function pickHeading({ compass, compassAt, course, courseAt, now = Date.now(), compassMaxAgeMs = COMPASS_MAX_AGE_MS, courseMaxAgeMs = COURSE_MAX_AGE_MS } = {}) {
  if (Number.isFinite(compass) && Number.isFinite(compassAt) && now - compassAt <= compassMaxAgeMs) return { src: 'compass', heading: norm360(compass) };
  if (Number.isFinite(course) && Number.isFinite(courseAt) && now - courseAt <= courseMaxAgeMs) return { src: 'course', heading: norm360(course) };
  return { src: 'north', heading: 0 };
}

const EDGE_WORDS = ['이 방향이에요 · 그대로 가세요', '가게는 오른쪽 앞이에요', '가게는 오른쪽이에요', '가게는 오른쪽 뒤예요', '뒤쪽이에요', '가게는 왼쪽 뒤예요', '가게는 왼쪽이에요', '가게는 왼쪽 앞이에요'];
/** 칸 번호 → 글(위 칸 = 이 방향이에요 · 아래 칸 = 뒤쪽이에요) */
export function edgeWords(i) {
  return Number.isInteger(i) && i >= 0 && i < 8 ? EDGE_WORDS[i] : '';
}
const BASIS = { compass: '휴대폰 방향 기준', course: '걷는 방향 기준', north: '위가 북쪽 기준' };
/** 무엇을 기준으로 한 방향인지 */
export function basisWords(src) {
  return BASIS[src] || BASIS.north;
}
