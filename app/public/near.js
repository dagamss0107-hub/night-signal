// 손님 화면(/near · /s/{가게번호}) — 밤 지도 + 불 켜진 가게 가까운 순 + 불빛 카드(반쪽 판)
// 주소: ?area=골목키 · ?at=venue(위치 안 묻고 성수역 기준) · ?auto=1(무대 휴대폰 틀 · 0.5초 안 첫 카드 → 4초마다 다음) · ?store=가게번호
// 위치는 [내 근처] · 카드의 [길 안내 시작](lib/walk.js)을 누를 때만 묻고, 이 휴대폰 안에서 거리 셈에만 씀(서버로 안 보냄)
// 아직 없는 API(404)는 조용히 넘기고 그 줄 · 띠를 숨김(지어낸 값 0)
import { createSvgMap, distM, boundsOf } from '/lib/svgmap.js';
import { renderLightCard, durWords, timeWords } from '/lib/card.js';
import { renderLegend } from '/lib/legend.js';
import { rulesOf, dayMin, nowMin, kst, DEFAULT_RULES } from '/lib/light.js';
import { openSheet, closeSheet, isOpen } from '/lib/sheet.js';
import { drawBand as drawTrainBand, drawTrainSheet } from '/lib/lasttrain-band.js';
import { startWalk } from '/lib/walk.js';
import { lessCrowdedFirst, calmerThan, mergeCongest, congestTime } from '/lib/shared/area-order.mjs';

const NH = window.NH;
const Q = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const esc = NH.esc;
const VENUE = { lat: 37.544581, lng: 127.055961, label: '성수역' };   // 본선 장소 기준점(지하철 시간표의 성수역 좌표)
const SEONGSU = ['seongsu_stn', 'seongsu_cafe'];
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const LINE_COLOR = { 1: '#0052A4', 2: '#00A84D', 3: '#EF7C1C', 4: '#00A5DE', 5: '#996CAC', 6: '#CD7C2F', 7: '#747F00', 8: '#E6186C', 9: '#BDB092' };
const NEAR_AREA_M = 2500;   // [내 근처]: 이 거리 안에 골목이 있으면 그 골목으로 바꿈

const atVenue = Q.get('at') === 'venue';
const auto = Q.get('auto') === '1';
const sharedId = (location.pathname.match(/^\/s\/([A-Za-z0-9]+)$/) || [])[1] || Q.get('store') || null;

// 설치 안내 띠 막기(손님 화면은 설치를 권하지 않음)
addEventListener('beforeinstallprompt', (e) => e.preventDefault());
// 무대 틀 안이면 F · PageDown 을 무대로 넘김
addEventListener('keydown', (e) => {
  if (window.parent !== window && (e.key === 'f' || e.key === 'F' || e.key === 'PageDown')) {
    e.preventDefault();
    window.parent.postMessage({ type: 'nh-key', key: e.key === 'PageDown' ? 'pagedown' : 'f' }, location.origin);
  }
});

// ── 시계(시연 시계 = 서버 지금 − 이 기기 지금) ──
let offset = 0;
const now = () => new Date(Date.now() + offset);
const setNow = (iso) => { const t = Date.parse(iso); if (Number.isFinite(t)) offset = t - Date.now(); };
const get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
// 불 받는 주소: 이 브라우저에 기기 열쇠가 이미 있을 때만 붙임(내가 켠 불 = flags.mine · 손님에게 새 열쇠를 만들지 않음)
function lightsUrl() {
  let d = '';
  try { d = (localStorage.getItem('nh.device') || '').replace(/"/g, ''); } catch { d = ''; }
  return /^[A-Za-z0-9]{22}$/.test(d) ? '/api/lights?device=' + d : '/api/lights';
}

// ── 상태 ──
let AREAS = [];            // [{key, keys[], label, dalbit, trial, center{lat,lng}}]
let area = null;
let allStores = [], byId = new Map();
let allLights = [];
let apiAreas = new Map();  // /api/lights areas(혼잡도 · 약속) · 받을 때마다 새로
let geo = null, rules = null, legendRes = null;
let table = null;          // 지금 골목의 막차 표(/api/lasttrain/table) · 없으면 null
const tableMemo = new Map();
let me = null;             // 내 위치(누른 뒤에만)
let filter = 'all';
let map = null;
let openId = null;         // 열린 카드의 가게 번호
let sayT = null;

function say(msg, ms = 6000) {
  const el = $('say');
  clearTimeout(sayT);
  if (!msg) { el.classList.add('hidden'); return; }
  el.textContent = msg; el.classList.remove('hidden');
  if (ms) sayT = setTimeout(() => el.classList.add('hidden'), ms);
}

// 업종 갈래: 서버 칸(kind)이 있으면 그것, 없으면 상가정보 업종 이름으로 가름
function kindOf(s, l) {
  if (l && l.flags && l.flags.bar) return 'bar';
  if (!s) return 'food';
  if (s.kind) return s.kind;
  if (s.bar_hint) return 'bar';
  const t = `${s.ind || ''} ${s.sc || ''}`;
  if (/주점|호프|맥주|포차|와인|칵테일|소주/.test(t)) return 'bar';
  if (/카페|커피|제과|빵|도넛|디저트|아이스크림|찻집/.test(t)) return 'cafe';
  return 'food';
}
const onnuriOf = (s, l) => { const v = (l && l.flags && l.flags.onnuri !== undefined) ? l.flags.onnuri : (s && s.onnuri); return v === true || v === 'match' || v === 'owner'; };
function pass(s, l) {
  if (filter === 'all') return true;
  if (filter === 'onnuri') return onnuriOf(s, l);
  return kindOf(s, l) === filter;
}
const storeOf = (l) => byId.get(l.store) || byId.get(l.id) || null;
const lightKey = (l) => String(l.id || l.store);

function buildAreas(first) {
  const fromApi = new Map(((first && first.areas) || []).map((a) => [a.key, a]));
  const feats = (geo && geo.features) || [];
  const one = (key) => {
    const a = fromApi.get(key) || {};
    const f = feats.find((x) => x.properties.key === key);
    const bb = boundsOf(geo, key);
    const c = Array.isArray(a.center) ? { lat: a.center[0], lng: a.center[1] } : bb ? { lat: (bb.s + bb.n) / 2, lng: (bb.w + bb.e) / 2 } : null;
    return { key, label: a.label || (f && f.properties.label) || key, dalbit: a.dalbit || null, center: c };
  };
  const keys = feats.length ? feats.map((f) => f.properties.key) : [...fromApi.keys()];
  const list = [];
  // 건대 먼저 · 달빛야장 6곳 · 성수 2곳은 '성수 · 현장 체험' 하나로
  for (const k of ['kondae', ...keys.filter((x) => x !== 'kondae' && !SEONGSU.includes(x))]) {
    if (!keys.includes(k)) continue;
    const o = one(k);
    list.push({ ...o, keys: [k], trial: false });
  }
  if (SEONGSU.some((k) => keys.includes(k))) {
    list.push({ key: 'seongsu', keys: SEONGSU.filter((k) => keys.includes(k)), label: '성수 · 현장 체험', dalbit: null, trial: true, center: { lat: VENUE.lat, lng: VENUE.lng } });
  }
  return list;
}
function areaByKey(k) {
  if (!k) return null;
  return AREAS.find((a) => a.key === k) || AREAS.find((a) => a.keys.includes(k)) || null;
}

// ── 거리 기준점(가까운 순) ──
function origin() {
  if (me) return { ...me, label: '내 위치에서' };
  if (atVenue) return { ...VENUE, label: '성수역에서' };
  const st = refStation();
  if (st) return { lat: st.lat, lng: st.lng, label: `${st.name.replace(/역$/, '')}역에서` };
  if (area && area.center) return { ...area.center, label: '골목 가운데에서' };
  return null;
}
// 골목 대표역 = 막차 표의 역 가운데 골목 한가운데와 가장 가까운 역
function refStation() {
  if (!table || !area || !area.center) return null;
  let best = null, bd = Infinity;
  for (const s of table.stations || []) { if (s.lat == null) continue; const d = distM(area.center, s); if (d < bd) { bd = d; best = s; } }
  return best;
}
// 카드에 넘기는 '손님 자리'(제보 300m 판단에도 쓰이므로 진짜 위치 · 현장 기준점만)
const cardFrom = () => me || (atVenue ? VENUE : null);
const cardFromLabel = () => (me ? '내 위치' : atVenue ? '성수역' : null);
const metres = (m) => (m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);

// ── 지금 골목의 불 · 가게 ──
const areaLights = () => allLights.filter((l) => area.keys.includes(l.area));
const areaStores = () => allStores.filter((s) => area.keys.includes(s.area));
const shownLights = () => areaLights().filter((l) => pass(storeOf(l), l));
const shownStores = () => (filter === 'all' ? areaStores() : areaStores().filter((s) => pass(s, null)));

function drawStrip() {
  const lit = shownLights();
  const o = origin();
  const withD = lit.map((l) => { const s = storeOf(l) || l; return { l, s: storeOf(l), d: o && s.lat != null ? distM(o, s) : null }; });
  const rank = (x) => (x.l.kind === 'tip' ? 1 : 0);
  withD.sort((a, b) => rank(a) - rank(b) || (a.d ?? 1e9) - (b.d ?? 1e9));
  const nLit = lit.filter((l) => l.kind !== 'tip').length;
  $('cnt').textContent = nLit; $('cnt2').textContent = nLit;
  $('sortBy').textContent = lit.length && o ? `${o.label} 가까운 순 · 직선 거리` : '';
  // 달빛 골목 머리 한 줄(달빛야장 골목 6곳)
  const dal = $('dal');
  if (area.dalbit) { $('dalTx').textContent = `달빛야장 골목 · 달빛상품권은 17~24시에만 · 결제 전 가게에 확인`; dal.classList.remove('hidden'); } else dal.classList.add('hidden');
  drawCalm();
  const box = $('cards');
  if (!withD.length) {
    const nShop = shownStores().length;
    box.innerHTML = '';
    box.className = 'empty';
    box.innerHTML = `<b>${filter === 'all' ? '아직 켠 불이 없어요' : '고른 종류에는 켠 불이 없어요'}</b><span>${nShop ? `어두운 점 ${nShop.toLocaleString('ko-KR')}곳은 아직 불을 안 켠 실제 가게예요 · 눌러 보세요` : '이 골목 가게 자료를 불러오지 못했어요'}</span>`
      + `<div class="linkrow">${area.trial ? '<a href="/try">체험으로 불 켜 보기 ›</a>' : ''}<a href="/owner/start">사장님이세요? 1분 등록 ›</a></div>`;
    return;
  }
  box.className = 'cards';
  box.innerHTML = withD.slice(0, 30).map(({ l, s, d }) => {
    const nm = l.nm || (s ? [s.nm, s.br].filter(Boolean).join(' ') : '');
    const kindWord = [(s && (s.sc || s.ind)) || null, d != null ? metres(d) : null].filter(Boolean).join(' · ');
    let t;
    if (l.kind === 'tip') t = `손님 제보 ${l.tip_n || 1}명 · 확인 전`;
    else if (l.until) { const left = dayMin(l.until) - nowMin(now()); t = left <= 0 ? '마감 시각이 지났어요' : `${timeWords(l.until)}까지 · ${durWords(left)} 남음`; } else t = '불 켜짐';
    return `<button class="ncard${l.kind === 'tip' ? ' tip' : ''}${openId && openId === (l.store || l.id) ? ' on' : ''}" type="button" data-id="${esc(lightKey(l))}"><span class="n">${esc(nm)}</span><span class="k">${esc(kindWord || '가게')}</span><span class="t">${esc(t)}</span></button>`;
  }).join('');
}
$('cards').addEventListener('click', (e) => {
  const b = e.target.closest('.ncard');
  if (!b) return;
  const l = areaLights().find((x) => lightKey(x) === b.dataset.id);
  if (l) openCard(l, storeOf(l));
});

// ── 덜 붐비는 골목부터(기획안 '반드시' ③) · 같이 여는 날 ──
// 혼잡도 = 서울시 실시간 도시데이터의 실제 지금 값(시연 시계와 상관없음) · 없는 골목은 '실시간 값 없음'
const setAreas = (j) => { if (j && Array.isArray(j.areas)) apiAreas = new Map(j.areas.map((a) => [a.key, a])); };
const areaRows = () => AREAS.map((a) => {
  const parts = a.keys.map((k) => apiAreas.get(k)).filter(Boolean);
  return { key: a.key, a, n: allLights.filter((l) => a.keys.includes(l.area) && l.kind !== 'tip').length, congest: mergeCongest(parts.map((p) => p.congest)), promise: parts.map((p) => p.promise_today).find(Boolean) || null };
});
const lvTag = (c) => (c ? `<span class="lv lv${c.rank}">${esc(c.lvl)}</span>` : '<span class="lv lv0">실시간 값 없음</span>');
function drawCalm() {
  const rows = areaRows();
  const cur = rows.find((r) => r.key === area.key);
  const p = cur && cur.promise;
  $('prom').classList.toggle('hidden', !p);
  if (p) $('promTx').textContent = `오늘은 이 골목이 같이 여는 날 · ${p.count}곳 참여${p.demo ? ' · 시연' : ''}`;
  const b = $('calmBtn');
  if (!rows.some((r) => r.congest)) { b.classList.add('hidden'); return; }   // 혼잡도를 하나도 못 받으면 줄을 숨김
  const go = calmerThan(rows, area.key);
  b.innerHTML = `<span class="now">지금 ${lvTag(cur && cur.congest)}</span><span class="go">${go ? `더 여유로운 골목 · ${esc(go.a.label)}` : '덜 붐비는 골목부터 보기'} ›</span>`;
  b.classList.remove('hidden');
}

// ── 막차 띠 · 막차 판(lib/lasttrain-band.js · /api/lasttrain/table 응답 그대로) ──
// 기준 자리: 내 위치 → 현장 기준점(성수역) → 없으면 골목 대표역(띠 기본값)
const trainFrom = () => cardFrom();
function drawBand() { drawTrainBand($('tband'), table, trainFrom(), now()); }
function openTrain() {
  if (!table) return;
  $('trainH').textContent = `${area.label} 막차`;
  drawTrainSheet($('trainBody'), table, trainFrom(), now(), { fromLabel: cardFromLabel() });
  openSheet($('trainSheet'), { bg: $('bg') });
}
$('tband').addEventListener('click', openTrain);

// ── 지도 ──
function mountMap() {
  if (map) { map.destroy(); map = null; }
  const el = $('map');
  el.style.transform = '';
  const feats = ((geo && geo.features) || []).filter((f) => area.keys.includes(f.properties.key));
  const stations = table ? (table.stations || []).filter((s) => s.lat != null).map((s) => ({ name: s.name, lat: s.lat, lng: s.lng })) : [];
  const uniq = [...new Map(stations.map((s) => [s.name, s])).values()];
  const opts = {
    geojson: { type: 'FeatureCollection', features: feats },
    areaKey: area.keys, pad: 0.12, rules, now, zoom: 1.2,
    stores: shownStores(), lights: shownLights(), me: me || (atVenue ? VENUE : null),
    stations: uniq, ariaLabel: `${area.label} 밤 지도`,
    onTap: (it) => openCard(it.light, it.store),
  };
  if (!feats.length && area.center) { const c = area.center; opts.bounds = { s: c.lat - 0.004, n: c.lat + 0.004, w: c.lng - 0.005, e: c.lng + 0.005 }; delete opts.areaKey; }
  map = createSvgMap(el, opts);
}
function refreshMap() { if (map) map.update({ lights: shownLights(), stores: shownStores(), me: me || (atVenue ? VENUE : null) }); }

// ── 불빛 카드 ──
function openCard(light, store) {
  const sh = $('sheet');
  const s = store || (light ? storeOf(light) : null);
  if (!light && !s) return;
  closeSheet($('areaSheet'), true); closeSheet($('legend'), true); closeSheet($('trainSheet'), true); $('bg').classList.remove('show');
  renderLightCard(sh, {
    light, store: s, band: table, nowDate: now(), from: cardFrom(), fromLabel: cardFromLabel(), rules, howUrl: '/how', device: lightsUrl().split('device=')[1] || undefined,
    onClose: () => closeSheet(sh),
    onWalk: auto ? undefined : (w) => startWalk(w),   // [길 안내 시작] — 위치는 누른 뒤에만 묻고 이 휴대폰 안에서만 씀(무대 휴대폰 틀에서는 단추 없음)
    onReport: (act, res) => { if (res && res.ok && !res.dup) poll().catch(() => null); },   // 제보 불 · 확인 수가 지도 · 목록에 바로 보이게(카드의 고마워요 글은 그대로)
  });
  openId = (light && (light.store || light.id)) || (s && s.id) || null;
  if (light && map) map.select(lightKey(light));
  openSheet(sh, { onClose: () => { openId = null; if (map) map.select(null); $('map').style.transform = ''; $('strip').classList.remove('away'); document.body.classList.remove('card-open'); drawStrip(); } });
  $('strip').classList.add('away');
  document.body.classList.add('card-open');   // 넓은 화면(1280px~)에서 지도가 카드 칸만큼 비켜남(near.html 반응형)
  // 누른 불이 카드에 가리지 않게 지도를 위로 살짝 올림(다시 그리지 않고 옮기기만)
  requestAnimationFrame(() => {
    const p = light || s;
    if (!map || !p || p.lat == null) return;
    if (matchMedia('(min-width: 960px)').matches) { $('map').style.transform = ''; return; }   // 넓은 화면은 카드가 지도를 안 덮음
    const [, y] = map.project(p.lat, p.lng);
    const H = innerHeight, topH = document.querySelector('.top').offsetHeight, shH = sh.offsetHeight;
    const want = (topH + (H - shH)) / 2;
    const dy = Math.max(-shH + 40, Math.min(0, want - y));
    $('map').style.transform = dy ? `translateY(${Math.round(dy)}px)` : '';
  });
}
// 열려 있는 카드는 새 자료가 와도 그대로 두되, 불이 새로 켜졌거나 꺼졌으면 다시 그림
function refreshOpenCard() {
  if (!openId || !isOpen($('sheet')) || auto) return;
  const l = areaLights().find((x) => (x.store || x.id) === openId) || null;
  const had = $('sheet').querySelector('[data-act="open_ok"]') != null;
  if (!!(l && l.kind !== 'tip') !== had) openCard(l, byId.get(openId) || null);
}

// ── 골목 고르기 ──
async function setArea(a, opts = {}) {
  if (!a) return;
  area = a;
  $('areaName').textContent = a.label;
  if (!opts.keepUrl && !atVenue) NH.mem.set('near.area', a.key);
  closeSheet($('sheet'));
  const tk = a.trial ? 'seongsu_stn' : a.keys[0];
  if (!tableMemo.has(tk)) tableMemo.set(tk, await get('/api/lasttrain/table?area=' + encodeURIComponent(tk)));
  if (area !== a) return;   // 그 사이 다른 골목을 골랐으면 버림
  table = tableMemo.get(tk);
  mountMap(); drawBand(); drawStrip();
}
function drawAreaList() {
  const rows = lessCrowdedFirst(areaRows());
  const t = rows.map((r) => congestTime(r.congest)).find(Boolean);
  $('areaSrc').textContent = t ? `덜 붐비는 골목부터 · 혼잡도 = 서울시 실시간 도시데이터 ${t} 기준(실제 지금 값)` : '혼잡도를 아직 못 받았어요 · 불 많은 골목부터';
  $('areaList').innerHTML = rows.map(({ a, n, congest, promise }) => {
    return `<button type="button" data-k="${esc(a.key)}" class="${area && a.key === area.key ? 'on' : ''}"><span>${esc(a.label)}${a.trial ? '<span class="pill trial-t">체험</span>' : a.dalbit ? '<span class="pill dalbit">달빛야장</span>' : ''}${promise ? '<span class="pill lamp">같이 여는 날</span>' : ''}</span><small>${lvTag(congest)} 불 ${n}곳</small></button>`;
  }).join('');
}
const openAreas = () => { drawAreaList(); openSheet($('areaSheet'), { bg: $('bg') }); };
$('areaBtn').addEventListener('click', openAreas);
$('calmBtn').addEventListener('click', openAreas);
$('areaList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]');
  if (!b) return;
  closeSheet($('areaSheet'));
  setArea(areaByKey(b.dataset.k));
});
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeSheet(b.closest('.sheet'))));

// ── 종류 고르기 ──
$('row2').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  filter = b.dataset.f;
  document.querySelectorAll('#row2 [data-f]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  closeSheet($('sheet'));
  refreshMap(); drawStrip();
});

// ── 불빛 읽는 법 ──
let legendDrawn = false;
$('legendBtn').addEventListener('click', () => {
  if (!legendDrawn) { renderLegend($('legendBody'), rules || DEFAULT_RULES, {}); legendDrawn = true; }
  openSheet($('legend'), { bg: $('bg') });
});

// ── 내 근처(누를 때만 위치를 물음) ──
$('meBtn').addEventListener('click', () => {
  if (!navigator.geolocation) { say('이 브라우저는 위치를 못 받아요 · 골목을 골라 주세요'); return; }
  say('위치는 이 휴대폰에서만 거리 계산에 써요 · 서버로 보내지 않아요', 0);
  navigator.geolocation.getCurrentPosition((pos) => {
    me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    $('meBtn').classList.add('on');
    let best = null, bd = Infinity;
    for (const a of AREAS) { if (!a.center) continue; const d = distM(me, a.center); if (d < bd) { bd = d; best = a; } }
    if (best && bd <= NEAR_AREA_M) {
      say(`가장 가까운 골목 = ${best.label} · 직선 ${metres(bd)}`);
      if (best !== area) setArea(best); else { refreshMap(); drawBand(); drawStrip(); }
    } else {
      say(best ? `가까운 골목(${best.label})까지 직선 ${metres(bd)}예요 · ${area.label}을(를) 보여 드려요` : '가까운 골목을 못 찾았어요');
      refreshMap(); drawStrip();
    }
  }, () => {
    say(`위치를 못 받았어요 · ${area.label}을(를) 보여 드려요`);
  }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
});

// ── 불 다시 받기 ──
async function poll() {
  const j = await get(lightsUrl());
  if (!j) return;
  setNow(j.now);
  allLights = j.lights || []; setAreas(j);
  refreshMap(); drawBand(); refreshOpenCard();
  if (!isOpen($('sheet'))) drawStrip(); else { const n = shownLights().filter((l) => l.kind !== 'tip').length; $('cnt').textContent = n; $('cnt2').textContent = n; }
}

// ── 시작 ──
async function start() {
  const [cfg, lg, g, all, first] = await Promise.all([
    NH.config().catch(() => null), get('/api/legend'), get('/stage-data/areas-8.geojson'), get('/api/stores-all'), get(lightsUrl()),
  ]);
  legendRes = lg; rules = rulesOf(lg); geo = g;
  if (cfg) setNow(cfg.now);
  if (first) { setNow(first.now); allLights = first.lights || []; setAreas(first); }
  allStores = (all && all.stores) || [];
  byId = new Map(allStores.map((s) => [s.id, s]));
  AREAS = buildAreas(first);
  if (!AREAS.length) { $('cards').className = 'empty'; $('cards').innerHTML = '<b>지도를 불러오지 못했어요</b><span>잠시 뒤 새로고침해 주세요</span>'; return; }

  // 시연 시계가 켜져 있으면 보라 띠
  if (cfg && cfg.demo && cfg.demo.on) {
    const k = kst(new Date(cfg.demo.anchor_demo));
    $('demoBand').textContent = `시연 · ${k.mo}/${k.d}(${DOW[k.dow]}) ${k.h}:${String(k.m).padStart(2, '0')}부터 흐르는 시계`;
    $('demoBand').classList.remove('hidden');
  }

  // 처음 골목: 공유 주소의 가게 → ?area → ?at=venue 성수 → 지난번 고른 곳 → 건대
  const sharedStore = sharedId ? byId.get(sharedId) : null;
  const sharedLight = sharedId ? allLights.find((l) => l.store === sharedId || l.id === sharedId) : null;
  const firstArea = areaByKey((sharedStore && sharedStore.area) || (sharedLight && sharedLight.area))
    || areaByKey(NH.q('area')) || (atVenue ? areaByKey('seongsu') : null) || areaByKey(NH.mem.get('near.area', null)) || areaByKey('kondae') || AREAS[0];
  await setArea(firstArea, { keepUrl: true });

  if (sharedId) {
    if (sharedStore || sharedLight) openCard(sharedLight || null, sharedStore || null);
    else say('이 주소의 가게를 찾지 못했어요');
  }
  if (auto && !sharedId) {
    // 무대 휴대폰 틀: 0.5초 안 첫 카드 → 4초마다 다음 불(방금 켠 순)
    let i = 0;
    const lit = () => areaLights().filter((l) => l.kind !== 'tip').sort((a, b) => Date.parse(b.lit_at) - Date.parse(a.lit_at));
    const L0 = lit();
    if (L0.length) openCard(L0[0], storeOf(L0[0]));
    setInterval(() => { const L = lit(); if (!L.length) return; i = (i + 1) % Math.min(L.length, 8); openCard(L[i], storeOf(L[i])); }, 4000);
  }
  setInterval(poll, auto ? 3000 : 10000);
  setInterval(() => { drawBand(); if (!isOpen($('sheet'))) drawStrip(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.__nearReady = true;
}
start();
