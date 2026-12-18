// 밤장사 신호등 · 초대(12/18 J31 v1 · 다감님 "상권 내 사장님들끼리 연계 · 초대 기능으로 혜택 · 고객이 많을수록 사장님들은 저절로 쓰게")
//   혜택은 우리 돈이 안 드는 것만: 같이 켠 가게가 3 · 5 · 10곳이 되면 골목 빛이 한 단계씩 밝아짐(지도와 같은 기준) · 상품권 · 할인 없음
//   POST /api/invite {kind:'owner', device} | {kind:'guest', vid, area?} → {ok, kind, code(영문 · 숫자 10자 · 같은 사람은 늘 같은 값), url, area}
//        · owner 는 번호 확인된 사장님만(owners.phone_verified_at 읽기만) · 아니면 403 {why:'phone_required'}
//        · url = NH_PUBLIC_URL(없으면 요청 Origin) + /owner?inv=<code>(사장님) · /near?inv=<code>[&area=](손님)
//   POST /api/invite/accept {device, code} → {ok, counted} — 초대받은 사장님이 번호 확인을 마친 뒤 한 번 · 자기 초대 · 없는 code · 번호 확인 전 · 이미 센 기기는 조용히 counted:false
//   GET  /api/invite/stats?code= | ?device= | ?vid= → {ok, code, visits(그 꼬리표로 들어온 서로 다른 기기 · 안쪽 뺌), owners(받아들인 가게 수), area, lit(그 골목 지금 켜진 불), next:{step, need}} — 숫자만
//   지킬 것: JSON 만 · POST 는 Origin 검사 · 기기 · vid 는 HMAC 으로만 표에 · 사람당 하루 POST 50번 · 기록에 원문 없음 · owners · lights · visits 는 읽기만(SELECT)
import crypto from 'node:crypto';
import { originOk, publicUrl } from '../lib/sms.mjs';
import { piiKeys, macOf } from '../lib/pii.mjs';
import { litCount } from '../lib/lights.mjs';

export const INVITE = { steps: [3, 5, 10], dayMax: 50 };
const ID_RE = /^[A-Za-z0-9]{22}$/; const CODE_RE = /^[A-Za-z0-9]{10}$/; const AREA_RE = /^[a-z0-9_]{1,40}$/;
const B62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const SALT = crypto.randomBytes(32);

// 다음 골목 빛 단계 — lit = 그 골목에 켜진 불 수
export function nextStep(lit, steps = INVITE.steps) {
  const n = Number(lit) || 0; let step = 0;
  for (let i = 0; i < steps.length; i++) if (n >= steps[i]) step = i + 1;
  return { step, need: steps[step] != null ? steps[step] - n : 0 };
}

export default (ctx) => {
  if (ctx.db) {
    try {
      ctx.db.exec(`CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, kind TEXT NOT NULL, who_h TEXT NOT NULL, area TEXT, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS invite_accepts (code TEXT NOT NULL, device_h TEXT NOT NULL UNIQUE, at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS invite_accepts_code ON invite_accepts (code);`);
    } catch (e) { ctx.log(`초대 표를 못 만듦 · ${ctx.scrub ? ctx.scrub(e.message) : 'DB'}`); }
  }
  const hmac = (kind, v) => { const k = piiKeys(ctx.ENV); return k ? macOf(k, kind, v) : crypto.createHmac('sha256', SALT).update(`${kind}:${v}`).digest('base64url').slice(0, 32); };
  const codeOf = (kind, id) => { const h = Buffer.from(hmac(`inv-code-${kind}`, id), 'utf8'); const d = crypto.createHash('sha256').update(h).digest(); return Array.from(d.subarray(0, 10), (b) => B62[b % 62]).join(''); };
  const whoOf = (kind, id) => hmac(`inv-${kind}`, id);
  const bad = (res, msg, status = 400, extra = {}) => ctx.sendJson(res, status, { error: msg, ...extra });
  const uses = new Map();   // 하루 · 사람마다 POST 수(서버를 다시 켜면 새로 셈)
  const tooMany = (who) => { const k = `${ctx.kstIso().slice(0, 10)}|${who}`; const n = (uses.get(k) || 0) + 1; uses.set(k, n); if (uses.size > 50000) uses.clear(); return n > INVITE.dayMax; };
  const base = (req) => { const u = publicUrl(ctx.ENV); if (u) return u; const o = String(req.headers?.origin || ''); return o || `http://localhost:${ctx.PORT}`; };
  const guard = (req, res) => {
    if (!ctx.db) { bad(res, '앱 DB 를 못 열었어요', 503); return false; }
    if (!originOk(req, ctx)) { bad(res, '이 주소에서 보낸 요청만 받아요', 403); return false; }
    if (!/^application\/json\b/i.test(String(req.headers?.['content-type'] || ''))) { bad(res, 'JSON 으로 보내 주세요', 415); return false; }
    return true;
  };
  const ownerRow = (device) => { try { return ctx.db.prepare('SELECT device, area, phone_verified_at FROM owners WHERE device = ?').get(device) || null; } catch { return null; } };

  async function make(req, res) {
    if (!guard(req, res)) return;
    const b = await ctx.readBody(req, 1024);
    const kind = b?.kind === 'owner' || b?.kind === 'guest' ? b.kind : null;
    if (!kind) return bad(res, "kind 는 'owner' 또는 'guest'");
    const id = kind === 'owner' ? b.device : b.vid;
    if (typeof id !== 'string' || !ID_RE.test(id)) return bad(res, kind === 'owner' ? '기기 열쇠(device · 22자)가 필요해요' : '기기 값(vid · 22자)이 필요해요');
    const who = whoOf(kind, id);
    if (tooMany(who)) return bad(res, '오늘 요청이 너무 많아요', 429);
    let area = null;
    if (kind === 'owner') {
      const o = ownerRow(id);
      if (!o || !o.phone_verified_at) return bad(res, '번호 확인을 마친 사장님만 초대할 수 있어요', 403, { why: 'phone_required' });
      area = o.area && AREA_RE.test(o.area) ? o.area : null;
    } else if (typeof b.area === 'string' && AREA_RE.test(b.area)) area = b.area;
    const code = codeOf(kind, id);
    ctx.db.prepare('INSERT OR IGNORE INTO invites (code, kind, who_h, area, created_at) VALUES (?, ?, ?, ?, ?)').run(code, kind, who, area, ctx.kstIso());
    if (area) ctx.db.prepare('UPDATE invites SET area = ? WHERE code = ? AND (area IS NULL OR area <> ?)').run(area, code, area);
    const path = kind === 'owner' ? `/owner?inv=${code}` : `/near?inv=${code}${area ? `&area=${area}` : ''}`;
    let url; try { url = new URL(path, base(req)).href; } catch { url = path; }
    ctx.log(`초대 링크 · ${kind}${area ? ' · ' + area : ''}`);
    ctx.sendJson(res, 200, { ok: true, kind, code, url, area });
  }

  async function accept(req, res) {
    if (!guard(req, res)) return;
    const b = await ctx.readBody(req, 1024);
    const device = typeof b?.device === 'string' ? b.device : ''; const code = typeof b?.code === 'string' ? b.code : '';
    if (!ID_RE.test(device) || !CODE_RE.test(code)) return bad(res, '기기 열쇠(22자)와 초대 꼬리표(10자)가 필요해요');
    const devH = whoOf('owner', device);
    if (tooMany(devH)) return bad(res, '오늘 요청이 너무 많아요', 429);
    const no = () => ctx.sendJson(res, 200, { ok: true, counted: false });
    const inv = ctx.db.prepare('SELECT code, kind, who_h FROM invites WHERE code = ?').get(code);
    if (!inv) return no();
    if (inv.who_h === devH) return no();   // 자기 초대
    const o = ownerRow(device); if (!o || !o.phone_verified_at) return no();
    const r = ctx.db.prepare('INSERT OR IGNORE INTO invite_accepts (code, device_h, at) VALUES (?, ?, ?)').run(code, devH, ctx.kstIso());
    const counted = Number(r.changes) > 0;
    if (counted) ctx.log('초대 받아들임 · 사장님 1');
    ctx.sendJson(res, 200, { ok: true, counted });
  }

  function stats(req, res, q) {
    if (!ctx.db) return bad(res, '앱 DB 를 못 열었어요', 503);
    let code = q?.get?.('code') || ''; const device = q?.get?.('device') || ''; const vid = q?.get?.('vid') || '';
    let area = null;
    if (ID_RE.test(device)) { code = codeOf('owner', device); const o = ownerRow(device); if (o?.area && AREA_RE.test(o.area)) area = o.area; }
    else if (ID_RE.test(vid)) code = codeOf('guest', vid);
    else if (!CODE_RE.test(code)) return bad(res, 'code(10자) · device · vid 가운데 하나가 필요해요');
    const inv = ctx.db.prepare('SELECT kind, area FROM invites WHERE code = ?').get(code);
    if (!area && inv?.area) area = inv.area;
    const qa = q?.get?.('area'); if (!area && qa && AREA_RE.test(qa)) area = qa;
    let visits = 0; try { visits = ctx.db.prepare('SELECT COUNT(DISTINCT vid_h) AS n FROM visits WHERE inv = ? AND is_inner = 0').get(code).n; } catch { /* 방문 표 없음 */ }
    const owners = ctx.db.prepare('SELECT COUNT(*) AS n FROM invite_accepts WHERE code = ?').get(code).n;
    const lit = area ? litCount(ctx, area) : null;   // 지도와 같은 셈
    ctx.sendJson(res, 200, { ok: true, code, visits, owners, area, lit, next: area ? nextStep(lit) : null });
  }

  return [['POST', /^\/api\/invite$/, make], ['POST', /^\/api\/invite\/accept$/, accept], ['GET', /^\/api\/invite\/stats$/, stats]];
};
