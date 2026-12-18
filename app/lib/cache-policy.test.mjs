// 정적 파일 캐시 시간 시험(12/18)
import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheControlFor } from './cache-policy.mjs';

test('정적 파일 캐시 시간 — js · css · stage-data 5분 · 글꼴 · 그림 하루 · HTML · sw.js · 그 밖은 늘 물음', () => {
  assert.equal(cacheControlFor('/lib/card.js'), 'max-age=300');
  assert.equal(cacheControlFor('/lib/shared/walk-judge.mjs'), 'max-age=300');
  assert.equal(cacheControlFor('/ui.css'), 'max-age=300');
  assert.equal(cacheControlFor('/stage-data/seoul-base.json'), 'max-age=300');
  assert.equal(cacheControlFor('/fonts/PretendardVariable.woff2'), 'max-age=86400');
  assert.equal(cacheControlFor('/icon-192.png'), 'max-age=86400');
  assert.equal(cacheControlFor('/icon.svg'), 'max-age=86400');
  assert.equal(cacheControlFor('/manifest.webmanifest'), 'max-age=86400');
  assert.equal(cacheControlFor('/index.html'), 'no-cache');
  assert.equal(cacheControlFor('/owner.html'), 'no-cache');
  assert.equal(cacheControlFor('/sw.js'), 'no-cache');
  assert.equal(cacheControlFor('/data.json'), 'no-cache');      // stage-data 밖 json
  assert.equal(cacheControlFor('/qr-try.png'), 'max-age=86400');
});

test('정적 파일 캐시 시간 — 영상 · 사진 · 글꼴 예비도 하루(12/18 첫 화면 배경 영상)', () => {
  assert.equal(cacheControlFor('/img/alley-lights.mp4'), 'max-age=86400');
  assert.equal(cacheControlFor('/img/alley-lights.webm'), 'max-age=86400');
  assert.equal(cacheControlFor('/img/alley.jpg'), 'max-age=86400');
  assert.equal(cacheControlFor('/img/alley.JPEG'), 'max-age=86400');
  assert.equal(cacheControlFor('/img/alley.webp'), 'max-age=86400');
  assert.equal(cacheControlFor('/fonts/GowunBatang-Bold.woff'), 'max-age=86400');
  assert.equal(cacheControlFor('/fonts/GowunBatang-Bold.ttf'), 'max-age=86400');
  assert.equal(cacheControlFor('/video.mp4.html'), 'no-cache');   // 끝 확장자만 봄
});
