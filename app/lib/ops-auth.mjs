// 밤장사 신호등 · 운영 API 열쇠 확인(A03 · 12/15 · routes/push.mjs · routes/ops.mjs 가 같이 씀)
// 약속: OPS_KEY 가 없거나 16자 미만이면 운영 API 는 전부 403(undefined === undefined 통과 막기)
//       헤더 x-ops-key 가 .env OPS_KEY 와 같을 때만 통과 · 비교는 시간 일정(timingSafeEqual)
import crypto from 'node:crypto';

export const opsKeyReady = (ENV) => typeof ENV?.OPS_KEY === 'string' && ENV.OPS_KEY.length >= 16;

export function requireOps(ENV, req) {
  if (!opsKeyReady(ENV)) return false;
  const h = req?.headers?.['x-ops-key'];
  if (typeof h !== 'string' || !h) return false;
  const a = Buffer.from(h, 'utf8');
  const b = Buffer.from(ENV.OPS_KEY, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// 통과 못 하면 403 을 보내고 false
export function guardOps(ctx, req, res) {
  if (requireOps(ctx.ENV, req)) return true;
  ctx.sendJson(res, 403, {
    error: opsKeyReady(ctx.ENV) ? '운영 열쇠(x-ops-key)가 필요해요' : '운영 열쇠가 서버에 아직 없어요(.env OPS_KEY 16자 이상)',
  });
  return false;
}
