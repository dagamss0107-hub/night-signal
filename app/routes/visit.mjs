// 밤장사 신호등 · 들어온 사람 세기(12/18 J29 · 다감님 "들어온 사람 체크하는 거, 중복 IP 나 ADID 값은 알아서 카운팅")
//   웹에는 광고 ID(ADID)가 없어서 화면이 기기에 심는 무작위 번호(vid · localStorage · 22자)가 그 자리를 맡음
//   POST /api/visit {vid, page, inv?} → 204(화면은 답을 안 기다림 · fetch keepalive 또는 sendBeacon)
//        · vid = 영문 · 숫자 22자 · page = '/near' 같은 길(40자) · inv = 초대 꼬리표(영문 · 숫자 12자 · 지금은 받기만)
//        · JSON 본문만(application/json · sendBeacon 의 text/plain 도 받음) · Origin(없으면 Referer)이 공개 주소 · localhost 가 아니면 403
//        · 하루 · 기기 · 화면마다 한 줄(같은 기기가 다시 오면 n 만 올림) · 기기당 하루 200줄 · 전체 하루 2만 줄을 넘으면 새 줄은 조용히 버림(204)
//        · IP · 기기 값 · 브라우저 글자(UA 앞 60자)는 HMAC 값만 남김(열쇠 = .env NH_PII_KEY · 없으면 서버를 켤 때 만든 임시 값) · 기록에 원문 없음
//   세는 법(조종석 12/18 18:2x 정함 · 시험으로 고정)
//     ① 주 지표 devices_raw = 하루 동안 서로 다른 기기 값 수(조종석 12/18 18:2x · 행사장은 IP 하나에 같은 기종이 많아 합친 수는 '적어도'로만)
//     ② 기기 값을 지우고 다시 온 사람(비밀 탭 · 저장 지움)은 '같은 IP + 같은 UA 에서, 앞 기기 값이 마지막으로 보인 뒤 10분 안에 처음 나온 새 기기 값'이면 한 사람으로 합침
//        (앞 기기 값이 새 값이 나온 뒤에도 계속 보이면 다른 사람 — 같은 와이파이 · 같은 아이폰 기종은 UA 까지 같아서 동시에 쓰는 두 사람을 합치지 않으려고)
//     ③ IP 만으로는 합치지 않음(행사장 와이파이는 모두 같은 IP) ④ 숫자 셋: devices(합친 사람 수) · devices_raw(합치기 전 기기 값 수) · ips · views(화면 연 횟수)
//     ⑤ X-Forwarded-For 없이 이 PC(127.0.0.1 · ::1)에서 온 요청 = 안쪽(촬영 · 점검 도구 · 우리 화면) → inner 로 따로 · 주 지표에서 뺌
//   GET /api/ops/visits(운영 열쇠 x-ops-key) → {today, yesterday} 마다 {day, summary, devices_raw(주 지표 · 조종석 12/18), devices(합친 수 = 적어도), ips, views, inner:{devices, views}, by_page, by_hour, by_inv}
//   GET /api/visit/today → {ok, near_devices(오늘 손님 지도를 연 서로 다른 기기), all_devices}(J31 · 누구나 · 숫자만 · 안쪽 뺌)
//   12/19 13:00 정리 때 지우지 않음(원문이 없어 숫자만 남음)
import crypto from 'node:crypto';
import { clientIp, publicUrl } from '../lib/sms.mjs';
import { piiKeys, macOf } from '../lib/pii.mjs';
import { guardOps } from '../lib/ops-auth.mjs';

export const VISIT = { deviceRows: 200, dayRows: 20000, mergeMin: 10 };
const VID_RE = /^[A-Za-z0-9]{22}$/; const INV_RE = /^[A-Za-z0-9]{1,12}$/; const PAGE_RE = /^\/[A-Za-z0-9/_.-]{0,39}$/;
const SALT = crypto.randomBytes(32);
const LOOP = /^(127\.|::1$|::ffff:127\.)/;

// ② 합치기 — rows: 기기 값마다 {vid_h, ip_h, ua_h, first, last}(KST ISO) → 사람 수
export function mergeDevices(vids, minutes = VISIT.mergeMin) {
  const people = new Map();   // ip_h|ua_h → [{last}]
  let n = 0;
  for (const v of [...vids].sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0))) {
    const k = `${v.ip_h}|${v.ua_h}`; const list = people.get(k) || []; people.set(k, list);
    const t = Date.parse(v.first);
    const p = v.ip_h && v.ua_h ? list.find((x) => { const gap = t - Date.parse(x.last); return gap >= 0 && gap <= minutes * 60000; }) : null;
    if (p) { if (v.last > p.last) p.last = v.last; } else { list.push({ last: v.last }); n++; }
  }
  return n;
}

export default (ctx) => {
  if (ctx.db) {
    try {
      ctx.db.exec(`CREATE TABLE IF NOT EXISTS visits (
        day TEXT NOT NULL, vid_h TEXT NOT NULL, ip_h TEXT, ua_h TEXT, page TEXT NOT NULL DEFAULT '', inv TEXT, is_inner INTEGER NOT NULL DEFAULT 0,
        first_at TEXT NOT NULL, last_at TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 1, UNIQUE (day, vid_h, page));
        CREATE INDEX IF NOT EXISTS visits_day ON visits (day, is_inner);`);
    } catch (e) { ctx.log(`방문 표를 못 만듦 · ${ctx.scrub ? ctx.scrub(e.message) : 'DB'}`); }
  }
  const mac = (kind, v) => { const k = piiKeys(ctx.ENV); return k ? macOf(k, kind, v) : crypto.createHmac('sha256', SALT).update(`${kind}:${v}`).digest('base64url').slice(0, 32); };
  const allowed = () => { const s = new Set([`http://localhost:${ctx.PORT}`, `http://127.0.0.1:${ctx.PORT}`]); try { const u = publicUrl(ctx.ENV); if (u) s.add(new URL(u).origin); } catch { /* 주소 꼴 아님 */ } return s; };
  const fromUs = (req) => {
    const ok = allowed(); const o = String(req.headers?.origin || '');
    if (o) return ok.has(o);
    try { return ok.has(new URL(String(req.headers?.referer || '')).origin); } catch { return false; }
  };
  const noContent = (res) => { if (typeof res.writeHead === 'function') { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); } else res.status = 204; };
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });

  async function post(req, res) {
    if (!ctx.db) return noContent(res);
    if (!fromUs(req)) return bad(res, '이 주소에서 보낸 요청만 받아요', 403);
    if (!/^(application\/json|text\/plain)\b/i.test(String(req.headers?.['content-type'] || ''))) return bad(res, 'JSON 으로 보내 주세요', 415);
    const b = await ctx.readBody(req, 1024);
    const vid = typeof b?.vid === 'string' ? b.vid : '';
    if (!VID_RE.test(vid)) return bad(res, '기기 값(vid · 22자)이 필요해요');
    const page = typeof b?.page === 'string' && PAGE_RE.test(b.page) ? b.page : '';
    const inv = typeof b?.inv === 'string' && INV_RE.test(b.inv) ? b.inv : null;
    const xff = clientIp(req); const remote = req.socket?.remoteAddress || '';
    const inner = !xff && (!remote || LOOP.test(remote)) ? 1 : 0;
    const ip = xff || remote || 'none';
    const ua = String(req.headers?.['user-agent'] || '').slice(0, 60);
    const at = ctx.kstIso(); const day = at.slice(0, 10);
    const vidH = mac('vid', vid); const ipH = mac('ip', ip); const uaH = mac('ua', ua);
    const db = ctx.db;
    const had = db.prepare('SELECT 1 FROM visits WHERE day = ? AND vid_h = ? AND page = ?').get(day, vidH, page);
    if (!had) {
      if (db.prepare('SELECT COUNT(*) AS n FROM visits WHERE day = ?').get(day).n >= VISIT.dayRows) return noContent(res);
      if (db.prepare('SELECT COUNT(*) AS n FROM visits WHERE day = ? AND vid_h = ?').get(day, vidH).n >= VISIT.deviceRows) return noContent(res);
    }
    db.prepare(`INSERT INTO visits (day, vid_h, ip_h, ua_h, page, inv, is_inner, first_at, last_at, n) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      ON CONFLICT (day, vid_h, page) DO UPDATE SET n = n + 1, last_at = excluded.last_at, inv = COALESCE(visits.inv, excluded.inv)`)
      .run(day, vidH, ipH, uaH, page, inv, inner, at, at);
    noContent(res);
  }

  function dayStats(day) {
    const db = ctx.db;
    const rows = db.prepare('SELECT vid_h, ip_h, ua_h, page, inv, is_inner, first_at, last_at, n FROM visits WHERE day = ?').all(day);
    const out = rows.filter((r) => !r.is_inner); const inn = rows.filter((r) => r.is_inner);
    const byVid = new Map();
    for (const r of out) { const v = byVid.get(r.vid_h); if (!v) byVid.set(r.vid_h, { vid_h: r.vid_h, ip_h: r.ip_h, ua_h: r.ua_h, first: r.first_at, last: r.last_at }); else { if (r.first_at < v.first) Object.assign(v, { first: r.first_at, ip_h: r.ip_h, ua_h: r.ua_h }); if (r.last_at > v.last) v.last = r.last_at; } }
    const group = (key) => { const m = new Map(); for (const r of out) { const k = key(r); if (k == null) continue; const g = m.get(k) || { v: new Set(), views: 0 }; g.v.add(r.vid_h); g.views += r.n; m.set(k, g); } return m; };
    const pages = group((r) => r.page || '(없음)'); const invs = group((r) => r.inv);
    const hours = new Map(); for (const v of byVid.values()) { const h = v.first.slice(11, 13); hours.set(h, (hours.get(h) || 0) + 1); }
    const devices = mergeDevices([...byVid.values()]); const views = out.reduce((a, r) => a + r.n, 0);
    return {
      day, summary: `${day.slice(5).replace('-', '/')} 들어온 기기 ${byVid.size}대(적어도 ${devices}명) · 화면 ${views}번`,
      devices_raw: byVid.size, devices, ips: new Set(out.map((r) => r.ip_h)).size, views,
      inner: { devices: new Set(inn.map((r) => r.vid_h)).size, views: inn.reduce((a, r) => a + r.n, 0) },
      by_page: [...pages].map(([page, g]) => ({ page, devices: g.v.size, views: g.views })).sort((a, b) => b.devices - a.devices || b.views - a.views),
      by_hour: [...hours].map(([h, n]) => ({ h, new_devices: n })).sort((a, b) => (a.h < b.h ? -1 : 1)),
      by_inv: [...invs].map(([inv, g]) => ({ inv, devices: g.v.size, views: g.views })).sort((a, b) => b.devices - a.devices),
    };
  }

  function list(req, res) {
    if (!guardOps(ctx, req, res)) return;
    if (!ctx.db) return bad(res, '앱 DB 를 못 열었어요', 503);
    const today = ctx.kstIso().slice(0, 10);
    const y = new Date(Date.parse(`${today}T12:00:00+09:00`) - 86400000); const yday = new Date(y.getTime() + 9 * 3600000).toISOString().slice(0, 10);
    ctx.sendJson(res, 200, { ok: true, today: dayStats(today), yesterday: dayStats(yday) });
  }

  // 사장님 화면 '오늘 손님 지도를 연 분 n명'(J31 · 누구나 · 숫자만 · 이 PC 안쪽 뺌)
  function today(req, res) {
    if (!ctx.db) return ctx.sendJson(res, 200, { ok: true, near_devices: 0, all_devices: 0 });
    const day = ctx.kstIso().slice(0, 10);
    const near = ctx.db.prepare("SELECT COUNT(DISTINCT vid_h) AS n FROM visits WHERE day = ? AND is_inner = 0 AND (page = '/near' OR page LIKE '/near/%' OR page = '/near.html')").get(day).n;
    const all = ctx.db.prepare('SELECT COUNT(DISTINCT vid_h) AS n FROM visits WHERE day = ? AND is_inner = 0').get(day).n;
    ctx.sendJson(res, 200, { ok: true, near_devices: near, all_devices: all });
  }

  return [['POST', /^\/api\/visit$/, post], ['GET', /^\/api\/visit\/today$/, today], ['GET', /^\/api\/ops\/visits$/, list]];
};
