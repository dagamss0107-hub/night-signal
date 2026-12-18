// 정적 파일 이어 받기(Range) 풀이(12/18 · 첫 화면 배경 영상 — 아이폰 사파리는 206 이 안 되면 영상을 안 틂)
//   parseRange('bytes=0-1', 크기) → {start, end, length}(206 으로 그 범위만) · 'bad'(416 · 범위가 파일 밖) · null(범위 요청으로 안 침 → 통째로 200)
//   · 받는 꼴: bytes=a-b · bytes=a-(끝까지) · bytes=-n(끝에서 n바이트) · b 가 파일 끝을 넘으면 끝으로 줄임
//   · 여러 범위(쉼표) · 다른 단위 · 꼴이 틀린 것 · a > b 는 무시(null) — 여러 조각 답(multipart)은 만들지 않음
//   · 숫자는 15자리까지만(그보다 길면 꼴이 틀린 것으로 봄)
export function parseRange(header, size) {
  if (typeof header !== 'string' || !Number.isSafeInteger(size) || size <= 0) return null;
  const m = header.trim().match(/^bytes=(\d{0,15})-(\d{0,15})$/i);
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {            // 끝에서 n바이트
    const n = Number(m[2]);
    if (n <= 0) return 'bad';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    if (m[2] !== '' && Number(m[2]) < start) return null;   // 거꾸로 된 범위 = 틀린 꼴
    if (start >= size) return 'bad';
    end = m[2] === '' ? size - 1 : Number(m[2]);
    if (end > size - 1) end = size - 1;
  }
  return { start, end, length: end - start + 1 };
}
