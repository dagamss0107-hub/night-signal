// 밤장사 신호등 · API 플러그인 — 핵심
// 약속(12/15 A02 고정 · 커밋 머리 'A: 계약:')
//   파일 꼴: app/routes/*.mjs 가 export default (ctx) => [[method, RegExp, handler(req, res, q, m)]]
//     · server.mjs 가 켤 때 이름 순으로 import · 한 파일이 실패해도 나머지는 뜨고 log
//     · 같은 method + 경로면 플러그인이 옛 ROUTES 보다 먼저(덮어쓰기) · 플러그인끼리는 파일 이름 순 → 배열 순
//     · q = URLSearchParams · m = 경로 RegExp 결과 · 응답은 ctx.sendJson(res, status, obj)(키 가림 들어 있음)
//   ctx 칸: db(node:sqlite · 못 열면 null) · clock(A04 시연 시계 · createClock) · ENV · KEYS · PORT · sendJson · readBody · log · scrub
//     · buildFile · getTargets · findTarget · needTarget · getLive · kstNow · kstIso · businessDate · num · clean
//     · cache(new Map · 플러그인 공용 메모리 캐시) · state(state.json · 골목 약속) · saveState
//     · BUILD_DIR · LIVE_DIR · ROOT · APPDATA_DIR · PUBLIC_DIR · targetKey(q, body) = target || area
//     · (A04 더함) bizNow() = 시연 시계 운행일(06시 경계) · nowIso() = 시연 시계 지금 · saveDemo() = kv 'demo' 에 시계 저장
//
// A04(12/15): GET /api/signal 을 신호 V2 로 덮음(옛 ROUTES 보다 먼저 맞음)
//   ?device=기기열쇠(등록한 사장님 값 · 가게) 또는 ?target|area=키&store=상가업소번호&close=22&staff=2&wage=25000&util=10000
//   &ingredient=0.35&tables=2~3&per_table=60000[&date=YYYY-MM-DD · 없으면 시연 시계 운행일][&industry=업종(가게 없이)]
//   → architecture.endpoints /api/signal 칸 + 옛 칸(industry · calc · live · computed_at · target.gu/dong/place)
//   signal_fix(그날 18:00 고정값)가 있고 시연 시각이 그날 18:00 뒤면 고정값(주소에 사장님 숫자를 직접 넣은 계산은 제외)
//   계산은 app/lib/signal-run.mjs runSignal(A07 에서 옮김 · 사장님 · 불 · 체험 · 예약이 같이 씀)
// A05(12/15): GET /api/stores-all 덮음(app/lib/lights.mjs buildStoreIndex)
import { trdarOf, ownerFromQuery } from '../lib/gather.mjs';
import { runSignal, SRC } from '../lib/signal-run.mjs';
import { buildStoreIndex } from '../lib/lights.mjs';

const INDUSTRIES = ['한식음식점', '중식음식점', '일식음식점', '양식음식점', '제과점', '패스트푸드점', '치킨전문점', '분식전문점', '호프-간이주점', '커피-음료'];
const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const validDate = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00+09:00`)) ? s : null);

export default (ctx) => {
  // 상가 id → 줄(stores-8 이 바뀌면 다시 만듦)
  function storeIndex() {
    const pre = ctx.buildFile('stores-8.json');
    const c = ctx.cache.get('core:storeIdx');
    if (c && c.src === pre) return c.map;
    const map = new Map((pre?.stores || []).map((s) => [String(s.id), s]));
    ctx.cache.set('core:storeIdx', { src: pre, map });
    return map;
  }

  async function apiSignal(req, res, q) {
    const db = ctx.db;
    let ownerRow = null;
    const device = q.get('device');
    if (device) {
      if (!DEVICE_RE.test(device)) return ctx.sendJson(res, 400, { error: '이 휴대폰 기록을 알아보지 못했어요 · 새로고침해 주세요' });
      ownerRow = db ? db.prepare('SELECT * FROM owners WHERE device = ?').get(device) : null;
      if (!ownerRow) return ctx.sendJson(res, 404, { error: '먼저 내 가게를 1분 등록해 주세요' });
    }
    const storeId = q.get('store') || ownerRow?.store || null;
    let st = null;
    if (storeId) {
      st = storeIndex().get(String(storeId)) || null;
      if (!st) return ctx.sendJson(res, 404, { error: '목록에서 이 가게를 찾지 못했어요' });
    }
    // 골목: 가게가 있으면 그 가게 상권 · 없으면 ?target|area · 사장님 골목
    let target = null;
    if (st) target = ctx.getTargets().find((t) => trdarOf(t) === String(st.cd)) || null;
    if (!target) {
      const key = ctx.targetKey(q) || ownerRow?.area || null;
      target = ctx.needTarget(res, key);
      if (!target) return;
    }
    const date = validDate(q.get('date')) || ctx.bizNow();
    const industry = INDUSTRIES.includes(q.get('industry')) ? q.get('industry') : null;
    ctx.sendJson(res, 200, runSignal(ctx, { st, target, ownerRow, qOwner: ownerFromQuery(q), date, industry }));
  }

  // GET /api/stores-all (A05) — stores-8 v3 + 온누리 · 달빛 · 응원 골목 · 착한가격 · 사장님 카드(확인된 것) · 지도 · 플랫폼 공개 정보(받은 것) · 빼기(ex) 가게 없음
  //   가게 줄 = {id, nm, br, sc, ind, t(옛 칸 = 골목 키), area, kind, bar_hint, lat, lng, onnuri:'match'|null, dalbit:'match'|null, help,
  //             goodprice:{menus}|null, card:{menus, price_band, party, src:'사장님'}|null, naver:{hours, menus(앞 3), at}|null}
  //   ?area=골목 키(쉼표로 여럿) = 그 골목 가게만(손님 지도 첫 화면용 · 12/17 · 공개 주소에서 154KB 를 다 기다리지 않게)
  const storesAllMemo = { idx: null, payload: null, parts: new Map() };
  async function apiStoresAll(req, res, q) {
    const idx = buildStoreIndex(ctx);
    // 가게 줄이 안 바뀌면(같은 idx) 같은 답 객체를 다시 보냄 → 서버가 글 · 누른 것을 기억해 그대로 보냄(1.3MB 를 요청마다 다시 만들지 않음)
    if (storesAllMemo.idx !== idx) {
      storesAllMemo.idx = idx;
      storesAllMemo.parts.clear();
      storesAllMemo.payload = {
        ok: idx.list.length > 0, count: idx.list.length, as_of: idx.as_of, stores: idx.list,
        excluded_count: idx.excluded_count, source: SRC.stores,
        naver: idx.naver_meta, marks: idx.marks,
      };
      ctx.sendJson.stable?.add(storesAllMemo.payload);
    }
    const keys = [...new Set(String(q?.get?.('area') || '').split(',').map((x) => x.trim()).filter((x) => /^[a-z0-9_]{1,24}$/.test(x)))].sort().slice(0, 8);
    if (!keys.length) return ctx.sendJson(res, 200, storesAllMemo.payload);
    const known = keys.filter((k) => idx.list.some((s) => s.area === k));
    const id = known.join(',');
    if (!storesAllMemo.parts.has(id)) {
      const stores = idx.list.filter((s) => known.includes(s.area));
      const part = { ...storesAllMemo.payload, ok: stores.length > 0, count: stores.length, part: known, stores };
      ctx.sendJson.stable?.add(part);
      storesAllMemo.parts.set(id, part);
    }
    ctx.sendJson(res, 200, storesAllMemo.parts.get(id));
  }

  return [
    ['GET', /^\/api\/signal$/, apiSignal],
    ['GET', /^\/api\/stores-all$/, apiStoresAll],
  ];
};
