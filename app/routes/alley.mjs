// 밤장사 신호등 · 상인회 골목 API(A10 · 12/15)
//   GET  /api/alley/{key}[?device=기기열쇠]
//        → {ok, area:{key, label, gu, dong, dalbit}, promises:[옛 꼴 + count · past · mine · joins[{shop, at, mine}]], members:[{store, nm, kind, onnuri, dalbit, verified, lit}],
//           pending:[{store, nm, what:'owner|card'}], members_total, members_total_src:'setting|stores|null', help:{on, base, off, checks}, dalbit_line, date}
//        · members_total = 상인회가 넣은 수(alley_settings) → 없으면 이 골목의 가게 수(stores-8 · 제외 업종 뺀 수) → 그것도 없으면 null
//        · mine = ?device 가 참여한 줄 · 약속(기기 열쇠 자체는 어디에도 안 내보냄)
//   POST /api/promises {target, date, title, by, device?}        → 201 {promise}   (A12 · server.mjs 에서 옮김 · device = 제안한 기기)
//   POST /api/promises/{id}/join  {shop, device?} → {promise, already, dup, why:'device|shop|null'} — 같은 기기 · 같은 가게 이름은 한 번만(already = dup · 200)
//   POST /api/promises/{id}/leave {shop, device?} → {promise, left} — 참여한 그 기기만 거둠 · 기기 없이 남은 옛 참여는 가게 이름이 같으면
//        · 남의 기기가 한 참여 = 403 · 참여가 없으면 200 left:false
//        · members = 이 골목에 가게를 등록한 사장님(기기 열쇠 · 숫자는 안 내보냄) · pending = 확인 기다리는 사장님 · 가게 카드
//   POST /api/alley/{key}/verify {code, store, ok:true|false} → {ok, store, verified, changed:{owners, cards}}
//   POST /api/alley/{key}/help   {code, off:true|false}       → {ok, help:{on, base, off}}
//        · 상인회 코드 = .env ALLEY_CODE(tools/ops.mjs gen-secrets 가 넣음) · 서버에 없거나 6자 미만이면 쓰기는 전부 403 · 틀려도 403
import crypto from 'node:crypto';
import { buildStoreIndex, activeRows, storeName, bustLights } from '../lib/lights.mjs';
import { promiseView, joinPromise, leavePromise, devOf, openPromises } from '../lib/promises.mjs';

const DOWS = ['월', '화', '수', '목', '금', '토', '일'];
const dowOf = (d) => { const [y, m, dd] = d.split('-').map(Number); return (new Date(Date.UTC(y, m - 1, dd)).getUTCDay() + 6) % 7; };
const validDate = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? s : null);

export default (ctx) => {
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const codeReady = () => typeof ctx.ENV?.ALLEY_CODE === 'string' && ctx.ENV.ALLEY_CODE.length >= 6;
  function codeOk(code) {
    if (!codeReady() || typeof code !== 'string' || !code) return false;
    const a = Buffer.from(code, 'utf8');
    const b = Buffer.from(ctx.ENV.ALLEY_CODE, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  function guard(res, code) {
    if (codeOk(code)) return true;
    bad(res, codeReady() ? '상인회 코드가 맞지 않아요' : '상인회 코드가 서버에 아직 없어요(.env ALLEY_CODE)', 403);
    return false;
  }
  const all = (sql, ...a) => { try { return ctx.db ? ctx.db.prepare(sql).all(...a) : []; } catch { return []; } };
  function helpOf(key) {
    const base = !!ctx.buildFile('help-8.json')?.areas?.[key]?.help;
    const off = !!all('SELECT help_off FROM alley_settings WHERE area = ?', key)[0]?.help_off;
    return { on: base && !off, base, off, checks: ctx.buildFile('help-8.json')?.areas?.[key] ?? null };
  }

  async function alleyGet(req, res, q, m) {
    const t = ctx.needTarget(res, m[1]);
    if (!t) return;
    const idx = buildStoreIndex(ctx);
    const biz = ctx.bizNow();
    const lit = new Set(activeRows(ctx, biz).map((r) => r.store).filter(Boolean).map(String));
    const members = [];
    const pending = [];
    const seen = new Set();
    for (const o of all('SELECT store, verified FROM owners WHERE area = ? AND store IS NOT NULL ORDER BY created_at', t.key)) {
      const id = String(o.store);
      const line = idx.byId.get(id);
      if (!line) continue;
      if (!o.verified) pending.push({ store: id, nm: storeName(line), what: 'owner' });
      if (seen.has(id)) continue;
      seen.add(id);
      const claim = idx.claims.get(id);
      members.push({
        store: id, nm: storeName(line), kind: line.kind,
        onnuri: line.onnuri === 'match' ? 'match' : claim?.onnuri ? 'owner' : null,
        dalbit: line.dalbit === 'match' ? 'match' : claim?.dalbit ? 'owner' : null,
        verified: !!o.verified, lit: lit.has(id),
      });
    }
    for (const p of all('SELECT store FROM store_profile WHERE COALESCE(verified, 0) = 0')) {
      const line = idx.byId.get(String(p.store));
      if (line && line.area === t.key) pending.push({ store: line.id, nm: storeName(line), what: 'card' });
    }
    const device = devOf(q?.get?.('device'));
    const proms = openPromises(ctx.state, !!ctx.clock?.on).filter((p) => p.target === t.key).map((p) => promiseView(p, biz, device));
    const set = all('SELECT members_total FROM alley_settings WHERE area = ?', t.key)[0]?.members_total ?? null;
    const nStores = idx.list.filter((l) => l.area === t.key).length;
    const total = Number(set) > 0 ? Number(set) : nStores > 0 ? nStores : null;
    ctx.sendJson(res, 200, {
      ok: true, area: { key: t.key, label: t.label, gu: t.gu, dong: t.dong, dalbit: t.dalbit || null },
      promises: proms, members, pending,
      members_total: total, members_total_src: Number(set) > 0 ? 'setting' : nStores > 0 ? 'stores' : null,
      help: helpOf(t.key),
      dalbit_line: t.dalbit ? '달빛야장 골목 · 달빛상품권은 17~24시에만 · 결제 전 가게에 확인' : null,
      date: biz, now: ctx.nowIso(),
    });
  }

  async function alleyVerify(req, res, q, m) {
    const t = ctx.needTarget(res, m[1]);
    if (!t) return;
    const b = await ctx.readBody(req, 2048);
    if (!guard(res, b.code)) return;
    if (!ctx.db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    if (typeof b.ok !== 'boolean') return bad(res, 'ok 는 true 또는 false');
    const store = String(b.store ?? '');
    const line = buildStoreIndex(ctx).byId.get(store);
    if (!line || line.area !== t.key) return bad(res, '이 골목 가게가 아니에요', 404);
    const v = b.ok ? 1 : 0;
    const now = ctx.kstIso();
    const owners = Number(ctx.db.prepare('UPDATE owners SET verified = ?, updated_at = ? WHERE store = ?').run(v, now, store).changes);
    const cards = Number(ctx.db.prepare('UPDATE store_profile SET verified = ?, updated_at = ? WHERE store = ?').run(v, now, store).changes);
    if (!owners && !cards) return bad(res, '그 가게의 사장님 기록 · 가게 카드가 아직 없어요', 404);
    bustLights(ctx);
    ctx.log(`상인회 확인 ${v ? '함' : '풂'} ${t.key} · ${store}`);
    ctx.sendJson(res, 200, { ok: true, store, verified: !!v, changed: { owners, cards } });
  }

  async function alleyHelp(req, res, q, m) {
    const t = ctx.needTarget(res, m[1]);
    if (!t) return;
    const b = await ctx.readBody(req, 2048);
    if (!guard(res, b.code)) return;
    if (!ctx.db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    if (typeof b.off !== 'boolean') return bad(res, 'off 는 true 또는 false');
    ctx.db.prepare(`INSERT INTO alley_settings (area, help_off) VALUES (?, ?)
      ON CONFLICT(area) DO UPDATE SET help_off = excluded.help_off`).run(t.key, b.off ? 1 : 0);
    bustLights(ctx);
    ctx.log(`응원 골목 표시 ${b.off ? '끔' : '켬'} ${t.key}`);
    const h = helpOf(t.key);
    ctx.sendJson(res, 200, { ok: true, help: { on: h.on, base: h.base, off: h.off } });
  }

  // ── 골목 약속 쓰기(A12) ──
  const newId = () => `p${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  const findProm = (res, id) => {
    const p = (ctx.state?.promises || []).find((x) => x.id === id);
    if (!p) bad(res, '그런 약속이 없어요', 404);
    return p || null;
  };
  async function promCreate(req, res) {
    const b = await ctx.readBody(req);
    const t = ctx.needTarget(res, ctx.targetKey(null, b));
    if (!t) return;
    const date = validDate(b.date);
    if (!date) return bad(res, '날짜(YYYY-MM-DD)가 필요해요');
    const title = ctx.clean(b.title, 60) || `${date.slice(5).replace('-', '/')}(${DOWS[dowOf(date)]}) 같이 늦게까지 열어요`;
    const p = { id: newId(), target: t.key, date, title, by: ctx.clean(b.by, 30) || '상인회', created: ctx.kstIso(), device: devOf(b.device), joins: [] };
    ctx.state.promises.push(p);
    ctx.saveState();
    ctx.log(`약속 만듦 ${t.key} ${date}`);
    ctx.sendJson(res, 201, { promise: promiseView(p, ctx.bizNow(), b.device) });
  }
  async function promJoin(req, res, q, m) {
    const p = findProm(res, m[1]);
    if (!p) return;
    const b = await ctx.readBody(req);
    const shop = ctx.clean(b.shop, 40);
    if (!shop) return bad(res, '가게 이름(shop)이 필요해요');
    const r = joinPromise(p, { shop, device: b.device, at: ctx.kstIso() });
    if (r.joined) ctx.saveState();
    ctx.sendJson(res, 200, { promise: promiseView(p, ctx.bizNow(), b.device), already: r.already, dup: r.already, why: r.why });
  }
  async function promLeave(req, res, q, m) {
    const p = findProm(res, m[1]);
    if (!p) return;
    const b = await ctx.readBody(req);
    const r = leavePromise(p, { shop: ctx.clean(b.shop, 40), device: b.device });
    if (r.why === 'other') return bad(res, '참여한 그 휴대폰에서만 거둘 수 있어요', 403);
    if (r.left) ctx.saveState();
    ctx.sendJson(res, 200, { promise: promiseView(p, ctx.bizNow(), b.device), left: r.left });
  }

  return [
    ['POST', /^\/api\/promises$/, promCreate],
    ['POST', /^\/api\/promises\/([A-Za-z0-9_-]{1,40})\/join$/, promJoin],
    ['POST', /^\/api\/promises\/([A-Za-z0-9_-]{1,40})\/leave$/, promLeave],
    ['GET', /^\/api\/alley\/([a-z0-9_]+)$/, alleyGet],
    ['POST', /^\/api\/alley\/([a-z0-9_]+)\/verify$/, alleyVerify],
    ['POST', /^\/api\/alley\/([a-z0-9_]+)\/help$/, alleyHelp],
  ];
};
