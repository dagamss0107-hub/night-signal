// 밤장사 신호등 · 시연 문자(12/18 J21 · 다감님 "010 번호와 매장 명 입력하면 저장도 · 실제 문자까지" · "심사위원분들이 입력하면 거기로 예시가 나가고 1분 후 근처 매장 불 켰다고 안내도")
//   문자 세 건(12/18 18:00 다감님 "안그럼 아무 번호나 넣어서 이상한곳에 알림갈 수 있음" → 인증 먼저):
//     ⓪ 'code' = 번호를 넣은 바로 뒤 인증번호만(주소 · 신호 없음 · 확인 안 된 번호로 가는 문자는 이것 하나뿐)
//     ① 'confirm' = 인증번호가 맞은 바로 뒤 오늘 밤 신호 · ② 'near' = ①의 약 1분 뒤 그 골목 지금 켜진 불 수(보낼 때 다시 셈) · 운영 'signal' = sms-signal(①과 같은 틀)
//     줄 서는 순서 = ⓪ 먼저(화면 앞에서 기다림) → 그 밖은 넣은 순서 · 인증번호 10분은 '나간 시각'부터(일꾼이 보낸 뒤 owners.code_exp 를 다시 씀 · 한 건 약 40초라 몰리면 줄이 김)
//   길: 이 서버(서브) → ssh main "node C:/Users/user/nh/tools/sms.cjs <번호> --b64 <글>" → 메인이 카톡PC 에 꽂힌 문자 폰(A53)으로 보냄
//       (메인 실행기 = 다감님 도구 폰.cjs 의 sendSms 를 감쌈 · 사내메신저 · 장부에 안 남김 · 메인 화면 안 씀 · 폰 한 대라 한 번에 한 건 · 한 건 약 15초 + 폰 고르기 약 15초
//        · 업무 자동화와 같은 폰이라 잠금 파일로 최대 10분 기다릴 수 있음 → 끊는 시간 12분 · 그동안 queued · 끝 코드 0 보냄 · 1 못 보냄 · 2 입력 오류 · 255 ssh 안 닿음)
//   지킴: ① 번호 원문은 어디에도 안 둠 — DB 에는 잠근 값(lib/pii.mjs · AES-256-GCM · .env NH_PII_KEY · 보내기 직전에만 풂) + HMAC(한도 셈) + 가린 꼴(010-****-1234)
//         · 답 · 기록 · 운영 출력 · 시험 · 공개 사본에는 가린 꼴만 · 열쇠가 없으면 번호 기능을 끔 · 모든 SQL 은 자리표(?)만
//         ② 등록은 보내기를 기다리지 않음(대기열 → 일꾼 하나가 한 번에 한 건 · 비동기 ssh · 건 사이 8초 이상) — 메인이 꺼져도 등록은 성공
//         ③ 같은 번호 · 같은 종류 · 같은 날 · 같은 글은 한 번만(UNIQUE) · 자동 재시도 없음(못 보낸 줄은 failed · 운영이 sms-resend)
//         ④ ②는 '보낼 시각(due_at)'을 대기열에 적어 둠(서버를 다시 켜도 남음) · 보낼 시각에서 30분 넘게 밀린 줄은 expired · 12/19 13:00 정리 때 번호 · 문자 줄을 지움
//         ⑤ 안전선(.env 로 바꿈): 모든 번호(NH_SMS_OPEN=1 · 기본) · 번호 하나 하루 한 묶음(①②) · 같은 기기 하루 번호 2개 · 손님 IP 하루 번호 3개 · 하루 전체 200건
//           · 공개 주소(NH_PUBLIC_URL)가 없으면 안 보냄 · 받는 요청은 우리 주소에서 온 것(Origin)만 · 12/19 13:00 까지만(routes/owner.mjs)
//         ⑥ 메인 부르기: spawn 인자 배열 · 원격 명령 글자 = 고정 글 + 검사 끝난 숫자 11자리만 · 문자 글은 표준 입력(base64)으로만
//   .env(서버 켤 때 읽음 · 셸 환경 변수가 있으면 그게 먼저 — 시험 서버에 시연 번호를 파일 없이 넘기려고):
//     NH_SMS_MODE=off(기본 · 안 보냄)|dry(가린 꼴로 기록만)|main(ssh 로 보냄) · NH_SMS_OPEN=1|0 · NH_SMS_ALLOW=번호,번호(시험 번호 · 하루 5묶음까지)
//     NH_SMS_DAY_MAX=200 · NH_SMS_DEVICE_MAX=2 · NH_SMS_IP_MAX=3 · NH_SMS_GAP_S=8 · NH_SMS_HOST=main · NH_SMS_REMOTE=node C:/Users/user/nh/tools/sms.cjs
//     NH_PUBLIC_URL=https://… · NH_SMS_UNTIL=2026-12-19T13:00:00+09:00 · NH_PII_KEY(번호 잠글 열쇠)
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { activeRows } from './lights.mjs';
import { man, manSigned, indShort } from './reasons.mjs';
import { piiKeys, sealPhone, openPhone, phoneHash, ipHash } from './pii.mjs';

const PHONE_RE = /^010\d{8}$/; // 010 휴대폰만(12/18 보안 기준)

// '010-1234-5678' · '010 1234 5678' · '+82 10-1234-5678' → '01012345678' | null
export function normPhone(v) {
  if (v == null) return null;
  let d = String(v).replace(/[^\d+]/g, '');
  if (d.startsWith('+82')) d = '0' + d.slice(3);
  d = d.replace(/\D/g, '');
  return PHONE_RE.test(d) ? d : null;
}
// '01012345678' → '010-****-5678'(앞 3자리 · 끝 4자리만)
export function maskPhone(p) {
  const d = String(p ?? '').replace(/\D/g, '');
  return d.length >= 7 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : '***';
}
// 글 안의 휴대폰 번호 꼴을 가림(기록 · 오류 글에 섞여 들어와도)
export const scrubPhones = (s) => String(s ?? '').replace(/(?<!\d)01[016789][- ]?\d{3,4}[- ]?\d{4}(?!\d)/g, (m) => maskPhone(m));

// 문자 칸은 셸 환경 변수가 있으면 그게 먼저(8765 는 .env)
const SMS_KEYS = ['NH_SMS_MODE', 'NH_SMS_ALLOW', 'NH_SMS_OPEN', 'NH_SMS_DAY_MAX', 'NH_SMS_DEVICE_MAX', 'NH_SMS_IP_MAX', 'NH_SMS_GAP_S', 'NH_SMS_HOST', 'NH_SMS_REMOTE', 'NH_PUBLIC_URL', 'NH_SMS_UNTIL', 'NH_OWNER_NEEDS_PHONE', 'NH_SMS_TEST_CODE'];
const withProc = (ENV) => { const o = { ...ENV }; for (const k of SMS_KEYS) if (process.env[k] != null && process.env[k] !== '') o[k] = process.env[k]; return o; };
// 시험 서버(8765 가 아닌 포트)는 .env 의 NH_SMS_MODE=main 을 물려받지 않음(12/18 보안 — 시험 화면에 넣은 번호로 진짜 문자가 나가지 않게)
//   명령에 NH_SMS_MODE 를 따로 준 때(procMode)는 그 값 그대로 · 안 줬고 .env 가 main 이면 'dry' 를 돌려줌(server.mjs 가 process.env 에 넣음) · 그 밖은 null(그대로)
export const testPortSmsMode = (port, fileMode, procMode) => (Number(port) !== 8765 && !procMode && fileMode === 'main' ? 'dry' : null);

// 공개 주소 — .env NH_PUBLIC_URL(https)만 · 없으면 null(문자를 안 보냄)
export function publicUrl(ENV0 = {}) {
  const u = String(withProc(ENV0).NH_PUBLIC_URL || '').trim();
  return /^https:\/\/[^\s'"<>]+$/.test(u) ? u.replace(/\/+$/, '') : null;
}
export function smsConfig(ENV0 = {}) {
  const ENV = withProc(ENV0);
  const mode = ['off', 'dry', 'main'].includes(ENV.NH_SMS_MODE) ? ENV.NH_SMS_MODE : 'off';
  const allow = new Set(String(ENV.NH_SMS_ALLOW || '').split(/[,\s]+/).map(normPhone).filter(Boolean));
  const num = (v, d) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : d);
  return {
    mode, allow, open: !(ENV.NH_SMS_OPEN === '0' || ENV.NH_SMS_OPEN === 'false'),
    dayMax: num(ENV.NH_SMS_DAY_MAX, 200), deviceMax: num(ENV.NH_SMS_DEVICE_MAX, 2), ipMax: num(ENV.NH_SMS_IP_MAX, 3), perAllow: 5, perOther: 1,
    until: Number.isFinite(Date.parse(ENV.NH_SMS_UNTIL || '')) ? ENV.NH_SMS_UNTIL : '2026-12-19T13:00:00+09:00',
    keys: piiKeys(ENV0),
    gapMs: num(ENV.NH_SMS_GAP_S, 8) * 1000,
    host: /^[A-Za-z0-9._-]+$/.test(ENV.NH_SMS_HOST || '') ? ENV.NH_SMS_HOST : 'main',
    // 원격 명령은 고정 글(영문 · 숫자 · 경로 글자만) — 셸 특수 글자가 있으면 안 씀
    remote: /^[A-Za-z0-9 :\/\\._-]+$/.test(ENV.NH_SMS_REMOTE || '') ? ENV.NH_SMS_REMOTE : 'node C:/Users/user/nh/tools/sms.cjs',
    url: publicUrl(ENV0),
    timeoutMs: 12 * 60000, expireMin: 30, nearDelayS: 60,
    // 인증번호(⓪): 번호 하나에 하루 2번(다시 받기 1번) · 10분 · 5번 틀리면 다시 받기
    perCode: 2, codeMin: 10, codeTries: 5,
    // [엽니다] 문(기본 꺼짐) — 내 가게 불 켜기는 번호 확인된 테스트 매장만 · '8765' 처럼 포트를 적으면 그 포트 서버만(촬영 8766 · 장표 8767 은 같은 .env 를 읽어도 꺼진 채) · '1' = 모든 서버
    needsPhone: String(ENV.NH_OWNER_NEEDS_PHONE || '').trim(),
    // 시험 서버(dry)에서만 쓰는 고정 인증번호 — main 에서는 절대 안 씀
    testCode: mode === 'dry' && /^\d{6}$/.test(String(ENV.NH_SMS_TEST_CODE || '')) ? String(ENV.NH_SMS_TEST_CODE) : null,
  };
}

// 화면에 보일 한 줄(상태 · 까닭별)
export const SMS_NOTE = {
  queued: '문자를 보내고 있어요 · 문자 폰이 바쁘면 몇 분 걸릴 수 있어요',
  sent: '문자를 보냈어요',
  dry: '시험 모드라 실제로 보내지는 않았어요',
  failed: '문자는 지금 보내지 못했어요 · 화면과 웹 알림으로 확인해 주세요',
  expired: '문자는 지금 보내지 못했어요 · 화면과 웹 알림으로 확인해 주세요',
  not_listed: '시연에서는 등록된 시연 번호로만 문자가 나가요',
  mode_off: '지금은 문자 보내기가 꺼져 있어요 · 화면으로 확인해 주세요',
  no_url: '지금은 문자 보내기가 준비되지 않았어요 · 화면으로 확인해 주세요',
  no_key: '지금은 문자 보내기가 준비되지 않았어요 · 화면으로 확인해 주세요',
  ip_max: '이 와이파이에서 오늘 받을 수 있는 번호를 다 썼어요 · 화면으로 확인해 주세요',
  day_max: '오늘 시연 문자가 다 나갔어요 · 화면으로 확인해 주세요',
  per_number: '이 번호로는 오늘 시연 문자를 이미 보냈어요',
  device_max: '이 휴대폰에서는 오늘 번호 2개까지만 보내요',
  per_code: '이 번호로는 오늘 인증번호를 두 번 받았어요 · 내일 다시 해 주세요',
};
export const noteOf = (row) => {
  if (!row) return '';
  if (row.status === 'blocked') return SMS_NOTE[row.why] || '';
  if (row.status === 'queued' && row.kind === 'near') return '1분 뒤 근처 불 안내 문자가 가요';
  if (row.kind === 'code' && row.status === 'queued') return '인증번호 문자를 보내고 있어요 · 문자 폰이 바쁘면 몇 분 걸릴 수 있어요';
  if (row.kind === 'code' && row.status === 'sent') return '인증번호를 보냈어요 · 문자로 온 6자리를 넣어 주세요';
  if (row.kind === 'code' && row.status === 'dry') return '시험 모드라 인증번호 문자는 실제로 보내지 않았어요';
  if (row.status === 'sent' && row.kind === 'confirm') return '보냈어요 · 1분쯤 뒤 한 건 더 가요';
  return SMS_NOTE[row.status] || '';
};

const today = (ctx) => String(ctx.kstIso()).slice(0, 10); // 한도는 실제 날짜로(시연 시계와 상관없이)
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex').slice(0, 16);

// 보낼지 판정 → {send, why} · p = {listed, phoneH, ipH, device, kind} · 모든 SQL 은 자리표(?)만
export function decide(ctx, p, cfg = smsConfig(ctx.ENV)) {
  const { listed = false, phoneH, ipH = null, device = null, kind = 'confirm' } = p;
  if (!listed && !cfg.open) return { send: false, why: 'not_listed' };
  if (cfg.mode === 'off') return { send: false, why: 'mode_off' };
  if (!cfg.url && kind !== 'code') return { send: false, why: 'no_url' };
  if (!cfg.keys) return { send: false, why: 'no_key' };
  const d = today(ctx);
  const one = (sql, ...a) => ctx.db.prepare(sql).get(...a).n;
  if (one("SELECT COUNT(*) AS n FROM sms_queue WHERE substr(created_at, 1, 10) = ? AND status IN ('queued', 'sent', 'dry')", d) >= cfg.dayMax) return { send: false, why: 'day_max' };
  // 번호당 하루: ⓪ 인증번호 2번(다시 받기 1번) · ①② 한 묶음
  const perMax = listed ? cfg.perAllow : kind === 'code' ? cfg.perCode : cfg.perOther;
  if (one("SELECT COUNT(*) AS n FROM sms_queue WHERE phone_h = ? AND kind = ? AND substr(created_at, 1, 10) = ? AND status IN ('queued', 'sent', 'dry')", phoneH, kind, d) >= perMax) return { send: false, why: kind === 'code' ? 'per_code' : 'per_number' };
  // 기기 · IP 당 번호 수 — 처음 닿는 문자(⓪ · ①)로 셈
  if ((kind === 'code' || kind === 'confirm') && !listed) {
    const others = (sql, v) => [...new Set(ctx.db.prepare(sql).all(v, d).map((r) => r.phone_h))].filter((h) => h !== phoneH).length;
    if (device && others("SELECT DISTINCT phone_h FROM sms_queue WHERE device = ? AND kind IN ('code', 'confirm') AND substr(created_at, 1, 10) = ? AND status IN ('queued', 'sent', 'dry')", device) >= cfg.deviceMax) return { send: false, why: 'device_max' };
    if (ipH && others("SELECT DISTINCT phone_h FROM sms_queue WHERE ip_h = ? AND kind IN ('code', 'confirm') AND substr(created_at, 1, 10) = ? AND status IN ('queued', 'sent', 'dry')", ipH) >= cfg.ipMax) return { send: false, why: 'ip_max' };
  }
  return { send: true, why: listed ? 'allow' : 'open' };
}

// 대기열에 넣기 → {id, status, why, send, dup, due_at, mask} · phone = 검사 끝난 원문(이 함수 안에서만 · DB 에는 잠근 값 · HMAC · 가린 꼴만)
//   같은 글이 이미 있으면 그 줄 · 전에 막힌 줄인데 지금 보낼 수 있으면 다시 대기열로 · 열쇠가 없으면 줄을 안 넣고 blocked(no_key)
// codeEnc = 잠근 인증번호(글에는 {{CODE}} 자리만 · 보낼 때 풀어 끼우고 지움)
// uniq = 같은 글이라도 따로 셀 때(⓪ 인증번호 다시 받기 — 글은 자리만 같음)
export function enqueue(ctx, { device = null, phone, ip = null, kind, text = null, area = null, dueAt = null, codeEnc = null, uniq = null }, cfg = smsConfig(ctx.ENV)) {
  const mask = maskPhone(phone);
  if (!cfg.keys) { ctx.log(`문자 안 보냄 ${mask} · ${kind} · no_key`); return { id: null, status: 'blocked', why: 'no_key', send: false, dup: false, due_at: null, mask }; }
  const d = today(ctx);
  const phoneH = phoneHash(cfg.keys, phone);
  const ipH = ipHash(cfg.keys, ip);
  const th = hash((text ?? `${kind}:${area}`) + (uniq ? `#${uniq}` : ''));
  const old = ctx.db.prepare('SELECT * FROM sms_queue WHERE phone_h = ? AND kind = ? AND biz_date = ? AND text_hash = ?').get(phoneH, kind, d, th);
  const dec = decide(ctx, { listed: cfg.allow.has(phone), phoneH, ipH, device, kind }, cfg);
  if (old) {
    if (old.status === 'blocked' && dec.send) {
      ctx.db.prepare("UPDATE sms_queue SET status = 'queued', why = ?, created_at = ?, due_at = ?, sent_at = NULL, device = COALESCE(?, device), ip_h = COALESCE(?, ip_h), code_enc = ? WHERE id = ?")
        .run(dec.why, ctx.kstIso(), dueAt, device, ipH, codeEnc, old.id);
      ctx.log(`문자 대기 ${mask} · ${kind} · ${dec.why}(전에 막힌 줄)`);
      return { id: old.id, status: 'queued', why: dec.why, send: true, dup: false, due_at: dueAt, mask };
    }
    return { id: old.id, status: old.status, why: old.why, send: ['queued', 'sent', 'dry'].includes(old.status), dup: true, due_at: old.due_at, mask };
  }
  const status = dec.send ? 'queued' : 'blocked';
  const r = ctx.db.prepare(`INSERT OR IGNORE INTO sms_queue (device, phone_enc, phone_h, phone_mask, ip_h, kind, biz_date, area, due_at, text, text_hash, status, why, ms, created_at, sent_at, code_enc)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?)`)
    .run(device, sealPhone(cfg.keys, phone), phoneH, mask, ipH, kind, d, area, dueAt, text, th, status, dec.why, ctx.kstIso(), dec.send ? codeEnc : null);
  ctx.log(`문자 ${dec.send ? '대기' : '안 보냄'} ${mask} · ${kind} · ${dec.why}${dueAt ? ' · 보낼 시각 있음' : ''}`);
  return { id: Number(r.lastInsertRowid), status, why: dec.why, send: dec.send, dup: false, due_at: dueAt, mask };
}

// 이 줄 앞에 남은 대기(지금 보낼 차례인 것만) — 인증번호(⓪) 줄 앞에는 먼저 넣은 인증번호만 · 그 밖의 줄 앞에는 인증번호 전부 + 먼저 넣은 줄
export function aheadOf(ctx, id) {
  try {
    const me = ctx.db.prepare('SELECT kind FROM sms_queue WHERE id = ?').get(id);
    if (me?.kind === 'code') return ctx.db.prepare("SELECT COUNT(*) AS n FROM sms_queue WHERE status = 'queued' AND kind = 'code' AND id < ?").get(id).n;
    return ctx.db.prepare("SELECT COUNT(*) AS n FROM sms_queue WHERE status = 'queued' AND id <> ? AND (due_at IS NULL OR due_at <= ?) AND (kind = 'code' OR id < ?)").get(id, ctx.kstIso(), id).n;
  } catch { return 0; }
}

// ─── 받는 요청 지킴(routes/owner.mjs) ───
// 손님 IP — 중계(tailscale funnel)가 붙인 X-Forwarded-For 의 마지막 값(손님이 앞에 써 넣은 값은 안 믿음) · 없으면 null(기기 한도만)
//   12/18 보안: X-Forwarded-For 는 이 PC(127.0.0.1 · ::1 = 공개 주소 중계가 붙는 자리)에서 온 요청일 때만 믿음
//   같은 와이파이에서 서버 포트로 바로 붙은 요청은 붙은 주소 그 자체가 IP — 머리줄을 지어내거나 안 붙여서 IP 한도를 피하지 못하게
const LOOPBACK_RE = /^(127\.|::1$|::ffff:127\.)/;
export function clientIp(req) {
  const remote = String(req?.socket?.remoteAddress || '');
  if (remote && !LOOPBACK_RE.test(remote)) return remote.replace(/^::ffff:/, '').replace(/%.*$/, '');
  const x = String(req?.headers?.['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
  const ip = x.at(-1) || '';
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
}
// 요청 Origin 이 우리 주소(공개 주소 · localhost · 127.0.0.1)인지
export function originOk(req, ctx, cfg = smsConfig(ctx.ENV)) {
  const o = String(req?.headers?.origin || '');
  if (!o) return false;
  const ok = new Set([`http://localhost:${ctx.PORT}`, `http://127.0.0.1:${ctx.PORT}`]);
  if (cfg.url) { try { ok.add(new URL(cfg.url).origin); } catch { /* 주소 꼴 아님 */ } }
  return ok.has(o);
}
export const inWindow = (cfg) => Date.now() < Date.parse(cfg.until);

// ─── 글 틀(조종석 확정 12/18 17:4x · 값은 서버가 셈한 것만 · 틀 밖의 말을 만들지 않음 · 그림 문자 안 씀) ───
// 가게 이름 거르기 — 한글 · 영문 · 숫자 · 띄어쓰기만 남기고 그 밖 글자는 버림 · 16자까지 · 주소 꼴 · 줄바꿈이 있으면 이름을 뺌(null)
export function cleanShopName(s) {
  const raw = String(s ?? '');
  if (/[\r\n]/.test(raw)) return null;
  const t = raw.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (/https?:|www\.|:\/\/|\.(com|kr|net|org|io|co|me|ly|link|shop|site|xyz)\b/i.test(t)) return null;
  const kept = t.replace(/[^가-힣A-Za-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  return kept ? kept.slice(0, 16).trim() || null : null;
}
const COLOR = { green: '초록', yellow: '노랑', red: '빨강' };
// 문자 ① — sig = runSignal 결과 · areaLabel · indLabel(짧은 업종) · example = 골목 · 업종을 안 고른 사람(사당1동 한식 예시)
// withCode = 둘째 줄에 인증번호 자리({{CODE}} · 보낼 때 끼움)
export const CODE_SLOT = '{{CODE}}';
export function signalSmsText({ sig, shop, areaLabel, indLabel, example = false, url, withCode = false }) {
  const color = COLOR[sig?.signal] || '회색';
  const name = cleanShopName(shop);
  const head = String(sig?.headline || '오늘 밤 신호를 계산하지 못했어요').trim().replace(/[.!]*$/, '.');
  const lines = [`[밤장사 신호등] 오늘 밤 신호 · ${color}`];
  if (withCode) lines.push(`인증번호 ${CODE_SLOT}(10분 안에 화면에 넣어 주세요)`);
  lines.push(`${name ? `'${name}' ` : ''}사장님, ${head}`);
  if (color !== '회색' && sig?.profit != null && Number.isFinite(Number(sig.profit))) {
    const basis = example ? '사당1동 한식 예시' : `${areaLabel} ${indLabel} 기준`;
    lines.push(sig.signal === 'green'
      ? `한 시간 더 열면 약 ${manSigned(sig.profit)} 원 남아요(어림 · ${basis})`
      : sig.signal === 'yellow' ? `한 시간 더 열어도 남는 돈 ${manSigned(sig.profit)} 원 안팎이에요(어림 · ${basis})`
        : `한 시간 더 열면 약 ${man(-Number(sig.profit))} 원 모자라요(어림 · ${basis})`);   // 사장님 화면(owner.js subline)과 같은 말
  }
  lines.push(`근거 보기 ${url}/owner`, '※ 해커톤 시연 문자예요.');
  return lines.join('\n');
}
// 문자 ⓪ — 인증번호만(주소 · 신호 · 가게 이름 없음 · 숫자는 보낼 때 {{CODE}} 자리에 끼움)
export function codeSmsText() {
  return [`[밤장사 신호등] 인증번호 ${CODE_SLOT}`, '10분 안에 화면에 넣어 주세요. 해커톤 시연이에요 · 직접 요청하지 않으셨다면 무시해 주세요.'].join('\n');
}
// 문자 ② — n = 그 골목에 지금 켜진 불 수(시연 불이 섞이면 '(시연 포함)') · 0곳이면 시연용 안내
export function nearSmsText({ areaLabel, areaKey, n, hasSeed = false, url }) {
  const l2 = n > 0
    ? `${areaLabel}에 지금 불 켜진 가게 ${n}곳${hasSeed ? '(시연 포함)' : ''} · 같이 켜면 골목이 더 밝아져요`
    : `시연용 안내예요 · ${areaLabel}에 켜진 불은 아직 없어요`;   // 켜진 불이 없을 때는 없는 일을 말하지 않음(12/18 문구 점검 16)
  return [n > 0 ? '[밤장사 신호등] 근처 가게가 불을 켰어요' : '[밤장사 신호등] 근처 불 안내', l2, `지도에서 보기 ${url}/near?area=${encodeURIComponent(areaKey)}`, '※ 해커톤 시연 문자예요. 더 보내지 않아요.'].join('\n');
}
// 보낼 때 ② 글을 만듦(그 순간 켜진 불로)
export function buildNearText(ctx, row, url) {
  const t = ctx.findTarget(row.area);
  const rows = activeRows(ctx).filter((r) => r.area === row.area);
  return nearSmsText({ areaLabel: t?.label || row.area, areaKey: row.area, n: rows.length, hasSeed: rows.some((r) => r.kind === 'seed' || Number(r.demo) === 1), url });
}
export { indShort };

// ssh 로 메인 실행기를 부름 — spawn 인자 배열 · 원격 명령 글자 = 고정 글(cfg.remote · 검사함) + 검사 끝난 숫자 11자리 + 고정 꼬리
// 문자 글은 표준 입력으로만(UTF-8 → base64 · 메인 PowerShell 이 [Console]::In 으로 읽어 --b64 로 넘김 · 한글을 ssh 인자에 안 실음)
// 출력은 메인 글자판이라 읽지 않고 끝 코드로만 판정(0 보냄 · 1 못 보냄 · 2 입력 오류 · 255 ssh 안 닿음)
const REMOTE_TAIL = '--b64 $([Console]::In.ReadToEnd().Trim()); exit $LASTEXITCODE'; // 고정 꼬리(메인 기본 셸 = PowerShell · 끝 코드를 넘김)
export function sshSender(cfg) {
  return (phone, text) => new Promise((resolve) => {
    const t0 = Date.now();
    const ms = () => Date.now() - t0;
    if (!cfg.remote) { resolve({ ok: false, why: '메인 명령(NH_SMS_REMOTE)이 비어 있어요', ms: 0 }); return; }
    if (!PHONE_RE.test(String(phone))) { resolve({ ok: false, why: '번호 꼴이 아니에요', ms: 0 }); return; }
    let done = false; let ch;
    const end = (r) => { if (done) return; done = true; clearTimeout(timer); resolve({ ...r, why: r.why ? scrubPhones(r.why).slice(0, 120) : null, ms: ms() }); };
    const b64 = Buffer.from(String(text), 'utf8').toString('base64');
    try {
      // 메인 기본 셸 = PowerShell · 끝 코드를 넘기려고 exit $LASTEXITCODE
      ch = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=30', cfg.host, `${cfg.remote} ${phone} ${REMOTE_TAIL}`], { windowsHide: true });
    } catch (e) { resolve({ ok: false, why: `ssh 를 못 띄움 ${e.code || ''}`.trim(), ms: 0 }); return; }
    const timer = setTimeout(() => { try { ch.kill(); } catch { /* 이미 끝남 */ } end({ ok: false, why: `${Math.round(cfg.timeoutMs / 60000)}분 넘음` }); }, cfg.timeoutMs);
    ch.stdout.on('data', () => { /* 메인 글자판이라 안 읽음 */ });
    ch.stderr.on('data', () => { /* 번호가 섞일 수 있어 버림 */ });
    ch.on('error', (e) => end({ ok: false, why: `ssh 실행 실패 ${e.code || ''}`.trim() }));
    ch.on('close', (code) => {
      if (code === 0) end({ ok: true, why: null });
      else end({ ok: false, why: code === 255 ? '메인 안 닿음' : code === 1 ? '문자 폰이 못 보냄(폰 · 잠금 · 연결)' : code === 2 ? '메인 실행기 입력 오류' : `메인 실행기 오류(끝 코드 ${code})` });
    });
    ch.stdin.on('error', () => { /* ssh 가 먼저 끝남 */ });
    ch.stdin.end(b64 + '\n');
  });
}

// 일꾼 하나 — 대기열을 한 번에 한 건씩 비움(보낼 시각이 된 것만 · 건 사이 gapMs · 다음 보낼 시각에 다시 깸)
export function createSmsWorker(ctx, { sender = null, cfg = smsConfig(ctx.ENV) } = {}) {
  // ctx._smsSender = 시험이 끼우는 가짜 보내는 쪽(일꾼을 다시 만들어도 진짜 ssh 가 안 나가게)
  const send = sender || ctx._smsSender || (cfg.mode === 'main' ? sshSender(cfg) : null);
  let busy = false; let again = false; let stopped = false; let lastSent = 0; let wake = null; let current = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function armWake() {
    if (stopped || !ctx.db) return;
    let next = null;
    try { next = ctx.db.prepare("SELECT MIN(due_at) AS t FROM sms_queue WHERE status = 'queued' AND due_at > ?").get(ctx.kstIso())?.t || null; } catch { next = null; }
    if (wake) { clearTimeout(wake); wake = null; }
    if (!next) return;
    const ms = Math.max(200, Date.parse(next) - Date.now() + 200);
    wake = setTimeout(() => { wake = null; api.kick(); }, Math.min(ms, 30 * 60000));
    wake.unref?.();
  }
  async function run() {
    if (stopped || !ctx.db) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      do {
        again = false;
        const cutIso = ctx.kstIso(new Date(Date.now() - cfg.expireMin * 60000));
        const ex = Number(ctx.db.prepare("UPDATE sms_queue SET status = 'expired', why = 'old' WHERE status = 'queued' AND COALESCE(due_at, created_at) < ?").run(cutIso).changes);
        if (ex) ctx.log(`문자 ${ex}건 거둠(보낼 시각에서 ${cfg.expireMin}분 넘음)`);
        for (;;) {
          if (stopped) break;
          // 인증번호(⓪)가 먼저 — 화면 앞에서 기다리는 사람이 있는 문자 · ①② 는 안내라 뒤로(같은 종류끼리는 넣은 순서)
          const row = ctx.db.prepare("SELECT * FROM sms_queue WHERE status = 'queued' AND (due_at IS NULL OR due_at <= ?) ORDER BY (kind = 'code') DESC, COALESCE(due_at, created_at), id LIMIT 1").get(ctx.kstIso());
          if (!row) break;
          let text = row.text;
          if (!text && row.kind === 'near') {
            text = cfg.url ? buildNearText(ctx, row, cfg.url) : null;
            if (text) ctx.db.prepare('UPDATE sms_queue SET text = ? WHERE id = ?').run(text, row.id);
          }
          // 인증번호는 보낼 때만 풀어 끼움(대기열 글에는 자리만 · 보낸 뒤 잠근 값도 지움)
          if (text && text.includes(CODE_SLOT)) {
            const code = row.code_enc && cfg.keys ? openPhone(cfg.keys, row.code_enc) : null;
            text = code ? text.replace(CODE_SLOT, code) : null;
          }
          let r;
          if (!text) r = { ok: false, ms: 0, why: '글을 못 만들었어요(공개 주소 · 인증번호)' };
          else if (cfg.mode === 'dry') r = { ok: true, dry: true, ms: 0, why: null };
          else if (!send) r = { ok: false, ms: 0, why: '보내는 길이 꺼져 있어요' };
          else {
            const wait = lastSent ? cfg.gapMs - (Date.now() - lastSent) : 0;
            if (wait > 0) await sleep(wait);   // 업무 자동화가 폰 잠금을 잡을 틈
            const phone = cfg.keys ? openPhone(cfg.keys, row.phone_enc) : null;   // 보내기 직전에만 풂(변수에만 · 기록 안 함)
            if (!phone) r = { ok: false, ms: 0, why: '번호를 풀지 못했어요(열쇠)' };
            else { try { r = await send(phone, text); } catch (e) { r = { ok: false, ms: 0, why: e.message }; } }
            lastSent = Date.now();
          }
          const status = r.dry ? 'dry' : r.ok ? 'sent' : 'failed';
          const why = r.why ? scrubPhones(r.why).slice(0, 120) : null; // 보내는 쪽 오류 글에 번호가 섞여도 가림
          ctx.db.prepare('UPDATE sms_queue SET status = ?, why = ?, ms = ?, sent_at = ?, code_enc = NULL WHERE id = ?').run(status, why, Math.round(r.ms || 0), ctx.kstIso(), row.id);
          // 인증번호 10분은 '나간 시각'부터 — 줄에 서 있던 시간은 안 셈(문자 글 "10분 안에"와 같은 뜻 · 아직 확인 전인 사장님만)
          //   그 기기의 더 새 인증번호 줄이 아직 서 있으면(번호를 바꿈) 건드리지 않음 — 새 줄이 나갈 때 셈
          if (row.kind === 'code' && r.ok && row.device) {
            ctx.db.prepare(`UPDATE owners SET code_exp = ? WHERE device = ? AND code_h IS NOT NULL AND phone_verified_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM sms_queue q WHERE q.device = owners.device AND q.kind = 'code' AND q.status = 'queued' AND q.id > ?)`)
              .run(ctx.kstIso(new Date(Date.now() + cfg.codeMin * 60000)), row.device, row.id);
          }
          ctx.log(`문자 ${status === 'sent' ? '보냄' : status === 'dry' ? '시험(안 보냄)' : '못 보냄'} ${row.phone_mask} · ${row.kind} · ${((r.ms || 0) / 1000).toFixed(1)}초${r.ok ? '' : ` · ${why}`}`);
        }
      } while (again && !stopped);
    } catch (e) {
      ctx.log(`문자 일꾼 오류: ${scrubPhones(e.message)}`);
    } finally { busy = false; armWake(); }
  }
  const api = {
    cfg,
    // 시험은 await kick() · 이미 도는 중이면 그 한 바퀴가 새 줄까지 마저 비우므로(again) 도는 쪽 약속을 그대로 돌려줌(idle 이 먼저 끝나지 않게)
    kick() { const wasBusy = busy; const p = run(); if (!wasBusy || !current) current = p; return current; },
    idle: () => current || Promise.resolve(),
    stop() { stopped = true; if (wake) clearTimeout(wake); },
  };
  return api;
}
export const smsWorker = (ctx) => (ctx._sms ||= createSmsWorker(ctx));

// 운영 요약(번호 없이)
export function smsSummary(ctx, cfg = smsConfig(ctx.ENV)) {
  const d = today(ctx);
  const n = (sql, ...a) => { try { return ctx.db.prepare(sql).get(...a)?.n ?? 0; } catch { return 0; } };
  let last = null;
  try { last = ctx.db.prepare("SELECT why, sent_at FROM sms_queue WHERE status = 'failed' ORDER BY id DESC LIMIT 1").get() || null; } catch { /* 표 없음 */ }
  const live = n("SELECT COUNT(*) AS n FROM sms_queue WHERE substr(created_at, 1, 10) = ? AND status IN ('queued', 'sent', 'dry')", d);
  return {
    mode: cfg.mode, open: cfg.open, allow_n: cfg.allow.size, url: !!cfg.url, key: !!cfg.keys, remote: !!cfg.remote, until: cfg.until,
    day_max: cfg.dayMax, device_max: cfg.deviceMax, ip_max: cfg.ipMax, gap_s: cfg.gapMs / 1000,
    queued: n("SELECT COUNT(*) AS n FROM sms_queue WHERE status = 'queued'"),
    sent_today: n("SELECT COUNT(*) AS n FROM sms_queue WHERE status IN ('sent', 'dry') AND substr(created_at, 1, 10) = ?", d),
    remaining_today: Math.max(0, cfg.dayMax - live),
    failed_today: n("SELECT COUNT(*) AS n FROM sms_queue WHERE status IN ('failed', 'expired') AND substr(created_at, 1, 10) = ?", d),
    blocked_today: n("SELECT COUNT(*) AS n FROM sms_queue WHERE status = 'blocked' AND substr(created_at, 1, 10) = ?", d),
    last_fail: last ? { why: last.why, at: last.sent_at } : null,
    gate: gateView(ctx, cfg),
  };
}
// 운영 화면용 — 문 상태 + 까닭 한 줄(note) · 번호 확인된 사장님 수
function gateView(ctx, cfg) {
  const g = phoneGate(ctx, cfg);
  let verified = 0;
  try { verified = ctx.db.prepare('SELECT COUNT(*) AS n FROM owners WHERE phone_verified_at IS NOT NULL').get()?.n ?? 0; } catch { /* 칸 없음 */ }
  return { ...g, note: GATE_NOTE[g.why] || '', verified_owners: verified };
}

// [엽니다] 문(12/18 J21 · NH_OWNER_NEEDS_PHONE=1) — 닫혀 있으면 내 가게 불 켜기는 번호 확인된 테스트 매장만
//   문자 길이 막히면 저절로 엶(문자 모드가 main 아님 · 최근 3건 연속 실패 · 가장 오래 기다린 대기 문자 5분 넘음) — 심사 때 문자 폰이 밀려도 핵심 기능이 안 막히게
export function phoneGate(ctx, cfg = smsConfig(ctx.ENV)) {
  const np = cfg.needsPhone || '';
  const on = np === '1' || np === 'true' || (/^\d{2,5}$/.test(np) && Number(np) === Number(ctx.PORT));
  if (!on) return { needs: false, closed: false, why: 'off' };
  // 시험 길(12/18 J54): dry + 시험용 인증번호(NH_SMS_TEST_CODE)가 있으면 문을 닫은 채로 둠 — 시험 포트에서 [엽니다] → 번호 확인 → 불 켜짐을 실제 문자 없이 끝까지 보려고(8765 는 main 이라 상관없음)
  if (cfg.mode !== 'main' && !(cfg.mode === 'dry' && cfg.testCode)) return { needs: true, closed: false, why: 'sms_not_main' };
  if (!cfg.keys || !cfg.url) return { needs: true, closed: false, why: 'sms_not_ready' };
  if (!ctx.db) return { needs: true, closed: false, why: 'no_db' };
  try {
    const last3 = ctx.db.prepare("SELECT status, why FROM sms_queue WHERE status IN ('sent', 'failed') OR (status = 'expired' AND why = 'old') ORDER BY COALESCE(sent_at, created_at) DESC, id DESC LIMIT 3").all();
    if (last3.length === 3 && last3.every((r) => r.status !== 'sent')) return { needs: true, closed: false, why: 'sms_failing' };
    const old = ctx.db.prepare("SELECT MIN(COALESCE(due_at, created_at)) AS t FROM sms_queue WHERE status = 'queued' AND COALESCE(due_at, created_at) <= ?").get(ctx.kstIso())?.t;
    if (old && Date.now() - Date.parse(old) > 5 * 60000) return { needs: true, closed: false, why: 'sms_slow' };
  } catch { return { needs: true, closed: false, why: 'no_table' }; }
  return { needs: true, closed: true, why: 'on' };
}
export const GATE_NOTE = { off: '문 꺼짐(스위치 기본)', on: '번호 확인된 테스트 매장만 불 켜기', sms_not_main: '문자 모드가 main 이 아니라 열어 둠', sms_not_ready: '공개 주소 · 열쇠가 없어 열어 둠', sms_failing: '최근 문자 3건 연속 실패라 열어 둠', sms_slow: '대기 문자가 5분 넘게 밀려 열어 둠', no_db: 'DB 없음', no_table: '문자 표 없음' };

// 12/19 13:00 정리 — 번호 · 문자 줄을 지움
export function purgeSms(db) {
  let phones = 0; let rows = 0;
  try { phones = Number(db.prepare('UPDATE owners SET phone = NULL, phone_mask = NULL, phone_ok = 0, phone_at = NULL, code_h = NULL, code_exp = NULL, code_fail = NULL, phone_verified_at = NULL WHERE phone IS NOT NULL OR phone_mask IS NOT NULL OR code_h IS NOT NULL').run().changes); } catch { /* 칸 없음 */ }
  try { db.prepare('UPDATE owners SET biz_h = NULL, biz_mask = NULL, biz_verified_at = NULL, biz_day = NULL, biz_n = NULL WHERE biz_h IS NOT NULL OR biz_n IS NOT NULL').run(); } catch { /* 칸 없음 */ }
  try { rows = Number(db.prepare('DELETE FROM sms_queue').run().changes); } catch { /* 표 없음 */ }
  try { rows += Number(db.prepare('DELETE FROM sms_out').run().changes); } catch { /* 옛 시험 표(12/18 낮 · 있을 때만) */ }
  return { phones, rows };
}
