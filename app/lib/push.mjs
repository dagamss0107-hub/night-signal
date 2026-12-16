// 밤장사 신호등 · 웹 알림 보내기(A03 · 12/15) — web-push(VAPID) · 서버만 씀
//   initPush(ENV)            → {ok, why} — .env VAPID 3칸을 읽어 둠(값은 밖으로 안 냄)
//   validSubscription(s)     → {endpoint, p256dh, auth} | null — 알려진 알림 서버 https 주소만(아무 주소로 POST 막기)
//   sendTo(db, sub, msg, o)  → {ok, status, removed} — msg = {title, body, url:'/owner', tag}
//       · urgency high · TTL 600초 · 410/404 면 push_subs 에서 지움 · 다른 실패는 fail_count +1
//       · push_log 에 한 줄(device, kind, biz_date, sent_at, status, title) · 실패해도 던지지 않음
//       · o.demo(시연 시계 켜짐) 또는 o.test 면 제목 앞 '[시연] '
//   알림 서버 주소(endpoint)는 일종의 열쇠라 로그 · 응답에 쓰지 않음(호스트만)
import { sendNotification } from 'web-push';

let VAPID = null;

export function initPush(ENV = {}) {
  const subject = ENV.VAPID_SUBJECT || '';
  const publicKey = ENV.VAPID_PUBLIC_KEY || '';
  const privateKey = ENV.VAPID_PRIVATE_KEY || '';
  if (!publicKey || !privateKey) { VAPID = null; return { ok: false, why: 'VAPID 키 없음(node tools/ops.mjs vapid)' }; }
  if (!/^(https:\/\/|mailto:)/.test(subject)) { VAPID = null; return { ok: false, why: 'VAPID_SUBJECT 가 https:// 주소가 아님' }; }
  VAPID = { subject, publicKey, privateKey };
  return { ok: true, why: null };
}
export const pushReady = () => !!VAPID;

// 크롬 · 삼성 인터넷(FCM) · 파이어폭스 · 엣지(WNS) · 사파리(애플) 알림 서버만
const PUSH_HOST_RE = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9-]+(\.[a-z0-9-]+)*\.push\.apple\.com)$/i;
const B64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

export function validSubscription(s) {
  if (!s || typeof s !== 'object') return null;
  const endpoint = typeof s.endpoint === 'string' ? s.endpoint.trim() : '';
  if (!endpoint || endpoint.length > 1000) return null;
  let u;
  try { u = new URL(endpoint); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || !PUSH_HOST_RE.test(u.hostname)) return null;
  const p256dh = s.keys?.p256dh;
  const auth = s.keys?.auth;
  if (typeof p256dh !== 'string' || p256dh.length < 40 || p256dh.length > 200 || !B64URL_RE.test(p256dh)) return null;
  if (typeof auth !== 'string' || auth.length < 8 || auth.length > 64 || !B64URL_RE.test(auth)) return null;
  return { endpoint, p256dh, auth };
}

export const endpointHost = (ep) => { try { return new URL(ep).hostname; } catch { return '?'; } };

const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

export async function sendTo(db, sub, msg = {}, o = {}) {
  const nowIso = o.nowIso || new Date().toISOString();
  let title = cut(msg.title || '밤장사 신호등', 80);
  if ((o.demo || o.test) && !title.startsWith('[시연]')) title = `[시연] ${title}`;
  const payload = JSON.stringify({
    title, body: cut(msg.body, 240), url: typeof msg.url === 'string' && msg.url.startsWith('/') ? msg.url : '/owner',
    tag: cut(msg.tag || 'nh', 40),
  });
  let status = 0;
  let removed = false;
  let err = null;
  if (!VAPID) {
    err = 'VAPID 키 없음';
  } else {
    try {
      const r = await sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { vapidDetails: VAPID, TTL: 600, urgency: 'high', timeout: 10000 },
      );
      status = r.statusCode;
    } catch (e) {
      status = Number(e?.statusCode) || 0;
      err = status ? `알림 서버 ${status}` : (e?.code || '보내기 실패');
    }
  }
  try {
    if (status >= 200 && status < 300) {
      db.prepare('UPDATE push_subs SET last_ok = ?, fail_count = 0 WHERE id = ?').run(nowIso, sub.id);
    } else if (status === 404 || status === 410) {
      db.prepare('DELETE FROM push_subs WHERE id = ?').run(sub.id); // 구독이 끝남(앱 지움 · 권한 끔)
      removed = true;
    } else if (sub.id != null) {
      db.prepare('UPDATE push_subs SET fail_count = COALESCE(fail_count, 0) + 1 WHERE id = ?').run(sub.id);
    }
    db.prepare('INSERT INTO push_log (device, kind, biz_date, sent_at, status, title) VALUES (?, ?, ?, ?, ?, ?)')
      .run(sub.device ?? null, o.kind || 'test', o.biz_date ?? null, nowIso, status, title);
  } catch (e) {
    o.log?.(`push_log 쓰기 실패: ${e.message}`);
  }
  if (err) o.log?.(`알림 실패 ${sub.device ? sub.device.slice(0, 6) : '?'} → ${endpointHost(sub.endpoint)} · ${err}${removed ? ' · 구독 지움' : ''}`);
  return { ok: status >= 200 && status < 300, status, removed, error: err };
}
