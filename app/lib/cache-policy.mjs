// 정적 파일 캐시 시간(12/18 · 음원 창 J24-가가 잰 제안) — 공개 주소로 여러 사람이 동시에 열 때 같은 파일을 덜 받게
//   .js · .mjs · .css · stage-data/*.json = 5분 · .woff2 · .png · .svg · .webmanifest = 하루 · HTML · 그 밖 · sw.js = 늘 서버에 물음(no-cache · ETag 304)
//   12/18 밤 더함: 영상(.mp4 · .webm) · 사진(.jpg · .jpeg · .webp) · 글꼴(.woff · .ttf)도 하루 — 첫 화면 배경 영상 · 사진 · 글꼴 예비(ETag 는 그대로)
//   /api 는 여기 안 옴(서버가 따로 no-store · no-cache)
export function cacheControlFor(rel) {
  const r = String(rel || '').replace(/\\/g, '/').toLowerCase();
  if (/(^|\/)sw\.js$/.test(r)) return 'no-cache';            // 서비스 워커는 늘 새로(업데이트가 늦지 않게)
  const ext = (r.match(/\.[a-z0-9]+$/) || [''])[0];
  if (['.woff2', '.png', '.svg', '.webmanifest', '.mp4', '.webm', '.jpg', '.jpeg', '.webp', '.woff', '.ttf'].includes(ext)) return 'max-age=86400';
  if (['.js', '.mjs', '.css'].includes(ext)) return 'max-age=300';
  if (ext === '.json' && /(^|\/)stage-data\//.test(r)) return 'max-age=300';
  return 'no-cache';
}
