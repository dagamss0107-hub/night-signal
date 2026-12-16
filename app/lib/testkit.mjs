// 밤장사 신호등 · 시험 도우미(A07 · 12/15) — 메모리 DB · 작은 가짜 데이터 · 가짜 요청으로 routes/*.mjs 를 서버 없이 돌림
//   makeCtx({demoAt, files, env, port, realNow}) → 플러그인이 받는 ctx 와 같은 칸(바깥 호출 · 파일 쓰기 없음)
//   call(routes, 'POST', '/api/owner/profile', {body, query, headers}) → {status, body}
//   dev('a') → 22자 기기 열쇠
import path from 'node:path';
import os from 'node:os';
import { openDb } from './db.mjs';
import { createClock, bizDate, kstIso } from './clock.mjs';

export const dev = (s) => String(s).replace(/[^A-Za-z0-9]/g, '').padEnd(22, 'x').slice(0, 22);

const week = (v) => [v, v, v, v, v, v, v];
const rec = (v, stores = 10) => ({ stores, night_hour: week(v), day: week(v * 10), share: { '21_24': 0.3, '00_06': 0.06 } });

// 가짜 data/build — 건대(달빛 · 실제 운영) · 성수역(체험) · 가게 몇 곳
export function fixtureFiles() {
  const stores = [];
  const add = (id, nm, cd, mc, sc, kind, extra = {}) => stores.push({ id, nm, br: '', mc, sc, lng: 127.06 + stores.length * 0.0001, lat: 37.54, cd, addr: '시험로 1', kind, ex: null, bar_hint: false, ...extra });
  add('K1', '건대한식', '3120053', '한식', '백반', 'food');
  add('K2', '건대호프', '3120053', '주점', '생맥주 전문', 'bar');
  add('K3', '건대카페', '3120053', '비알코올', '카페', 'cafe');
  add('KX', '건대유흥', '3120053', '주점', '생맥주 전문', 'bar', { ex: '유흥' });
  const pool = [];
  for (let i = 1; i <= 6; i++) {
    const cafe = i > 4; // S1~S4 한식(초록) · S5 · S6 카페(빨강)
    add(`S${i}`, `성수가게${i}`, '3120052', cafe ? '비알코올' : '한식', cafe ? '카페' : '백반', cafe ? 'cafe' : 'food');
    pool.push({ id: `S${i}`, nm: `성수가게${i}`, area: 'seongsu_stn', ind: cafe ? '비알코올' : '한식', kind: cafe ? 'cafe' : 'food', onnuri: false, dalbit: false, bar: false, help: false, until_default: '23:00', dist_m: i * 10 });
  }
  const area = () => ({ nm: '시험', se: '발달상권', ind: { 한식음식점: rec(400000), '커피-음료': rec(20000), '호프-간이주점': rec(300000) }, food: rec(200000, 100) });
  return {
    'targets.json': [
      { key: 'kondae', label: '건대 맛의거리', dalbit: '건대 맛의거리', trdar_cd: '3120053', gu: '광진구', dong: '화양동', place: '건대입구역', center: [37.54, 127.07] },
      { key: 'seongsu_stn', label: '성수역', dalbit: null, trdar_cd: '3120052', gu: '성동구', dong: '성수2가3동', place: '성수카페거리', center: [37.544, 127.056] },
    ],
    'stores-8.json': { meta: { ver: 3, as_of: '2026-09 기준' }, stores },
    'onnuri-8.json': { meta: { list_date: '2026-10-31', method: '글자 대조', counts: { addr_name: 1, addr_only: 1, name_only: 0 } }, stores: { K1: { level: 'addr_name' }, K3: { level: 'addr_only' } } },
    'dalbit-8.json': { meta: { list_date: '2026-08-10', rule: '시험', hours: ['17:00', '24:00'], counts: { addr_name: 1 } }, stores: { K2: { level: 'addr_name', rule: 'v1' }, K3: { level: 'addr_only' } }, addr_only_cands: { K3: [] } },
    'help-8.json': { meta: { rule: 'A 그리고 (B 또는 C)', help_areas: ['seongsu_stn'] }, areas: { kondae: { help: false }, seongsu_stn: { help: true } } },
    'goodprice-8.json': { meta: {}, stores: { K1: { level: 'addr_name', menus: [['백반', 8000]] } } },
    'trial-pool.json': { meta: {}, pool },
    'seed-lights.json': { meta: {}, seeds: [] },
    'baseline.json': { meta: {}, areas: { 3120053: area(), 3120052: area() } },
    'lasttrain-8.json': { meta: { fetched: '2026-12-15', holidays: [] }, areas: {}, stations: {} },
  };
}

export function makeCtx({ demoAt = '2026-12-18T21:30:00+09:00', files = {}, env = {}, port = 8766, realNow = () => Date.now() } = {}) {
  const db = openDb(':memory:');
  const build = { ...fixtureFiles(), ...files };
  const clock = createClock({ on: !!demoAt, anchorReal: realNow(), anchorDemo: demoAt || undefined, realNow });
  const state = { promises: [], lights: [] };
  const logs = [];
  const nowhere = path.join(os.tmpdir(), 'nh-test-nowhere');
  const ctx = {
    db, clock, ENV: env, KEYS: {}, PORT: port, logs,
    sendJson: (res, status, obj) => { res.status = status; res.body = JSON.parse(JSON.stringify(obj)); },
    readBody: async (req) => req.body ?? {},
    log: (...a) => logs.push(a.join(' ')), scrub: (s) => String(s),
    buildFile: (name) => build[name] ?? null,
    getTargets: () => build['targets.json'] || [],
    findTarget: (key) => (build['targets.json'] || []).find((t) => t.key === key) || null,
    needTarget: (res, key) => {
      const t = ctx.findTarget(key);
      if (!t) ctx.sendJson(res, 404, { error: `모르는 골목: ${key}` });
      return t;
    },
    getLive: async () => ({ ppltn: null, src: {} }),
    kstNow: () => new Date(realNow() + 9 * 3600 * 1000), kstIso: (d = new Date(realNow())) => kstIso(d),
    businessDate: () => bizDate(realNow()),
    num: (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v)),
    clean: (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max),
    cache: new Map(), state, saveState: () => {},
    BUILD_DIR: nowhere, LIVE_DIR: nowhere, ROOT: nowhere, APPDATA_DIR: nowhere, PUBLIC_DIR: nowhere, SUB_DIR: nowhere,
    targetKey: (q, b) => (q && typeof q.get === 'function' ? (q.get('target') || q.get('area')) : null) || (b && typeof b === 'object' ? (b.target || b.area) : null) || null,
    bizNow: () => bizDate(clock.now()), nowIso: () => clock.nowIso(), saveDemo: () => true,
    loadJson: () => null, VERSION: 'test', realNow,
    build,
  };
  return ctx;
}

export async function call(routes, method, url, { body, headers = {} } = {}) {
  const u = new URL(url, 'http://localhost');
  for (const [m, re, fn] of routes) {
    const mm = u.pathname.match(re);
    if (!mm || m !== method) continue;
    const res = { status: 0, body: null };
    await fn({ method, headers, body, url }, res, u.searchParams, mm);
    return res;
  }
  return { status: 404, body: { error: '없는 API' } };
}
