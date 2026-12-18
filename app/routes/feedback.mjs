// 밤장사 신호등 · 한마디 남기기(12/18 J28 · 다감님 "멘토님들이 QR 로 써 보시고 마지막에 코멘트 넣어주실 수 있는 부분")
//   POST /api/feedback {text, who?, page?} → 200 {ok:true}
//        · text = 1~300자(앞뒤 공백 · 제어 글자 · 방향 바꾸는 글자 뺌 · 줄바꿈은 두 줄까지만)
//        · who = 'mentor' | 'judge' | 'owner' | 'guest' | 없음(null) · page = '/try' 같은 길(40자 · 그 밖은 null)
//        · JSON 만(아니면 415) · Origin 이 공개 주소 · localhost 가 아니면 403(lib/sms.mjs originOk)
//        · 손님 IP(X-Forwarded-For 마지막 값 · 없으면 원격 주소)의 HMAC 으로 하루 60건 · 전체 하루 500건 → 넘으면 429
//          (12/18 밤 5 → 60: 행사장 와이파이는 모두 같은 IP 라 멘토님 · 심사위원님 전체가 하루 5건에서 막혔음 · 문자 IP 한도와 같은 까닭)
//        · IP 원문은 남기지 않음(HMAC 만) · 기록(log)에는 글자 수만 · 본문은 로그에 안 찍음
//   GET  /api/feedback → 200 {ok:true}(받는 곳이 있는지만 · 누구나 · 저장 · 셈 없음)
//   GET  /api/ops/feedback → 최근 100건 + 오늘 · 전체 수(운영 열쇠 x-ops-key · lib/ops-auth.mjs)
//   표 feedback 는 이 파일이 '없을 때만 만들기' · 12/19 13:00 정리 때 지우지 않음(다감님이 읽을 자료 · 번호 같은 개인정보는 화면에서 받지 않음)
import crypto from 'node:crypto';
import { originOk, clientIp } from '../lib/sms.mjs';
import { piiKeys, macOf } from '../lib/pii.mjs';
import { guardOps } from '../lib/ops-auth.mjs';

export const FEEDBACK = { maxLen: 300, ipDay: 60, allDay: 500, whos: ['mentor', 'judge', 'owner', 'guest'] };
const SALT = crypto.randomBytes(32);   // NH_PII_KEY 가 없을 때만 씀(서버를 다시 켜면 바뀜 → 그날 IP 한도가 새로 셈)

// 글 다듬기 — 제어 글자(줄바꿈 빼고) · 폭 없는 글자 · 방향 바꾸는 글자를 빼고 앞뒤 공백 정리
export function cleanFeedback(s) {
  return String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim();
}
export const cleanPage = (p) => (typeof p === 'string' && /^\/[A-Za-z0-9/_.-]{0,39}$/.test(p) ? p : null);
export const cleanWho = (w) => (FEEDBACK.whos.includes(w) ? w : null);

export default (ctx) => {
  const db = ctx.db;
  if (db) {
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, page TEXT, who TEXT, text TEXT NOT NULL, ip_h TEXT);
        CREATE INDEX IF NOT EXISTS feedback_ip ON feedback (ip_h, at);`);
    } catch (e) { ctx.log(`한마디 표를 못 만듦 · ${ctx.scrub ? ctx.scrub(e.message) : 'DB'}`); }
  }
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const ipHashOf = (ip) => { const k = piiKeys(ctx.ENV); return k ? macOf(k, 'fb-ip', ip) : crypto.createHmac('sha256', SALT).update(`fb-ip:${ip}`).digest('base64url').slice(0, 32); };

  async function post(req, res) {
    if (!ctx.db) return bad(res, '앱 DB 를 못 열어 의견을 남길 수 없어요', 503);
    if (!originOk(req, ctx)) return bad(res, '이 주소에서 보낸 요청만 받아요', 403);
    if (!/^application\/json\b/i.test(String(req.headers?.['content-type'] || ''))) return bad(res, 'JSON 으로 보내 주세요', 415);
    const b = await ctx.readBody(req, 4096);
    const text = cleanFeedback(b?.text);
    const len = Array.from(text).length;
    if (!len || len > FEEDBACK.maxLen) return bad(res, `의견은 1~${FEEDBACK.maxLen}자로 적어 주세요`);
    const who = cleanWho(b?.who); const page = cleanPage(b?.page);
    const ip = clientIp(req) || req.socket?.remoteAddress || 'none';
    const ipH = ipHashOf(ip);
    const at = ctx.kstIso(); const day = at.slice(0, 10);
    const all = ctx.db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE substr(at, 1, 10) = ?').get(day).n;
    if (all >= FEEDBACK.allDay) return bad(res, '오늘은 의견을 충분히 받았어요 · 고맙습니다', 429);
    const mine = ctx.db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE ip_h = ? AND substr(at, 1, 10) = ?').get(ipH, day).n;
    if (mine >= FEEDBACK.ipDay) return bad(res, `오늘은 ${FEEDBACK.ipDay}번까지 남길 수 있어요 · 고맙습니다`, 429);
    ctx.db.prepare('INSERT INTO feedback (at, page, who, text, ip_h) VALUES (?, ?, ?, ?, ?)').run(at, page, who, text, ipH);
    ctx.log(`한마디 · ${who || '-'} · ${page || '-'} · ${len}자`);
    ctx.sendJson(res, 200, { ok: true });
  }

  function list(req, res) {
    if (!guardOps(ctx, req, res)) return;
    if (!ctx.db) return bad(res, '앱 DB 를 못 열었어요', 503);
    const day = ctx.kstIso().slice(0, 10);
    const rows = ctx.db.prepare('SELECT id, at, page, who, text FROM feedback ORDER BY id DESC LIMIT 100').all();
    const today = ctx.db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE substr(at, 1, 10) = ?').get(day).n;
    const total = ctx.db.prepare('SELECT COUNT(*) AS n FROM feedback').get().n;
    ctx.sendJson(res, 200, { ok: true, today, total, items: rows.map((r) => ({ ...r })) });
  }

  // 화면이 '의견 받는 곳이 있는지'만 보는 길(누구나 · 저장 안 함 · 한도 셈 없음)
  const ping = (req, res) => ctx.sendJson(res, 200, { ok: true });

  return [['POST', /^\/api\/feedback$/, post], ['GET', /^\/api\/feedback$/, ping], ['GET', /^\/api\/ops\/feedback$/, list]];
};
