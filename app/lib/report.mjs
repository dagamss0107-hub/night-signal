// 밤장사 신호등 · 신고 · 손님 제보 모음(A10 · 12/15) — reports 표(기기 · 가게 · 운행일 · 종류마다 1줄)
//   종류: closed(가 보니 닫혀 있었어요) · wrong(정보가 틀려요) · lit(앱에 불이 없는 가게가 열려 있어요 = 손님 제보 불)
//         · open_ok(켜진 불 · 열려 있는 것 확인)
//   reportView(db, biz) → Map(가게 → {closed, wrong, lit_n, open_n, ok_n, lit_first, lit_last})
//     lit_n · open_n = 그 종류로 알린 기기 수 · ok_n = '열려 있다'고 알린 기기 수(lit + open_ok · 같은 기기는 한 번)
//     lit_first · lit_last = 첫 · 마지막 제보 시각(시연 시계 글)
//   운행일(06시 경계)이 바뀌면 그날 것만 보므로 제보 불은 저절로 사라짐(줄은 남음 · 운영 화면 기록)
export const REPORT_TYPES = ['closed', 'wrong', 'lit', 'open_ok'];

export function reportView(db, biz) {
  const out = new Map();
  if (!db || !biz) return out;
  let rows = [];
  try { rows = db.prepare('SELECT store, type, device, at FROM reports WHERE biz_date = ? ORDER BY id').all(biz); } catch { return out; }
  const okDevs = new Map();
  for (const r of rows) {
    if (!r.store) continue;
    const k = String(r.store);
    let v = out.get(k);
    if (!v) { v = { closed: 0, wrong: 0, lit_n: 0, open_n: 0, ok_n: 0, lit_first: null, lit_last: null }; out.set(k, v); okDevs.set(k, new Set()); }
    if (r.type === 'closed') v.closed++;
    else if (r.type === 'wrong') v.wrong++;
    else if (r.type === 'lit') { v.lit_n++; if (!v.lit_first) v.lit_first = r.at; v.lit_last = r.at; okDevs.get(k).add(r.device); }
    else if (r.type === 'open_ok') { v.open_n++; okDevs.get(k).add(r.device); }
    v.ok_n = okDevs.get(k).size;
  }
  return out;
}
