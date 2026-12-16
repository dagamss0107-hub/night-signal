// 막차 계산 모듈(MM7) — 브라우저 · 노드 공용 · 의존성 0 · node: 모듈 안 씀
// 표(table) = data/build/lasttrain-8.json 그대로({meta, areas, stations}) · 서버 응답(stations 가 배열 · area · holidays)도 읽는다
//
// 시각은 'HH:MM' 글자 — 자정 넘은 열차는 24:22 처럼 24시간을 더해 적는다(화면에는 clockLabel 로 00:22)
// 운행일은 04:00 경계: 12/19 00:30 은 12/18 운행일의 24:30
// 가정(정한 값): 걷는 길 = 직선 × 1.3 ÷ 분당 67m(올림) · 역 안 5분 · 여유 5분 · 마지막 주문 = 막차 30분 전 · 5분 단위 내림

export const ASSUME = { walkFactor: 1.3, walkMPerMin: 67, inStationMin: 5, marginMin: 5, lastOrderBeforeMin: 30, roundMin: 5, dayStartHour: 4 };

// ---- 시각 글자 <-> 분
export function toMinutes(t) {
  if (typeof t === 'number') return t;
  const m = String(t).match(/^(\d{1,2}):(\d{2})/);
  if (!m) throw new Error('시각 글자가 아님: ' + t);
  return Number(m[1]) * 60 + Number(m[2]);
}
export function fromMinutes(mins) {
  const m = Math.round(mins);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
}
// 화면용: 24:22 → '00:22' · 앞에 '다음날' 이 필요하면 isNextDay 로 판단
export function clockLabel(t) {
  const m = toMinutes(t);
  return fromMinutes(m % 1440);
}
export const isNextDay = t => toMinutes(t) >= 1440;

// ---- 한국 시각 · 운행일
function toMs(now) {
  if (now instanceof Date) return now.getTime();
  if (typeof now === 'number') return now;
  if (typeof now === 'string') {
    const s = now.trim();
    if (/[zZ]$|[+-]\d\d:?\d\d$/.test(s)) return Date.parse(s);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0) - 9, +(m[5] || 0));   // 시간대 없는 글자는 한국 시각으로 본다
  }
  return Date.now();
}
const ymd = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
// → { date:'YYYY-MM-DD'(운행일), minutes:운행일 0시부터 분(04:00 전이면 1440 더함), kstDate, kstMinutes }
export function serviceDay(now) {
  const ms = toMs(now);
  const k = new Date(ms + 9 * 3600000);
  const h = k.getUTCHours(), mi = k.getUTCMinutes();
  const raw = h * 60 + mi;
  const early = h < ASSUME.dayStartHour;
  return { date: ymd(early ? ms - 24 * 3600000 : ms), minutes: early ? raw + 1440 : raw, kstDate: ymd(ms), kstMinutes: raw };
}
// 운행일 'YYYY-MM-DD' → 'weekday' | 'sat' | 'holiday'(일요일 · holidays 날짜)
export function dayType(serviceDate, holidays = []) {
  const date = typeof serviceDate === 'string' ? serviceDate.slice(0, 10) : ymd(toMs(serviceDate));
  if (holidays.includes(date)) return 'holiday';
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 'holiday' : dow === 6 ? 'sat' : 'weekday';
}

// ---- 표 읽기(lasttrain-8.json 꼴 · 서버 응답 꼴 둘 다)
const holidaysOf = table => table.meta?.holidays || table.holidays || [];
function stationOf(table, code) {
  const s = table.stations;
  if (Array.isArray(s)) return s.find(x => x.code === code) || null;
  return s?.[code] ? { code, ...s[code] } : null;
}
function stationList(table) {
  const s = table.stations;
  return Array.isArray(s) ? s : Object.entries(s || {}).map(([code, v]) => ({ code, ...v }));
}
function areaOf(table, key) {
  if (table.areas?.[key]) return table.areas[key];
  if (table.area && (!table.area.key || table.area.key === key)) return table.area;
  return null;
}

// 그 역에서 허브까지 가는 가장 늦은 열차 → { t, mins, dir, dest } | null
export function lastTo(table, code, hub, type) {
  const st = stationOf(table, code);
  const x = st?.days?.[type]?.lastTo?.[hub];
  return x ? { t: x.t, mins: toMinutes(x.t), dir: x.dir, dest: x.dest } : null;
}

// 구역의 대표 역 · 대표 노선 허브들의 lastTo 가운데 가장 이른 것 + 지금 몇 분 남았나
// 반환 { station(역 이름), code, line, hub, t, latest:{dest, t}, minsLeft, passed, dayType, serviceDate }
export function bandDefault(table, areaKey, nowDate) {
  const area = areaOf(table, areaKey);
  if (!area) return null;
  const code = area.band_station || area.stations?.[0];
  const st = stationOf(table, code);
  if (!st) return null;
  const sd = serviceDay(nowDate === undefined ? Date.now() : nowDate);
  const type = dayType(sd.date, holidaysOf(table));
  let best = null;
  for (const h of st.hubs || []) {
    const x = lastTo(table, code, h, type);
    if (x && (!best || x.mins < best.mins)) best = { hub: h, ...x };
  }
  if (!best) return null;
  const lat = Object.values(st.days?.[type]?.latest || {}).sort((a, b) => toMinutes(b.t) - toMinutes(a.t))[0] || null;
  const minsLeft = best.mins - sd.minutes;
  return {
    station: st.name, code, line: st.line, hub: best.hub, t: best.t,
    latest: lat ? { dest: lat.dest, t: lat.t } : null,
    minsLeft, passed: minsLeft < 0, dayType: type, serviceDate: sd.date,
  };
}

// ---- 걷기 · 일어날 시각 · 마지막 주문(가정값 = ASSUME)
export function walkMinutes(distM) {
  return Math.ceil((Number(distM) * ASSUME.walkFactor) / ASSUME.walkMPerMin);
}
const floorStep = m => Math.floor(m / ASSUME.roundMin) * ASSUME.roundMin;
// 막차 시각 − 걷는 분 − 역 안 5분 − 여유 5분 → 5분 단위 내림
export function wakeTime(lastT, walkMin) {
  return fromMinutes(floorStep(toMinutes(lastT) - walkMin - ASSUME.inStationMin - ASSUME.marginMin));
}
// 막차 시각 − 30분 → 5분 단위 내림
export function lastOrder(lastT) {
  return fromMinutes(floorStep(toMinutes(lastT) - ASSUME.lastOrderBeforeMin));
}

// ---- 가까운 역
export function distM(lat1, lng1, lat2, lng2) {
  const R = 6371008.8, r = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lng2 - lng1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
// 서로 다른 역 이름 n 곳(가까운 순) · 같은 이름의 호선들은 한 줄에 묶는다
// → [{ name, dist_m, walk_min, code(가장 가까운 호선의 역 코드), line, codes:[...], lines:[...] }]
export function nearestStations(table, lat, lng, n = 2) {
  const byName = new Map();
  for (const s of stationList(table)) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
    const d = distM(lat, lng, s.lat, s.lng);
    const g = byName.get(s.name) || { name: s.name, dist_m: Infinity, code: null, line: null, codes: [], lines: [] };
    g.codes.push(s.code); g.lines.push(s.line);
    if (d < g.dist_m) { g.dist_m = d; g.code = s.code; g.line = s.line; }
    byName.set(s.name, g);
  }
  return [...byName.values()].sort((a, b) => a.dist_m - b.dist_m).slice(0, n)
    .map(g => ({ ...g, dist_m: Math.round(g.dist_m), walk_min: walkMinutes(g.dist_m) }));
}
