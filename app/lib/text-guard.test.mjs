// 여러 사람 화면에 뜨는 글 지킴 시험(12/18 보안 점검 7번)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameProblem, eventTitleOk, safeEvents } from './text-guard.mjs';

test('멀쩡한 가게 이름 · 약속 글은 통과 — 한글 · 영문 · 숫자 · 흔한 문장부호', () => {
  for (const ok of ['골목식당', '건대호프', '목록에 없는 집', '88포차 2호점', "Café B.B", '한잔&두잔', '1%카페', '24시 김밥(본점)', '화양 상인회', 'Btest 상인회',
    '금요일 밤, 같이 엽니다 · 밤 11시까지', '12/19(토) 같이 늦게까지 열어요', '[화양] 불이 꺼져 가는 골목을 같이 밝혀요!', '새끼보쌈', '토토로 분식', '사당1동 · 한식 ①', 'x', '시연 식당', '']) {
    assert.equal(nameProblem(ok), null, ok);
  }
});

test('욕설 · 광고 · 주소 · 전화번호 꼴은 word — 띄어 쓰거나 점을 찍어도', () => {
  for (const bad of ['씨발집', '씨 발 집', 'ㅅ.ㅂ', '병신같은 가게', '개새끼', 'FUCK you', '무료 대출 상담', '카지노 오픈', '스포츠토토 추천', '야동',
    'www.example.kr 놀러와', 'http 주소', 'best.com', '오픈채팅 들어와', '텔레그램 abc', '문의 010-1234-5678', '02 123 4567']) {
    assert.equal(nameProblem(bad), 'word', bad);
  }
});

test('그림 글자 · 꾸밈 기호 · 보이지 않는 글자 · 태그 글자는 chars', () => {
  for (const bad of ['맛집🍺', '★최고★', '가게\u200b이름', '가게<b>', '이름\n줄바꿈', '♥', '가게=1', '{x}', 'a|b', '$$$', '@home']) {
    assert.equal(nameProblem(bad), 'chars', JSON.stringify(bad));
  }
});

test('공연 · 문화행사 제목 지킴 — 자살 · 살인을 떠올리는 말과 성인 · 비속한 제목은 빠지고 멀쩡한 행사는 그대로(12/18 밤)', () => {
  for (const bad of ['죽고싶어서 죽으려는데 살려주세요', '죽고 싶은 날', '맨틱: 더 넥스트 (섹시맨스탠딩)', '썰: 친구고추본썰', '살인자의 기억법', '19금 토크콘서트']) assert.equal(eventTitleOk(bad), false, bad);
  for (const ok of ['찰리 브라운 크리스마스 [서울]', '더 맨 얼라이브: 초이스', 'AI세계에서 살아남기', '영양 고추 축제', '오늘의 운세 수배중', '호두까기 인형: 더 비기닝', '누드 크로키 전시', '우수의 컨템포러리 연희 시리즈 2. 우린 결국 잠에 들겠지', '저항: 찬송이 된 사람들', '[서울시립 사진미술관] 눈을 감으면']) assert.equal(eventTitleOk(ok), true, ok);
  assert.deepEqual(safeEvents([{ title: '죽고싶어서' }, { title: '크리스마스 재즈 나잇' }, null]).map((e) => e.title), ['크리스마스 재즈 나잇']);
  assert.deepEqual(safeEvents(undefined), []);
});
