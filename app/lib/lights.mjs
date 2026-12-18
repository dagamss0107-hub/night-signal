// 밤장사 신호등 · 가게 색인 + 불 기록 v3(A07 · A05 · 12/15) — routes/core · owner · lights · try · legend · ops · scheduler 가 같이 씀
//   buildStoreIndex(ctx) → {list(가게 줄 · 빼기 ex 없음), byId(Map id → 가게 줄), raw(Map id → stores-8 원본 줄 · ex 포함),
//                            claims(Map id → {onnuri, dalbit, bar}), excluded_count, as_of, naver_meta, marks}
//     = stores-8 v3 + onnuri-8 v2(addr_name 만 match) + dalbit-8 v2(addr_name 만 match · addr_only_cands 안 씀) + help-8 + goodprice-8
//       + store_profile(verified 만 card) + data/sub/naver-places.json(수집 중이라 계속 커짐 → 파일 mtime · 크기가 바뀌면 다시 읽음)
//       + data/sub/kakao-places.json(J20 · 카카오맵 장소 번호 → 맞춘 가게 줄에만 kakao 칸 · 없어도 됨)
//     원본 파일 · 공개 정보 파일 · store_profile 이 바뀌면 다음 호출 때 다시 만듦(그 밖에는 같은 객체)
//   lightsView(ctx, {area}) → {biz, rows(공개 꼴 + flags), counts, ticker} — 마감 지난 불 · 취소한 불 없음
//   flags = {justLit(10분), firstN(1~3 · 그 밖 0), weekStar(false · A10), help, onnuri:'match|owner|null', dalbit:'match|owner|null',
//            bar, closingSoon(30분 안), reported(false · A10), promiseDay, mine(요청 기기 것 · 라우트가 채움)}
//   mission(ctx, device, store) → {firstN(0~3), weekNights, star(이번 주 정한 밤 5번 이상), starTonight(star + 금 · 토 밤)}
// A10(12/15) 더함: 신고 · 손님 제보(app/lib/report.mjs)
//   flags.reported = 그날 '닫혀 있었어요'(closed) 1건 이상 · 그 밤은 미션(처음 켠 불 · 켠 밤 수)에서 빠짐(결정 27)
//   flags.weekStar = 켠 기기가 이번 주 정한 밤 5번 이상 + 금 · 토 밤 + 진짜 불(real)
//   불 줄 open_ok_n = 손님이 '열려 있어요'라고 알린 기기 수(open_ok + lit)
//   lightsView(...).tips = 손님 제보 불(앱에 불이 없는 가게 · kind 'tip' · tip_n · tip_last · 운행일이 바뀌면 사라짐) — rows · counts · ticker 에는 안 섞음
import fs from 'node:fs';
import { openPromises } from './promises.mjs';
import path from 'node:path';
import { minutesLeft, isJustLit, hmToMin, minToHm, addDays, dowOfDate, DOWS } from './clock.mjs';
import { mapIndustry, trdarOf } from './gather.mjs';
import { reportView } from './report.mjs';

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// ─── JSON 파일(mtime · 크기가 바뀌면 다시 · 쓰는 중이라 깨졌으면 이전 것) ───
const fileMemo = new Map();
export function readJsonCached(file, log) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  const c = fileMemo.get(file);
  if (c && c.mtimeMs === st.mtimeMs && c.size === st.size) return c.data;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    fileMemo.set(file, { mtimeMs: st.mtimeMs, size: st.size, data });
    return data;
  } catch (e) {
    log?.(`읽기 실패 ${path.basename(file)} — ${e.message} (이전 것을 씀)`);
    return c?.data ?? null;
  }
}

// ─── 가게 색인 ───────────────────────────────────────────
const naverFile = (ctx) => path.join(ctx.SUB_DIR || path.join(ctx.ROOT || '.', 'data', 'sub'), 'naver-places.json');
// 카카오맵 장소 번호(J20 · 12/18 · data/scripts/fetch_kakao_places.mjs 가 받아 둠 · git 밖) — 맞춘 가게 줄에만 kakao 칸 · 파일이 없으면 칸이 없고 화면은 이름표 + 좌표 지도 핀으로 넘어감
const kakaoFile = (ctx) => path.join(ctx.SUB_DIR || path.join(ctx.ROOT || '.', 'data', 'sub'), 'kakao-places.json');
const kakaoIdOf = (k) => (k && /^[0-9]{3,15}$/.test(String(k.kid ?? '')) ? String(k.kid) : null);
// store_profile 이 바뀌었는지(줄 수 · 가장 늦은 고친 시각)
function profileSig(db) {
  if (!db) return '';
  try {
    const r = db.prepare('SELECT COUNT(*) AS n, MAX(updated_at) AS u, SUM(COALESCE(verified, 0)) AS v FROM store_profile').get();
    return `${r.n}|${r.u}|${r.v}`;
  } catch { return ''; }
}
function naverOf(n) {
  if (!n || typeof n !== 'object') return null;
  const menus = Array.isArray(n.menus) ? n.menus.slice(0, 3).map((m) => ({ name: m?.name ?? null, price: num(m?.price), repr: !!m?.repr })).filter((m) => m.name) : [];
  const hours = n.hours && typeof n.hours === 'object' && Object.keys(n.hours).length ? n.hours : null;
  if (!hours && !menus.length) return null;
  // 원본 페이지 주소(url)는 화면이 쓰지 않아 내보내지 않음(12/16 다감님)
  return { hours, menus, at: n.at ?? null };
}

export function buildStoreIndex(ctx) {
  const s8 = ctx.buildFile('stores-8.json');
  const on = ctx.buildFile('onnuri-8.json');
  const dal = ctx.buildFile('dalbit-8.json');
  const help = ctx.buildFile('help-8.json');
  const gp = ctx.buildFile('goodprice-8.json');
  const tg = ctx.buildFile('targets.json');
  const nv = readJsonCached(naverFile(ctx), ctx.log);
  const kk = readJsonCached(kakaoFile(ctx), ctx.log);
  const sig = profileSig(ctx.db);
  const c = ctx.cache.get('stores:index');
  const src = [s8, on, dal, help, gp, tg, nv, kk];
  if (c && c.sig === sig && c.src.every((x, i) => x === src[i])) return c.idx;

  const byCd = new Map(ctx.getTargets().map((t) => [trdarOf(t), t]));
  // 사장님 카드 · 사장님이 켠 표시(확인된 것만)
  const profiles = new Map();
  if (ctx.db) {
    try {
      for (const p of ctx.db.prepare('SELECT * FROM store_profile WHERE verified = 1').all()) profiles.set(String(p.store), p);
    } catch { /* 표 없음 */ }
  }
  const list = [];
  const byId = new Map();
  const raw = new Map();
  const claims = new Map();
  let excluded = 0;
  let nOn = 0; let nDal = 0; let nNaver = 0; let nKakao = 0;
  for (const x of s8?.stores || []) {
    const id = String(x.id);
    raw.set(id, x);
    const t = byCd.get(String(x.cd));
    if (!t) continue;
    if (x.ex) { excluded++; continue; }
    const p = profiles.get(id) || null;
    let card = null;
    if (p) {
      let menus = [];
      try { menus = JSON.parse(p.menus_json || '[]'); } catch { menus = []; }
      if ((Array.isArray(menus) && menus.length) || p.price_band || p.party) {
        card = { menus: Array.isArray(menus) ? menus : [], price_band: p.price_band || null, party: p.party || null, src: '사장님' };
      }
      claims.set(id, { onnuri: !!p.onnuri_claim, dalbit: !!p.dalbit_claim, bar: !!p.bar_mode });
    }
    const g = gp?.stores?.[id];
    const nav = naverOf(nv?.stores?.[id]);
    const line = {
      id, nm: x.nm, br: x.br || '', sc: x.sc || x.mc || '', ind: mapIndustry(x.mc, x.sc), t: t.key, area: t.key,
      kind: x.kind || 'food', bar_hint: !!x.bar_hint, lat: num(x.lat), lng: num(x.lng),
      onnuri: on?.stores?.[id]?.level === 'addr_name' ? 'match' : null,
      dalbit: dal?.stores?.[id]?.level === 'addr_name' ? 'match' : null,
      help: !!help?.areas?.[t.key]?.help,
      goodprice: g && g.level === 'addr_name' && Array.isArray(g.menus) ? { menus: g.menus } : null,
      card, naver: nav,
    };
    if (line.onnuri) nOn++;
    if (line.dalbit) nDal++;
    if (nav) nNaver++;
    const kid = kakaoIdOf(kk?.stores?.[id]);
    if (kid) { line.kakao = kid; nKakao++; }
    list.push(line);
    byId.set(id, line);
  }
  const idx = {
    list, byId, raw, claims, excluded_count: excluded, as_of: s8?.meta?.as_of || null,
    naver_meta: nv ? { source: '지도 · 플랫폼에 사장님이 설정해 둔 공개 영업시간 · 대표 메뉴', collected_from: nv.meta?.collected_from ?? null, collected_to: nv.meta?.collected_to ?? null, stores: nNaver } : null,
    marks: {
      onnuri: { list_date: on?.meta?.list_date ?? null, stores: nOn },
      dalbit: { list_date: dal?.meta?.list_date ?? null, hours: dal?.meta?.hours ?? ['17:00', '24:00'], stores: nDal },
      kakao: { stores: nKakao, fetched: kk?.meta?.fetched_to ? String(kk.meta.fetched_to).slice(0, 10) : null },
    },
  };
  ctx.cache.set('stores:index', { sig, src, idx });
  return idx;
}
export const storeName = (line) => (line ? (line.br ? `${line.nm} ${line.br}` : line.nm) : null);

// ─── 불 ─────────────────────────────────────────────────
// 'H:MM' · 'HH:MM' → 'HH:MM'(24:00 · 25:30 허용 · 틀리면 null)
export function normUntil(v) {
  const m = hmToMin(v);
  if (m == null || m >= 30 * 60) return null;
  return minToHm(m);
}

// 닫는 시각이 이미 지났나(시연 시계 기준) — 지난 시각으로 켜면 지도에 안 뜨는데 화면은 "켜졌어요"라고 하던 것을 막음(12/18 밤)
export const untilPassed = (hm, now) => { const left = minutesLeft(hm, now); return left != null && left <= 0; };
// 지난 시각 대신 쓸 시각 = 지금부터 한 시간 뒤를 정각으로 올림(22:05 → 24:00 · 22:00 → 23:00 · 23:30 → 01:00 · 새벽은 05:59 까지) · 화면(owner.js)도 같은 셈
export function nextUntil(now) {
  const k = new Date((now instanceof Date ? now : new Date(now)).getTime() + 9 * 3600000);
  let m = k.getUTCHours() * 60 + k.getUTCMinutes(); if (m < 360) m += 1440;
  const u = Math.min(Math.ceil((m + 60) / 60) * 60, 29 * 60 + 59);
  return minToHm(u > 1440 ? u - 1440 : u);
}
export function untilWords(hm) {   // '24:00' → '밤 12시'
  let m = hmToMin(hm); if (m == null) return ''; if (m < 360) m += 1440;
  const h = Math.floor(m / 60); const mi = m % 60 ? ` ${m % 60}분` : '';
  return (h === 24 ? '밤 12시' : h > 24 ? `새벽 ${h - 24}시` : h >= 18 ? `밤 ${h - 12}시` : h > 12 ? `오후 ${h - 12}시` : h === 12 ? '낮 12시' : `아침 ${h}시`) + mi;
}

export function bustLights(ctx) {
  for (const k of [...ctx.cache.keys()]) if (typeof k === 'string' && k.startsWith('lights:resp')) ctx.cache.delete(k);
}

// 그 가게에 불이 켜진 밤 수(시연 불 seed 는 안 셈 · 취소한 불 안 셈) — 운행일 biz 까지
export function litNights(db, store, biz) {
  if (!db || !store) return 0;
  try {
    return db.prepare(`SELECT COUNT(DISTINCT biz_date) AS n FROM lights
      WHERE store = ? AND canceled_at IS NULL AND kind != 'seed' AND biz_date <= ? AND NOT EXISTS (SELECT 1 FROM reports rp WHERE rp.store = lights.store AND rp.biz_date = lights.biz_date AND rp.type = 'closed')`).get(String(store), biz).n;
  } catch { return 0; }
}
const firstNFlag = (n) => (n >= 1 && n <= 3 ? n : 0);

// 이번 주(월요일 시작 · 시연 시계 운행일 기준) 신호를 보고 정한 밤 수(open + rest)
export function weekNights(db, device, biz) {
  if (!db || !device) return 0;
  const mon = addDays(biz, -DOWS.indexOf(dowOfDate(biz)));
  try {
    return db.prepare('SELECT COUNT(*) AS n FROM nights WHERE device = ? AND biz_date >= ? AND biz_date <= ?').get(device, mon, biz).n;
  } catch { return 0; }
}
// 주 5밤 별(light-rules weekStar: 이번 주 정한 밤 5번 이상 · 금 · 토 밤)
export const STAR_NIGHTS = 5;
export const STAR_DOWS = ['금', '토'];
export function mission(ctx, device, store) {
  const biz = ctx.bizNow();
  const wn = weekNights(ctx.db, device, biz);
  const star = wn >= STAR_NIGHTS;
  return { firstN: Math.min(3, litNights(ctx.db, store, biz)), weekNights: wn, star, starTonight: star && STAR_DOWS.includes(dowOfDate(biz)) };
}

// 오늘(운행일) 켜져 있는 불 줄(DB 꼴) — 마감이 지난 불은 뺌
export function activeRows(ctx, biz = ctx.bizNow()) {
  if (!ctx.db) return [];
  const now = ctx.clock ? ctx.clock.now() : new Date();
  let rows = [];
  try { rows = ctx.db.prepare('SELECT * FROM lights WHERE biz_date = ? AND canceled_at IS NULL ORDER BY lit_at').all(biz); } catch { return []; }
  return rows.filter((r) => {
    const left = minutesLeft(r.until_hm || '23:00', now);
    return left == null || left > 0;
  });
}

// 골목의 '지금 불 켜진 가게 수' — 모든 화면이 쓰는 한 셈(12/18 밤 · 손님 제보 불 빼고 · 마감 지난 불 · 끈 불 빼고 = /api/lights areas[].lights 와 같은 수)
export const litCount = (ctx, area) => (area ? lightsView(ctx, { area }).rows.length : 0);

export function lightsView(ctx, { area = null } = {}) {
  const biz = ctx.bizNow();
  const now = ctx.clock ? ctx.clock.now() : new Date();
  const idx = buildStoreIndex(ctx);
  const db = ctx.db;
  // 골목 설정(응원 표시 끔) · 같이 여는 날 · 가게별 켠 밤 수
  const helpOff = new Set();
  const nights = new Map();
  const phoneOk = new Set();   // J21: 번호 확인된 사장님 기기(불 줄 phone_verified)
  if (db) {
    try { for (const r of db.prepare('SELECT device FROM owners WHERE phone_verified_at IS NOT NULL').all()) phoneOk.add(r.device); } catch { /* 칸 없음 */ }
    try { for (const r of db.prepare('SELECT area FROM alley_settings WHERE help_off = 1').all()) helpOff.add(r.area); } catch { /* 표 없음 */ }
    try {
      for (const r of db.prepare(`SELECT store, COUNT(DISTINCT biz_date) AS n FROM lights
        WHERE canceled_at IS NULL AND kind != 'seed' AND store IS NOT NULL AND biz_date <= ? AND NOT EXISTS (SELECT 1 FROM reports rp WHERE rp.store = lights.store AND rp.biz_date = lights.biz_date AND rp.type = 'closed') GROUP BY store`).all(biz)) nights.set(r.store, r.n);
    } catch { /* 표 없음 */ }
  }
  const reps = reportView(db, biz);
  const starDay = STAR_DOWS.includes(dowOfDate(biz));
  const starMemo = new Map();
  const starOf = (device) => {
    if (!starDay || !device) return false;
    if (!starMemo.has(device)) starMemo.set(device, weekNights(db, device, biz) >= STAR_NIGHTS);
    return starMemo.get(device);
  };
  const promiseAreas = new Set(openPromises(ctx.state, !!ctx.clock?.on).filter((p) => p.date === biz).map((p) => p.target));
  const labels = new Map(ctx.getTargets().map((t) => [t.key, t.label]));

  const rows = [];
  for (const r of activeRows(ctx, biz)) {
    if (area && r.area !== area) continue;
    const line = r.store ? idx.byId.get(String(r.store)) : null;
    if (r.store && !line) continue; // 빼기 가게 · 목록에서 빠진 가게
    const claim = r.store ? idx.claims.get(String(r.store)) : null;
    const left = minutesLeft(r.until_hm || '23:00', now);
    rows.push({
      id: r.id, store: r.store ?? null, nm: r.shop || storeName(line) || '가게', area: r.area, target: r.area,
      shop: r.shop || line?.nm || null, lat: line?.lat ?? num(r.lat), lng: line?.lng ?? num(r.lng),
      kind: r.kind, until: r.until_hm || '23:00', lit_at: r.lit_at, shared_n: r.shared_n || 0,
      // J21: 사장님이 켠 불(real) = 본선 동안 모두 테스트 매장 · 번호 확인 여부(화면 글은 화면 창이 붙임)
      test: r.kind === 'real', phone_verified: r.kind === 'real' && !!r.device && phoneOk.has(r.device),
      open_ok_n: r.store ? (reps.get(String(r.store))?.ok_n || 0) : 0,
      flags: {
        justLit: isJustLit(r.lit_at, now, 10),
        firstN: r.kind === 'seed' ? 0 : firstNFlag(nights.get(r.store) || 0),
        weekStar: r.kind === 'real' && starOf(r.device),
        help: !!(line ? line.help : ctx.buildFile('help-8.json')?.areas?.[r.area]?.help) && !helpOff.has(r.area),
        onnuri: line?.onnuri === 'match' ? 'match' : claim?.onnuri ? 'owner' : null,
        dalbit: line?.dalbit === 'match' ? 'match' : claim?.dalbit ? 'owner' : null,
        bar: line?.kind === 'bar' || !!claim?.bar,
        closingSoon: left != null && left <= 30,
        reported: !!(r.store && reps.get(String(r.store))?.closed),
        promiseDay: promiseAreas.has(r.area),
        mine: false,
      },
      _device: r.device || null,
    });
  }
  let c = null;
  if (db) { try { c = Object.fromEntries(db.prepare('SELECT name, n FROM counters').all().map((x) => [x.name, x.n])); } catch { c = null; } }
  const counts = {
    all: rows.length,
    seed: rows.filter((r) => r.kind === 'seed').length,
    real: rows.filter((r) => r.kind === 'real').length,
    trial: rows.filter((r) => r.kind === 'trial').length,
    just: rows.filter((r) => r.flags.justLit).length,
    try_people: c?.try_people || 0, qr_visits: c?.qr_visits || 0,
  };
  const ticker = [...rows].sort((a, b) => String(b.lit_at).localeCompare(String(a.lit_at))).slice(0, 8)
    .map((r) => ({ t: String(r.lit_at || '').slice(11, 16), area_label: labels.get(r.area) || r.area, nm: r.nm, until: r.until, kind: r.kind }));
  // 손님 제보 불 — 오늘(운행일) lit 제보가 있고 앱에 켜진 불이 없는 가게
  const litStores = new Set(activeRows(ctx, biz).map((r) => r.store).filter(Boolean).map(String));
  const tips = [];
  for (const [store, v] of reps) {
    if (!v.lit_n || litStores.has(store)) continue;
    const line = idx.byId.get(store);
    if (!line || (area && line.area !== area)) continue;
    const claim = idx.claims.get(store);
    tips.push({
      id: `tip_${store}`, store, nm: storeName(line), area: line.area, target: line.area, shop: line.nm, lat: line.lat, lng: line.lng,
      kind: 'tip', until: null, lit_at: v.lit_first, shared_n: 0, tip_n: v.lit_n, tip_last: String(v.lit_last || '').slice(11, 16), open_ok_n: 0,
      flags: {
        justLit: false, firstN: 0, weekStar: false, help: !!line.help && !helpOff.has(line.area),
        onnuri: line.onnuri === 'match' ? 'match' : claim?.onnuri ? 'owner' : null,
        dalbit: line.dalbit === 'match' ? 'match' : claim?.dalbit ? 'owner' : null,
        bar: line.kind === 'bar' || !!claim?.bar, closingSoon: false, reported: !!v.closed, promiseDay: promiseAreas.has(line.area), mine: false,
      },
    });
  }
  counts.tip = tips.length;
  return { biz, rows, counts, ticker, tips };
}

// 숫자판 +1
export function bump(db, name, by = 1) {
  if (!db) return;
  try {
    db.prepare('INSERT INTO counters (name, n) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET n = COALESCE(n, 0) + excluded.n').run(name, by);
  } catch { /* 표 없음 */ }
}
