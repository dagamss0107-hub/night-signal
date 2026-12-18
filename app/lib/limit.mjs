// 횟수 한도(12/18 보안 점검 4~9번) — 메모리에만 세는 '시간 창' 한도 · 길(routes)이 같이 씀
//   기기 열쇠는 보내는 쪽이 지어낼 수 있어서 '기기당 한 번'만으로는 도배를 못 막음 → 손님 IP 로 한 번 더 셈
//   행사장 와이파이는 모두 같은 IP 라 한도는 넉넉히(수십 명이 한꺼번에 써도 안 걸리게) · 창은 10분(걸려도 10분 뒤 풀림)
//   IP 원문은 이 메모리 표의 열쇠로만 쓰고 기록 · DB 에 남기지 않음 · 서버를 다시 켜면 새로 셈 · 자동 재시도 없음
//
//   createLimiter({now}) → {take(key, max, winMs) → 0(통과 · 한 번 셈) | 남은 초(막힘 · 안 셈), left(key, max, winMs) → 남은 초(세지 않고 보기), size()}
//   limiterOf(ctx)       → 그 서버(ctx)에 하나 — ctx.realNow 가 있으면 그 시계(시험)
//   ipOf(req)            → 손님 IP(lib/sms.mjs clientIp = 공개 주소 손님은 중계가 붙인 값 · 와이파이에서 바로 붙으면 붙은 주소)
//                           이 PC 안쪽(127.0.0.1 · 머리줄 없음 = 촬영 · 점검 · 자동 시연 도구)은 '' → IP 한도를 건너뜀(전체 한도는 그대로)
//   limited(ctx, res, req, name, max, winMs = 10분) → 막혔으면 429 를 보내고 true(길은 바로 return) · 아니면 false
import { clientIp } from './sms.mjs';

export const WIN_10MIN = 10 * 60000;
export const LIMIT_NOTE = '지금 요청이 많아요 · 잠시 뒤 다시 해 주세요';

export function createLimiter({ now = () => Date.now(), maxKeys = 5000 } = {}) {
  const hits = new Map();   // 열쇠 → [시각…](오래된 것부터)
  const live = (key, winMs, t) => {
    const l = hits.get(key);
    if (!l) return null;
    while (l.length && t - l[0] >= winMs) l.shift();
    if (!l.length) { hits.delete(key); return null; }
    return l;
  };
  const waitOf = (l, max, winMs, t) => (l && l.length >= max ? Math.max(1, Math.ceil((l[0] + winMs - t) / 1000)) : 0);
  function left(key, max, winMs) { const t = now(); return waitOf(live(key, winMs, t), max, winMs, t); }
  function take(key, max, winMs) {
    const t = now();
    const l = live(key, winMs, t);
    const wait = waitOf(l, max, winMs, t);
    if (wait) return wait;
    if (l) l.push(t); else hits.set(key, [t]);
    // 열쇠가 너무 많아지면 다 지난 것부터 · 그래도 많으면 오래된 열쇠부터 버림(메모리 지킴)
    if (hits.size > maxKeys) {
      for (const [k, v] of hits) { if (!v.length || t - v[v.length - 1] >= winMs) hits.delete(k); }
      for (const k of hits.keys()) { if (hits.size <= maxKeys) break; hits.delete(k); }
    }
    return 0;
  }
  return { take, left, size: () => hits.size };
}

export function limiterOf(ctx) {
  if (!ctx._limiter) ctx._limiter = createLimiter({ now: () => (typeof ctx.realNow === 'function' ? ctx.realNow() : Date.now()) });
  return ctx._limiter;
}

export const ipOf = (req) => clientIp(req) || '';

// 같은 IP 에서 name 길을 winMs 동안 max 번까지 — IP 를 모르면(이 PC 안쪽 도구 · 시험) 건너뜀
export function limited(ctx, res, req, name, max, winMs = WIN_10MIN) {
  const ip = ipOf(req);
  if (!ip) return false;
  const wait = limiterOf(ctx).take(`${name}|${ip}`, max, winMs);
  if (!wait) return false;
  tooMany(ctx, res, wait);
  return true;
}

// 429 한 줄(길마다 같은 꼴) — why:'too_many' · retry_after_s · Retry-After 머리줄
export function tooMany(ctx, res, wait = 60, msg = LIMIT_NOTE) {
  res.setHeader?.('Retry-After', String(wait));
  ctx.sendJson(res, 429, { error: msg, why: 'too_many', retry_after_s: wait });
}
