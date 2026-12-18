// 밤장사 신호등 · 신호 V2 입력 모으기(A04 · 12/15) — 파일만 읽음(바깥 API 안 부름)
// gatherSignalInput({target, store, owner, date, ctx}) → {input(computeSignalV2 그대로), meta(어디서 왔는지)}
//   date  = 요청 날짜 또는 시연 시계 운행일(bizDate)
//   base  = baseline.areas[trdar_cd].ind[업종].night_hour[요일] · 점포 수 · 외식 전체(점포 < 3 이면 signal.mjs 가 food 로)
//   r     = 쓰는 쪽(업종 또는 외식 전체) night_hour[요일] ÷ 월~목 평균
//   index.today = data/live/citydata_<date>.jsonl 의 그 장소 17:30~18:30 줄(18:00 에 가장 가까운 것) → 예측 '<date> 21:00 · 22:00 · 23:00'
//                 (min+max)/2 평균 · 없고 date 가 실제 운행일이면 가장 최근 줄
//   index.past  = 지난 14일 중 월~목의 같은 값 · livepopRatio = 생활인구 그 동 21~23시 (그 요일 ÷ 월~목)
//   weather     = 같은 18:00 줄 w(없으면 그 장소 가장 최근 w · 실시간 장소가 없는 골목은 가장 가까운 골목 장소) → 21~23시 비 · 눈 · 가장 낮은 기온
//   night06share = share 00_06 ÷ share 21_24 · events = events-8.json 그 상권 · 그 날
//   lasttrain   = lasttrain-8.json areas[골목].band_default[평일|토|휴일] → {station, hub, t, sat}(A08 · 호선 이름은 줄에 안 넣음)
import fs from 'node:fs';
import { safeEvents } from './text-guard.mjs';
import path from 'node:path';
import { bizDate, addDays, dowOfDate, DOWS } from './clock.mjs';
import { dayType as trainDayType } from '../public/lib/shared/lasttrain.mjs';

const MON_THU = [0, 1, 2, 3];
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
export const trdarOf = (t) => String((Array.isArray(t?.trdar_cd) ? t.trdar_cd[0] : t?.trdar_cd) ?? '');

// 상가정보 업종 → 추정매출 업종(server.mjs mapIndustry 와 같은 표)
export function mapIndustry(m, s) {
  m = String(m || '').trim(); s = String(s || '').trim();
  if (m === '한식') return '한식음식점';
  if (m === '중식') return '중식음식점';
  if (m === '일식') return '일식음식점';
  if (m === '서양식') return '양식음식점';
  if (m === '주점') return '호프-간이주점';
  if (m.startsWith('비알코올')) return '커피-음료';
  if (m === '기타 간이') {
    if (/빵|도넛/.test(s)) return '제과점';
    if (/치킨/.test(s)) return '치킨전문점';
    if (/김밥|만두|분식/.test(s)) return '분식전문점';
    if (/버거|피자|토스트|샌드위치/.test(s)) return '패스트푸드점';
  }
  return null;
}

// ─── data/live 하루 파일 → 골목 장소들의 줄(21~23시 예측 · 날씨만 남김) · 파일 크기가 바뀌면 다시 읽음 ──
const HOURS = ['21', '22', '23'];
function slimRow(r) {
  const fc = (r.p?.fcst || []).filter((f) => HOURS.includes(String(f.t || '').slice(11, 13)) && f.min != null && f.max != null)
    .map((f) => ({ t: f.t, mid: (Number(f.min) + Number(f.max)) / 2 }));
  const w = r.w ? { time: r.w.time, f24: (r.w.f24 || []).filter((f) => HOURS.includes(String(f.t || '').slice(8, 10))) } : null;
  return { ts: r.ts, ms: Date.parse(r.ts), fc, w };
}
function dayRows(ctx, ymd) {
  const file = path.join(ctx.LIVE_DIR, `citydata_${ymd.replace(/-/g, '')}.jsonl`);
  let st;
  try { st = fs.statSync(file); } catch { return new Map(); }
  const key = `gather:live:${file}`;
  const c = ctx.cache.get(key);
  if (c && c.size === st.size && c.mtimeMs === st.mtimeMs) return c.byPlace;
  const places = new Set(ctx.getTargets().map((t) => t.place).filter(Boolean));
  const byPlace = new Map();
  let txt = '';
  try { txt = fs.readFileSync(file, 'utf8'); } catch { return new Map(); }
  for (const line of txt.split('\n')) {
    if (!line) continue;
    const m = line.match(/"nm":"([^"]+)"/);
    if (!m || !places.has(m[1])) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; } // 쓰는 중인 마지막 줄 등
    if (!r?.ts) continue;
    if (!byPlace.has(r.nm)) byPlace.set(r.nm, []);
    byPlace.get(r.nm).push(slimRow(r));
  }
  for (const rows of byPlace.values()) rows.sort((a, b) => a.ms - b.ms);
  ctx.cache.set(key, { size: st.size, mtimeMs: st.mtimeMs, byPlace });
  return byPlace;
}
const rowsOf = (ctx, ymd, place) => (place ? dayRows(ctx, ymd).get(place) || [] : []);

// 그 날 17:30~18:30 줄 중 18:00 에 가장 가까운 것
function row18(rows, ymd) {
  const at = Date.parse(`${ymd}T18:00:00+09:00`);
  let best = null;
  for (const r of rows) {
    const d = Math.abs(r.ms - at);
    if (d <= 30 * 60 * 1000 && (!best || d < Math.abs(best.ms - at))) best = r;
  }
  return best;
}
// 그 줄의 '<ymd> 21:00 · 22:00 · 23:00' 예측 가운데 값 평균
function fc2123(row, ymd) {
  if (!row) return null;
  const v = row.fc.filter((f) => String(f.t).slice(0, 10) === ymd).map((f) => f.mid);
  return v.length ? avg(v) : null;
}

function livepopRatio(ctx, target, dowIdx) {
  const dongs = ctx.buildFile('livepop.json')?.dongs;
  if (!dongs) return null;
  const norm = (s) => String(s || '').replace(/\s/g, '');
  let code = [target.adm_cd, target.dong_cd].find((k) => k && dongs[k]) || null;
  if (!code && target.dong) {
    const cands = Object.keys(dongs).filter((k) => norm(dongs[k].nm) === norm(target.dong));
    code = cands.find((k) => norm(dongs[k].gu) === norm(target.gu)) || cands[0] || null;
  }
  if (!code) return null;
  const wh = dongs[code].wd_hour;
  const night = (d) => avg([21, 22, 23].map((h) => num(wh?.[d]?.[h])).filter((x) => x != null));
  const mt = MON_THU.map(night).filter((x) => x != null && x > 0);
  const today = night(dowIdx);
  if (today == null || !mt.length) return null;
  return { value: today / avg(mt), code, nm: dongs[code].nm };
}

// 21~23시 비 · 눈(강수확률 60% 이상 또는 강수 형태 있음) · 가장 낮은 기온
function weatherOf(w, ymd) {
  if (!w) return null;
  const day = ymd.replace(/-/g, '');
  const hrs = (w.f24 || []).filter((f) => String(f.t || '').slice(0, 8) === day);
  if (!hrs.length) return null;
  const wet = hrs.some((f) => (num(f.chance) ?? 0) >= 60 || (f.ptype && f.ptype !== '없음'));
  const temps = hrs.map((f) => num(f.temp)).filter((x) => x != null);
  return { rainOrSnow21_23: wet, tempMin: temps.length ? Math.min(...temps) : null, hours: hrs.length };
}

function distKm(a, b) {
  const R = 6371; const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// 실시간 장소가 없는 골목(상봉)의 날씨는 가장 가까운 골목 장소 것
function weatherPlace(ctx, target) {
  if (target.place) return target.place;
  const c = Array.isArray(target.center) ? target.center : null;
  const cands = ctx.getTargets().filter((t) => t.place && Array.isArray(t.center));
  if (!c || !cands.length) return cands[0]?.place || null;
  return cands.sort((a, b) => distKm(c, a.center) - distKm(c, b.center))[0].place;
}

// 사장님 값: owners 줄 또는 주소 칸(close · staff · wage · util · ingredient · tables · per_table) — 하나도 없으면 null(예시 값)
export function ownerFromRow(row) {
  if (!row) return null;
  return {
    close_h: row.close_h, staff: row.staff, wage: row.wage, util: row.util, ingredient: row.ingredient,
    tables: row.tables_band, per_table: row.per_table,
  };
}
export function ownerFromQuery(q) {
  const map = { close: 'close_h', close_h: 'close_h', staff: 'staff', wage: 'wage', util: 'util', ingredient: 'ingredient', tables: 'tables', per_table: 'per_table' };
  const o = {};
  for (const [k, to] of Object.entries(map)) {
    const v = q.get(k);
    if (v == null || v === '') continue;
    o[to] = to === 'tables' ? String(v).slice(0, 10) : num(v);
  }
  for (const k of Object.keys(o)) if (o[k] == null) delete o[k];
  return Object.keys(o).length ? o : null;
}

export function gatherSignalInput({ target, store, owner, date, ctx }) {
  const realBiz = bizDate(Date.now());
  const ymd = date || bizDate(ctx.clock ? ctx.clock.now() : Date.now());
  const dow = dowOfDate(ymd);
  const dowIdx = DOWS.indexOf(dow);
  const meta = { date: ymd, place: target.place || null, today_from: null, today_ts: null, past_dates: [], weather_from: null, livepop_dong: null };

  // ─ 기준 B · r · 0시 뒤 비중 ─
  const area = ctx.buildFile('baseline.json')?.areas?.[trdarOf(target)] || null;
  const ind = store?.ind || null;
  const rec = ind ? area?.ind?.[ind] || null : null;
  const food = area?.food || null;
  const nhOf = (x) => num(x?.night_hour?.[dowIdx]);
  const useRec = rec && num(rec.stores) >= 3 && nhOf(rec) != null ? rec : food;
  const base = { perStoreHour: nhOf(rec), storesCount: rec ? num(rec.stores) : null, foodPerStoreHour: nhOf(food) };
  let r = null;
  if (useRec?.night_hour) {
    const mt = MON_THU.map((d) => num(useRec.night_hour[d])).filter((x) => x != null && x > 0);
    const v = nhOf(useRec);
    if (v != null && mt.length) r = v / avg(mt);
  }
  const sh = useRec?.share || null;
  const night06share = sh && num(sh['21_24']) ? num(sh['00_06']) / num(sh['21_24']) : null;

  // ─ 오늘 밤 사람 I ─
  const noPlace = !target.place;
  let today = null;
  let todayRow = null;
  if (!noPlace) {
    todayRow = row18(rowsOf(ctx, ymd, target.place), ymd);
    if (todayRow) meta.today_from = '18:00';
    else if (ymd === realBiz) {
      // 실제 오늘이면 가장 최근 줄(자정 넘으면 다음 날 파일에 있음)
      const rows = [...rowsOf(ctx, ymd, target.place), ...rowsOf(ctx, addDays(ymd, 1), target.place)];
      todayRow = [...rows].reverse().find((x) => fc2123(x, ymd) != null) || null;
      if (todayRow) meta.today_from = 'latest';
    }
    const v = fc2123(todayRow, ymd);
    if (v != null) { today = { fc21_23: v }; meta.today_ts = todayRow.ts; } else meta.today_from = null;
  }
  const past = [];
  if (!noPlace) {
    for (let i = 1; i <= 14; i++) {
      const d = addDays(ymd, -i);
      const di = DOWS.indexOf(dowOfDate(d));
      if (!MON_THU.includes(di)) continue;
      const v = fc2123(row18(rowsOf(ctx, d, target.place), d), d);
      if (v != null) { past.push({ date: d, dow: DOWS[di], fc21_23: v }); meta.past_dates.push(d); }
    }
  }
  const lp = livepopRatio(ctx, target, dowIdx);
  if (lp) meta.livepop_dong = lp.nm;

  // ─ 날씨 W ─
  let weather = null;
  const wPlace = weatherPlace(ctx, target);
  if (wPlace) {
    const hm = (row) => String(row.ts).slice(5, 16).replace('T', ' ');
    const wRow = (wPlace === target.place && todayRow?.w ? todayRow : null) || row18(rowsOf(ctx, ymd, wPlace), ymd);
    let w = wRow?.w || null;
    let from = w ? `${wPlace} ${hm(wRow)}` : null;
    if (!w) {
      // 그 장소 가장 최근 날씨(운행일 파일 → 실제 오늘 파일)
      const rows = [...rowsOf(ctx, ymd, wPlace), ...rowsOf(ctx, realBiz, wPlace), ...rowsOf(ctx, addDays(realBiz, 1), wPlace)]
        .filter((x) => x.w).sort((a, b) => a.ms - b.ms);
      const last = rows.at(-1);
      if (last) { w = last.w; from = `${wPlace} ${hm(last)}`; }
    }
    weather = weatherOf(w, ymd);
    meta.weather_from = weather ? from : null;
  }

  // ─ 행사(곱하지 않음 · 근거 줄) ─
  // 문화행사(서울 열린데이터) + 공연(KOPIS · 12/18 · 같은 칸) — 곱하지 않고 근거 줄로만
  const evAll = safeEvents([...(ctx.buildFile('events-8.json')?.events || []), ...(ctx.buildFile('shows-kopis.json')?.events || [])]);   // 제목 지킴(lib/text-guard.mjs)
  const events = evAll.filter((e) => String(e.cd) === trdarOf(target) && e.start <= ymd && ymd <= e.end)
    .map((e) => ({ title: e.title, end_hm: e.end_time || null, dist_km: num(e.dist_m) == null ? null : num(e.dist_m) / 1000, place: e.place }));

  // ─ 막차(곱하지 않음 · 근거 줄) — 그 골목 대표 역의 그 운행일(평일 · 토 · 휴일) 표 ─
  let lasttrain = null;
  const lt = ctx.buildFile('lasttrain-8.json');
  const band = lt?.areas?.[target.key]?.band_default;
  if (band) {
    const type = trainDayType(ymd, lt.meta?.holidays || []);
    const b = band[type];
    if (b?.t) { lasttrain = { station: b.station, line: null, line_name: b.line ?? null, hub: b.hub, t: b.t, sat: type === 'sat' }; meta.lasttrain_day = type; }
  }

  const input = {
    store: { id: store?.id ?? null, nm: store?.nm ?? null, area: target.label, ind, kind: store?.kind ?? null },
    base, r, owner: owner || null,
    index: { today, past, livepopRatio: lp ? lp.value : null, noPlace },
    weather, events, lasttrain, night06share,
    dow, date: ymd,
  };
  return { input, meta };
}
