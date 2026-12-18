// J31 시험 — 없는 주소(404) 화면 글
import test from 'node:test';
import assert from 'node:assert/strict';
import { NOT_FOUND_HTML as H, notFoundHtml, NOT_FOUND_LOOK } from './not-found.mjs';

test('404 화면 — viewport · 바탕 #0D0F13 · 글 · 두 단추(처음으로 nointro · 1분 체험) · 48px 칸 · 사이트 글꼴 · 밖 자원 없음', () => {
  assert.match(H, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(H, /background:#0D0F13/);
  assert.match(H, /<h1>찾는 화면이 없어요<\/h1>/);
  assert.match(H, /<p>주소가 바뀌었거나 없어진 화면이에요\.<\/p>/);   // 탓하는 말('잘못 들어왔어요') 없음
  assert.match(H, /<a class="p" href="\/\?nointro=1">처음으로<\/a>/);
  assert.match(H, /<a class="s" href="\/try">1분 체험<\/a>/);
  assert.match(H, /min-height:48px/);
  assert.match(H, /border-radius:16px/);
  assert.match(H, /\.p\{background:#FFB224;color:#1C1300\}/);
  assert.match(H, /url\(\/fonts\/PretendardVariable\.woff2\)/);
  assert.ok(!/https?:\/\//.test(H), '다른 사이트 자원을 부르지 않음');
  for (const m of H.matchAll(/font-size:(\d+)px/g)) assert.ok(Number(m[1]) >= 14, '14px 아래 글자 없음');
  assert.ok(Buffer.byteLength(H) < 2500);
});

test('404 화면 — 색 · 글꼴 값은 한 곳(NOT_FOUND_LOOK) · 새 디자인 값으로 바꿔 만들 수 있음(제목 글꼴 포함) · 밖 자원 없음', () => {
  const v2 = notFoundHtml({ ...NOT_FOUND_LOOK, bg: '#041B3F', main: '#F7C459', titleFontUrl: '/fonts/GowunBatang-Bold.sub.woff2' });
  assert.match(v2, /background:#041B3F/);
  assert.match(v2, /\.p\{background:#F7C459/);
  assert.match(v2, /url\(\/fonts\/GowunBatang-Bold\.sub\.woff2\)/);
  assert.match(v2, /h1\{font-family:NFTitle,Pretendard,sans-serif\}/);
  assert.ok(!/https?:\/\//.test(v2));
  assert.ok(!/NFTitle/.test(H), '지금 판은 제목 글꼴을 따로 안 씀(모양 그대로)');
});
