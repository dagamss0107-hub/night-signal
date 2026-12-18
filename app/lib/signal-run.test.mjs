// 신호 한 번 돌리기 — 화면 근거 줄 출처 글(12/18 처음 온 사람 길 점검) 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { todayFromText, refreshText } from './signal-run.mjs';

test('오늘 밤 사람 출처 글 — 18:00 기록 = 저녁 6시 예측(12/18) · 그 전 = 가장 최근 예측(12/18 오후 4시)', () => {
  assert.equal(todayFromText({ today_from: '18:00', today_ts: '2026-12-18T18:00:02.1+09:00', place: '사당역' }), '사당역 저녁 6시 예측(12/18)');
  assert.equal(todayFromText({ today_from: 'latest', today_ts: '2026-12-18T16:00:02.3+09:00', place: '사당역' }), '사당역 가장 최근 예측(12/18 오후 4시)');
  assert.equal(todayFromText({ today_from: 'latest', today_ts: '2026-12-18T16:30:02.3+09:00', place: '사당역' }), '사당역 가장 최근 예측(12/18 오후 4시 30분)');
  assert.equal(todayFromText({ today_from: null, place: '사당역' }), null);
});

test('옛 꼴로 저장된 18:00 고정값 글을 새 꼴로', () => {
  const j = {
    ok: true, profit: 123,
    inputs_from: { today: '사당역 저녁 6시 예측(12-18 18:00)', past_nights: ['2026-12-17'] },
    event_line: '한강플플 크리스마스 캔디케인 밤 10시 끝 외 3건 · 2km 안(94m) · 곱하지 않아요',
  };
  const r = refreshText(j);
  assert.equal(r.inputs_from.today, '사당역 저녁 6시 예측(12/18)');
  assert.deepEqual(r.inputs_from.past_nights, ['2026-12-17']);
  assert.equal(r.event_line, '한강플플 크리스마스 캔디케인 밤 10시 끝 외 3건 · 94m 거리 · 계산에는 안 넣어요');
  assert.equal(r.profit, 123);
  assert.equal(j.inputs_from.today, '사당역 저녁 6시 예측(12-18 18:00)'); // 원본은 그대로
  const r2 = refreshText({ inputs_from: { today: '건대입구역 가장 최근 예측(12-18 16:30)' }, event_line: '공연 밤 10시 끝 · 2km 안(1.7km · 걸어서 약 35분) · 곱하지 않아요' });
  assert.equal(r2.inputs_from.today, '건대입구역 가장 최근 예측(12/18 오후 4시 30분)');
  assert.equal(r2.event_line, '공연 밤 10시 끝 · 1.7km 거리 · 계산에는 안 넣어요');
  // 새 꼴은 그대로 · 칸이 없어도 됨
  assert.equal(refreshText({ inputs_from: { today: '사당역 저녁 6시 예측(12/18)' } }).inputs_from.today, '사당역 저녁 6시 예측(12/18)');
  assert.deepEqual(refreshText({ ok: true }), { ok: true });
});
