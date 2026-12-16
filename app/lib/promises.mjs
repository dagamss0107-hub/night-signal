// 밤장사 신호등 · 골목 약속 공용(A12 · 12/16) — 약속은 data/app/state.json 의 promises[]
//   약속 한 줄 = {id, target, date, title, by, created, device?(제안한 기기), joins:[{shop, device?, at}]}
//   · 옛 꼴(joins 가 가게 이름 글자 · device 없는 줄)도 읽을 때 올려 읽음(normJoins)
//   · 기기 열쇠는 밖으로 내보내지 않음 — promiseView 가 joins 를 {shop, at, mine} 로 줄이고 약속의 device 칸을 뺌
//   · 시험 판정 = 제안자 · 가게 이름 · 기기 열쇠가 Atest · Btest · Ctest · Test 로 시작(ops demo-reset 의 시험 기기 판정과 같음)
export const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
export const TEST_RE = /^(?:[ABC]test|Test)/;
const isTest = (s) => typeof s === 'string' && TEST_RE.test(s);
export const devOf = (v) => (typeof v === 'string' && DEVICE_RE.test(v) ? v : null);

// 보이는 약속 — 시연 약속(demo:true · demo-reset 이 심음)은 시연 시계가 켜졌을 때만
export const openPromises = (state, demoOn) => ((state && state.promises) || []).filter((p) => demoOn || !p.demo);

// 시연 약속(건대 · 사당1동 · 오늘 밤) — 처음 연 사람이 '참여 수가 오르는 것'을 바로 눌러 보게 · 가게 이름은 가린 꼴 · 화면에 '시연' 딱지
export function seedDemoPromises(state, { biz, at }) {
  state.promises = (state.promises || []).filter((p) => !p.demo);
  const mk = (target, short, kinds) => ({
    id: `demo-${target}`, target, date: biz, title: '금요일 밤, 같이 엽니다 · 밤 11시까지', by: '시연 상인회', created: at, demo: true,
    joins: kinds.map((k) => ({ shop: `${short} · ${k}`, device: null, at })),
  });
  state.promises.push(mk('kondae', '건대', ['한식 ①', '주점 ①', '치킨 ①', '일식 ①', '한식 ②']), mk('sadang1', '사당1동', ['한식 ①', '주점 ①', '서양식 ①', '한식 ②']));
  return 2;
}

// 옛 꼴 → 지금 꼴(그 자리에서 고침 · 고친 줄이 있으면 true)
export function normJoins(p) {
  let changed = false;
  if (!Array.isArray(p.joins)) { p.joins = []; changed = true; }
  const out = [];
  for (const j of p.joins) {
    if (typeof j === 'string') { if (j.trim()) out.push({ shop: j.trim(), device: null, at: p.created || null }); changed = true; continue; }
    if (!j || typeof j !== 'object' || typeof j.shop !== 'string' || !j.shop) { changed = true; continue; }
    if (!('device' in j)) { j.device = null; changed = true; }
    out.push(j);
  }
  if (changed) p.joins = out;
  return changed;
}

// 밖으로 내보내는 꼴 — 옛 칸(id · target · area · date · title · by · created · joins[{shop, at}] · count · past) 그대로 + joins[].mine · mine
export function promiseView(p, biz, device = null) {
  normJoins(p);
  const dev = devOf(device);
  const joins = p.joins.map((j) => ({ shop: j.shop, at: j.at ?? null, mine: !!dev && j.device === dev }));
  return {
    id: p.id, target: p.target, area: p.target, date: p.date, title: p.title, by: p.by, created: p.created,
    joins, count: joins.length, past: p.date < biz, mine: joins.some((j) => j.mine), demo: !!p.demo,
  };
}

// 참여 — 같은 기기 · 같은 가게 이름은 한 번만 → {joined, already, why:'device'|'shop'|null}
export function joinPromise(p, { shop, device, at }) {
  normJoins(p);
  const dev = devOf(device);
  if (dev && p.joins.some((j) => j.device === dev)) return { joined: false, already: true, why: 'device' };
  if (p.joins.some((j) => j.shop === shop)) return { joined: false, already: true, why: 'shop' };
  p.joins.push({ shop, device: dev, at });
  return { joined: true, already: false, why: null };
}

// 참여 거두기 — 참여한 그 기기만 · 기기 없이 남은 옛 참여는 가게 이름이 같으면 → {left, why:null|'none'|'other'}
export function leavePromise(p, { shop, device }) {
  normJoins(p);
  const dev = devOf(device);
  let i = dev ? p.joins.findIndex((j) => j.device === dev) : -1;
  if (i < 0 && shop) {
    const k = p.joins.findIndex((j) => j.shop === shop);
    if (k >= 0 && p.joins[k].device) return { left: false, why: 'other' };
    i = k;
  }
  if (i < 0) return { left: false, why: 'none' };
  p.joins.splice(i, 1);
  return { left: true, why: null };
}

// 시험 약속 · 시험 참여 지우기(진짜 약속은 그대로) → {promises: 지운 약속 수, joins: 남긴 약속에서 지운 참여 수}
export function clearTestPromises(state) {
  const out = { promises: 0, joins: 0 };
  if (!state || !Array.isArray(state.promises)) return out;
  const keep = [];
  for (const p of state.promises) {
    normJoins(p);
    if (isTest(p.by) || isTest(p.device)) { out.promises++; continue; }
    const before = p.joins.length;
    p.joins = p.joins.filter((j) => !isTest(j.shop) && !isTest(j.device));
    out.joins += before - p.joins.length;
    keep.push(p);
  }
  state.promises = keep;
  return out;
}
