// 밤장사 신호등 · 운영 API(A04 최소판 → A06 전부 · 12/15 · A08 demo-reset)
//   모두 헤더 x-ops-key 필요(OPS_KEY 없거나 16자 미만이면 전부 403 · app/lib/ops-auth.mjs)
//   GET  /api/ops       → {now, real_now, demo:{on, now, anchor_real, anchor_demo, rewind_at, rewinds}, scheduler, push, lights, try, reports, pending_owners, data, walk}
//   POST /api/ops/demo  {on, anchor_demo?} → 시연 시계 켜기 · 끄기(켜면 지금 = anchor_demo · 기본 2026-12-18T21:30:00+09:00) · kv 'demo' 저장
//   POST /api/ops/schedule-test {inSec:120} → {ok, at, in_sec} — inSec 초 뒤 예약 알림 시험(구독이 있는 기기 · 제목 앞 '[시연]' · 규칙 · 조용한 시간 건너뜀)
//   POST /api/ops/verify {device|store, ok} → {ok, changed} — device(기기 열쇠 · 앞 6자 이상) = 사장님 확인 · store = 그 가게 사장님 카드(store_profile) 확인
//   POST /api/ops/demo-reset {anchor_demo?} → {ok, seeded, skipped, masked, removed, cleared, demo} — 시연 다시 시작(A08)
//        · 시험 기록도 같이 지움(12/15): 체험 맡김(try_holds) 전부 · 숫자판(try_people · qr_visits) 0 · 시연 운행일의 제보(reports)
//          · 사장님 기록이 없는 기기의 정한 밤(nights · 등록 없이 시험으로 켠 줄) · 시험 기기(열쇠가 Atest · Btest · Ctest · Test 로 시작)의
//          사장님 기록 · 정한 밤 · 불 · 제보 · 알림 구독 · 가게 카드 · 막차 알림 → cleared:{holds, reports, nights, test:{표: 줄 수}}
//        · 시험 골목 약속(A12): 제안자 · 가게 이름 · 기기가 Atest · Btest · Ctest · Test 로 시작하는 약속 · 참여 → cleared.promises · cleared.joins(진짜 약속은 그대로)
//        · 진짜 사장님 기록(owners) · 그 사장님의 정한 밤 · 진짜 불(real) · 확인된 가게 카드는 그대로
//        · lights 의 체험(trial) · 시연(seed) 불과 try_holds 를 지우고 숫자판(try_people · qr_visits)을 0 으로
//        · data/build/seed-lights.json 을 심음(kind seed · demo 1 · lit_at = 시연 앵커 + lit_offset_min)
//          실제 상호(real_name_ok) 줄: docs/notes/seed-check-1216.csv 가 있으면 확인 Y 줄만(영업 종료 시각이 있으면 그 시각까지)
//                                     · 없으면 이름을 가려('성수 · 주점 ①' 꼴) 심음
//        · 시연 시계 켬 · 앵커 = 지금 → 2026-12-18T21:30(또는 anchor_demo) · 사장님이 켠 진짜 불은 안 건드림
//   (push-now 는 routes/push.mjs · 같은 guardOps)
//   예약기(app/lib/scheduler.mjs)는 여기서 켬 — 8765 에서만 돎 · ctx.scheduler 로 다른 곳(health)이 봄
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { guardOps } from '../lib/ops-auth.mjs';
import { createScheduler } from '../lib/scheduler.mjs';
import { buildStoreIndex, activeRows, storeName, bustLights, normUntil } from '../lib/lights.mjs';
import { bizDate, shiftIso } from '../lib/clock.mjs';
import { parseCsv } from './legend.mjs';
import { clearTestPromises, seedDemoPromises } from '../lib/promises.mjs';

const DEFAULT_ANCHOR = '2026-12-18T21:30:00+09:00';
const REWIND_AT = '22:30';

export default (ctx) => {
  const sched = createScheduler(ctx);
  ctx.scheduler = sched;
  sched.start();
  const kv = (k) => {
    try { return ctx.db?.prepare('SELECT v FROM kv WHERE k = ?').get(k)?.v ?? null; } catch { return null; }
  };
  function demoView() {
    const c = ctx.clock;
    if (!c) return { on: false, now: ctx.kstIso(), anchor_real: null, anchor_demo: null, rewind_at: REWIND_AT, rewinds: 0 };
    const a = c.anchor;
    return {
      on: c.on, now: c.nowIso(), anchor_real: ctx.kstIso(new Date(a.real)), anchor_demo: a.demo,
      rewind_at: REWIND_AT, rewinds: Number(kv('demo_rewinds')) || 0,
    };
  }

  async function opsGet(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    const biz = ctx.bizNow();
    const one = (sql, ...a) => { try { return db?.prepare(sql).get(...a) ?? null; } catch { return null; } };
    const lightsBy = {};
    try {
      for (const r of db?.prepare('SELECT kind, COUNT(*) AS n FROM lights WHERE biz_date = ? AND canceled_at IS NULL GROUP BY kind').all(biz) || []) lightsBy[r.kind] = r.n;
    } catch { /* 표 없음 */ }
    const all = (sql, ...x) => { try { return db?.prepare(sql).all(...x) ?? []; } catch { return []; } };
    const last = one('SELECT sent_at, status, title, kind FROM push_log ORDER BY id DESC LIMIT 1');
    const lt = ctx.buildFile('lasttrain-8.json');
    const on = ctx.buildFile('onnuri-8.json');
    const dal = ctx.buildFile('dalbit-8.json');
    const idx = buildStoreIndex(ctx);
    const nmOf = (id) => storeName(idx.byId.get(String(id))) || null;
    // 체험: 맡김(안 끝난 것) · 남은 후보(불 안 켜짐 · 안 맡김) · 함께 체험 수
    const lit = new Set(activeRows(ctx, biz).map((r) => r.store).filter(Boolean));
    const holds = all('SELECT store, until, shared FROM try_holds').filter((h) => Date.parse(h.until) > Date.now());
    const held = new Set(holds.map((h) => h.store));
    const pool = (ctx.buildFile('trial-pool.json')?.pool || []).filter((p) => idx.byId.has(String(p.id)));
    // data/live 마지막 파일
    let liveLast = null;
    try {
      const f = fs.readdirSync(ctx.LIVE_DIR).filter((x) => /^citydata_\d{8}\.jsonl$/.test(x)).sort().at(-1);
      if (f) liveLast = { file: f, at: ctx.kstIso(fs.statSync(`${ctx.LIVE_DIR}/${f}`).mtime) };
    } catch { liveLast = null; }
    ctx.sendJson(res, 200, {
      now: ctx.nowIso(), real_now: ctx.kstIso(), business_date: biz, version: ctx.VERSION ?? null,
      demo: demoView(),
      scheduler: sched.view(),
      push: {
        subs: one('SELECT COUNT(*) AS n FROM push_subs')?.n ?? null,
        owners_with_subs: one("SELECT COUNT(DISTINCT s.device) AS n FROM push_subs s JOIN owners o ON o.device = s.device")?.n ?? null,
        sent_today: one('SELECT COUNT(*) AS n FROM push_log WHERE biz_date = ? AND status BETWEEN 200 AND 299', biz)?.n ?? null,
        last,
      },
      lights: { seed: lightsBy.seed || 0, trial: lightsBy.trial || 0, real: lightsBy.real || 0 },
      try: {
        holds: holds.length, pool: pool.length, pool_left: pool.filter((p) => !lit.has(String(p.id)) && !held.has(String(p.id))).length,
        shared: one("SELECT COALESCE(SUM(shared_n), 0) AS n FROM lights WHERE biz_date = ? AND canceled_at IS NULL AND kind = 'trial'", biz)?.n ?? 0,
        try_people: one("SELECT n FROM counters WHERE name = 'try_people'")?.n ?? 0, qr_visits: one("SELECT n FROM counters WHERE name = 'qr_visits'")?.n ?? 0,
      },
      reports: all('SELECT store, biz_date, type, at FROM reports ORDER BY id DESC LIMIT 20').map((r) => ({ ...r, nm: nmOf(r.store) })),
      pending_owners: all('SELECT device, store, area, created_at FROM owners WHERE verified = 0 ORDER BY created_at DESC LIMIT 50')
        .map((o) => ({ dev: String(o.device).slice(0, 6), store: o.store, nm: nmOf(o.store), area: o.area, created_at: o.created_at })),
      owners: { total: one('SELECT COUNT(*) AS n FROM owners')?.n ?? 0, verified: one('SELECT COUNT(*) AS n FROM owners WHERE verified = 1')?.n ?? 0, nights_today: one('SELECT COUNT(*) AS n FROM nights WHERE biz_date = ?', biz)?.n ?? 0 },
      data: {
        lasttrain_asof: lt?.meta?.fetched ?? null, onnuri_list_date: on?.meta?.list_date ?? null, dalbit_list_date: dal?.meta?.list_date ?? null,
        naver: idx.naver_meta, stores: idx.list.length, live_last: liveLast,
        signal_fix_today: one('SELECT COUNT(*) AS n FROM signal_fix WHERE biz_date = ?', biz)?.n ?? 0,
      },
      walk: { used_today: 0, cap: 800 },
    });
  }

  // docs/notes/seed-check-1216.csv → Map(id → {ok:true|false, until}) · 파일이 없으면 null
  function seedCheck() {
    let txt;
    try { txt = fs.readFileSync(path.join(ctx.ROOT || '.', 'docs', 'notes', 'seed-check-1216.csv'), 'utf8'); } catch { return null; }
    const rows = parseCsv(txt.replace(/^\uFEFF/, '')).filter((r) => r.some((c) => c.trim()));
    if (rows.length < 2) return null;
    const head = rows[0].map((h) => h.trim());
    const col = (re, def) => { const i = head.findIndex((h) => re.test(h)); return i >= 0 ? i : def; };
    const iId = col(/^id$/i, 0); const iOk = col(/확인/, head.length - 1); const iEnd = col(/종료/, -1);
    const map = new Map();
    for (const r of rows.slice(1)) {
      const id = String(r[iId] ?? '').trim();
      if (!id) continue;
      map.set(id, { ok: String(r[iOk] ?? '').trim().toUpperCase() === 'Y', until: iEnd >= 0 ? normUntil(String(r[iEnd] ?? '').trim()) : null });
    }
    return map;
  }
  // 시험 기기 열쇠(화면 · 서버 시험이 쓰는 이름 · 진짜 열쇠는 무작위 22자라 겹칠 일이 사실상 없음)
  const TEST_DEVICE_SQL = "(device GLOB '[ABC]test*' OR device GLOB 'Test*')";
  const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const AREA_SHORT = { seongsu_stn: '성수', seongsu_cafe: '성수' };

  async function opsDemoReset(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    const c = ctx.clock;
    if (!db || !c) return ctx.sendJson(res, 503, { error: '앱 DB · 시연 시계가 없어요' });
    const b = await ctx.readBody(req, 2048);
    const anchor = typeof b.anchor_demo === 'string' && b.anchor_demo ? b.anchor_demo : DEFAULT_ANCHOR;
    if (!Number.isFinite(Date.parse(anchor))) return ctx.sendJson(res, 400, { error: `anchor_demo 시각 꼴이 틀려요: ${ctx.clean(anchor, 40)}` });
    const seeds = ctx.buildFile('seed-lights.json')?.seeds || [];
    const idx = buildStoreIndex(ctx);
    const check = seedCheck();
    const biz = bizDate(Date.parse(anchor));
    const out = { seeded: 0, skipped: 0, masked: 0, removed: 0, seed_check: check ? check.size : null };
    const nth = {};
    db.exec('BEGIN');
    try {
      out.removed = Number(db.prepare("DELETE FROM lights WHERE kind IN ('trial', 'seed')").run().changes);
      const del = (sql, ...a) => Number(db.prepare(sql).run(...a).changes);
      const cleared = { holds: del('DELETE FROM try_holds'), reports: 0, nights: 0, test: {} };
      db.prepare("UPDATE counters SET n = 0 WHERE name IN ('try_people', 'qr_visits')").run();
      // 시험 기기가 남긴 줄(표마다)
      for (const t of ['owners', 'nights', 'lights', 'reports', 'push_subs', 'store_profile', 'lasttrain_alerts']) {
        const n = del(`DELETE FROM ${t} WHERE ${TEST_DEVICE_SQL}`);
        if (n) cleared.test[t] = n;
      }
      cleared.reports = del('DELETE FROM reports WHERE biz_date = ?', biz);
      cleared.nights = del('DELETE FROM nights WHERE device NOT IN (SELECT device FROM owners)');
      out.cleared = cleared;
      const ins = db.prepare(`INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, canceled_at, demo, shared_n, shop, lat, lng)
        VALUES (?, ?, ?, NULL, 'seed', ?, ?, ?, ?, NULL, 1, 0, ?, NULL, NULL)`);
      const taken = new Set(db.prepare('SELECT store FROM lights WHERE biz_date = ? AND canceled_at IS NULL AND store IS NOT NULL').all(biz).map((r) => r.store));
      for (const sd of seeds) {
        const id = String(sd.id);
        const line = idx.byId.get(id);
        if (!line || taken.has(id)) { out.skipped++; continue; }
        let name = sd.nm_display || storeName(line);
        let until = normUntil(sd.until) || '23:00';
        if (sd.real_name_ok) {
          if (check) {
            const ck = check.get(id);
            if (!ck?.ok) { out.skipped++; continue; }
            if (ck.until) until = ck.until;
          } else {
            // 확인표가 아직 없음 → 실제 상호를 가림
            const mc = idx.raw.get(id)?.mc || '';
            const label = mc.startsWith('비알코올') ? '카페' : mc || '가게';
            const key = `${AREA_SHORT[sd.area] || line.area} · ${label}`;
            nth[key] = (nth[key] || 0) + 1;
            name = `${key} ${CIRCLED[nth[key] - 1] || nth[key]}`;
            out.masked++;
          }
        }
        ins.run(`s${crypto.randomBytes(6).toString('hex')}`, id, line.area, until, shiftIso(anchor, Number(sd.lit_offset_min) || 0), ctx.kstIso(), biz, name);
        taken.add(id);
        out.seeded++;
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    // 시험 골목 약속 · 참여(state.json) — DB 가 끝난 뒤에(파일이라 되돌리기 없음)
    const pc = clearTestPromises(ctx.state);
    out.cleared.promises = pc.promises;
    out.cleared.joins = pc.joins;
    if (ctx.state) { out.demo_promises = seedDemoPromises(ctx.state, { biz, at: ctx.kstIso() }); ctx.saveState(); }
    c.setAnchor(Date.now(), anchor);
    c.setOn(true);
    const saved = ctx.saveDemo();
    bustLights(ctx);
    ctx.cache.delete('try:colors');
    ctx.log(`시연 다시 시작 · 지금 ${c.nowIso()} · 시연 불 ${out.seeded}(가림 ${out.masked} · 뺌 ${out.skipped}) · 지운 체험 · 시연 불 ${out.removed} · 맡김 ${out.cleared.holds} · 제보 ${out.cleared.reports} · 시험 밤 ${out.cleared.nights} · 시험 약속 ${pc.promises} · 시험 참여 ${pc.joins}`);
    ctx.sendJson(res, 200, { ok: true, saved, ...out, demo: demoView(), now: ctx.nowIso() });
  }

  async function opsScheduleTest(req, res) {
    if (!guardOps(ctx, req, res)) return;
    if (!ctx.db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열어 예약 알림을 쓸 수 없어요' });
    const b = await ctx.readBody(req, 2048);
    const r = sched.scheduleTest(b.inSec);
    const subs = ctx.db.prepare('SELECT COUNT(*) AS n FROM push_subs').get().n;
    ctx.log(`예약 알림 시험 잡음 · ${r.in_sec}초 뒤 · 구독 ${subs}`);
    ctx.sendJson(res, 200, { ok: true, ...r, subs, note: subs ? null : '알림 구독이 아직 없어요(화면에서 [알림 켜기] 먼저) — 시각이 되면 보낼 곳 없이 지나가요' });
  }

  // 약속 하나 지우기(장난 글이 올라왔을 때 · 운영 화면 열쇠 필요) — node tools/ops.mjs promise-del <id>
  async function opsPromiseDel(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const b = await ctx.readBody(req, 2048);
    const i = (ctx.state?.promises || []).findIndex((p) => p.id === b.id);
    if (i < 0) return ctx.sendJson(res, 404, { error: '그 번호의 약속이 없어요' });
    const [p] = ctx.state.promises.splice(i, 1);
    ctx.saveState(); bustLights(ctx);
    ctx.log(`약속 지움 ${p.id} · ${p.target} ${p.date}`);
    return ctx.sendJson(res, 200, { ok: true, removed: p.id, left: ctx.state.promises.length });
  }

  async function opsVerify(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    if (!db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    const b = await ctx.readBody(req, 2048);
    if (typeof b.ok !== 'boolean') return ctx.sendJson(res, 400, { error: 'ok 는 true 또는 false' });
    const v = b.ok ? 1 : 0;
    const now = ctx.kstIso();
    if (typeof b.device === 'string' && b.device) {
      const dev = b.device.trim();
      if (!/^[A-Za-z0-9]{6,22}$/.test(dev)) return ctx.sendJson(res, 400, { error: 'device 는 기기 열쇠(앞 6자 이상)' });
      const rows = db.prepare('SELECT device, store FROM owners WHERE substr(device, 1, ?) = ?').all(dev.length, dev);
      if (!rows.length) return ctx.sendJson(res, 404, { error: '그 기기의 사장님 기록이 없어요' });
      if (rows.length > 1) return ctx.sendJson(res, 409, { error: `앞 ${dev.length}자가 맞는 기기가 ${rows.length}대예요 · 더 길게 넣어 주세요` });
      db.prepare('UPDATE owners SET verified = ?, updated_at = ? WHERE device = ?').run(v, now, rows[0].device);
      ctx.log(`사장님 확인 ${v ? '함' : '풂'} ${rows[0].device.slice(0, 6)}`);
      return ctx.sendJson(res, 200, { ok: true, changed: 1, owner: { dev: rows[0].device.slice(0, 6), store: rows[0].store, verified: !!v } });
    }
    if (b.store != null && b.store !== '') {
      const store = String(b.store);
      const r = db.prepare('UPDATE store_profile SET verified = ?, updated_at = ? WHERE store = ?').run(v, now, store);
      if (!Number(r.changes)) return ctx.sendJson(res, 404, { error: '그 가게의 사장님 카드(store_profile)가 아직 없어요' });
      bustLights(ctx);
      ctx.log(`가게 카드 확인 ${v ? '함' : '풂'} ${ctx.clean(store, 30)}`);
      return ctx.sendJson(res, 200, { ok: true, changed: Number(r.changes), store, verified: !!v });
    }
    ctx.sendJson(res, 400, { error: 'device 또는 store 가 필요해요' });
  }

  async function opsDemo(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const c = ctx.clock;
    if (!c) return ctx.sendJson(res, 503, { error: '시연 시계가 없어요' });
    const b = await ctx.readBody(req, 2048);
    if (typeof b.on !== 'boolean') return ctx.sendJson(res, 400, { error: 'on 은 true 또는 false' });
    if (b.on) {
      const anchor = typeof b.anchor_demo === 'string' && b.anchor_demo ? b.anchor_demo : DEFAULT_ANCHOR;
      if (!Number.isFinite(Date.parse(anchor))) return ctx.sendJson(res, 400, { error: `anchor_demo 시각 꼴이 틀려요: ${ctx.clean(anchor, 40)}` });
      c.setAnchor(Date.now(), anchor);
      c.setOn(true);
    } else {
      c.setOn(false);
    }
    const saved = ctx.saveDemo();
    bustLights(ctx);
    ctx.cache.delete('try:colors');
    ctx.log(`시연 시계 ${c.on ? `켬 · 지금 ${c.nowIso()}` : '끔'}${saved ? '' : ' (저장 못 함)'}`);
    ctx.sendJson(res, 200, { ok: true, saved, demo: demoView(), now: ctx.nowIso(), real_now: ctx.kstIso() });
  }

  return [
    ['GET', /^\/api\/ops$/, opsGet],
    ['POST', /^\/api\/ops\/demo$/, opsDemo],
    ['POST', /^\/api\/ops\/demo-reset$/, opsDemoReset],
    ['POST', /^\/api\/ops\/schedule-test$/, opsScheduleTest],
    ['POST', /^\/api\/ops\/promise-del$/, opsPromiseDel],
    ['POST', /^\/api\/ops\/verify$/, opsVerify],
  ];
};
