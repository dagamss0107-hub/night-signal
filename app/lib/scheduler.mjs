// 밤장사 신호등 · 예약기(A06 · 12/15) — 18:00 오늘 밤 신호 알림 · 놓친 발송 · 시연 자동 되감기 · 12/19 13:00 정리
//   createScheduler(ctx, {send, realNow}) → {start, stop, tick, view, scheduleTest, send18}
//   · start(): PORT 8765 이고 NH_NO_SCHED 가 없을 때만 돎(시험 포트 8766 은 '예약기 끔') · 20초마다 tick(실제 시계) · 켜질 때 바로 1번(놓친 발송)
//   · tick 이 하는 일(순서대로 · 하나가 실패해도 다음 것은 함)
//       ① 18:00~18:10 이고 kv sent_18 ≠ 오늘 → send18: 사장님마다 신호 계산 → signal_fix 저장 → shouldSend18 → 조용한 시간 · 하루 3번 확인 → 알림
//          kv sent_18 = 오늘(같은 날 다시 켜도 한 번만) · kv sched_last_date 도 같이
//       ② 18:00 뒤이고 kv fix_18 ≠ 오늘 → 체험 후보(trial-pool) 가게 신호도 signal_fix 로 저장(12/19 시연이 12/18 값을 쓰게 · 알림 없음)
//          — 18:10 을 넘겨 켜져도 고정값은 남김(알림만 안 보냄)
//       ③ 시연 시계가 켜져 있고 그 밤 22:30 을 넘으면 앵커를 60분 되감고 demo=1 불의 lit_at 도 −60분 · kv demo_rewinds +1
//       ④ 2026-12-19 13:00 이 지나면 체험 · 시연 · demo 줄 · 문자 번호 · 문자 줄 · 손님 고리 줄을 한 번 지움(kv purged=1)
//       ⑤ schedule-test 로 잡아 둔 시각이 되면 시험 알림(조용한 시간 · 하루 3번 · 규칙을 건너뜀 · 제목 앞 '[시연]')
//   · 알림 글 = reasons.mjs signalPush(문장 틀) · 보내기 = push.mjs sendTo(구독이 있는 기기만 · 실패해도 던지지 않음)
import { runSignal, targetOfStore } from './signal-run.mjs';
import { purgeSms } from './sms.mjs';
import { buildStoreIndex, activeRows, bustLights } from './lights.mjs';
import { shouldSend18, inQuiet, underCap } from './alert-rules.mjs';
import { signalPush } from './reasons.mjs';
import { kstDate, needRewind, shiftIso } from './clock.mjs';
import { sendTo, pushReady } from './push.mjs';
import { kvGet, kvSet } from './db.mjs';

export const SCHED = {
  everyMs: 20 * 1000,
  sendFrom: 18 * 60, sendTo: 18 * 60 + 10, // 18:00~18:10(한국 시각 분)
  rewindAt: '22:30', rewindMin: 60,
  purgeAt: '2026-12-19T13:00:00+09:00',
};
// 손님 고리(routes/guest-loop.mjs · J51) 표 — 스위치 NH_GUEST_LOOP 가 한 번도 안 켜졌으면 표가 없음
const GUEST_TABLES = ['guest_alley', 'guest_visits', 'guest_alert_log', 'guest_looks'];
const kstMin = (ms) => { const k = new Date(ms + 9 * 3600 * 1000); return k.getUTCHours() * 60 + k.getUTCMinutes(); };

export function createScheduler(ctx, { send = sendTo, realNow = () => Date.now(), ready = pushReady } = {}) {
  const st = { on: false, timer: null, aliveAt: null, testAt: null, testTimer: null, busy: false, last: null, why: null };
  const db = () => ctx.db;
  const kv = (k) => { try { return kvGet(db(), k); } catch { return null; } };
  const iso = (ms) => ctx.kstIso(new Date(ms));

  function saveFix(date, storeId, result, at) {
    db().prepare(`INSERT INTO signal_fix (biz_date, store, json, fixed_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(biz_date, store) DO UPDATE SET json = excluded.json, fixed_at = excluded.fixed_at`).run(date, String(storeId), JSON.stringify(result), at);
  }

  // 사장님마다 신호 계산 → 고정 → (규칙에 맞으면) 알림 · test 면 규칙 · 조용한 시간 · 하루 한도를 건너뜀
  async function send18(date, { test = false, notify = true } = {}) {
    const now = realNow();
    const at = iso(now);
    const idx = buildStoreIndex(ctx);
    const out = { date, owners: 0, fixed: 0, sent: 0, skipped: 0, failed: 0, why: {} };
    const skip = (k) => { out.skipped++; out.why[k] = (out.why[k] || 0) + 1; };
    let owners = [];
    try { owners = db().prepare('SELECT * FROM owners ORDER BY verified ASC, updated_at ASC').all(); } catch { owners = []; }
    const litByArea = {};
    for (const r of activeRows(ctx, date)) litByArea[r.area] = (litByArea[r.area] || 0) + 1;
    for (const o of owners) {
      out.owners++;
      let result = null;
      let target = null;
      try {
        const raw = o.store ? idx.raw.get(String(o.store)) || null : null;
        target = targetOfStore(ctx, raw) || (o.area ? ctx.findTarget(o.area) : null);
        if (!target) { skip('골목 없음'); continue; }
        result = runSignal(ctx, { st: raw, target, ownerRow: o, date, useFix: false });
        if (raw && !test) { saveFix(date, raw.id, { ...result, fixed_for: o.device }, at); out.fixed++; }
      } catch (e) { ctx.log(`예약기: 신호 계산 실패 ${String(o.device).slice(0, 6)} — ${e.message}`); skip('계산 실패'); continue; }
      if (!notify) continue;
      if (!test) {
        const rule = shouldSend18({
          dow: result.dow, I_raw: result.I?.raw ?? null, weather: result._alert?.weather ?? null, events: result._alert?.events ?? [],
          promiseDay: (ctx.state?.promises || []).some((p) => !p.demo && p.target === target.key && p.date === date), daily: !!o.daily,
        });
        if (!rule.send) { skip('평소와 비슷'); continue; }
        if (inQuiet(new Date(now))) { skip('조용한 시간'); continue; }
        const n = db().prepare("SELECT COUNT(*) AS n FROM push_log WHERE device = ? AND biz_date = ? AND kind != 'test'").get(o.device, date).n;
        if (!underCap(n)) { skip('하루 3번 넘음'); continue; }
      }
      const subs = db().prepare("SELECT * FROM push_subs WHERE device = ? AND COALESCE(role, 'owner') = 'owner' ORDER BY id").all(o.device);
      if (!subs.length) { skip('알림 구독 없음'); continue; }
      const msg = { ...signalPush(result, { lit: litByArea[target.key] || 0, area: target.label }), url: '/owner', tag: 'nh-signal' };
      for (const s of subs) {
        const r = await send(db(), s, msg, { kind: test ? 'test' : 'signal18', test, biz_date: date, nowIso: at, log: ctx.log });
        if (r?.ok) out.sent++; else out.failed++;
      }
    }
    return out;
  }

  // 체험 후보 가게 신호 고정(사장님 숫자가 든 고정값은 덮지 않음)
  function fixPool(date) {
    const idx = buildStoreIndex(ctx);
    const at = iso(realNow());
    const has = new Set(db().prepare('SELECT store FROM signal_fix WHERE biz_date = ?').all(date).map((r) => r.store));
    let n = 0;
    for (const p of ctx.buildFile('trial-pool.json')?.pool || []) {
      const id = String(p.id);
      if (has.has(id) || !idx.byId.has(id)) continue;
      const raw = idx.raw.get(id);
      const target = targetOfStore(ctx, raw);
      if (!target) continue;
      try { saveFix(date, id, runSignal(ctx, { st: raw, target, date, useFix: false }), at); n++; } catch (e) { ctx.log(`예약기: 체험 후보 신호 실패 ${id} — ${e.message}`); }
    }
    ctx.cache.delete('try:colors');
    return n;
  }

  function rewind() {
    const c = ctx.clock;
    if (!c?.on || !needRewind(c.now(), SCHED.rewindAt)) return false;
    const a = c.anchor;
    c.setAnchor(a.real + SCHED.rewindMin * 60000, a.demo);   // 실제 쪽을 밀어 되감음 — 시연 시작 시각(21:30)은 그대로 둬야 화면의 '밤 9:30부터' 글이 안 밀림
    let moved = 0;
    try {
      const rows = db().prepare('SELECT id, lit_at FROM lights WHERE demo = 1 AND canceled_at IS NULL').all();
      const up = db().prepare('UPDATE lights SET lit_at = ? WHERE id = ?');
      for (const r of rows) { const t = shiftIso(r.lit_at, -SCHED.rewindMin); if (t) { up.run(t, r.id); moved++; } }
      kvSet(db(), 'demo_rewinds', (Number(kv('demo_rewinds')) || 0) + 1);
    } catch (e) { ctx.log(`예약기: 되감기 기록 실패 — ${e.message}`); }
    ctx.saveDemo?.();
    bustLights(ctx);
    ctx.log(`시연 시계 ${SCHED.rewindMin}분 되감음 · 지금 ${c.nowIso()} · 불 ${moved}개 같이`);
    return true;
  }

  function purge() {
    const d = db();
    const n = {};
    try { d.exec('PRAGMA secure_delete = ON'); } catch { /* 못 켜면 그냥 지움 */ }   // 지운 줄 자리를 0 으로 덮음(12/19 · 번호 · 문자 값이 파일에 안 남게)
    d.exec('BEGIN');
    try {
      const devs = d.prepare('SELECT device FROM owners WHERE demo = 1').all().map((r) => r.device);
      n.lights = Number(d.prepare("DELETE FROM lights WHERE demo = 1 OR kind IN ('trial', 'seed')").run().changes);
      n.holds = Number(d.prepare('DELETE FROM try_holds').run().changes);
      for (const dev of devs) d.prepare('DELETE FROM nights WHERE device = ?').run(dev);
      n.owners = Number(d.prepare('DELETE FROM owners WHERE demo = 1').run().changes);
      // 12/18 J21: 문자 받을 번호 · 문자 줄 지움('12/19 13:00 에 지워요'라고 화면 · 문자에 적은 약속)
      const sm = purgeSms(d); n.phones = sm.phones; n.sms = sm.rows;
      // 12/18 J51: 손님 고리(알림 켠 골목 · 지금 갈게요 · 알림 기록 · 지도를 연 기기 수) — 있는 표만 지움(없는 표는 넘김 · 표 이름은 위에 적은 넷뿐)
      const has = d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
      n.guest = 0;
      for (const t of GUEST_TABLES) if (has.get(t)) n.guest += Number(d.prepare(`DELETE FROM ${t}`).run().changes);
      kvSet(d, 'purged', '1');
      kvSet(d, 'purged_at', iso(realNow()));
      d.exec('COMMIT');
    } catch (e) { d.exec('ROLLBACK'); throw e; }
    try { d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (e) { ctx.log(`정리 뒤 기록 줄이기 못 함: ${e.message}`); }   // 쓰기 기록 파일(-wal)에 남은 옛 값도 비움
    bustLights(ctx);
    ctx.log(`12/19 13:00 정리 — 체험 · 시연 불 ${n.lights} · 맡김 ${n.holds} · 시연 중 등록 ${n.owners} · 문자 번호 ${n.phones} · 문자 줄 ${n.sms} · 손님 고리 줄 ${n.guest}`);
    return n;
  }

  // 시험 알림 — 사장님 기록이 있는 기기는 진짜 신호 글 · 없는 기기(구독만)는 시험 글
  async function runTest() {
    const now = realNow();
    const date = kstDate(now);
    const out = await send18(date, { test: true });
    const known = new Set(db().prepare('SELECT device FROM owners').all().map((r) => r.device));
    const rest = db().prepare('SELECT * FROM push_subs ORDER BY id').all().filter((s) => !known.has(s.device));
    for (const s of rest) {
      const r = await send(db(), s, { title: '예약 알림 시험 · 밤장사 신호등', body: '저녁 6시에 이렇게 오늘 밤 신호가 와요 · 누르면 사장님 화면이 열려요', url: '/owner', tag: 'nh-signal' },
        { kind: 'test', test: true, biz_date: date, nowIso: iso(now), log: ctx.log });
      if (r?.ok) out.sent++; else out.failed++;
    }
    ctx.log(`예약 알림 시험 → 성공 ${out.sent} · 실패 ${out.failed} · 건너뜀 ${out.skipped}`);
    return out;
  }

  async function tick() {
    if (st.busy) return { busy: true };
    st.busy = true;
    const now = realNow();
    st.aliveAt = now;
    const done = {};
    const step = async (name, fn) => { try { const r = await fn(); if (r) done[name] = r; } catch (e) { ctx.log(`예약기: ${name} 실패 — ${e.stack || e.message}`); done[`${name}_error`] = e.message; } };
    try {
      if (db()) {
        const today = kstDate(now);
        const m = kstMin(now);
        await step('sent18', async () => {
          if (m < SCHED.sendFrom || m >= SCHED.sendTo || kv('sent_18') === today) return null;
          kvSet(db(), 'sent_18', today); // 먼저 적어 둠(도중에 꺼져도 두 번 안 보냄)
          kvSet(db(), 'sched_last_date', today);
          const r = await send18(today);
          ctx.log(`18:00 신호 알림 ${today} — 사장님 ${r.owners} · 보냄 ${r.sent} · 실패 ${r.failed} · 건너뜀 ${r.skipped}${r.skipped ? `(${Object.entries(r.why).map(([k, v]) => `${k} ${v}`).join(' · ')})` : ''} · 고정 ${r.fixed}`);
          return r;
        });
        await step('fix18', async () => {
          if (m < SCHED.sendFrom || kv('fix_18') === today) return null;
          // 18:10 을 넘겨 켜졌으면 사장님 가게 고정값도 여기서(알림 없이)
          const late = kv('sent_18') !== today ? await send18(today, { notify: false }) : null;
          const n = fixPool(today);
          kvSet(db(), 'fix_18', today);
          ctx.log(`18:00 신호 고정 ${today} — 체험 후보 ${n}곳${late ? ` · 사장님 가게 ${late.fixed}곳(늦게 켜져 알림은 안 보냄)` : ''}`);
          return { pool: n, late_owners: late ? late.fixed : 0 };
        });
        await step('rewind', async () => rewind());
        await step('purge', async () => (now >= Date.parse(SCHED.purgeAt) && kv('purged') !== '1' ? purge() : null));
        await step('test', async () => {
          if (st.testAt == null || now < st.testAt) return null;
          st.testAt = null;
          return runTest();
        });
      }
    } finally { st.busy = false; }
    if (Object.keys(done).length) st.last = { at: iso(now), ...done };
    return done;
  }

  return {
    tick, send18, runTest,
    start() {
      const off = ctx.PORT !== 8765 ? `포트 ${ctx.PORT}(시험)` : (ctx.ENV?.NH_NO_SCHED || process.env.NH_NO_SCHED) ? 'NH_NO_SCHED' : !db() ? 'DB 없음' : null;
      if (off) { st.why = off; ctx.log(`예약기 끔 — ${off}`); return false; }
      st.on = true;
      st.timer = setInterval(() => { tick().catch((e) => ctx.log(`예약기 tick 실패: ${e.message}`)); }, SCHED.everyMs);
      st.timer.unref?.();
      ctx.log('예약기 켬 — 18:00 신호 알림 · 20초마다 확인 · 켜자마자 1번(놓친 발송)');
      tick().catch((e) => ctx.log(`예약기 첫 tick 실패: ${e.message}`));
      return true;
    },
    stop() { if (st.timer) clearInterval(st.timer); if (st.testTimer) clearTimeout(st.testTimer); st.timer = null; st.testTimer = null; st.on = false; },
    // inSec 초 뒤 시험 알림(예약기가 꺼진 포트에서도 한 번은 돎)
    scheduleTest(inSec) {
      const sec = Math.min(3600, Math.max(1, Math.round(Number(inSec) || 120)));
      st.testAt = realNow() + sec * 1000;
      if (st.testTimer) clearTimeout(st.testTimer);
      st.testTimer = setTimeout(() => { st.testTimer = null; tick().catch((e) => ctx.log(`예약 알림 시험 실패: ${e.message}`)); }, sec * 1000 + 50);
      st.testTimer.unref?.();
      return { at: iso(st.testAt), in_sec: sec };
    },
    view() {
      const now = realNow();
      return {
        on: st.on, next: '18:00', last_sent_date: kv('sent_18') ?? kv('sched_last_date'), fix_date: kv('fix_18'),
        alive: st.on && st.aliveAt != null && now - st.aliveAt < 45 * 1000, alive_at: st.aliveAt ? iso(st.aliveAt) : null,
        test_at: st.testAt ? iso(st.testAt) : null, off_why: st.why, last: st.last, push_ready: ready(),
      };
    },
  };
}
