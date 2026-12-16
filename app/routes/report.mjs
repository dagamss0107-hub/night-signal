// 밤장사 신호등 · 신고 · 손님 제보 API(A10 · 12/15)
//   POST /api/report {type:'closed|wrong|lit|open_ok', store, device}
//        → {ok:true, type(실제로 남긴 종류), dup(이미 알린 것), light:'real|trial|seed|tip|null', tip_n, open_ok_n, reported}
//        · 기기 · 가게 · 운행일 · 종류마다 1번(두 번째부터 dup:true · 수는 안 오름)
//        · lit = 앱에 불이 없는 가게가 열려 있다는 손님 제보 → /api/lights 에 손님 제보 불(kind 'tip' · tip_n · tip_last)로 보임
//          같은 가게 제보는 불을 더 만들지 않고 tip_n 만 오름 · 운행일(06시)이 바뀌면 사라짐
//        · open_ok = 켜진 불이 정말 열려 있다는 확인 → 그 불 줄 open_ok_n
//        · 화면이 본 상태와 서버가 어긋나면 맞는 쪽으로 남김: 불이 이미 켜진 가게의 lit → open_ok · 불이 없는 가게의 open_ok → lit
//        · closed = 그날 그 불 flags.reported · 그 밤은 미션(처음 켠 불 · 켠 밤 수)에서 빠짐(결정 27)
//        · 빼기(ex) 가게 403 · 모르는 가게 404 · 300m 안인지는 휴대폰이 셈(위치를 서버로 보내지 않음)
import { buildStoreIndex, activeRows, bustLights } from '../lib/lights.mjs';
import { REPORT_TYPES, reportView } from '../lib/report.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;

export default (ctx) => {
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });

  async function report(req, res) {
    const db = ctx.db;
    if (!db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열어 제보를 남길 수 없어요' });
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    if (!REPORT_TYPES.includes(b.type)) return bad(res, `type 은 ${REPORT_TYPES.join(' · ')} 가운데 하나`);
    if (b.store == null || b.store === '') return bad(res, '가게(store)가 필요해요');
    const store = String(b.store);
    const idx = buildStoreIndex(ctx);
    const raw = idx.raw.get(store);
    if (!raw) return bad(res, `모르는 가게: ${ctx.clean(store, 30)}`, 404);
    if (raw.ex) return bad(res, '이 가게는 밤장사 신호등에 올리지 않는 업종이에요', 403);
    if (!idx.byId.get(store)) return bad(res, '대상 골목 밖 가게예요', 404);

    const biz = ctx.bizNow();
    const lit = activeRows(ctx, biz).find((r) => r.store === store) || null;
    let type = b.type;
    if (type === 'lit' && lit) type = 'open_ok';
    else if (type === 'open_ok' && !lit) type = 'lit';

    const r = db.prepare('INSERT OR IGNORE INTO reports (store, biz_date, type, device, at) VALUES (?, ?, ?, ?, ?)').run(store, biz, type, device, ctx.nowIso());
    const dup = !Number(r.changes);
    if (!dup) {
      bustLights(ctx);
      ctx.log(`제보 ${type} · ${ctx.clean(store, 30)} · ${device.slice(0, 6)}`);
    }
    const v = reportView(db, biz).get(store) || {};
    ctx.sendJson(res, 200, {
      ok: true, type, dup, light: lit ? lit.kind : (v.lit_n ? 'tip' : null),
      tip_n: lit ? 0 : (v.lit_n || 0), open_ok_n: v.ok_n || 0, reported: !!v.closed,
    });
  }

  return [['POST', /^\/api\/report$/, report]];
};
