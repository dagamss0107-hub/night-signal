// 밤장사 신호등 · 운영 도구(A03 · 12/15) — .env 를 스스로 읽고, 값은 어디에도 출력하지 않는다
// 쓰는 법: node tools/ops.mjs <명령> [인자] [--port 8766]
//   vapid              VAPID 키 한 쌍 + 주체를 .env 에 덧붙임(이미 있으면 안 바꿈)
//   gen-secrets        OPS_KEY(24자) · ALLEY_CODE(10자) · NH_PII_KEY(번호 잠글 열쇠 · 32바이트)를 무작위로 덧붙임(이미 있으면 안 바꿈)
//   check-env          .env 칸이 있는지 · 길이만
//   push-test <기기>    POST /api/ops/push-now — 기기 열쇠(앞 6자 이상) 또는 all · [--title 글]
//   status             GET /api/ops(시계 · 예약 · 알림 요약)
//   demo on|off        POST /api/ops/demo — [--at 2026-12-18T21:30:00+09:00]
//   demo-reset         POST /api/ops/demo-reset — 시연 다시 시작(체험 · 시연 불 지우고 시연 불 심기 · 시연 시계 12/18 21:30) · [--at 시각] · 시험 골목 약속 · 참여도 지움(cleared.promises · joins)
//   schedule-test <초>  POST /api/ops/schedule-test — <초> 뒤 예약 알림 시험(기본 120)
//   light-list [글자]    GET /api/ops/lights — 오늘 켜진 불 목록(불 번호 · 종류 · 가게 · 켠 기기 앞 6자) · 글자 = 가게 이름 일부 · 불 번호 · 가게 번호
//   light-del <번호>     POST /api/ops/light-del — 장난 불 끄기 · 불 번호 = 그 불 하나 · 가게 번호 = 오늘 그 가게 불 전부(서버가 불 번호 → 가게 번호 순으로 찾음 · --store 면 가게 번호로만) · 기록은 남음
//   sms-list            GET /api/ops/sms — 사장님 문자 최근 50줄(번호는 가린 꼴) + 요약(모드 · 허용 번호 수 · 대기 · 보냄 · 못 보냄)
//   sms-resend <id>     POST /api/ops/sms-resend — 못 보낸(failed · expired) 문자 줄을 한 번 더(자동 재시도 없음 · 손으로)
//   sms-signal <기기>    POST /api/ops/sms-signal — 그 사장님 오늘 밤 신호를 문자로(웹 푸시와 같은 글 + 링크 · 허용 목록 번호만 · 한도 그대로)
//   sms-mode off|dry|main  POST /api/ops/sms-mode — 서버를 다시 켜지 않고 문자 보내기만 끄고 켬(서버를 다시 켜면 .env 의 NH_SMS_MODE 로 돌아감)
//   verify <기기|가게> [no]  POST /api/ops/verify — 기기 열쇠(앞 6자 이상) = 사장님 확인 · --store 가게번호 = 사장님 카드 확인 · no 면 풂
//   qr <주소> <png>     QR 그림 만들기(주소만 담김)
//   icons              app/public/icon-192.png · icon-512.png 만들기(호박 불 원 · node:zlib)
//   checkpoint         data/app/nh.db WAL 을 본 파일로 합침(백업 전) · [--db 경로]
// 운영 API 는 헤더 x-ops-key 를 이 도구가 붙인다 — 키를 명령 글 · 채팅에 쓰지 않는다
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = path.join(ROOT, '.env');
const VAPID_SUBJECT = 'https://desktop-ns2ti4d.taile869cc.ts.net';

// ─── 인자 ───────────────────────────────────────────────
const argv = process.argv.slice(2);
const opts = {};
const args = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    opts[k] = v;
  } else args.push(a);
}
const PORT = Number(opts.port) || 8765;
const BASE = `http://localhost:${PORT}`;

// ─── .env(값은 출력하지 않음) ─────────────────────────────
function readEnv() {
  const out = {};
  let txt = '';
  try { txt = fs.readFileSync(ENV_FILE, 'utf8'); } catch { return out; }
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return out;
}
// 줄 덧붙이기만(지우거나 바꾸지 않음) — 파일 끝에 줄바꿈이 없으면 먼저 넣음
function appendEnv(lines, note) {
  let txt = '';
  try { txt = fs.readFileSync(ENV_FILE, 'utf8'); } catch { /* 새로 만듦 */ }
  const head = txt && !txt.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(ENV_FILE, `${head}# ${note}\n${lines.map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
}
// 치우침 없는 무작위 글자
function randomText(n, abc) {
  const out = [];
  while (out.length < n) {
    for (const b of crypto.randomBytes(n * 2)) {
      const lim = 256 - (256 % abc.length);
      if (b < lim) out.push(abc[b % abc.length]);
      if (out.length === n) break;
    }
  }
  return out.join('');
}
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 상인회가 손으로 넣는 번호 — 헷갈리는 0 · O · 1 · I 뺌

// ─── 운영 API 부르기 ────────────────────────────────────
async function callOps(method, p, body) {
  const env = readEnv();
  const key = env.OPS_KEY || '';
  if (key.length < 16) {
    console.log('OPS_KEY 가 .env 에 없거나 16자 미만 — 먼저 node tools/ops.mjs gen-secrets 뒤 서버를 다시 켜세요');
    process.exitCode = 1;
    return null;
  }
  let r;
  try {
    r = await fetch(`${BASE}${p}`, {
      method,
      headers: { 'x-ops-key': key, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    console.log(`${BASE} 에 닿지 않음 — ${e?.cause?.code || e.message}`);
    process.exitCode = 1;
    return null;
  }
  let j = null;
  const txt = await r.text();
  try { j = JSON.parse(txt); } catch { /* JSON 아님 */ }
  console.log(`${method} ${p} → ${r.status}`);
  console.log(j ? JSON.stringify(j, null, 1) : txt.slice(0, 300));
  if (!r.ok) process.exitCode = 1;
  return j;
}

// ─── PNG(호박 불 원) — 의존성 없이 ─────────────────────────
function pngBytes(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0; // 거르기 없음
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = row + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8비트 RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
// 바탕 #06080f(꽉 참 · 홈 화면 모양 자르기에 안전) · 가운데 호박 불(#FFB547) + 번짐 + 밝은 속
function lampPixel(size) {
  const bg = [6, 8, 15];
  const lamp = [255, 181, 71];
  const core = [255, 241, 201];
  const c = size / 2;
  const R = size * 0.25; // 불 반지름(가운데 50% 안 · 마스크 안전 구역)
  const G = size * 0.44; // 번짐 끝
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return (x, y) => {
    const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
    let col = bg;
    if (d > R) {
      const t = Math.max(0, 1 - (d - R) / (G - R));
      col = mix(bg, lamp, 0.55 * t * t);
    } else {
      const edge = Math.min(1, (R - d) / 1.5); // 가장자리 부드럽게
      const inner = mix(lamp, core, Math.max(0, 1 - d / (R * 0.75)) ** 1.5);
      col = mix(mix(bg, lamp, 0.55), inner, edge);
    }
    return [...col, 255];
  };
}

// ─── 명령 ───────────────────────────────────────────────
const cmd = args[0];
const COMMANDS = {
  async vapid() {
    const env = readEnv();
    if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
      console.log(`VAPID 이미 있음 · 안 바꿈(공개 ${env.VAPID_PUBLIC_KEY.length}자 · 비밀 ${env.VAPID_PRIVATE_KEY.length}자 · 주체 ${env.VAPID_SUBJECT ? '있음' : '없음'})`);
      if (!env.VAPID_SUBJECT) { appendEnv([['VAPID_SUBJECT', VAPID_SUBJECT]], 'ops.mjs vapid · 알림 주체(공개 주소)'); console.log('VAPID_SUBJECT 줄만 덧붙임'); }
      return;
    }
    if (env.VAPID_PUBLIC_KEY || env.VAPID_PRIVATE_KEY) {
      console.log('VAPID 키가 한쪽만 있음 — 덮어쓰지 않고 멈춤(.env 를 메모장으로 열어 두 줄을 같이 지운 뒤 다시)');
      process.exitCode = 1;
      return;
    }
    const { generateVAPIDKeys } = await import('web-push');
    const k = generateVAPIDKeys();
    appendEnv([
      ['VAPID_PUBLIC_KEY', k.publicKey], ['VAPID_PRIVATE_KEY', k.privateKey], ['VAPID_SUBJECT', VAPID_SUBJECT],
    ], `ops.mjs vapid ${new Date().toISOString().slice(0, 10)} · 웹 알림 키(공개 키 · 주체만 브라우저로 나감)`);
    console.log(`VAPID 3줄 덧붙임(공개 ${k.publicKey.length}자 · 비밀 ${k.privateKey.length}자 · 주체 공개 주소) — 서버를 다시 켜야 반영`);
  },

  async 'gen-secrets'() {
    const env = readEnv();
    const add = [];
    if ((env.OPS_KEY || '').length >= 16) console.log(`OPS_KEY 이미 있음 · 안 바꿈(${env.OPS_KEY.length}자)`);
    else if (env.OPS_KEY) { console.log('OPS_KEY 가 16자 미만으로 있음 — 덮어쓰지 않음(메모장으로 그 줄을 지운 뒤 다시)'); process.exitCode = 1; }
    else add.push(['OPS_KEY', randomText(24, ALNUM)]);
    if (env.ALLEY_CODE) console.log(`ALLEY_CODE 이미 있음 · 안 바꿈(${env.ALLEY_CODE.length}자)`);
    else add.push(['ALLEY_CODE', randomText(10, CODE_ABC)]);
    // 12/18 J21: 휴대폰 번호 잠글 열쇠(AES-256-GCM · 32바이트 base64url) — 한 번 정하면 바꾸지 않음(바꾸면 잠근 번호를 못 풂)
    if (env.NH_PII_KEY) console.log(`NH_PII_KEY 이미 있음 · 안 바꿈(${env.NH_PII_KEY.length}자)`);
    else add.push(['NH_PII_KEY', crypto.randomBytes(32).toString('base64url')]);
    if (!add.length) return;
    appendEnv(add, `ops.mjs gen-secrets ${new Date().toISOString().slice(0, 10)} · 운영 열쇠 · 상인회 코드(브라우저 · 채팅에 안 씀)`);
    console.log(`덧붙임: ${add.map(([k, v]) => `${k}(${v.length}자)`).join(' · ')} — 서버를 다시 켜야 반영`);
  },

  async 'check-env'() {
    const env = readEnv();
    const want = ['SEOUL_API_KEY', 'DATA_GO_KR_KEY', 'KAKAO_JS_KEY', 'KAKAO_REST_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'OPS_KEY', 'ALLEY_CODE', 'NH_PII_KEY', 'NH_PUBLIC_URL', 'NH_SMS_MODE'];
    for (const k of want) console.log(`${k.padEnd(18)} ${env[k] ? `있음 · ${env[k].length}자` : '없음'}`);
    const extra = Object.keys(env).filter((k) => !want.includes(k));
    if (extra.length) console.log(`그 밖의 칸: ${extra.join(' · ')}`);
    if ((env.OPS_KEY || '').length && env.OPS_KEY.length < 16) console.log('주의: OPS_KEY 16자 미만 — 운영 API 가 전부 403');
  },

  async 'push-test'() {
    const device = args[1];
    if (!device) { console.log('기기 열쇠(앞 6자 이상) 또는 all 을 주세요 — 예: node tools/ops.mjs push-test AbC123'); process.exitCode = 1; return; }
    const body = { device };
    if (typeof opts.title === 'string') body.title = opts.title;
    await callOps('POST', '/api/ops/push-now', body);
  },

  async status() { await callOps('GET', '/api/ops'); },

  async demo() {
    const v = args[1];
    if (v !== 'on' && v !== 'off') { console.log('demo on 또는 demo off'); process.exitCode = 1; return; }
    const body = { on: v === 'on' };
    if (typeof opts.at === 'string') body.anchor_demo = opts.at;
    await callOps('POST', '/api/ops/demo', body);
  },

  async 'demo-reset'() { await callOps('POST', '/api/ops/demo-reset', typeof opts.at === 'string' ? { anchor_demo: opts.at } : {}); },

  async 'schedule-test'() {
    const sec = Number(args[1]) || 120;
    await callOps('POST', '/api/ops/schedule-test', { inSec: sec });
  },

  // 약속 하나 지우기(장난 글) — 번호는 http://localhost:8765/api/promises 에서 봄
  async 'promise-del'() {
    if (!args[1]) { console.log('node tools/ops.mjs promise-del <약속 번호>'); process.exitCode = 1; return; }
    await callOps('POST', '/api/ops/promise-del', { id: args[1] });
  },

  // 오늘 켜진 불 목록(장난 불 찾기 · 12/18) — 가게 이름 일부 · 불 번호 · 가게 번호로 좁힘
  async 'light-list'() {
    const q = args[1] ? `?q=${encodeURIComponent(args.slice(1).join(' '))}` : '';
    await callOps('GET', `/api/ops/lights${q}`);
  },

  // 장난 불 하나 끄기(12/18) — 불 번호(l로 시작) 또는 가게 번호 · 기록은 남음(canceled_at)
  async 'light-del'() {
    const v = args[1];
    if (!v) { console.log('node tools/ops.mjs light-del <불 번호(l…) 또는 가게 번호> — 번호는 node tools/ops.mjs light-list [가게 이름 일부] 로 봐요'); process.exitCode = 1; return; }
    await callOps('POST', '/api/ops/light-del', opts.store ? { store: v } : { id: v }); // 서버가 불 번호 → 가게 번호 순으로 찾음
  },

  // 사장님 문자(12/18 J21) — 번호는 서버가 가린 꼴로만 돌려줌
  async 'sms-list'() { await callOps('GET', '/api/ops/sms'); },
  async 'sms-resend'() {
    if (!args[1]) { console.log('node tools/ops.mjs sms-resend <문자 줄 번호> — 번호는 sms-list 의 id'); process.exitCode = 1; return; }
    await callOps('POST', '/api/ops/sms-resend', { id: Number(args[1]) });
  },
  async 'sms-mode'() {
    if (!['off', 'dry', 'main'].includes(args[1])) { console.log('node tools/ops.mjs sms-mode off|dry|main — 서버를 다시 켜지 않고 문자 보내기만 끄고 켬(off = 안 보냄 · 줄에 있던 문자도 거둠 · [엽니다] 문은 저절로 열림)'); process.exitCode = 1; return; }
    await callOps('POST', '/api/ops/sms-mode', { mode: args[1] });
  },
  async 'sms-signal'() {
    if (!args[1]) { console.log('node tools/ops.mjs sms-signal <기기 열쇠 앞 6자 이상> — 그 사장님 오늘 밤 신호를 문자로(허용 목록 번호만)'); process.exitCode = 1; return; }
    await callOps('POST', '/api/ops/sms-signal', { device: args[1] });
  },

  async verify() {
    const no = args.includes('no');
    const body = { ok: !no };
    if (typeof opts.store === 'string') body.store = opts.store;
    else if (args[1] && args[1] !== 'no') body.device = args[1];
    else { console.log('node tools/ops.mjs verify <기기 열쇠 앞 6자 이상> [no]  또는  verify --store <가게번호> [no]'); process.exitCode = 1; return; }
    await callOps('POST', '/api/ops/verify', body);
  },

  async qr() {
    const [, url, out] = args;
    if (!url || !out) { console.log('node tools/ops.mjs qr <주소> <png 경로>'); process.exitCode = 1; return; }
    if (!/^https?:\/\/[^\s]+$/.test(url)) { console.log('주소는 http(s):// 로 시작해야 해요'); process.exitCode = 1; return; }
    const { default: QRCode } = await import('qrcode');
    const file = path.resolve(ROOT, out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await QRCode.toFile(file, url, { type: 'png', width: 720, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
    console.log(`QR 만듦 ${path.relative(ROOT, file)} · ${fs.statSync(file).size}바이트 · 담긴 주소 ${url}`);
  },

  async icons() {
    for (const size of [192, 512]) {
      const file = path.join(ROOT, 'app', 'public', `icon-${size}.png`);
      fs.writeFileSync(file, pngBytes(size, lampPixel(size)));
      console.log(`아이콘 만듦 ${path.relative(ROOT, file)} · ${fs.statSync(file).size}바이트`);
    }
  },

  async checkpoint() {
    const file = path.resolve(ROOT, typeof opts.db === 'string' ? opts.db : 'data/app/nh.db');
    if (!fs.existsSync(file)) { console.log(`DB 없음 ${path.relative(ROOT, file)}`); process.exitCode = 1; return; }
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file);
    try {
      db.exec('PRAGMA busy_timeout=3000');
      const r = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
      console.log(`checkpoint ${path.relative(ROOT, file)} → busy ${r.busy} · log ${r.log} · checkpointed ${r.checkpointed}`);
    } finally { db.close(); }
  },
};

if (!cmd || !COMMANDS[cmd]) {
  console.log(`명령: ${Object.keys(COMMANDS).join(' · ')}  [--port 8766]`);
  process.exitCode = cmd ? 1 : 0;
} else {
  try { await COMMANDS[cmd](); } catch (e) {
    // 오류 문구에 .env 값이 섞이지 않게 길이 6 이상 값은 가림
    let msg = String(e?.message || e);
    for (const v of Object.values(readEnv())) if (v && v.length >= 6) msg = msg.split(v).join('***');
    console.log(`실패: ${msg}`);
    process.exitCode = 1;
  }
}
