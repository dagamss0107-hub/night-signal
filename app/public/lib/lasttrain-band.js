// 밤장사 신호등 · 막차 띠 + 막차 판(B07 · 12/15) — /api/lasttrain/table 응답을 그대로 읽어 그림(지어낸 시각 0)
//   bandInfo(table, origin, now)  → 띠에 쓸 값 {station, lineNo, hub, t, far:{dest, t}|null, left, farLeft, passed, walk, type}
//   drawBand(el, table, origin, now) → 띠 그리기(el = .train-band 단추 · 안에 .ln · b · small) · 값 없으면 숨김 · 반환 = bandInfo
//   drawTrainSheet(body, table, origin, now, {label}) → 판 안쪽(가까운 역 2곳 · 가는 쪽마다 두 줄 · 토 · 휴일 · 자료 없는 노선 · 늘 적는 글)
// 계산은 shared/lasttrain.mjs(서버와 같은 모듈) · 남은 분 · 가까운 역은 이 휴대폰이 셈(자리를 서버로 안 보냄)
// 띠 글: '성수역 2호선 · 신도림까지 막차 0:22 · 을지로입구까지만 0:45' / '지금부터 2시간 52분'
import { serviceDay, dayType, toMinutes, nearestStations, walkMinutes, distM } from '/lib/shared/lasttrain.mjs';

const LINE_COLOR = { 1: '#0052A4', 2: '#00A84D', 3: '#EF7C1C', 4: '#00A5DE', 5: '#996CAC', 6: '#CD7C2F', 7: '#747F00', 8: '#E6186C', 9: '#BDB092' };
const DAY_WORD = { weekday: '평일', sat: '토요일', holiday: '일 · 공휴일' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** '24:22' → '0:22' */
export function clock(t) {
  const v = toMinutes(t);
  return `${Math.floor(v / 60) % 24}:${String(v % 60).padStart(2, '0')}`;
}
/** 분 → '2시간 52분' · '25분' */
export function dur(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}시간 ${r}분` : `${h}시간`) : `${r}분`;
}
const stName = (n) => `${String(n || '').replace(/역$/, '')}역`;
function lineNo(line) { const m = String(line || '').match(/\d+/); return m ? String(Number(m[0])) : null; }
function lineWord(line) { const no = lineNo(line); return no ? `${no}호선` : String(line || ''); }
const mdOf = (d) => (d ? `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}` : '');

function clockOf(table, now) {
  const sd = serviceDay(now);
  return { mins: sd.minutes, type: dayType(sd.date, table.holidays || []) };
}
// 그 역 · 그날의 가장 늦은 열차(어느 쪽이든 · 서버 band_default.latest 와 같은 규칙 · 갈라지는 선은 뺌) → {t, dest} | null
function latestOf(day) {
  const all = Object.values((day && day.latest) || {}).filter((x) => x && x.t);
  all.sort((a, b) => toMinutes(b.t) - toMinutes(a.t));
  return all[0] || null;
}

/**
 * 띠 값. origin = {lat, lng}(내 자리 · 현장 기준점 · 골목 가운데) 또는 null(골목 대표역)
 * 역 고르기: 띠 기본 허브(band_default.hub)로 가는 열차가 있는 역 가운데 origin 과 가장 가까운 역 → 없으면 가장 가까운 역의 가장 이른 허브
 */
export function bandInfo(table, origin, now = new Date()) {
  if (!table || !Array.isArray(table.stations) || !table.stations.length) return null;
  const { mins, type } = clockOf(table, now);
  const def = table.band_default || null;
  const sts = table.stations.filter((s) => s.days && s.days[type] && s.days[type].lastTo && Object.keys(s.days[type].lastTo).length);
  if (!sts.length) return null;
  const hubWant = def && def.hub;
  const withHub = hubWant ? sts.filter((s) => s.days[type].lastTo[hubWant]) : [];
  const cand = withHub.length ? withHub : sts;
  let best = cand.find((s) => def && s.code === def.code) || cand[0];
  let bd = null;
  if (origin && origin.lat != null) {
    bd = Infinity;
    for (const s of cand) { if (s.lat == null) continue; const d = distM(origin.lat, origin.lng, s.lat, s.lng); if (d < bd) { bd = d; best = s; } }
    if (!Number.isFinite(bd)) bd = null;
  }
  const day = best.days[type];
  let hub = hubWant && day.lastTo[hubWant] ? hubWant : null;
  if (!hub) hub = Object.entries(day.lastTo).sort((a, b) => toMinutes(a[1].t) - toMinutes(b[1].t))[0][0];
  const lt = day.lastTo[hub];
  const lat = latestOf(day);
  const far = lat && toMinutes(lat.t) > toMinutes(lt.t) && lat.dest !== hub ? { dest: lat.dest, t: lat.t } : null;
  const left = toMinutes(lt.t) - mins;
  const farLeft = far ? toMinutes(far.t) - mins : null;
  return {
    station: best.name, code: best.code, line: best.line, lineNo: lineNo(best.line), lat: best.lat, lng: best.lng,
    hub, t: lt.t, far, left, farLeft, passed: left < 0 && !(farLeft != null && farLeft >= 0), allPassed: left < 0 && (farLeft == null || farLeft < 0),
    dist: bd, walk: bd != null ? walkMinutes(bd) : null, type,
  };
}

/** 띠 그리기 — el 안: .ln(노선 동그라미) · b(첫 줄) · small(둘째 줄) */
export function drawBand(el, table, origin, now = new Date()) {
  const b = bandInfo(table, origin, now);
  if (!b) { el.classList.add('hidden'); return null; }
  const ln = el.querySelector('.ln'), l1 = el.querySelector('b'), l2 = el.querySelector('small');
  if (ln) {
    if (b.lineNo) { ln.textContent = b.lineNo; ln.style.background = LINE_COLOR[b.lineNo] || '#5b6581'; ln.setAttribute('aria-label', `${b.lineNo}호선`); ln.classList.remove('none'); } else ln.classList.add('none');
  }
  const head = `${stName(b.station)}${b.lineNo ? ` ${b.lineNo}호선` : ''}`;
  const farTx = b.far && b.farLeft >= 0 ? ` · ${b.far.dest}까지만 ${clock(b.far.t)}` : '';
  const asof = mdOf(table.asof);
  let leftMin = b.left;
  if (b.allPassed) {
    l1.textContent = `${head} · 막차가 끊겼어요`;
    l2.textContent = '카카오맵 길찾기로 확인하세요 · 눌러서 역마다 보기';
    leftMin = null;
  } else if (b.left < 0) {
    // 허브까지 가는 막차는 지났고 더 짧게 가는 열차만 남음
    l1.textContent = `${head} · ${b.hub}까지 막차는 끊겼어요${farTx}`;
    l2.innerHTML = `지금부터 <em>${esc(dur(b.farLeft))}</em> · 지하철 시간표${asof ? ' ' + asof : ''}`;
    leftMin = b.farLeft;
  } else {
    l1.textContent = `${head} · ${b.hub}까지 막차 ${clock(b.t)}${farTx}`;
    l2.innerHTML = `지금부터 <em>${esc(dur(b.left))}</em>${b.type !== 'weekday' ? ` · ${DAY_WORD[b.type]} 시간표` : ''} · 예정 시각${asof ? ' · ' + asof + ' 받음' : ''}`;
  }
  el.classList.toggle('hour', leftMin != null && leftMin <= 60);   // 1시간 안 = 호박
  el.classList.toggle('soon', leftMin != null && leftMin <= 30);   // 30분 안 = 굵게
  el.classList.toggle('gone', leftMin == null);
  el.classList.remove('hidden');
  return b;
}

// 한 역 · 한 호선의 '가는 쪽'마다 두 줄: 멀리 가는 막차(그쪽 허브 가운데 가장 이른 것) / 가장 늦은 열차(○○까지만)
function dirRows(st, type, mins) {
  const day = st.days && st.days[type];
  if (!day || !day.lastTo) return '<div class="lrow"><span></span><div>이 역은 시간표 자료가 없어요 · 운영사 안내를 확인하세요</div></div>';
  const byDir = new Map();
  for (const [hub, v] of Object.entries(day.lastTo)) { const k = String(v.dir ?? ''); if (!byDir.has(k)) byDir.set(k, []); byDir.get(k).push({ hub, ...v }); }
  let h = '';
  for (const [dir, list] of byDir) {
    list.sort((a, b) => toMinutes(a.t) - toMinutes(b.t));
    const main = list[0];
    const rest = list.slice(1);
    const gone = toMinutes(main.t) - mins < 0;
    const lat = day.latest && day.latest[dir];
    const short = lat && toMinutes(lat.t) > toMinutes(main.t) ? lat : null;
    const shortGone = short ? toMinutes(short.t) - mins < 0 : true;
    h += `<div class="lrow lt-dir${gone && shortGone ? ' warn' : ''}"><span></span><div>`
      + `<b>${esc(main.hub)}까지 막차 ${clock(main.t)}</b>${gone ? ' · 지났어요' : ` · ${dur(toMinutes(main.t) - mins)} 남음`}`
      + (rest.length ? `<small>${rest.map((x) => `${esc(x.hub)} ${clock(x.t)}`).join(' · ')}</small>` : '')
      + (short ? `<small class="lt-short">가장 늦은 열차 = ${esc(short.dest)}까지만 ${clock(short.t)}${shortGone ? ' · 지났어요' : ''}</small>` : '')
      + '</div></div>';
  }
  return h;
}

/** 막차 판 안쪽 — body 에 그림 · 반환 = 보여 준 역 이름들 */
export function drawTrainSheet(body, table, origin, now = new Date(), opts = {}) {
  if (!table || !Array.isArray(table.stations)) { body.innerHTML = '<p class="tiny">막차 시간표를 불러오지 못했어요</p>'; return []; }
  const { mins, type } = clockOf(table, now);
  const o = origin && origin.lat != null ? origin : null;
  let near;
  if (o) near = nearestStations(table, o.lat, o.lng, 2);
  else {
    const seen = new Map();
    for (const s of table.stations) { const g = seen.get(s.name) || { name: s.name, codes: [], dist_m: null, walk_min: null }; g.codes.push(s.code); seen.set(s.name, g); }
    near = [...seen.values()].slice(0, 2);
  }
  const b = bandInfo(table, origin, now);
  let h = '';
  if (b && b.allPassed) {
    const link = b.lat != null ? `https://map.kakao.com/link/map/${encodeURIComponent(stName(b.station))},${b.lat},${b.lng}` : 'https://map.kakao.com/';
    h += `<div class="result" style="margin-bottom:10px"><span>막차가 끊겼어요 · <a href="${link}" target="_blank" rel="noopener" style="color:var(--lamp-ink);font-weight:750;text-decoration:underline;text-underline-offset:3px">카카오맵 길찾기</a>로 밤 버스 · 택시를 확인하세요</span></div>`;
  }
  for (const g of near) {
    for (const code of g.codes) {
      const st = table.stations.find((s) => s.code === code);
      if (!st) continue;
      const no = lineNo(st.line);
      h += `<div class="q lt-st"><i class="lt-ln" style="background:${no ? LINE_COLOR[no] || '#5b6581' : '#5b6581'}">${esc(no || '·')}</i><span>${esc(stName(st.name))} ${esc(lineWord(st.line))}</span>`
        + `${g.walk_min != null && g.dist_m >= 50 ? `<small>걸어서 약 ${g.walk_min}분 · 직선 ${g.dist_m < 1000 ? Math.round(g.dist_m / 10) * 10 + 'm' : (g.dist_m / 1000).toFixed(1) + 'km'}${opts.fromLabel ? ' · ' + esc(opts.fromLabel) + ' 기준' : ''}</small>` : ''}</div>`;
      h += dirRows(st, type, mins);
    }
  }
  // 토 · 휴일 줄(오늘과 다른 날 시간표 · 띠의 역 · 허브 기준)
  if (b) {
    const st = table.stations.find((s) => s.code === b.code);
    const other = ['weekday', 'sat', 'holiday'].filter((k) => k !== type).map((k) => { const x = st && st.days && st.days[k] && st.days[k].lastTo && st.days[k].lastTo[b.hub]; return x ? `${DAY_WORD[k]} ${clock(x.t)}` : null; }).filter(Boolean);
    if (other.length) h += `<p class="tiny lt-other">오늘은 ${DAY_WORD[type]} 시간표예요 · ${esc(stName(b.station))} ${esc(b.hub)}까지 막차: ${other.join(' · ')}</p>`;
  }
  for (const m of table.missing_lines || []) h += `<p class="tiny lt-miss">${esc(m.line)}${m.station ? `(${esc(stName(m.station))})` : ''}은 시간표 자료가 없어요 · 운영사 안내를 확인하세요</p>`;
  h += `<p class="tiny lt-other">서울 열린데이터광장 지하철 시간표${table.asof ? ' · ' + esc(mdOf(table.asof)) + ' 받음' : ''}</p>`;
  body.innerHTML = h;
  return near.map((g) => g.name);
}
