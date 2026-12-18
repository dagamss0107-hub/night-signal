// 밤장사 신호등 · 사장님 가게 카드 API(A10 · 12/15) — 손님 카드에 보일 대표 메뉴 · 1인 금액대 · 추천 인원 · 술집 · 상품권 표시
//   GET  /api/owner/store?device=
//        → {ok, store(가게 줄), card:{menus:[{nm, price}], price_band, party, bar_mode, onnuri_claim, dalbit_claim},
//           onnuri:{status:'match|owner|none', matched_name, market, list_date}, dalbit:{status:'match|owner|none', list_date}, verified, saved}
//   POST /api/owner/store {device, menus:[{nm, price}](3개까지), price_band, party, bar_mode, onnuri_claim, dalbit_claim} → 위와 같은 꼴
//        · 등록한 사장님 기기 + 목록에 있는 가게만(아니면 404 · 409)
//        · 새로 넣은 카드는 확인 전(verified 0) — 운영(/api/ops/verify {store, ok}) · 상인회(/api/alley/{key}/verify)가 확인하면
//          /api/stores-all 가게 줄 card 칸(src '사장님')과 불빛 표시(온누리 · 달빛 '사장님 표시' · 술집)에 나옴
//        · 이미 확인된 카드를 같은 기기가 고치면 확인은 그대로 · 다른 기기가 고치면 다시 확인 전
//   GET  /api/owner/onnuri-check?store= → {ok, store, onnuri:{status, matched_name, market, list_date}, dalbit:{status, list_date}}
//        · match = 명단과 주소 + 상호가 맞음(addr_name) · owner = 명단에는 없고 사장님이 켬 · none
import { buildStoreIndex, bustLights } from '../lib/lights.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;

export default (ctx) => {
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const noDb = (res) => ctx.sendJson(res, 503, { error: '지금 서버 기록을 열지 못했어요 · 잠시 뒤 다시 해 주세요' });
  const profileOf = (store) => {
    try { return ctx.db.prepare('SELECT * FROM store_profile WHERE store = ?').get(String(store)) || null; } catch { return null; }
  };

  function marks(store, p) {
    const on = ctx.buildFile('onnuri-8.json');
    const dal = ctx.buildFile('dalbit-8.json');
    const o = on?.stores?.[store];
    const d = dal?.stores?.[store];
    const oMatch = o?.level === 'addr_name';
    const dMatch = d?.level === 'addr_name';
    return {
      onnuri: {
        status: oMatch ? 'match' : p?.onnuri_claim ? 'owner' : 'none',
        matched_name: oMatch ? o.onnuri_nm ?? null : null, market: oMatch ? o.market ?? null : null,
        list_date: on?.meta?.list_date ?? null,
      },
      dalbit: { status: dMatch ? 'match' : p?.dalbit_claim ? 'owner' : 'none', list_date: dal?.meta?.list_date ?? null },
    };
  }
  function cardOf(p) {
    let menus = [];
    try { menus = JSON.parse(p?.menus_json || '[]'); } catch { menus = []; }
    return {
      menus: Array.isArray(menus) ? menus : [], price_band: p?.price_band || null, party: p?.party || null,
      bar_mode: !!p?.bar_mode, onnuri_claim: !!p?.onnuri_claim, dalbit_claim: !!p?.dalbit_claim,
    };
  }
  function view(line, p) {
    return { ok: true, store: line, card: cardOf(p), ...marks(line.id, p), verified: !!p?.verified, saved: !!p, updated_at: p?.updated_at ?? null };
  }
  // 기기 → 사장님 줄 + 가게 줄(없으면 응답을 보내고 null)
  function ownerStore(res, device) {
    if (!DEVICE_RE.test(device || '')) { bad(res, '기기 열쇠(device · 22자)가 필요해요'); return null; }
    const o = ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(device);
    if (!o) { bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404); return null; }
    if (!o.store) { bad(res, '목록에 없는 가게는 가게 카드를 아직 쓸 수 없어요', 409); return null; }
    const line = buildStoreIndex(ctx).byId.get(String(o.store));
    if (!line) { bad(res, '대상 골목 밖 가게예요', 404); return null; }
    return { o, line };
  }

  async function storeGet(req, res, q) {
    if (!ctx.db) return noDb(res);
    const r = ownerStore(res, q.get('device'));
    if (!r) return;
    ctx.sendJson(res, 200, view(r.line, profileOf(r.line.id)));
  }

  async function storePost(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 8192);
    const r = ownerStore(res, typeof b.device === 'string' ? b.device : '');
    if (!r) return;
    const had = profileOf(r.line.id);
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
    // 안 보낸 칸은 있던 값 그대로
    let menus;
    if (has('menus')) {
      if (!Array.isArray(b.menus)) return bad(res, 'menus 는 [{nm, price}] 꼴이어야 해요');
      menus = [];
      for (const m of b.menus.slice(0, 3)) {
        const nm = ctx.clean(m?.nm ?? m?.name, 24);
        if (!nm) continue;
        const price = ctx.num(m?.price);
        menus.push({ nm, price: price != null && price >= 0 && price <= 1000000 ? Math.round(price) : null });
      }
    } else menus = cardOf(had).menus;
    const text = (k, max) => (has(k) ? (ctx.clean(b[k], max) || null) : (had?.[k] ?? null));
    const flag = (k, col) => (has(k) ? (b[k] ? 1 : 0) : (had?.[col] ? 1 : 0));
    const verified = had && had.verified && had.device === r.o.device ? 1 : 0;
    ctx.db.prepare(`INSERT INTO store_profile (store, menus_json, price_band, party, bar_mode, onnuri_claim, dalbit_claim, device, verified, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(store) DO UPDATE SET menus_json = excluded.menus_json, price_band = excluded.price_band, party = excluded.party,
        bar_mode = excluded.bar_mode, onnuri_claim = excluded.onnuri_claim, dalbit_claim = excluded.dalbit_claim,
        device = excluded.device, verified = excluded.verified, updated_at = excluded.updated_at`)
      .run(r.line.id, JSON.stringify(menus), text('price_band', 20), text('party', 20), flag('bar_mode', 'bar_mode'),
        flag('onnuri_claim', 'onnuri_claim'), flag('dalbit_claim', 'dalbit_claim'), r.o.device, verified, ctx.kstIso());
    bustLights(ctx);
    ctx.log(`가게 카드 저장 ${r.line.id} · 메뉴 ${menus.length} · ${verified ? '확인됨' : '확인 전'} · ${r.o.device.slice(0, 6)}`);
    // 확인된 카드는 가게 줄 card 칸이 바뀌므로 색인을 다시 읽음
    const line = buildStoreIndex(ctx).byId.get(r.line.id) || r.line;
    ctx.sendJson(res, had ? 200 : 201, view(line, profileOf(r.line.id)));
  }

  async function onnuriCheck(req, res, q) {
    const store = String(q.get('store') || '');
    if (!store) return bad(res, '가게(store)가 필요해요');
    const idx = buildStoreIndex(ctx);
    const raw = idx.raw.get(store);
    if (!raw) return bad(res, `모르는 가게: ${ctx.clean(store, 30)}`, 404);
    if (raw.ex) return bad(res, '이 가게는 밤장사 신호등에 올리지 않는 업종이에요', 403);
    const p = ctx.db ? profileOf(store) : null;
    ctx.sendJson(res, 200, { ok: true, store, ...marks(store, p), note: '결제 전 가게에 확인해 주세요' });
  }

  return [
    ['GET', /^\/api\/owner\/store$/, storeGet],
    ['POST', /^\/api\/owner\/store$/, storePost],
    ['GET', /^\/api\/owner\/onnuri-check$/, onnuriCheck],
  ];
};
