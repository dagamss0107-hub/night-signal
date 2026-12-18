// 바깥으로 나가는 답을 다듬는 작은 도우미(12/18 보안 점검 11 · 12번 · server.mjs 가 씀)
//   publicError(e)        → {status, error} — 우리가 일부러 붙인 400~499(e.status)의 글만 그대로 · 그 밖(코드 속 오류)은 500 + 뭉뚱그린 글
//                            (자세한 오류 글 · 경로는 서버 기록에만 남김 — 폴더 경로 · 윈도우 사용자 이름이 바깥에 안 나가게)
//   asObject(v)           → 본문이 객체가 아니면({} 가 아닌 null · 숫자 · 글자 · 배열) 빈 객체 — 길마다 b.device 를 읽다 500 이 나지 않게
//   isLoopback(addr)      → 이 PC 안에서 붙은 연결인지(127.x · ::1 · ::ffff:127.x) — 서버는 이 PC 안 연결만 받음(공개 주소 중계도 127.0.0.1 로 붙음 · 12/19)
//   securityHeaders(host) → 모든 답에 붙일 머리줄
//       · X-Content-Type-Options: nosniff · Referrer-Policy: strict-origin-when-cross-origin
//       · Permissions-Policy: 우리가 안 쓰는 것만 끔(마이크 · 결제 · USB · MIDI) — 위치 · 카메라(손전등) · 방향 센서 · 화면 켜 두기 · 공유 · 복사는 건드리지 않음
//       · X-Frame-Options: SAMEORIGIN 은 주소가 localhost · 127.0.0.1 이 아닐 때만(공개 주소) — 같은 출처 틀(/stage)은 그대로 되고,
//         촬영 · 자동 시연 · 장표 도구가 localhost 화면을 틀에 넣는 것도 그대로
export const GENERIC_ERROR = '잠시 뒤 다시 해 주세요';

export function publicError(e) {
  const st = Number(e?.status);
  if (Number.isInteger(st) && st >= 400 && st < 500) return { status: st, error: String(e?.message || GENERIC_ERROR) };
  return { status: 500, error: GENERIC_ERROR };
}

export const isLoopback = (addr) => /^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|::1|::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.test(String(addr || ''));

export const asObject = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
export function securityHeaders(host) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'microphone=(), payment=(), usb=(), midi=()',
  };
  if (!LOCAL_HOST_RE.test(String(host || '').trim())) h['X-Frame-Options'] = 'SAMEORIGIN';
  return h;
}
