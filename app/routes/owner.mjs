// 밤장사 신호등 · 사장님 기록 API(A07 · 12/15) — 등록 · 이어 쓰기 · 쉬어요 · 미션 수 간이판(A10 에서 MM8 mission.mjs 로)
//   POST /api/owner/profile {device, store, close, staff, wage, util, ingredient, tables, per_table, daily[, area, industry]}
//        → {ok:true, owner:{device, store, area, industry, resume_code, verified}, store(가게 줄), mission, created}
//        · 가게(store)가 없으면 골목(area|target)만으로도 저장(목록에 없는 가게) · 빼기(ex) 가게 403 · 모르는 가게 404
//        · 업종(owners.ind): 목록 가게 = 그 가게 업종 · 직접 적은 가게 = industry(외식 10업종 키만 · 그 밖 · 빈 값은 무시하고 전 값 유지)
//          → 서버 혼자 셈하는 곳(18:00 예약 알림 · device 로 부르는 신호)이 이 업종 기준으로 셈(12/18 J12)
//        · 이어 쓰기 번호 6자리(겹치면 다시 뽑음 · 한 번 정하면 안 바뀜)
//        · 그 가게에 이미 확인된(verified) 다른 사장님이 있으면 새 줄은 verified 0(운영이 /api/ops/verify 로 풀어 줌) · 없으면 1
//   GET  /api/owner?device=        → {ok, owner, store, mission:{firstN, weekNights, star}, tonight:{decided:'open|rest|null', signal, until}} · 없으면 404
//   POST /api/owner/link {code, device} → {ok, owner, store} — 6자리 번호의 사장님 기록을 이 기기로 옮김(정한 밤 · 오늘 불도 같이)
//        · 12/18 보안: 틀린 번호는 기기 5번 · 같은 IP 20번 / 10분 · 서버 전체 100번 / 1시간까지 → 넘으면 429 {why:'too_many', retry_after_s}(잠긴 동안은 맞는 번호도 안 받음)
//          옮기는 데 쓴 번호는 새 번호로 바뀜(owner.resume_code 가 새 값) · 자기 번호를 자기 기기에서 넣으면 그대로
//   POST /api/owner/forget {device}     → {ok} — 사장님 기록 · 정한 밤 · 알림 구독을 지우고 오늘 켠 불을 끔
//   POST /api/owner/rest {device}       → {ok, mission, line, signal} — 오늘 밤 '쉬어요'(nights rest + 신호 색) · 오늘 켠 불이 있으면 끔
//   POST /api/owner/phone {device, phone, shop, agree:true} → {ok, phone:'010-****-5678', shop, phone_verified, verify:{sent, expires_at, tries_left}, sms:{send, why, status, id, dup, note}}(12/18 J21)
//        · 18:00 다감님 "인증 먼저" — 번호를 넣으면 인증번호 문자 ⓪ 한 건만 · 신호 ① · 1분 뒤 불 안내 ② 는 인증번호가 맞은 뒤에만
//        · 이미 확인된 같은 번호면 문자 없이 {phone_verified:true, already:true}
//   POST /api/owner/biz {device, biz_no, owner_name, open_date} → {ok, verified, biz:'123-45-*****', why, note} — 국세청 진위확인(lib/biz.mjs · 키가 안 되면 503 why 'biz_not_ready' · 하루 5번)
//   GET  /api/owner/biz?device= → {ok, ready:true|false|null, verified, biz}
//   POST /api/owner/phone/verify {device, code} → 맞음 200 {ok, verified:true, phone, sms:{①}, next:{②}} · 틀림 400 {why:'wrong', tries_left} · 5번 틀림 429 {why:'too_many'} · 시간 지남 410 {why:'expired'} · 받은 번호 없음 400 {why:'no_code'}
//        · 번호는 DB 에만 · 답 · 기록은 가린 꼴 · agree 없으면 400(번호 저장 안 함) · 010 꼴 아니면 400 · 등록 안 된 기기 404
//        · 실제 문자는 허용 목록(.env NH_SMS_ALLOW) 번호만 · 그 밖은 저장만(sms.why 'not_listed') · 보내기를 안 기다리고 바로 답(lib/sms.mjs 대기열)
//        · 18:00 뒤 등록이면 등록 확인 문자에 오늘 밤 신호 한 줄 · {device, phone:null} = 번호 지움
//   GET  /api/owner/phone?device= → {ok, phone(가림), shop, agree, last:{id, kind, status:'queued|sent|dry|failed|expired|blocked', why, at, note}}
//   (POST /api/owner/profile 은 shop(가게 이름)도 받음 · GET /api/owner 의 owner 에 shop · phone(가림))
import crypto from 'node:crypto';
import { buildStoreIndex, mission, bustLights, storeName } from '../lib/lights.mjs';
import { runSignal, targetOfStore, INDUSTRIES } from '../lib/signal-run.mjs';
import { restLine } from '../lib/reasons.mjs';
import { normPhone, maskPhone, scrubPhones, enqueue, smsWorker, noteOf, aheadOf, signalSmsText, codeSmsText, indShort, smsConfig, cleanShopName, clientIp, originOk, inWindow, SMS_NOTE } from '../lib/sms.mjs';
import { sealPhone, openPhone, macOf } from '../lib/pii.mjs';
import { limited } from '../lib/limit.mjs';
import { normBizNo, maskBizNo, normOpenDate, normOwnerName, ntsValidate, bizReady, setBizReady, BIZ_NOTE } from '../lib/biz.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const TABLES = ['none', '0~1', '2~3', '4~5', '6+'];
export const OWNER_LIMIT = { ipNew: 150, dayNew: 3000 };   // 12/18 보안 9번: 같은 IP 새 등록 / 10분 · 하루 전체 새 등록

export default (ctx) => {
  // 문자 보내기가 켜져 있으면 서버가 뜬 뒤 한 번 대기열을 봄(다시 켜기 전에 남은 줄 · 60분 넘은 줄은 거둠)
  if (smsConfig(ctx.ENV).mode !== 'off') setTimeout(() => smsWorker(ctx).kick(), 5000).unref?.();
  const noDb = (res) => ctx.sendJson(res, 503, { error: '지금 서버 기록을 열지 못했어요 · 잠시 뒤 다시 해 주세요' });
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const getOwner = (device) => ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(device) || null;
  // 새 사장님 등록 한도(12/18 보안 9번 — 지어낸 기기로 등록을 도배해 상인회 화면 '등록한 가게'를 채우거나 이어 쓰기 번호를 바닥내지 못하게)
  //   막혔으면 429 를 보내고 true · 이미 등록한 기기가 고쳐 쓰는 것은 상관없음 · 행사장 와이파이(같은 IP)에서 수십 명이 한꺼번에 등록해도 안 걸리게 10분 150건
  function newOwnerBlocked(req, res) {
    const day = String(ctx.kstIso()).slice(0, 10);
    if (ctx.db.prepare('SELECT COUNT(*) AS n FROM owners WHERE substr(created_at, 1, 10) = ?').get(day).n >= OWNER_LIMIT.dayNew) {
      ctx.sendJson(res, 429, { error: '오늘 등록을 충분히 받았어요 · 1분 체험으로 써 보세요', why: 'day_full', try: '/try' });
      return true;
    }
    return limited(ctx, res, req, 'owner-new', OWNER_LIMIT.ipNew);
  }
  const ownerView = (o) => ({ device: o.device, store: o.store ?? null, area: o.area ?? null, industry: o.ind ?? null, shop: o.shop ?? null, phone: o.phone_mask ?? null, phone_verified: !!o.phone_verified_at, biz: o.biz_mask ?? null, biz_verified: !!o.biz_verified_at, resume_code: o.resume_code, verified: !!o.verified });
  const intIn = (v, lo, hi) => {
    const n = ctx.num(v);
    return n == null ? null : Math.min(hi, Math.max(lo, Math.round(n)));
  };
  function newCode() {
    for (let i = 0; i < 50; i++) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      if (!ctx.db.prepare('SELECT 1 AS x FROM owners WHERE resume_code = ?').get(code)) return code;
    }
    throw new Error('이어 쓰기 번호를 못 만들었어요');
  }
  const tonight = (device) => {
    const biz = ctx.bizNow();
    const n = ctx.db.prepare('SELECT decision, signal FROM nights WHERE device = ? AND biz_date = ?').get(device, biz);
    const l = ctx.db.prepare("SELECT until_hm FROM lights WHERE device = ? AND biz_date = ? AND canceled_at IS NULL AND kind = 'real' ORDER BY lit_at DESC").get(device, biz);
    return { decided: n?.decision ?? null, signal: n?.signal ?? null, until: l?.until_hm ?? null };
  };
  // 사장님 가게의 오늘 신호(고정값이 있으면 그것) — 못 내면 null
  function ownerSignal(o) {
    try {
      const idx = buildStoreIndex(ctx);
      const st = o.store ? idx.raw.get(String(o.store)) || null : null;
      const target = targetOfStore(ctx, st) || (o.area ? ctx.findTarget(o.area) : null);
      if (!target) return null;
      return runSignal(ctx, { st, target, ownerRow: o });
    } catch (e) { ctx.log(`사장님 신호 계산 실패: ${e.message}`); return null; }
  }

  async function profile(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 4096);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const idx = buildStoreIndex(ctx);
    let line = null;
    let area = null;
    if (b.store != null && b.store !== '') {
      const id = String(b.store);
      const raw = idx.raw.get(id);
      if (!raw) return bad(res, `모르는 가게: ${ctx.clean(id, 30)}`, 404);
      if (raw.ex) return bad(res, '이 가게는 밤장사 신호등에 올리지 않는 업종이에요', 403);
      line = idx.byId.get(id) || null;
      if (!line) return bad(res, '대상 골목 밖 가게예요', 404);
      area = line.area;
    } else {
      const t = ctx.findTarget(ctx.targetKey(null, b));
      if (!t) return bad(res, '가게(store) 또는 골목(area)이 필요해요');
      area = t.key;
    }
    let ing = ctx.num(b.ingredient);
    if (ing != null) { if (ing > 1) ing /= 100; ing = Math.min(0.95, Math.max(0, ing)); }
    const tables = TABLES.includes(b.tables) && b.tables !== 'none' ? b.tables : null;
    const v = {
      close_h: intIn(b.close ?? b.close_h, 0, 29), staff: intIn(b.staff, 0, 30), wage: intIn(b.wage, 0, 500000), util: intIn(b.util, 0, 5000000),
      ingredient: ing, tables_band: tables, per_table: tables ? intIn(b.per_table, 0, 5000000) : null,
      daily: b.daily == null ? null : (b.daily === true || b.daily === 1 || b.daily === '1' ? 1 : 0),
    };
    const now = ctx.kstIso();
    const had = getOwner(device);
    if (!had && newOwnerBlocked(req, res)) return;
    // 업종(12/18 J12): 목록 가게 = 그 가게 업종 · 직접 적은 가게 = body.industry(외식 10업종 키만 · 그 밖 · 빈 값은 조용히 무시 → 전에 저장한 업종 그대로)
    const ind = line ? (line.ind ?? null)
      : INDUSTRIES.includes(b.industry) ? b.industry
        : (had && !had.store && INDUSTRIES.includes(had.ind) ? had.ind : null);
    // 가게 이름(12/18 J21): 직접 적은 가게 이름 · 목록 가게면 그 가게 이름 · 안 보내면 전 값 유지
    const shopIn = ctx.clean(b.shop, 40) || (line ? storeName(line) : null);
    // 같은 가게에 이미 확인된 다른 사장님이 있으면 확인 대기
    const other = line ? ctx.db.prepare('SELECT 1 AS x FROM owners WHERE store = ? AND device != ? AND verified = 1').get(line.id, device) : null;
    const sameStore = had && (had.store ?? null) === (line?.id ?? null);
    const verified = sameStore ? (had.verified ? 1 : 0) : (other ? 0 : 1);
    if (had) {
      ctx.db.prepare(`UPDATE owners SET store = ?, area = ?, ind = ?, close_h = ?, staff = ?, wage = ?, util = ?, ingredient = ?,
        tables_band = ?, per_table = ?, daily = COALESCE(?, daily), verified = ?, updated_at = ?, shop = COALESCE(?, shop) WHERE device = ?`)
        .run(line?.id ?? null, area, ind, v.close_h, v.staff, v.wage, v.util, v.ingredient, v.tables_band, v.per_table, v.daily, verified, now, shopIn, device);
    } else {
      ctx.db.prepare(`INSERT INTO owners (device, store, area, ind, close_h, staff, wage, util, ingredient, tables_band, per_table, daily,
        resume_code, verified, demo, created_at, updated_at, shop) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(device, line?.id ?? null, area, ind, v.close_h, v.staff, v.wage, v.util, v.ingredient, v.tables_band, v.per_table, v.daily ?? 0,
          newCode(), verified, ctx.clock?.on ? 1 : 0, now, now, shopIn);
    }
    const o = getOwner(device);
    ctx.log(`사장님 ${had ? '고침' : '등록'} ${device.slice(0, 6)} · ${area}${line ? '' : ' · 가게 번호 없음'}${verified ? '' : ' · 확인 대기'}`);
    ctx.sendJson(res, had ? 200 : 201, { ok: true, owner: ownerView(o), store: line, mission: mission(ctx, device, o.store), created: !had });
  }

  async function ownerGet(req, res, q) {
    if (!ctx.db) return noDb(res);
    const device = q.get('device') || '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    const line = o.store ? buildStoreIndex(ctx).byId.get(String(o.store)) || null : null;
    ctx.sendJson(res, 200, {
      ok: true, owner: ownerView(o), store: line,
      profile: { close: o.close_h, staff: o.staff, wage: o.wage, util: o.util, ingredient: o.ingredient, tables: o.tables_band, per_table: o.per_table, daily: !!o.daily },
      mission: mission(ctx, device, o.store), tonight: tonight(device), business_date: ctx.bizNow(), now: ctx.nowIso(),
    });
  }

  // ── 이어 쓰기 번호 맞히기 막기(12/18 보안 점검 — 번호가 6자리 숫자라 한도 없이는 맞혀서 남의 사장님 기록을 옮길 수 있었음) ──
  //   틀린 횟수: 기기 5번 · 같은 IP 20번 / 10분 · 서버 전체 100번 / 1시간 → 넘으면 그 시간이 지날 때까지 429(잠긴 동안은 맞는 번호도 안 받음)
  //   메모리에만 셈(서버를 다시 켜면 새로) · IP 는 이 자리에서 세는 데만 쓰고 기록 · 표에 안 남김 · 옮기는 데 쓴 번호는 새 번호로 바꿔 다시 못 씀
  const LINK_LIMIT = { dev: 5, ip: 20, all: 100, winMs: 10 * 60000, allWinMs: 60 * 60000 };
  const linkFails = { dev: new Map(), ip: new Map(), all: [] };
  const realNow = () => (typeof ctx.realNow === 'function' ? ctx.realNow() : Date.now());
  const recent = (list, winMs, now) => { while (list.length && now - list[0] >= winMs) list.shift(); return list; };
  function linkWait(device, ip, now) {   // 잠겨 있으면 풀릴 때까지 남은 초 · 아니면 0
    let wait = 0;
    const chk = (list, max, winMs) => { if (list && recent(list, winMs, now).length >= max) wait = Math.max(wait, list[0] + winMs - now); };
    chk(linkFails.all, LINK_LIMIT.all, LINK_LIMIT.allWinMs);
    chk(ip ? linkFails.ip.get(ip) : null, LINK_LIMIT.ip, LINK_LIMIT.winMs);
    chk(linkFails.dev.get(device), LINK_LIMIT.dev, LINK_LIMIT.winMs);
    return wait > 0 ? Math.max(1, Math.ceil(wait / 1000)) : 0;
  }
  function linkFail(device, ip, now) {
    const add = (map, k) => { const l = map.get(k) || []; l.push(now); map.set(k, l); };
    linkFails.all.push(now);
    add(linkFails.dev, device);
    if (ip) add(linkFails.ip, ip);
    // 다 지난 열쇠 치우기(전체 한도 때문에 한 시간에 100개를 못 넘지만 오래 켜 둘 때를 위해)
    for (const map of [linkFails.dev, linkFails.ip]) if (map.size > 300) for (const [k, l] of map) if (!recent(l, LINK_LIMIT.winMs, now).length) map.delete(k);
  }

  async function link(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    const code = String(b.code ?? '').trim();
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    if (!/^\d{6}$/.test(code)) return bad(res, '이어 쓰기 번호 6자리를 넣어 주세요');
    const ip = clientIp(req) || req.socket?.remoteAddress || '';
    const now = realNow();
    const wait = linkWait(device, ip, now);
    if (wait) {
      res.setHeader?.('Retry-After', String(wait));
      return ctx.sendJson(res, 429, { error: `이어 쓰기를 잠깐 막아 두었어요 · ${Math.ceil(wait / 60)}분 뒤에 다시 해 주세요`, why: 'too_many', retry_after_s: wait });
    }
    const from = ctx.db.prepare('SELECT * FROM owners WHERE resume_code = ?').get(code);
    if (!from) {
      linkFail(device, ip, now);
      ctx.log(`이어 쓰기 번호 틀림 · ${device.slice(0, 6)} · 최근 1시간 ${linkFails.all.length}번`);
      return bad(res, '그 번호의 사장님 기록이 없어요', 404);
    }
    if (from.device !== device) {
      const db = ctx.db;
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM owners WHERE device = ?').run(device);
        db.prepare('DELETE FROM nights WHERE device = ?').run(device);
        // 옮기는 데 쓴 번호는 그 자리에서 새 번호로 바꿈(같은 번호로 또 옮기지 못하게 · 새 번호는 옮겨 받은 기기만 봄)
        db.prepare('UPDATE owners SET device = ?, resume_code = ?, updated_at = ? WHERE device = ?').run(device, newCode(), ctx.kstIso(), from.device);
        db.prepare('UPDATE nights SET device = ? WHERE device = ?').run(device, from.device);
        db.prepare('UPDATE lights SET device = ? WHERE device = ?').run(device, from.device);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      bustLights(ctx);
      ctx.log(`사장님 기기 옮김 ${from.device.slice(0, 6)} → ${device.slice(0, 6)}`);
    }
    const o = getOwner(device);
    const line = o.store ? buildStoreIndex(ctx).byId.get(String(o.store)) || null : null;
    ctx.sendJson(res, 200, {
      ok: true, owner: ownerView(o), store: line,
      profile: { close: o.close_h, staff: o.staff, wage: o.wage, util: o.util, ingredient: o.ingredient, tables: o.tables_band, per_table: o.per_table, daily: !!o.daily },
      mission: mission(ctx, device, o.store), tonight: tonight(device),
    });
  }

  function cancelTonight(device, store) {
    const biz = ctx.bizNow();
    // store 는 부르는 쪽이 확인된(verified) 사장님일 때만 넘김(12/18 보안 8번 — 둘째로 등록만 한 기기가 남의 불을 끄지 못하게)
    const r = ctx.db.prepare(`UPDATE lights SET canceled_at = ? WHERE biz_date = ? AND canceled_at IS NULL AND kind = 'real'
      AND (device = ? OR (? IS NOT NULL AND store = ?))`).run(ctx.nowIso(), biz, device, store ?? null, store ?? null);
    if (Number(r.changes)) bustLights(ctx);
    return Number(r.changes);
  }

  async function forget(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (o) cancelTonight(device, o.verified ? o.store : null);
    const n = Number(ctx.db.prepare('DELETE FROM owners WHERE device = ?').run(device).changes);
    ctx.db.prepare('DELETE FROM nights WHERE device = ?').run(device);
    ctx.db.prepare('DELETE FROM push_subs WHERE device = ?').run(device);
    ctx.db.prepare('DELETE FROM lasttrain_alerts WHERE device = ?').run(device);
    try { ctx.db.prepare('DELETE FROM sms_queue WHERE device = ?').run(device); } catch { /* 표 없음 */ }
    if (n) ctx.log(`사장님 기록 지움 ${device.slice(0, 6)}`);
    ctx.sendJson(res, 200, { ok: true, removed: n });
  }

  // ── 시연 문자 받을 번호(12/18 J21 · 보안: 잠근 번호 · 자리표 SQL · 한 묶음 transaction · Origin · IP · 기한) ──
  // 문자 줄 → 화면용(번호 없이)
  const smsItem = (r) => ({ id: r.id, kind: r.kind, status: r.status, why: r.why, due_at: r.due_at || null, at: r.sent_at || r.created_at, ahead: r.status === 'queued' ? aheadOf(ctx, r.id) : 0, note: noteOf(r) });
  const smsItems = (device) => {
    try {
      return ctx.db.prepare('SELECT id, kind, status, why, due_at, created_at, sent_at FROM sms_queue WHERE device = ? AND biz_date = ? ORDER BY id').all(device, String(ctx.kstIso()).slice(0, 10)).map(smsItem);
    } catch { return []; }
  };
  async function phoneGet(req, res, q) {
    if (!ctx.db) return noDb(res);
    const device = q.get('device') || '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    const items = smsItems(device);
    const cfg = smsConfig(ctx.ENV);
    const pending = !!o.code_h && !o.phone_verified_at && Date.parse(o.code_exp || '') > Date.now();
    ctx.sendJson(res, 200, {
      ok: true, phone: o.phone_mask ?? null, shop: o.shop ?? null, agree: !!o.phone_ok, phone_verified: !!o.phone_verified_at,
      verify: pending ? { pending: true, expires_at: o.code_exp, tries_left: Math.max(0, cfg.codeTries - (o.code_fail || 0)) } : { pending: false },
      items, last: items.at(-1) || null,
    });
  }
  // POST /api/owner/phone {device, phone, agree:true, shop[, area, industry, store]}
  //   → 등록 안 된 기기면 '직접 적은 가게'로 최소 등록(시연 등록 demo=1 · 13:00 정리 때 같이 지워짐) + 번호 저장(잠근 값) + 문자 ①(바로) · ②(1분 뒤 · due_at) — 한 묶음(transaction)
  //   · {device, phone:null} → 번호 지움(아직 안 나간 문자도 거둠)
  //   · 지킴: JSON 본문만 · 본문 2KB · 모르는 칸 무시 · Origin = 우리 주소만 · 12/19 13:00 까지 · 열쇠(NH_PII_KEY) 없으면 503
  async function phoneSet(req, res) {
    if (!ctx.db) return noDb(res);
    if (!/application\/json/i.test(String(req.headers?.['content-type'] || ''))) return bad(res, 'JSON 본문만 받아요', 415);
    const cfg = smsConfig(ctx.ENV);
    if (!originOk(req, ctx, cfg)) return bad(res, '이 주소에서 보낸 요청만 받아요', 403);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    let o = getOwner(device);
    const now = ctx.kstIso();
    if (b.phone === null || b.phone === '') {
      if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
      ctx.db.prepare('UPDATE owners SET phone = NULL, phone_mask = NULL, phone_ok = 0, phone_at = NULL, code_h = NULL, code_exp = NULL, code_fail = NULL, phone_verified_at = NULL, updated_at = ? WHERE device = ?').run(now, device);
      ctx.db.prepare("UPDATE sms_queue SET status = 'expired', why = 'removed' WHERE device = ? AND status = 'queued'").run(device);
      ctx.log(`문자 번호 지움 ${device.slice(0, 6)}`);
      return ctx.sendJson(res, 200, { ok: true, phone: null });
    }
    if (!inWindow(cfg)) return bad(res, '시연 문자 받기는 끝났어요', 403);
    if (!cfg.keys) return bad(res, '지금은 번호를 받을 수 없어요(서버 준비 전)', 503);
    const phone = normPhone(typeof b.phone === 'string' ? b.phone : '');
    if (!phone) return bad(res, '010 으로 시작하는 휴대폰 번호를 넣어 주세요');
    if (b.agree !== true) return bad(res, '문자 받기에 동의해 주세요');
    const shopIn = cleanShopName(typeof b.shop === 'string' ? b.shop : '');
    if (!o && !shopIn) return bad(res, '가게 이름을 넣어 주세요');
    const idx = buildStoreIndex(ctx);
    const ip = clientIp(req);
    let registeredNow = false;
    let example = false;
    let q0 = null; let already = false; let codeExp = null;
    if (!o && newOwnerBlocked(req, res)) return;
    const db = ctx.db;
    db.exec('BEGIN');
    try {
      // 등록 안 된 기기 = 한 번에 최소 등록(골목 · 업종 · 가게는 고른 것만 · 아무것도 안 고르면 사당1동 한식 예시)
      if (!o) {
        let line = null;
        if (b.store != null && b.store !== '') {
          const raw = idx.raw.get(String(b.store));
          if (raw && !raw.ex) line = idx.byId.get(String(b.store)) || null;
        }
        const t = line ? ctx.findTarget(line.area) : ctx.findTarget(typeof b.area === 'string' ? b.area : '');
        const ind = line ? (line.ind ?? null) : (INDUSTRIES.includes(b.industry) ? b.industry : null);
        example = !line && !t && !ind;
        const area = line ? line.area : (t ? t.key : 'sadang1');
        const other = line ? db.prepare('SELECT 1 AS x FROM owners WHERE store = ? AND verified = 1').get(line.id) : null;
        db.prepare(`INSERT INTO owners (device, store, area, ind, close_h, staff, wage, util, ingredient, tables_band, per_table, daily,
          resume_code, verified, demo, created_at, updated_at, shop) VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, ?, ?, 1, ?, ?, ?)`)
          .run(device, line?.id ?? null, area, line ? ind : (ind || '한식음식점'), newCode(), other ? 0 : 1, now, now, shopIn);
        registeredNow = true;
      }
      o = getOwner(device);
      const line = o.store ? idx.byId.get(String(o.store)) || null : null;
      const shop = shopIn || cleanShopName(o.shop || '') || cleanShopName(storeName(line) || '') || null;
      // 이미 확인된 같은 번호 = 문자 없이 그대로(가게 이름만 고침)
      if (o.phone_verified_at && o.phone && openPhone(cfg.keys, o.phone) === phone) {
        db.prepare('UPDATE owners SET shop = ?, updated_at = ? WHERE device = ?').run(shop, now, device);
        already = true;
      } else {
        const same = !!o.phone && openPhone(cfg.keys, o.phone) === phone;
        // 같은 번호의 인증번호 문자가 아직 줄에 서 있음 = 새로 만들지 않고 그 줄 그대로([다시 받기]를 눌러도 줄 뒤로 밀리지 않고 · 하루 2번 셈에도 안 들어감)
        const waiting = same && o.code_h
          ? db.prepare("SELECT * FROM sms_queue WHERE device = ? AND kind = 'code' AND status = 'queued' AND code_enc IS NOT NULL ORDER BY id DESC LIMIT 1").get(device) || null
          : null;
        if (waiting) {
          db.prepare('UPDATE owners SET shop = ?, updated_at = ? WHERE device = ?').run(shop, now, device);
          q0 = { id: waiting.id, status: 'queued', why: waiting.why, send: true, dup: true };
          codeExp = o.code_exp;
        } else {
          // 인증번호 6자리 — DB 에는 HMAC · 만료 · 틀린 수만 · 문자 줄에는 잠근 값(보낼 때만 풀고 지움) · 번호가 바뀌면 확인 풀림
          //   만료 = 문자가 '나간' 시각 + 10분(lib/sms.mjs 일꾼이 보낼 때 고침) — 여기서는 줄에 서 있을 수 있는 시간(30분)까지 넉넉히 잡아 둠
          //   (문자 폰은 한 건 약 40초 · 여러 명이 몰리면 요청 시각 기준 10분은 도착하자마자 끝남)
          const code = cfg.testCode || String(crypto.randomInt(0, 1000000)).padStart(6, '0');
          const exp = ctx.kstIso(new Date(Date.now() + (cfg.codeMin + cfg.expireMin) * 60000));
          // 옛 번호 · 옛 인증번호로 나갈 줄(⓪)과 확인 전 번호로 갈 ①② 가 남아 있으면 거둠 — 확인 안 된 번호로 가는 문자는 새 ⓪ 하나뿐
          db.prepare("UPDATE sms_queue SET status = 'expired', why = 'reverify' WHERE device = ? AND status = 'queued' AND kind IN ('code', 'confirm', 'near')").run(device);
          q0 = enqueue(ctx, { device, phone, ip, kind: 'code', text: codeSmsText(), codeEnc: sealPhone(cfg.keys, code), uniq: crypto.randomBytes(6).toString('hex') }, cfg);
          if (!q0.send && same && o.code_h) {
            // 같은 번호인데 한도로 새 문자를 못 보냄 = 이미 받은 인증번호를 그대로 살려 둠(안 나갈 새 번호로 덮으면 받은 번호가 못 쓰게 됨)
            db.prepare('UPDATE owners SET shop = ?, updated_at = ? WHERE device = ?').run(shop, now, device);
            codeExp = o.code_exp;
          } else {
            db.prepare(`UPDATE owners SET phone = ?, phone_mask = ?, phone_ok = 1, phone_at = ?, shop = ?, code_h = ?, code_exp = ?, code_fail = 0,
              phone_verified_at = NULL, updated_at = ? WHERE device = ?`)
              .run(sealPhone(cfg.keys, phone), maskPhone(phone), now, shop, macOf(cfg.keys, 'code', `${device}:${code}`), exp, now, device);
            codeExp = exp;
          }
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* 이미 끝남 */ }
      ctx.log(`문자 번호 저장 실패 ${device.slice(0, 6)} — ${scrubPhones(e.message)}`);
      return bad(res, '저장하지 못했어요 · 잠시 뒤 다시 눌러 주세요', 500);
    }
    o = getOwner(device);
    if (already) {
      ctx.log(`문자 번호 그대로(확인됨) ${device.slice(0, 6)} · ${maskPhone(phone)}`);
      return ctx.sendJson(res, 200, { ok: true, registered_now: false, phone: maskPhone(phone), shop: o.shop ?? null, area: o.area, phone_verified: true, already: true, verify: { sent: false }, sms: null });
    }
    if (q0.status === 'queued') smsWorker(ctx).kick();
    const row0 = q0.id ? db.prepare('SELECT * FROM sms_queue WHERE id = ?').get(q0.id) : null;
    const i0 = row0 ? smsItem(row0) : null;
    ctx.log(`문자 번호 저장 · 인증번호 ${q0.status} ${device.slice(0, 6)} · ${maskPhone(phone)}${registeredNow ? ' · 한 번에 등록' : ''}${ip ? '' : ' · IP 없음'}`);
    ctx.sendJson(res, 200, {
      ok: true, registered_now: registeredNow, phone: maskPhone(phone), shop: o.shop ?? null, area: o.area, phone_verified: false,
      verify: { sent: q0.send, expires_at: codeExp, tries_left: cfg.codeTries },
      sms: {
        kind: 'code', send: q0.send, why: q0.why, status: row0?.status ?? q0.status, id: q0.id, dup: q0.dup, ahead: i0?.ahead ?? 0,
        note: (row0?.status === 'queued' && i0?.ahead) ? `인증번호 문자를 보내고 있어요 · 앞에 ${i0.ahead}건이 있어 몇 분 걸릴 수 있어요` : (row0 ? noteOf(row0) : (SMS_NOTE[q0.why] || '')),
      },
    });
  }

  // POST /api/owner/phone/verify {device, code} — 맞으면 확인 표시 + 문자 ①(바로) · ②(1분 뒤) 대기열
  //   지킴: JSON 만 · Origin · 기한 · 열쇠 · 비교는 HMAC 끼리 timingSafeEqual · 5번 틀리면 그 번호를 버림(다시 받기) · 기록에 인증번호 안 남김
  async function phoneVerify(req, res) {
    if (!ctx.db) return noDb(res);
    if (!/application\/json/i.test(String(req.headers?.['content-type'] || ''))) return bad(res, 'JSON 본문만 받아요', 415);
    const cfg = smsConfig(ctx.ENV);
    if (!originOk(req, ctx, cfg)) return bad(res, '이 주소에서 보낸 요청만 받아요', 403);
    const b = await ctx.readBody(req, 1024);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    if (!inWindow(cfg)) return bad(res, '시연 문자 받기는 끝났어요', 403);
    if (!cfg.keys) return bad(res, '지금은 번호를 확인할 수 없어요(서버 준비 전)', 503);
    const code = String(b.code ?? '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return ctx.sendJson(res, 400, { error: '문자로 온 숫자 6자리를 넣어 주세요', why: 'format' });
    let o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    if (o.phone_verified_at && !o.code_h) return ctx.sendJson(res, 200, { ok: true, verified: true, already: true, phone: o.phone_mask ?? null });
    if (!o.code_h || !o.phone) return ctx.sendJson(res, 400, { error: '인증번호를 먼저 받아 주세요', why: 'no_code' });
    if (!(Date.parse(o.code_exp || '') > Date.now())) return ctx.sendJson(res, 410, { error: '인증번호 시간이 지났어요 · 다시 받아 주세요', why: 'expired' });
    if ((o.code_fail || 0) >= cfg.codeTries) return ctx.sendJson(res, 429, { error: '5번 맞지 않아 이 인증번호는 더 못 써요 · 다시 받아 주세요', why: 'too_many' });
    const a = Buffer.from(macOf(cfg.keys, 'code', `${device}:${code}`));
    const e = Buffer.from(String(o.code_h));
    const ok = a.length === e.length && crypto.timingSafeEqual(a, e);
    const now = ctx.kstIso();
    if (!ok) {
      const fail = (o.code_fail || 0) + 1;
      const left = Math.max(0, cfg.codeTries - fail);
      ctx.db.prepare('UPDATE owners SET code_fail = ?, code_h = CASE WHEN ? <= 0 THEN NULL ELSE code_h END, updated_at = ? WHERE device = ?').run(fail, left, now, device);
      ctx.log(`인증번호 틀림 ${device.slice(0, 6)} · 남은 ${left}번`);
      if (left <= 0) return ctx.sendJson(res, 429, { error: '5번 맞지 않아 이 인증번호는 더 못 써요 · 다시 받아 주세요', why: 'too_many', tries_left: 0 });
      return ctx.sendJson(res, 400, { error: `인증번호가 달라요 · 남은 ${left}번`, why: 'wrong', tries_left: left });
    }
    const phone = openPhone(cfg.keys, o.phone);
    if (!phone) return bad(res, '번호를 확인하지 못했어요 · 다시 받아 주세요', 500);
    const idx = buildStoreIndex(ctx);
    const ip = clientIp(req);
    let q1 = null; let q2 = null;
    const db = ctx.db;
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE owners SET phone_verified_at = ?, code_h = NULL, code_exp = NULL, code_fail = 0, updated_at = ? WHERE device = ?').run(now, now, device);
      o = getOwner(device);
      // 문자 ① 오늘 밤 신호(서버가 셈한 그대로 · 조종석 확정 틀) — 골목 · 업종을 안 고른 사람 = 사당1동 한식 예시
      const target = targetOfStore(ctx, o.store ? idx.raw.get(String(o.store)) || null : null) || ctx.findTarget(o.area) || ctx.findTarget('sadang1');
      const example = !o.store && o.area === 'sadang1' && Number(o.demo) === 1 && o.ind === '한식음식점' && !o.close_h;
      const sig = ownerSignal(o);
      const shop = o.shop || null;
      const text1 = cfg.url ? signalSmsText({ sig, shop, areaLabel: target?.label || o.area, indLabel: indShort(sig?.store?.ind || o.ind), example, url: cfg.url }) : null;
      q1 = enqueue(ctx, { device, phone, ip, kind: 'confirm', text: text1 ?? `confirm:${o.area}` }, cfg);
      // 문자 ② 근처 불 안내(1분 뒤 · 보낼 때 다시 셈) — ①이 나갈 때만
      if (q1.send) q2 = enqueue(ctx, { device, phone, ip, kind: 'near', area: target?.key || o.area, dueAt: ctx.kstIso(new Date(Date.now() + cfg.nearDelayS * 1000)) }, cfg);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* 이미 끝남 */ }
      ctx.log(`번호 확인 저장 실패 ${device.slice(0, 6)} — ${scrubPhones(err.message)}`);
      return bad(res, '저장하지 못했어요 · 잠시 뒤 다시 눌러 주세요', 500);
    }
    if (q1.status === 'queued' || q2?.status === 'queued') smsWorker(ctx).kick();
    const row1 = q1.id ? db.prepare('SELECT * FROM sms_queue WHERE id = ?').get(q1.id) : null;
    const row2 = q2?.id ? db.prepare('SELECT * FROM sms_queue WHERE id = ?').get(q2.id) : null;
    const i1 = row1 ? smsItem(row1) : null;
    ctx.log(`번호 확인됨 ${device.slice(0, 6)} · ${o.phone_mask} · 문자 ① ${q1.status}${q1.dup ? '(같은 글 있음)' : ''}`);
    ctx.sendJson(res, 200, {
      ok: true, verified: true, phone: o.phone_mask ?? null, shop: o.shop ?? null, area: o.area,
      sms: {
        kind: 'confirm', send: q1.send, why: q1.why, status: row1?.status ?? q1.status, id: q1.id, dup: q1.dup, ahead: i1?.ahead ?? 0,
        note: (row1?.status === 'queued' && i1?.ahead) ? `문자를 보내고 있어요 · 앞에 ${i1.ahead}건이 있어 몇 분 걸릴 수 있어요` : (row1 ? noteOf(row1) : (SMS_NOTE[q1.why] || '')),
        next: row2 ? smsItem(row2) : null,
      },
    });
  }

  // POST /api/owner/biz {device, biz_no, owner_name, open_date} — 국세청 진위확인 · 대표자 이름 · 개업일은 보내기만(저장 · 기록 안 함)
  async function bizSet(req, res) {
    if (!ctx.db) return noDb(res);
    if (!/application\/json/i.test(String(req.headers?.['content-type'] || ''))) return bad(res, 'JSON 본문만 받아요', 415);
    const cfg = smsConfig(ctx.ENV);
    if (!originOk(req, ctx, cfg)) return bad(res, '이 주소에서 보낸 요청만 받아요', 403);
    const b = await ctx.readBody(req, 1024);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    if (!cfg.keys) return bad(res, '지금은 사업자 확인을 할 수 없어요(서버 준비 전)', 503);
    const bNo = normBizNo(b.biz_no);
    if (!bNo) return ctx.sendJson(res, 400, { error: '사업자등록번호 10자리를 확인해 주세요', why: 'biz_no' });
    const pNm = normOwnerName(b.owner_name);
    if (!pNm) return ctx.sendJson(res, 400, { error: '대표자 이름을 사업자등록증 그대로 넣어 주세요', why: 'owner_name' });
    const startDt = normOpenDate(b.open_date);
    if (!startDt) return ctx.sendJson(res, 400, { error: '개업일을 2019-03-05 꼴로 넣어 주세요', why: 'open_date' });
    const day = String(ctx.kstIso()).slice(0, 10);
    const n = o.biz_day === day ? (o.biz_n || 0) : 0;
    if (n >= 5) return ctx.sendJson(res, 429, { error: BIZ_NOTE.biz_day_max, why: 'biz_day_max' });
    ctx.db.prepare('UPDATE owners SET biz_day = ?, biz_n = ? WHERE device = ?').run(day, n + 1, device);
    const key = ctx.KEYS?.datago || ctx.ENV?.DATA_GO_KR_KEY || '';
    const r = await ntsValidate({ key, bNo, startDt, pNm, fetchFn: ctx._fetch || globalThis.fetch });
    setBizReady(ctx, r.ready);
    const mask = maskBizNo(bNo);
    ctx.log(`사업자 확인 ${device.slice(0, 6)} · ${mask} · ${r.why}`);   // 이름 · 개업일은 안 남김
    if (r.why === 'biz_not_ready') return ctx.sendJson(res, 503, { error: BIZ_NOTE.biz_not_ready, why: 'biz_not_ready' });
    if (r.valid == null) return ctx.sendJson(res, 502, { error: BIZ_NOTE[r.why] || BIZ_NOTE.biz_error, why: r.why });
    if (r.valid) {
      ctx.db.prepare('UPDATE owners SET biz_h = ?, biz_mask = ?, biz_verified_at = ?, updated_at = ? WHERE device = ?').run(macOf(cfg.keys, 'biz', bNo), mask, ctx.kstIso(), ctx.kstIso(), device);
    }
    ctx.sendJson(res, 200, { ok: true, verified: r.valid, biz: r.valid ? mask : (o.biz_mask ?? null), why: r.why, note: BIZ_NOTE[r.why] });
  }
  // GET /api/owner/biz?device= — 칸을 보일지(키 준비 · 10분 기억 · 모르면 null) + 이 사장님 확인 여부
  async function bizGet(req, res, q) {
    if (!ctx.db) return noDb(res);
    const device = q.get('device') || '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    const hasKey = !!(ctx.KEYS?.datago || ctx.ENV?.DATA_GO_KR_KEY);
    ctx.sendJson(res, 200, { ok: true, ready: hasKey ? bizReady(ctx) : false, verified: !!o.biz_verified_at, biz: o.biz_mask ?? null });
  }

  async function rest(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    const sig = ownerSignal(o);
    const biz = ctx.bizNow();
    ctx.db.prepare(`INSERT INTO nights (device, biz_date, decision, signal, at) VALUES (?, ?, 'rest', ?, ?)
      ON CONFLICT(device, biz_date) DO UPDATE SET decision = 'rest', signal = excluded.signal, at = excluded.at`)
      .run(device, biz, sig?.signal ?? null, ctx.nowIso());
    const off = cancelTonight(device, o.verified ? o.store : null);
    const m = mission(ctx, device, o.store);
    ctx.sendJson(res, 200, {
      ok: true, mission: m, signal: sig?.signal ?? null, lights_off: off,
      line: `${restLine({ close_h: o.close_h ?? sig?.close_h ?? 22, signal: sig?.signal })}(이번 주 ${m.weekNights}밤)`,
    });
  }

  return [
    ['POST', /^\/api\/owner\/profile$/, profile],
    ['GET', /^\/api\/owner$/, ownerGet],
    ['POST', /^\/api\/owner\/link$/, link],
    ['POST', /^\/api\/owner\/forget$/, forget],
    ['POST', /^\/api\/owner\/rest$/, rest],
    ['GET', /^\/api\/owner\/phone$/, phoneGet],
    ['POST', /^\/api\/owner\/phone$/, phoneSet],
    ['POST', /^\/api\/owner\/phone\/verify$/, phoneVerify],
    ['GET', /^\/api\/owner\/biz$/, bizGet],
    ['POST', /^\/api\/owner\/biz$/, bizSet],
  ];
};
