// 밤장사 신호등 · 사업자등록 확인(12/18 J21 · 조사 docs/notes/research-1218-verify.md · 다감님 "통신사 + 실명 인증 및 사등")
//   국세청 진위확인(공공데이터포털 15081808 · 무료 · 1회 100건 · 1일 100만건 · 개발 · 운영 자동승인)
//     POST https://api.odcloud.kr/api/nts-businessman/v1/validate?serviceKey=… {businesses:[{b_no, start_dt, p_nm}]} → data[0].valid '01' 맞음 · '02' 아님
//   상태조회(번호만)는 번호만 알면 누구나 통과해서 쓰지 않음 — 진위확인은 대표자 이름 · 개업일까지 맞아야 함
//   지킴: 대표자 이름 · 개업일은 국세청에 보내기만 하고 저장 · 기록하지 않음 · 사업자번호는 HMAC + 가린 꼴(123-45-*****)만
//         키가 이 API 에 활용신청 안 됐으면(401 '등록되지 않은 인증키') why 'biz_not_ready' — 신청이 승인되면 코드 고침 없이 동작
//   확인되는 것 = '이 이름 · 개업일 · 번호가 국세청 자료와 맞다'까지(대표자 본인만 통과 · 점장 · 직원은 시범 때 상인회 초대 코드)
const API = 'https://api.odcloud.kr/api/nts-businessman/v1/validate';
const TIMEOUT_MS = 8000;
const READY_TTL_MS = 10 * 60000;

// '123-45-67890' → '1234567890' | null(10자리 + 검증 숫자 · 가중치 1,3,7,1,3,7,1,3,5 · 9번째×5 의 10의 자리를 더함)
export function normBizNo(v) {
  const d = String(v ?? '').replace(/[\s-]/g, '');
  if (!/^\d{10}$/.test(d)) return null;
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * w[i];
  sum += Math.floor((Number(d[8]) * 5) / 10);
  return (10 - (sum % 10)) % 10 === Number(d[9]) ? d : null;
}
export const maskBizNo = (d) => (d && d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-*****` : '***');
// 개업일 '2019-03-05' · '20190305' → '20190305' | null(있는 날짜 · 1900년 이후 · 오늘 이전)
export function normOpenDate(v) {
  const d = String(v ?? '').replace(/[\s.\-/]/g, '');
  if (!/^\d{8}$/.test(d)) return null;
  const y = +d.slice(0, 4); const m = +d.slice(4, 6); const day = +d.slice(6, 8);
  const t = new Date(Date.UTC(y, m - 1, day));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== day) return null;
  if (y < 1900 || t.getTime() > Date.now()) return null;
  return d;
}
// 대표자 이름 — 한글 · 영문 · 띄어쓰기 1~30자(그 밖 글자가 있으면 null · 저장하지 않음)
export function normOwnerName(v) {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return t && t.length <= 30 && /^[가-힣A-Za-z ]+$/.test(t) ? t : null;
}

// 국세청 진위확인 한 건 → {ready, valid:true|false|null, why}
//   fetchFn 은 시험에서 바꿔 끼움(ctx._fetch) · 응답 글은 기록하지 않음(이름 · 날짜가 되돌아오는 칸이 있음)
export async function ntsValidate({ key, bNo, startDt, pNm, fetchFn = globalThis.fetch }) {
  if (!key) return { ready: false, valid: null, why: 'biz_not_ready' };
  let r;
  try {
    r = await fetchFn(`${API}?serviceKey=${encodeURIComponent(key)}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ businesses: [{ b_no: bNo, start_dt: startDt, p_nm: pNm }] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) { return { ready: null, valid: null, why: e?.name === 'TimeoutError' ? 'biz_timeout' : 'biz_error' }; }
  if (r.status === 401 || r.status === 403) return { ready: false, valid: null, why: 'biz_not_ready' };
  if (!r.ok) return { ready: null, valid: null, why: 'biz_error' };
  let j = null;
  try { j = await r.json(); } catch { return { ready: null, valid: null, why: 'biz_error' }; }
  const row = Array.isArray(j?.data) ? j.data[0] : null;
  if (!row || (row.valid !== '01' && row.valid !== '02')) return { ready: true, valid: null, why: 'biz_error' };
  return { ready: true, valid: row.valid === '01', why: row.valid === '01' ? 'match' : 'mismatch' };
}

// 키 준비 상태(10분 기억) — 화면이 칸을 보일지 정할 때 · 알 수 없으면 null
export function bizReady(ctx) {
  const c = ctx.cache?.get?.('biz:ready');
  return c && Date.now() - c.at < READY_TTL_MS ? c.ready : null;
}
export function setBizReady(ctx, ready) {
  if (ready === true || ready === false) ctx.cache?.set?.('biz:ready', { at: Date.now(), ready });
}
export const BIZ_NOTE = {
  match: '사업자등록 확인됨(국세청 자료와 맞음)',
  mismatch: '국세청 자료와 맞지 않아요 · 사업자번호 · 대표자 이름 · 개업일을 확인해 주세요',
  biz_not_ready: '사업자 확인은 준비 중이에요',
  biz_timeout: '국세청 확인이 늦어요 · 잠시 뒤 다시 해 주세요',
  biz_error: '국세청 확인을 지금 못 했어요 · 잠시 뒤 다시 해 주세요',
  biz_day_max: '오늘은 사업자 확인을 5번까지만 할 수 있어요',
};
