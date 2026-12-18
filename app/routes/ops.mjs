// 밤장사 신호등 · 운영 API(A04 최소판 → A06 전부 · 12/15 · A08 demo-reset)
//   모두 헤더 x-ops-key 필요(OPS_KEY 없거나 16자 미만이면 전부 403 · app/lib/ops-auth.mjs)
//   GET  /api/ops       → {now, real_now, demo:{on, now, anchor_real, anchor_demo, rewind_at, rewinds}, scheduler, push, lights, try, reports, pending_owners, data, walk}
//   POST /api/ops/demo  {on, anchor_demo?} → 시연 시계 켜기 · 끄기(켜면 지금 = anchor_demo · 기본 2026-12-18T21:30:00+09:00) · kv 'demo' 저장
//   POST /api/ops/schedule-test {inSec:120} → {ok, at, in_sec} — inSec 초 뒤 예약 알림 시험(구독이 있는 기기 · 제목 앞 '[시연]' · 규칙 · 조용한 시간 건너뜀)
//   POST /api/ops/verify {device|store, ok} → {ok, changed} — device(기기 열쇠 · 앞 6자 이상) = 사장님 확인 · store = 그 가게 사장님 카드(store_profile) 확인
//   GET  /api/ops/sms · POST /api/ops/sms-resend {id} · POST /api/ops/sms-signal {device} — 사장님 문자(12/18 J21 · 번호는 가린 꼴만)
//   POST /api/ops/sms-mode {mode:'off'|'dry'|'main'} — 서버를 다시 켜지 않고 문자 보내기만 끄고 켬(다시 켜면 .env 값으로)
//   GET  /api/ops/lights[?q=] → 오늘 켜진 불 목록(장난 불 찾기) · POST /api/ops/light-del {id|store} → 그 불 끄기(canceled_at · 기록 남음 · 12/18)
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
import { smsSummary, smsWorker, maskPhone, enqueue, signalSmsText, smsConfig, noteOf, indShort } from '../lib/sms.mjs';
import { openPhone } from '../lib/pii.mjs';
import { runSignal, targetOfStore } from '../lib/signal-run.mjs';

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
      sms: smsSummary(ctx),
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

  // 오늘 켜진 불 목록(장난 불 찾기 · 12/18) — node tools/ops.mjs light-list [글자]
  //   GET /api/ops/lights[?q=가게 이름 일부 · 불 번호 · 가게 번호] → {ok, date, n, lights:[{id, kind, store, nm, area, until, lit_at, dev}]}(최근 켠 순 · 200개까지)
  async function opsLights(req, res, q) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    if (!db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    const biz = ctx.bizNow();
    const idx = buildStoreIndex(ctx);
    const word = ctx.clean(q?.get?.('q') || '', 40).replace(/\s/g, '');
    const rows = db.prepare('SELECT id, store, area, device, kind, until_hm, lit_at, shop FROM lights WHERE biz_date = ? AND canceled_at IS NULL ORDER BY lit_at DESC').all(biz);
    const list = rows.map((r) => ({
      id: r.id, kind: r.kind, store: r.store, area: r.area, until: r.until_hm, lit_at: r.lit_at,
      nm: r.store ? (storeName(idx.byId.get(r.store) || idx.raw.get(r.store)) || r.store) : r.shop,
      dev: r.device ? r.device.slice(0, 6) : null,
    })).filter((x) => !word || x.id === word || String(x.store) === word || String(x.nm || '').replace(/\s/g, '').includes(word));
    ctx.sendJson(res, 200, { ok: true, date: biz, n: list.length, lights: list.slice(0, 200) });
  }

  // 장난 불 하나 끄기(12/18 · 1차 투표 때 누가 실제 가게 이름으로 장난 불을 켜면) — node tools/ops.mjs light-del <불 번호 또는 가게 번호>
  //   POST /api/ops/light-del {id} 또는 {store} → {ok, canceled, lights:[{id, kind, nm, area}]}
  //   · id = 그 불 하나(날짜 상관없이 아직 안 꺼진 것 · 못 찾으면 가게 번호로 한 번 더) · store = 오늘 그 가게에 켜진 불 전부
  //   · 지우지 않고 canceled_at 을 찍음(기록이 남음) · 사장님 불(real)이면 그 기기의 오늘 '엽니다' 기록(nights open)도 거둠 · 서버 기록에 한 줄
  async function opsLightDel(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    if (!db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    const b = await ctx.readBody(req, 2048);
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    const store = b.store == null || b.store === '' ? null : String(b.store).trim();
    const biz = ctx.bizNow();
    let rows;
    const byStore = (s) => db.prepare('SELECT * FROM lights WHERE biz_date = ? AND store = ? AND canceled_at IS NULL').all(biz, s);
    if (id) {
      rows = db.prepare('SELECT * FROM lights WHERE id = ? AND canceled_at IS NULL').all(id);
      if (!rows.length && !store) rows = byStore(id); // 불 번호로 못 찾으면 가게 번호로 한 번 더(도구가 둘을 가리지 않아도 되게)
    } else if (store) rows = byStore(store);
    else return ctx.sendJson(res, 400, { error: 'id(불 번호) 또는 store(가게 번호)가 필요해요 · 번호는 node tools/ops.mjs light-list 로 봐요' });
    if (!rows.length) return ctx.sendJson(res, 404, { error: '그 번호로 켜진 불이 없어요(이미 꺼졌거나 오늘 켠 불이 아님)' });
    const idx = buildStoreIndex(ctx);
    const now = ctx.nowIso();
    const out = [];
    for (const r of rows) {
      db.prepare('UPDATE lights SET canceled_at = ? WHERE id = ?').run(now, r.id);
      if (r.kind === 'real' && r.device) db.prepare("DELETE FROM nights WHERE device = ? AND biz_date = ? AND decision = 'open'").run(r.device, r.biz_date);
      out.push({ id: r.id, kind: r.kind, nm: r.store ? (storeName(idx.byId.get(r.store) || idx.raw.get(r.store)) || r.store) : r.shop, area: r.area });
    }
    bustLights(ctx);
    ctx.log(`운영 불 끔 ${out.map((x) => `${x.id}(${x.kind} · ${x.nm} · ${x.area})`).join(', ')}${rows[0].device ? ` · 켠 기기 ${rows[0].device.slice(0, 6)}` : ''}`);
    ctx.sendJson(res, 200, { ok: true, canceled: out.length, lights: out });
  }

  // ── 문자(12/18 J21) · 번호는 가린 꼴만 ──
  // GET /api/ops/sms → {ok, summary(gate = [엽니다] 문 상태 · 까닭 note), rows:[{id, dev, phone(가림), verified, kind, status, why, ms, created_at, sent_at, note}]}(최근 50)
  async function opsSms(req, res) {
    if (!guardOps(ctx, req, res)) return;
    if (!ctx.db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    // verified = 그 기기 사장님이 지금 번호 확인을 마쳤는지(문자 줄의 번호가 아니라 사장님 기록 기준)
    const okDev = new Set();
    try { for (const r of ctx.db.prepare('SELECT device FROM owners WHERE phone_verified_at IS NOT NULL').all()) okDev.add(r.device); } catch { /* 칸 없음 */ }
    const rows = ctx.db.prepare('SELECT id, device, phone_mask, kind, status, why, ms, due_at, created_at, sent_at FROM sms_queue ORDER BY id DESC LIMIT 50').all()
      .map((r) => ({ id: r.id, dev: r.device ? String(r.device).slice(0, 6) : null, phone: r.phone_mask, verified: !!r.device && okDev.has(r.device), kind: r.kind, due_at: r.due_at, status: r.status, why: r.why, ms: r.ms, created_at: r.created_at, sent_at: r.sent_at, note: noteOf(r) }));
    ctx.sendJson(res, 200, { ok: true, summary: smsSummary(ctx), rows });
  }
  // POST /api/ops/sms-resend {id} → 못 보낸(failed · expired) 줄을 한 번 더 대기열로(자동 재시도는 없고 운영이 손으로)
  async function opsSmsResend(req, res) {
    if (!guardOps(ctx, req, res)) return;
    if (!ctx.db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    const b = await ctx.readBody(req, 2048);
    const id = Number(b.id);
    const r = Number.isInteger(id) ? ctx.db.prepare('SELECT * FROM sms_queue WHERE id = ?').get(id) : null;
    if (!r) return ctx.sendJson(res, 404, { error: '그 번호의 문자 줄이 없어요' });
    if (!['failed', 'expired'].includes(r.status)) return ctx.sendJson(res, 409, { error: `'${r.status}' 줄은 다시 보내지 않아요(못 보낸 줄만)` });
    if (r.kind === 'code') return ctx.sendJson(res, 409, { error: '인증번호는 다시 보내지 않아요 · 사장님 화면에서 다시 받기(새 번호)로' });
    ctx.db.prepare("UPDATE sms_queue SET status = 'queued', why = 'resend', created_at = ?, due_at = NULL, sent_at = NULL WHERE id = ?").run(ctx.kstIso(), id);
    smsWorker(ctx).kick();
    ctx.log(`문자 다시 보냄 #${id} ${r.phone_mask} · ${r.kind}`);
    ctx.sendJson(res, 200, { ok: true, id, status: 'queued' });
  }
  // POST /api/ops/sms-mode {mode:'off'|'dry'|'main'} → 서버를 다시 켜지 않고 문자 보내기만 끄고 켬(07:00 뒤 서버를 못 건드릴 때 · 문자 폰이 말썽이거나 남용일 때)
  //   · off · dry 로 바꾸면 줄에 서 있던 문자도 거둠(expired · mode_off) · [엽니다] 문은 저절로 열림(sms_not_main) · 번호 저장 · 화면은 그대로
  //   · 이 서버가 떠 있는 동안만(셸 환경 변수 자리에 둠 · .env 는 안 고침) — 서버를 다시 켜면 .env 의 NH_SMS_MODE 로 돌아감
  async function opsSmsMode(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const b = await ctx.readBody(req, 512);
    const mode = ['off', 'dry', 'main'].includes(b.mode) ? b.mode : null;
    if (!mode) return ctx.sendJson(res, 400, { error: "mode 는 'off' · 'dry' · 'main' 중 하나" });
    const before = smsConfig(ctx.ENV).mode;
    process.env.NH_SMS_MODE = mode;
    let dropped = 0;
    if (mode !== 'main' && ctx.db) {
      try { dropped = Number(ctx.db.prepare("UPDATE sms_queue SET status = 'expired', why = 'mode_off', code_enc = NULL WHERE status = 'queued'").run().changes); } catch { /* 표 없음 */ }
    }
    try { ctx._sms?.stop?.(); } catch { /* 일꾼 없음 */ }
    ctx._sms = null;   // 다음 문자부터 새 모드로 일꾼을 다시 만듦(보내는 중이던 한 건은 끝까지 감)
    ctx.log(`문자 모드 ${before} → ${mode}${dropped ? ` · 줄에 있던 ${dropped}건 거둠` : ''}`);
    ctx.sendJson(res, 200, { ok: true, before, mode, dropped, summary: smsSummary(ctx) });
  }
  // POST /api/ops/sms-signal {device(앞 6자 이상)} → 그 사장님 오늘 밤 신호를 문자로(웹 푸시와 같은 글 + 링크 · 허용 목록 · 한도 그대로)
  async function opsSmsSignal(req, res) {
    if (!guardOps(ctx, req, res)) return;
    const db = ctx.db;
    if (!db) return ctx.sendJson(res, 503, { error: '앱 DB 를 못 열었어요' });
    const b = await ctx.readBody(req, 2048);
    const dev = typeof b.device === 'string' ? b.device.trim() : '';
    if (!/^[A-Za-z0-9]{6,22}$/.test(dev)) return ctx.sendJson(res, 400, { error: 'device 는 기기 열쇠(앞 6자 이상)' });
    const rows = db.prepare('SELECT * FROM owners WHERE substr(device, 1, ?) = ?').all(dev.length, dev);
    if (!rows.length) return ctx.sendJson(res, 404, { error: '그 기기의 사장님 기록이 없어요' });
    if (rows.length > 1) return ctx.sendJson(res, 409, { error: `앞 ${dev.length}자가 맞는 기기가 ${rows.length}대예요 · 더 길게 넣어 주세요` });
    const o = rows[0];
    if (!o.phone || !o.phone_ok) return ctx.sendJson(res, 409, { error: '이 사장님은 문자 받을 번호가 없어요(동의 포함)' });
    if (!o.phone_verified_at) return ctx.sendJson(res, 409, { error: '번호 확인(인증번호) 전이라 신호 문자를 보내지 않아요' });
    const cfg = smsConfig(ctx.ENV);
    const phone = cfg.keys ? openPhone(cfg.keys, o.phone) : null;   // 대기열에 넣는 이 순간에만 풂
    if (!phone) return ctx.sendJson(res, 503, { error: '번호를 풀지 못했어요(NH_PII_KEY 확인)' });
    if (!cfg.url) return ctx.sendJson(res, 503, { error: '공개 주소(NH_PUBLIC_URL)가 없어 문자를 만들 수 없어요' });
    const idx = buildStoreIndex(ctx);
    const st = o.store ? idx.raw.get(String(o.store)) || null : null;
    const target = targetOfStore(ctx, st) || (o.area ? ctx.findTarget(o.area) : null);
    if (!target) return ctx.sendJson(res, 409, { error: '골목을 못 찾았어요' });
    let sig = null;
    try { sig = runSignal(ctx, { st, target, ownerRow: o }); } catch (e) { return ctx.sendJson(res, 500, { error: `신호 계산 실패: ${e.message}` }); }
    const text = signalSmsText({ sig, shop: o.shop, areaLabel: target.label, indLabel: indShort(sig?.store?.ind || o.ind), url: cfg.url });
    const q = enqueue(ctx, { device: o.device, phone, kind: 'signal', text }, cfg);
    if (q.status === 'queued') smsWorker(ctx).kick();
    ctx.sendJson(res, 200, { ok: true, dev: o.device.slice(0, 6), phone: o.phone_mask, first_line: text.split('\n')[0], sms: q });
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
    ['GET', /^\/api\/ops\/lights$/, opsLights],
    ['POST', /^\/api\/ops\/light-del$/, opsLightDel],
    ['POST', /^\/api\/ops\/verify$/, opsVerify],
    ['GET', /^\/api\/ops\/sms$/, opsSms],
    ['POST', /^\/api\/ops\/sms-resend$/, opsSmsResend],
    ['POST', /^\/api\/ops\/sms-signal$/, opsSmsSignal],
    ['POST', /^\/api\/ops\/sms-mode$/, opsSmsMode],
  ];
};
