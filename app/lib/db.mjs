// 밤장사 신호등 · 앱 DB(data/app/nh.db) — Node 24 내장 node:sqlite(DatabaseSync) · 네이티브 모듈 설치 없음
// 약속(12/15 A02 고정 · 바꿀 땐 칸 더하기만 · 커밋 머리 'A: 계약:')
//   표 13개 = kv · owners · store_profile · lights · nights · reports · push_subs · push_log · signal_fix
//            · try_holds · alley_settings · counters · lasttrain_alerts
//   12/15 13:10 더함: reports.type 에 'lit'(앱에 없는 가게 불 켜짐 제보) · 'open_ok'(앱에 있는 가게 열려 있음 확인)
//                    store_profile.dalbit_claim(달빛상품권 받아요 · 결정 25)
//   12/15 A05 더함: lights.shop(보이는 이름 · 옛 꼴 {target, shop} 불 · 시연 불 nm_display) · lights.lat · lights.lng
//   시각 칸은 모두 KST ISO 글('2026-12-18T21:30:12+09:00') · biz_date 는 'YYYY-MM-DD'(운행일 · 06:00 경계)
//   12/19 13:00 정리 = demo=1 줄 · lights.kind trial/seed 줄 지움(A 몫)
import { DatabaseSync } from 'node:sqlite';

export const TABLES = [
  'kv', 'owners', 'store_profile', 'lights', 'nights', 'reports', 'push_subs', 'push_log',
  'signal_fix', 'try_holds', 'alley_settings', 'counters', 'lasttrain_alerts',
];
// 칸 값으로 쓰는 낱말(DB 에 CHECK 를 걸지 않고 여기서 지킴 — 나중에 더할 때 표를 다시 만들지 않게)
export const LIGHT_KINDS = ['real', 'trial', 'seed'];
export const NIGHT_DECISIONS = ['open', 'rest'];
export const REPORT_TYPES = ['closed', 'wrong', 'lit', 'open_ok'];
export const PUSH_ROLES = ['owner', 'guest'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT
);
CREATE TABLE IF NOT EXISTS owners (
  device TEXT PRIMARY KEY,
  store TEXT, area TEXT, ind TEXT,
  close_h INTEGER, staff INTEGER, wage INTEGER, util INTEGER, ingredient REAL,
  tables_band TEXT, per_table INTEGER, daily INTEGER,
  resume_code TEXT UNIQUE,
  verified INTEGER DEFAULT 0,
  demo INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS store_profile (
  store TEXT PRIMARY KEY,
  menus_json TEXT, price_band TEXT, party TEXT,
  bar_mode INTEGER, onnuri_claim INTEGER, dalbit_claim INTEGER,
  device TEXT, verified INTEGER, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS lights (
  id TEXT PRIMARY KEY,
  store TEXT, area TEXT, device TEXT,
  kind TEXT,
  until_hm TEXT,
  lit_at TEXT, lit_at_real TEXT,
  biz_date TEXT,
  canceled_at TEXT,
  demo INTEGER DEFAULT 0,
  shared_n INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS lights_biz_store ON lights (biz_date, store);
CREATE TABLE IF NOT EXISTS nights (
  device TEXT, biz_date TEXT,
  decision TEXT, signal TEXT, at TEXT,
  PRIMARY KEY (device, biz_date)
);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  store TEXT, biz_date TEXT, type TEXT, device TEXT, at TEXT,
  UNIQUE (device, store, biz_date, type)
);
CREATE TABLE IF NOT EXISTS push_subs (
  id INTEGER PRIMARY KEY,
  device TEXT, role TEXT,
  endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT,
  created_at TEXT, last_ok TEXT,
  fail_count INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS push_log (
  id INTEGER PRIMARY KEY,
  device TEXT, kind TEXT, biz_date TEXT, sent_at TEXT, status INTEGER, title TEXT
);
CREATE TABLE IF NOT EXISTS signal_fix (
  biz_date TEXT, store TEXT, json TEXT, fixed_at TEXT,
  PRIMARY KEY (biz_date, store)
);
CREATE TABLE IF NOT EXISTS try_holds (
  device TEXT PRIMARY KEY,
  store TEXT, until TEXT, shared INTEGER
);
CREATE TABLE IF NOT EXISTS alley_settings (
  area TEXT PRIMARY KEY,
  help_off INTEGER, members_total INTEGER
);
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  n INTEGER
);
CREATE TABLE IF NOT EXISTS lasttrain_alerts (
  device TEXT PRIMARY KEY,
  notify_at TEXT, title TEXT
);
-- 12/18 J21 시연 문자 대기열 — 번호 원문 없음(phone_enc = AES-256-GCM 잠근 값 · phone_h = HMAC · phone_mask = 010-****-5678 · ip_h = 손님 IP 의 HMAC)
--   12/19 13:00 정리 때 지움 · 같은 번호 · 종류 · 날 · 글은 한 번(UNIQUE)
CREATE TABLE IF NOT EXISTS sms_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device TEXT, phone_enc TEXT, phone_h TEXT, phone_mask TEXT, ip_h TEXT,
  kind TEXT, biz_date TEXT, area TEXT, due_at TEXT, code_enc TEXT,
  text TEXT, text_hash TEXT,
  status TEXT, why TEXT, ms INTEGER,
  created_at TEXT, sent_at TEXT,
  UNIQUE(phone_h, kind, biz_date, text_hash)
);
`;

// 예전에 만든 DB 에 나중에 더한 칸이 없으면 붙인다(칸 더하기만 · 지우지 않음)
const ADDED_COLUMNS = [
  ['store_profile', 'dalbit_claim', 'INTEGER'],
  // 12/15 A05: 가게 번호 없이 켠 옛 꼴 불 · 시연 불의 보이는 이름 · 자리(가게 번호가 있으면 가게 줄 좌표가 먼저)
  ['lights', 'shop', 'TEXT'],
  ['lights', 'lat', 'REAL'],
  ['lights', 'lng', 'REAL'],
  // 12/18 J21: 직접 적은 가게 이름 · 문자 받을 번호(phone = AES-256-GCM 잠근 값 · 원문 아님) · 가린 꼴 · 받기 동의 · 넣은 시각
  ['owners', 'shop', 'TEXT'],
  ['owners', 'phone', 'TEXT'],
  ['owners', 'phone_mask', 'TEXT'],
  ['owners', 'phone_ok', 'INTEGER'],
  ['owners', 'phone_at', 'TEXT'],
  // 12/18 J21: 휴대폰 번호 확인(인증번호는 HMAC · 만료 · 틀린 횟수만 · 원문 없음)
  ['owners', 'code_h', 'TEXT'],
  ['owners', 'code_exp', 'TEXT'],
  ['owners', 'code_fail', 'INTEGER'],
  ['owners', 'phone_verified_at', 'TEXT'],
  ['sms_queue', 'code_enc', 'TEXT'],
  // 12/18 J21: 사업자등록 확인(국세청 진위확인) — 번호는 HMAC · 가린 꼴만 · 대표자 이름 · 개업일은 저장 안 함 · 하루 횟수
  ['owners', 'biz_h', 'TEXT'],
  ['owners', 'biz_mask', 'TEXT'],
  ['owners', 'biz_verified_at', 'TEXT'],
  ['owners', 'biz_day', 'TEXT'],
  ['owners', 'biz_n', 'INTEGER'],
];

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL');
  db.exec('PRAGMA busy_timeout=3000');
  db.exec(SCHEMA);
  for (const [table, col, type] of ADDED_COLUMNS) {
    const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
    if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
  return db;
}

export function kvGet(db, k, def = null) {
  const r = db.prepare('SELECT v FROM kv WHERE k = ?').get(k);
  return r ? r.v : def;
}
export function kvSet(db, k, v) {
  db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v == null ? null : String(v));
}

// 표마다 줄 수(health · ops 용)
export function tableCounts(db, names = TABLES) {
  const out = {};
  for (const n of names) {
    try { out[n] = db.prepare(`SELECT COUNT(*) AS n FROM ${n}`).get().n; } catch { out[n] = null; }
  }
  return out;
}

// state.json 의 옛 lights 를 lights 표로 한 번만 옮긴다(kv migrated=1) · 옮긴 뒤 state.lights 는 비움
// 옛 줄 꼴 {id, target, date, shop, industry, until, lat, lng, at} → store 는 모름(null) · kind real
export function migrateStateLights(db, state, saveState, kstIso) {
  if (kvGet(db, 'migrated') === '1') return { moved: 0, skipped: true };
  const old = Array.isArray(state?.lights) ? state.lights : [];
  const ins = db.prepare(`INSERT OR IGNORE INTO lights
    (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, canceled_at, demo, shared_n)
    VALUES (?, NULL, ?, NULL, 'real', ?, ?, ?, ?, NULL, 0, 0)`);
  let moved = 0;
  db.exec('BEGIN');
  try {
    for (const l of old) {
      if (!l || !l.id) continue;
      ins.run(String(l.id), l.target ?? null, l.until ?? null, l.at ?? null, l.at ?? null, l.date ?? null);
      moved++;
    }
    kvSet(db, 'migrated', '1');
    kvSet(db, 'migrated_at', kstIso ? kstIso() : new Date().toISOString());
    kvSet(db, 'migrated_lights', moved);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  if (old.length) {
    state.lights = [];
    saveState();
  }
  return { moved, skipped: false };
}
