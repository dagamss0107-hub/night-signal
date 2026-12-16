// 밤장사 신호등 · 알림 구독 API(A03 · 12/15)
//   POST /api/push/subscribe   {device, role:'owner|guest', subscription:{endpoint, keys:{p256dh, auth}}} → {ok, id}
//   POST /api/push/unsubscribe {device, endpoint} → {ok}
//   POST /api/ops/push-now     {device|'all', title?} (헤더 x-ops-key) → {ok, sent, results:[{id, dev(앞 6자), host, status, removed}]}
//       device = 22자 열쇠 그대로 · 6~21자면 앞부분이 맞는 기기 하나(둘 이상이면 409) · 'all' = 모든 구독
//   공개 API 로는 남에게 보내지 못함(보내기는 운영 열쇠가 있는 push-now 와 서버 예약만)
import { initPush, pushReady, validSubscription, sendTo, endpointHost } from '../lib/push.mjs';
import { guardOps } from '../lib/ops-auth.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const PER_DEVICE = 5; // 한 기기 구독 최대(브라우저 여럿) — 넘으면 오래된 것부터 지움
const TOTAL_CAP = 20000;

export default (ctx) => {
  const init = initPush(ctx.ENV);
  if (!init.ok) ctx.log(`알림 꺼짐 — ${init.why}`);
  const noDb = (res) => ctx.sendJson(res, 503, { error: '앱 DB 를 못 열어 알림을 쓸 수 없어요' });
  // 기록 시각(created_at · sent_at)은 실제 시각 · 운행일(biz_date)은 시연 시계 기준(A04 ctx.bizNow)
  const nowIso = () => ctx.kstIso();
  const bizNow = () => (ctx.bizNow ? ctx.bizNow() : ctx.businessDate());

  async function subscribe(req, res) {
    const db = ctx.db;
    if (!db) return noDb(res);
    const b = await ctx.readBody(req, 4096);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return ctx.sendJson(res, 400, { error: '기기 열쇠(device · 22자)가 필요해요' });
    const role = b.role === 'guest' ? 'guest' : b.role === 'owner' || b.role == null ? 'owner' : null;
    if (!role) return ctx.sendJson(res, 400, { error: "role 은 'owner' 또는 'guest'" });
    const s = validSubscription(b.subscription);
    if (!s) return ctx.sendJson(res, 400, { error: '알림 구독 꼴이 아니에요(브라우저 알림 서버 https 주소 · p256dh · auth)' });
    if (!pushReady()) return ctx.sendJson(res, 503, { error: '서버 알림 키가 아직 없어요' });
    const now = nowIso();
    const had = db.prepare('SELECT id FROM push_subs WHERE endpoint = ?').get(s.endpoint);
    if (!had) {
      const total = db.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n;
      if (total >= TOTAL_CAP) return ctx.sendJson(res, 503, { error: '알림 구독이 가득 찼어요' });
      const mine = db.prepare('SELECT id FROM push_subs WHERE device = ? ORDER BY id').all(device);
      for (const r of mine.slice(0, Math.max(0, mine.length - (PER_DEVICE - 1)))) db.prepare('DELETE FROM push_subs WHERE id = ?').run(r.id);
    }
    db.prepare(`INSERT INTO push_subs (device, role, endpoint, p256dh, auth, created_at, last_ok, fail_count)
      VALUES (?, ?, ?, ?, ?, ?, NULL, 0)
      ON CONFLICT(endpoint) DO UPDATE SET device = excluded.device, role = excluded.role,
        p256dh = excluded.p256dh, auth = excluded.auth, fail_count = 0`)
      .run(device, role, s.endpoint, s.p256dh, s.auth, now);
    const id = db.prepare('SELECT id FROM push_subs WHERE endpoint = ?').get(s.endpoint).id;
    ctx.log(`알림 구독 ${had ? '고침' : '새로'} ${device.slice(0, 6)} · ${role} · ${endpointHost(s.endpoint)}`);
    ctx.sendJson(res, had ? 200 : 201, { ok: true, id });
  }

  async function unsubscribe(req, res) {
    const db = ctx.db;
    if (!db) return noDb(res);
    const b = await ctx.readBody(req, 4096);
    const device = typeof b.device === 'string' ? b.device : '';
    const endpoint = typeof b.endpoint === 'string' ? b.endpoint : '';
    if (!DEVICE_RE.test(device) || !endpoint) return ctx.sendJson(res, 400, { error: 'device · endpoint 가 필요해요' });
    const r = db.prepare('DELETE FROM push_subs WHERE device = ? AND endpoint = ?').run(device, endpoint);
    ctx.sendJson(res, 200, { ok: true, removed: Number(r.changes) });
  }

  async function pushNow(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    if (!db) return noDb(res);
    const b = await ctx.readBody(req, 4096);
    const dev = typeof b.device === 'string' ? b.device.trim() : '';
    let subs;
    if (dev === 'all') {
      subs = db.prepare('SELECT * FROM push_subs ORDER BY id').all();
    } else if (DEVICE_RE.test(dev)) {
      subs = db.prepare('SELECT * FROM push_subs WHERE device = ? ORDER BY id').all(dev);
    } else if (/^[A-Za-z0-9]{6,21}$/.test(dev)) {
      subs = db.prepare('SELECT * FROM push_subs WHERE substr(device, 1, ?) = ? ORDER BY id').all(dev.length, dev);
      const devices = new Set(subs.map((s) => s.device));
      if (devices.size > 1) return ctx.sendJson(res, 409, { error: `앞 ${dev.length}자가 맞는 기기가 ${devices.size}대예요 · 더 길게 넣어 주세요` });
    } else {
      return ctx.sendJson(res, 400, { error: "device 는 기기 열쇠(앞 6자 이상) 또는 'all'" });
    }
    if (!subs.length) return ctx.sendJson(res, 404, { error: '그 기기의 알림 구독이 없어요(화면에서 [알림 켜기]를 먼저)' });
    if (!pushReady()) return ctx.sendJson(res, 503, { error: '서버 알림 키가 아직 없어요' });
    const msg = {
      title: typeof b.title === 'string' && b.title.trim() ? b.title : '알림 시험 · 밤장사 신호등',
      body: typeof b.body === 'string' && b.body.trim() ? b.body : '이 알림이 보이면 이 기기 알림이 잘 켜진 거예요 · 누르면 사장님 화면이 열려요',
      url: typeof b.url === 'string' && b.url.startsWith('/') ? b.url : '/owner',
      tag: 'nh-test',
    };
    const o = { kind: 'test', test: true, demo: !!ctx.clock?.on, biz_date: bizNow(), nowIso: nowIso(), log: ctx.log };
    const results = [];
    for (const s of subs) {
      const r = await sendTo(db, s, msg, o);
      results.push({ id: s.id, dev: String(s.device || '').slice(0, 6), role: s.role, host: endpointHost(s.endpoint), status: r.status, removed: r.removed });
    }
    const sent = results.filter((r) => r.status >= 200 && r.status < 300).length;
    ctx.log(`알림 시험 ${dev === 'all' ? 'all' : dev.slice(0, 6)} → ${sent}/${results.length} 성공`);
    ctx.sendJson(res, 200, { ok: sent > 0, sent, total: results.length, results });
  }

  return [
    ['POST', /^\/api\/push\/subscribe$/, subscribe],
    ['POST', /^\/api\/push\/unsubscribe$/, unsubscribe],
    ['POST', /^\/api\/ops\/push-now$/, pushNow],
  ];
};
