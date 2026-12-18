// 밤장사 신호등 · 휴대폰 번호 잠그기(12/18 J21 · 다감님 "보안 신경써서")
//   DB 에는 번호 원문을 두지 않음: AES-256-GCM 으로 잠근 값(보내기 직전에만 풂) + HMAC 값(번호당 · IP 당 한도를 셀 때) + 가린 꼴(화면용 010-****-5678)
//   열쇠 = .env NH_PII_KEY(32바이트 이상 · base64url · `node tools/ops.mjs gen-secrets` 가 만듦) — 없으면 번호 기능을 끔(null)
//   잠글 열쇠와 셀 열쇠는 HKDF 로 따로 뽑음 · 메인 백업에 DB 가 가도 열쇠(.env)가 없으면 번호가 안 읽힘
import crypto from 'node:crypto';

export function piiKeys(ENV = {}) {
  const raw = String((process.env.NH_PII_KEY && process.env.NH_PII_KEY !== '' ? process.env.NH_PII_KEY : ENV.NH_PII_KEY) || '').trim();
  if (!raw) return null;
  let buf;
  try { buf = Buffer.from(raw, 'base64url'); } catch { return null; }
  if (buf.length < 32) return null;
  const sub = (info) => Buffer.from(crypto.hkdfSync('sha256', buf, Buffer.from('night-signal-pii'), Buffer.from(info), 32));
  return { enc: sub('enc-v1'), mac: sub('mac-v1') };
}
// 'v1.<iv>.<tag>.<글>'(base64url)
export function sealPhone(keys, phone) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keys.enc, iv);
  const ct = Buffer.concat([c.update(String(phone), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}
export function openPhone(keys, sealed) {
  try {
    const [v, iv, tag, ct] = String(sealed || '').split('.');
    if (v !== 'v1' || !iv || !tag || !ct) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', keys.enc, Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
  } catch { return null; }
}
// 셀 때 쓰는 값(같은 번호 = 같은 값 · 거꾸로 못 풂)
export const macOf = (keys, kind, value) => crypto.createHmac('sha256', keys.mac).update(`${kind}:${value}`).digest('base64url').slice(0, 32);
export const phoneHash = (keys, phone) => macOf(keys, 'phone', phone);
export const ipHash = (keys, ip) => (ip ? macOf(keys, 'ip', ip) : null);
// 새 열쇠(gen-secrets)
export const newPiiKey = () => crypto.randomBytes(32).toString('base64url');
