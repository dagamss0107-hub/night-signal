// 카카오맵 링크(J20) 시험 — node --test "app/public/lib/shared/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { kakaoLink, isMaskedName } from './kakao-link.mjs';

test('장소 번호가 있으면 그 가게의 카카오맵 장소 페이지', () => {
  assert.equal(kakaoLink({ name: '가게', lat: 37.5, lng: 127.0, placeId: '16052698' }), 'https://map.kakao.com/link/map/16052698');
  assert.equal(kakaoLink({ name: '가게', lat: 37.5, lng: 127.0, placeId: 16052698 }), 'https://map.kakao.com/link/map/16052698');
});

test('장소 번호가 없거나 이상하면 이름표 + 좌표 지도 핀(옛 link/to 꼴은 안 씀)', () => {
  const u = kakaoLink({ name: '사당1동 · 주점 ①', lat: 37.478463, lng: 126.980611 });
  assert.equal(u, `https://map.kakao.com/link/map/${encodeURIComponent('사당1동 · 주점 ①')},37.478463,126.980611`);
  for (const bad of [null, undefined, '', 'abc', '12', '1/2', '123,456', { id: 1 }]) {
    const v = kakaoLink({ name: '가게', lat: 37.5, lng: 127, placeId: bad });
    assert.ok(v.startsWith('https://map.kakao.com/link/map/%EA%B0%80%EA%B2%8C,37.5,127'), String(bad));
  }
  assert.ok(!kakaoLink({ name: '가게', lat: 37.5, lng: 127 }).includes('/link/to/'));
});

test('이름표의 쉼표 · 빗금은 빈칸으로(링크 칸 나눔 글자) · 이름이 없으면 가게', () => {
  assert.equal(kakaoLink({ name: '맛집, 본점/2호', lat: 1, lng: 2 }), `https://map.kakao.com/link/map/${encodeURIComponent('맛집 본점 2호')},1,2`);
  assert.equal(kakaoLink({ name: '', lat: 1, lng: 2 }), `https://map.kakao.com/link/map/${encodeURIComponent('가게')},1,2`);
});

test('좌표도 없으면 카카오맵 첫 화면', () => {
  assert.equal(kakaoLink({ name: '가게' }), 'https://map.kakao.com/');
  assert.equal(kakaoLink({ name: '가게', lat: null, lng: null }), 'https://map.kakao.com/');
  assert.equal(kakaoLink(), 'https://map.kakao.com/');
});

test('가린 이름표: 불 이름이 가게 실제 이름과 다르면 가린 것', () => {
  const store = { nm: '행운', br: '성수점' };
  assert.equal(isMaskedName('행운', store), false);
  assert.equal(isMaskedName('행운 성수점', store), false);
  assert.equal(isMaskedName('행운(성수)', store), false);
  assert.equal(isMaskedName('성수 · 주점 ①', store), true);
  assert.equal(isMaskedName('시연 식당', store), true);
  assert.equal(isMaskedName('', store), false);       // 이름표가 없으면 가게 이름을 그대로 쓰는 불
  assert.equal(isMaskedName('무엇', null), false);
});
