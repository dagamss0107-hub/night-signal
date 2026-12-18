// 손님 화면(/near · /s/{가게번호}) — 밤 지도 + 불 켜진 가게 가까운 순 + 불빛 카드(반쪽 판)
// 주소: ?area=골목키 · ?at=venue(위치 안 묻고 성수역 기준) · ?auto=1(무대 휴대폰 틀 · 0.5초 안 첫 카드 → 4초마다 다음) · ?store=가게번호
// 위치는 [내 근처] · 카드의 [길 안내 시작](lib/walk.js)을 누를 때만 묻고, 이 휴대폰 안에서 거리 셈에만 씀(서버로 안 보냄)
// 아직 없는 API(404)는 조용히 넘기고 그 줄 · 띠를 숨김(지어낸 값 0)
import { createSvgMap, distM, boundsOf } from '/lib/svgmap.js';
import { renderLightCard, durWords, timeWords, walkMin } from '/lib/card.js';
import { renderLegend } from '/lib/legend.js';
import { rulesOf, dayMin, nowMin, kst, DEFAULT_RULES, areaGlowStep } from '/lib/light.js';
import { openSheet, closeSheet, isOpen } from '/lib/sheet.js';
import { drawBand as drawTrainBand, drawTrainSheet } from '/lib/lasttrain-band.js';
import { startWalk } from '/lib/walk.js';
import { kakaoLink, isMaskedName } from '/lib/shared/kakao-link.mjs';
import { lessCrowdedFirst, calmerThan, mergeCongest, congestTime } from '/lib/shared/area-order.mjs';

const NH = window.NH;
const Q = new URLSearchParams(location.search);
// 디자인 후보 보기(J33 · 12/18) — /near?look=a|b|c 일 때만 look/near-look.css · near-look.js 를 붙임 · 없으면 아무것도 안 함 · 실패해도 원래 화면 그대로
try {
  const LOOK = Q.get('look');
  if (/^[abc]$/.test(LOOK || '')) {
    document.documentElement.dataset.look = LOOK;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/look/near-look.css'; document.head.append(l);
    const s = document.createElement('script'); s.src = '/look/near-look.js'; s.defer = true; document.head.append(s);
  }
} catch { /* 후보 보기는 꾸밈일 뿐 */ }
const $ = (id) => document.getElementById(id);
const esc = NH.esc;
const VENUE = { lat: 37.544581, lng: 127.055961, label: '성수역' };   // 본선 장소 기준점(지하철 시간표의 성수역 좌표)
const SEONGSU = ['seongsu_stn', 'seongsu_cafe'];
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const LINE_COLOR = { 1: '#0052A4', 2: '#00A84D', 3: '#EF7C1C', 4: '#00A5DE', 5: '#996CAC', 6: '#CD7C2F', 7: '#747F00', 8: '#E6186C', 9: '#BDB092' };
const NEAR_AREA_M = 2500;   // [내 근처]: 이 거리 안에 골목이 있으면 그 골목으로 바꿈
const WIDE_MQ = '(min-width: 960px), (orientation: landscape) and (max-height: 520px) and (min-width: 640px)';   // near.html 왼쪽 칸 판과 같은 조건

// 위치 묻기가 끝나면 풀리는 약속 — 사용 방법 작은 판(guide.js)이 이것을 기다려 위치 창이 먼저 뜨게(처음부터 만들어 둠 · guide.js 가 일찍 읽어도 기다림)
let geoDone = () => {};
window.__nearGeo = new Promise((r) => { geoDone = r; });
setTimeout(() => geoDone(false), 20000);   // 화면이 중간에 멈춰도 사용 방법 판이 영영 안 뜨지 않게(20초 뒤엔 그냥 풀림)
// 새 판(V2 '등불 골목' · 12/18): <html data-skin="v2"> 일 때만 lib/near-skin.js 를 불러 머리줄 · 칩 · 등불 층 · 목록 카드 꼴을 바꿈(없으면 아무것도 안 함)
const SKIN = document.documentElement.dataset.skin === 'v2';
let skin = null;
const skinReady = SKIN ? import('/lib/near-skin.js').then((m) => { skin = m.initSkin({ onBig: goNearest, dust: () => (area ? shownStores() : []) }); }).catch(() => null) : null;   // 첫 그림부터 새 판으로(옛 꼴이 잠깐 비치지 않게)
const atVenue = Q.get('at') === 'venue';
const auto = Q.get('auto') === '1';
if (auto && $('homeBtn')) $('homeBtn').classList.add('hidden');   // 무대 휴대폰 틀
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
let openAt = null;         // 열린 카드의 가게 자리(지도를 카드 위로 올려 그 불이 보이게)
let focusAt = null;        // 체험 · 사장님 화면에서 내 불을 보러 온 때: 그 불 둘레로 지도를 맞춤(카드를 닫으면 골목 전체로)
let demoOn = false;        // 시연 시계가 켜져 있음(골목 빛 글에 '시연 불 포함')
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
// ── 자리 없는 불(목록에 없는 이름을 직접 적은 가게 · 서버 lat · lng = null · 12/18 사용성) — 그 골목 가운데 둘레에 놓음(noSpot 표시 · 거리 · 길 안내에는 안 씀) ──
// 자리 = 불 번호로 정해지는 열여섯 칸(45m 여덟 · 80m 여덟) 가운데 하나 → 다시 열어도 같은 자리 · 먼저 켠 불이 먼저 앉고, 겹치면 다음 빈 칸
function placeLights(list) {
  const taken = new Set();
  const spotless = list.filter((l) => l.lat == null && !(storeOf(l) && storeOf(l).lat != null)).sort((a, b) => (Date.parse(a.lit_at || 0) - Date.parse(b.lit_at || 0)) || (String(a.id) < String(b.id) ? -1 : 1));
  const at = new Map();
  for (const l of spotless) {
    const a = apiAreas.get(l.area), bb = boundsOf(geo, l.area);
    const c = a && Array.isArray(a.center) ? { lat: a.center[0], lng: a.center[1] } : bb ? { lat: (bb.s + bb.n) / 2, lng: (bb.w + bb.e) / 2 } : null;
    if (!c) continue;
    let h = 7; for (const ch of String(l.id || l.nm || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    let k = h % 16; for (let i = 0; i < 16 && taken.has(l.area + k); i++) k = (k + 1) % 16;
    taken.add(l.area + k);
    const m = k < 8 ? 45 : 80, t = (k % 8 + (k < 8 ? 0 : 0.5)) * Math.PI / 4;
    at.set(l, { lat: c.lat + (m * Math.cos(t)) / 110574, lng: c.lng + (m * Math.sin(t)) / (111320 * Math.cos(c.lat * Math.PI / 180)) });
  }
  return at.size ? list.map((l) => (at.has(l) ? { ...l, ...at.get(l), noSpot: true } : l)) : list;
}
// 서버 답에서 골목 · 불을 함께 받음(자리 없는 불은 골목 가운데 값이 있어야 해서 골목 먼저)
const takeLights = (j) => { setAreas(j); allLights = placeLights(j.lights || []); };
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
  // 건대 먼저 · 달빛야장 6곳 · 성수 2곳은 '성수역 · 카페거리' 하나로
  for (const k of ['kondae', ...keys.filter((x) => x !== 'kondae' && !SEONGSU.includes(x))]) {
    if (!keys.includes(k)) continue;
    const o = one(k);
    list.push({ ...o, keys: [k], trial: false });
  }
  if (SEONGSU.some((k) => keys.includes(k))) {
    list.push({ key: 'seongsu', keys: SEONGSU.filter((k) => keys.includes(k)), label: '성수역 · 카페거리', dalbit: null, trial: true, center: { lat: VENUE.lat, lng: VENUE.lng } });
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
// 받침 보고 을/를('현장 체험을' · '맛의거리를') · 한글이 아니면 '을'
function eulReul(w) {
  const c = String(w || '').trim().slice(-1).charCodeAt(0) - 0xAC00;
  return c >= 0 && c < 11172 && c % 28 === 0 ? '를' : '을';
}

// 받침 보고 예요/이에요('카페거리예요' · '사당오락 골목이에요')
const yeyo = (w) => (eulReul(w) === '를' ? '예요' : '이에요');

// ── 불 켜진 가게 수 — 첫 자료가 오기 전에는 '불러오는 중'(0곳은 진짜 0일 때만 · MUSE 12/18) ──
let lightsOk = null;   // null = 아직 · true = 받음 · false = 처음에 못 받음
function setCount(n) {
  $('cnt').textContent = lightsOk === false ? '?' : n;
  $('litTx').innerHTML = lightsOk === false ? '불 켜진 가게를 아직 못 불러왔어요 · 잠시 뒤 다시 받아요' : `불 켜진 가게 <b id="cnt2">${n}</b>곳`;
}

// ── 골목 빛(J9 · 12/18) — 같이 켠 수 = 지도에 보이는 불(제보 빼고 · 시연 시계면 시연 불 포함 · 종류 고르기와 상관없이)과 오늘 약속 참여 수 중 큰 쪽 ──
function glowCounts() {
  const c = {}; const prom = {};
  for (const l of allLights) if (l.kind !== 'tip' && l.area) c[l.area] = (c[l.area] || 0) + 1;
  for (const [k, a] of apiAreas) { const p = a && a.promise_today; if (p && Number(p.count) > (c[k] || 0)) { c[k] = Number(p.count); prom[k] = true; } }
  Object.defineProperty(c, 'prom', { value: prom, enumerable: false });   // 약속 수가 더 커서 그 수로 센 골목(글에 '같이 열기로 한 n곳')
  return c;
}
// 골목 묶음(성수 = 두 골목) 가운데 같이 켠 수가 가장 많은 골목 기준 → {step, next, n, prom}
function glowOf(a, c = glowCounts()) {
  let best = null;
  for (const k of a.keys) { const n = c[k] || 0; if (!best || n > best.n) best = { ...areaGlowStep(n, rules), n, prom: !!(c.prom && c.prom[k]) }; }
  return best || { step: 0, next: 0, n: 0, prom: false };
}
function drawGlowTx() {
  const el = $('glowTx');
  if (!el || !area) return;
  const g = glowOf(area);
  if (!g.step && !g.next) { el.classList.add('hidden'); return; }   // 골목 빛이 꺼져 있음(areaGlow.on=false)
  el.textContent = !g.step ? `${g.next}곳 더 켜지면 골목 빛이 켜져요`
    : `골목 빛 ${g.step}단계` + (g.prom ? ` · 같이 열기로 한 ${g.n}곳` : g.next ? ` · ${g.next}곳 더 켜지면 더 밝아져요` : ' · 가장 밝아요') + (demoOn ? ' · 시연' : '');
  el.classList.toggle('on', g.step > 0);
  el.classList.remove('hidden');
}

// ── 지금 골목의 불 · 가게 ──
const areaLights = () => allLights.filter((l) => area.keys.includes(l.area));
const areaStores = () => allStores.filter((s) => area.keys.includes(s.area));
const shownLights = () => areaLights().filter((l) => pass(storeOf(l), l));
const shownStores = () => (filter === 'all' ? areaStores() : areaStores().filter((s) => pass(s, null)));

function drawStrip() {
  const lit = shownLights();
  const o = origin();
  const withD = lit.map((l) => { const s = storeOf(l) || l; return { l, s: storeOf(l), d: o && s.lat != null && !l.noSpot ? distM(o, s) : null }; });   // 자리 없는 불은 거리를 지어내지 않음
  const rank = (x) => (x.l.kind === 'tip' ? 1 : 0);
  withD.sort((a, b) => rank(a) - rank(b) || (a.d ?? 1e9) - (b.d ?? 1e9));
  const nLit = lit.filter((l) => l.kind !== 'tip').length;
  setCount(nLit);
  drawGlowTx();
  $('sortBy').textContent = lit.length && o ? `${o.label} 가까운 순 · 직선 거리` : '';
  // 달빛 골목 머리 한 줄(달빛야장 골목 6곳)
  const dal = $('dal');
  if (area.dalbit) { $('dalTx').textContent = `달빛야장 골목 · 달빛상품권은 17~24시에만 · 결제 전 가게에 확인`; dal.classList.remove('hidden'); } else dal.classList.add('hidden');
  drawCalm();
  if (SKIN) { drawBoardV2(withD); return; }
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
    const kindWord = [(s && (s.sc || s.ind)) || null, d != null ? metres(d) : null, l.noSpot ? '직접 적은 가게' : null].filter(Boolean).join(' · ');
    // 체험 불 · 테스트 매장 불(J44)은 목록에서도 실제 매장 불과 구분(가게 이름 앞이 아니라 둘째 줄 맨 앞 딱지)
    const tag = l.kind === 'trial' ? '체험' : l.kind === 'real' && l.test ? '테스트 매장' : '';
    let t;
    if (l.kind === 'tip') t = `손님 제보 ${l.tip_n || 1}명 · 확인 전`;
    else if (l.until) { const left = dayMin(l.until) - nowMin(now()); t = left <= 0 ? '마감 시각이 지났어요' : `${timeWords(l.until)}까지 · ${durWords(left)} 남음`; } else t = '불 켜짐';
    return `<button class="ncard${l.kind === 'tip' ? ' tip' : ''}${openId && openId === (l.store || l.id) ? ' on' : ''}" type="button" data-id="${esc(lightKey(l))}"><span class="n">${esc(nm)}</span><span class="k">${tag ? `<em class="kt">${tag}</em> · ` : ''}${esc(kindWord || '가게')}</span><span class="t">${esc(t)}</span></button>`;
  }).join('');
}
// 새 판(통과본 04) 골목길 판 + 지도 불 층에 넘길 자료 — 그리는 일은 lib/near-skin.js · 흐림 = 곧 닫음 · 닫혀 있었다는 제보(뜻은 light-rules.json 그대로)
function drawBoardV2(withD) {
  if (!skin) return;
  const my = auto ? null : myLight();
  const soon = ((rules && rules.states) || []).find((x) => x.id === 'closingSoon'); const soonMin = (soon && soon.params && soon.params.minutes) || 30;
  const rows = [], items = []; const hr = kst(now()).h;
  for (const { l, s, d } of withD.slice(0, 30)) {
    const tip = l.kind === 'tip';
    const name = l.nm || (s ? [s.nm, s.br].filter(Boolean).join(' ') : '') || '가게';
    const left = l.until ? dayMin(l.until) - nowMin(now()) : null;
    const till = tip ? '손님 제보, 확인 전' : left == null ? '불 켜짐' : left <= 0 ? '마감 시각이 지났어요' : `${timeWords(l.until)}까지`;
    const dim = !!(l.flags && l.flags.reported) || (left != null && left <= soonMin);
    const tag = l.kind === 'seed' ? '시연' : l.kind === 'trial' ? '체험' : l.kind === 'real' && l.test ? '테스트 매장' : '';
    // 상품권 표시(결정 25 · 가게 단위): 온누리 = 공식 명단과 맞은 가게, 사장님 표시만 있으면 '확인 전' · 달빛 = 17~24시에만 · '결제 전 가게에 확인'은 카드에
    const fl = l.flags || {}; const ov = fl.onnuri !== undefined ? fl.onnuri : s && s.onnuri, dv = fl.dalbit !== undefined ? fl.dalbit : s && s.dalbit;
    const gifts = []; if (!tip) { if (ov === true || ov === 'match') gifts.push('온누리'); else if (ov === 'owner') gifts.push('온누리상품권(확인 전)'); if ((dv === true || dv === 'match' || dv === 'owner') && hr >= 17 && hr < 24) gifts.push('달빛'); }
    rows.push({ id: lightKey(l), store: l.store || l.id, name, till, dim, tip, tag, gift: gifts.length ? (/\)$/.test(gifts[gifts.length - 1]) ? gifts.join(', ') : `${gifts.join(', ')}상품권`) : '', walk: me && d != null ? walkMin(d) : null });
    const lat = l.lat ?? (s && s.lat), lng = l.lng ?? (s && s.lng);
    if (!tip && lat != null && lng != null) items.push({ id: String(l.store || l.id), name, until: left > 0 ? till : '', lat, lng, mark: !!tag, dim, late: !!l.until && dayMin(l.until) >= 1440, bright: fl.firstN > 0 || !!fl.weekStar, mine: !!(my && l === my) });
  }
  const o = origin();
  skin.board({ rows, n: withD.filter((x) => x.l.kind !== 'tip').length, ok: lightsOk, prom: !$('prom').classList.contains('hidden'), label: o ? o.label : '', hasMe: !!me,
    others: allLights.some((l) => l.kind !== 'tip' && !area.keys.includes(l.area)), filter, nShop: shownStores().length, trialArea: area.trial, openId });
  skin.render(items);
}
$('cards').addEventListener('click', (e) => {
  const b = e.target.closest('.ncard');
  if (!b) return;
  const l = areaLights().find((x) => lightKey(x) === b.dataset.id);
  if (!l) return;
  openCard(l, storeOf(l));
});
// ── 덜 붐비는 골목부터(기획안 '반드시' ③) · 같이 여는 날 ──
// 혼잡도 = 서울시 실시간 도시데이터의 실제 지금 값(시연 시계와 상관없음) · 없는 골목은 '실시간 값 없음'
const setAreas = (j) => { if (j && Array.isArray(j.areas)) apiAreas = new Map(j.areas.map((a) => [a.key, a])); };
const areaRows = () => AREAS.map((a) => {
  const parts = a.keys.map((k) => apiAreas.get(k)).filter(Boolean);
  return { key: a.key, a, n: allLights.filter((l) => a.keys.includes(l.area) && l.kind !== 'tip').length, congest: mergeCongest(parts.map((p) => p.congest)), promise: parts.map((p) => p.promise_today).find(Boolean) || null, glow: glowOf(a).step };
});
const lvTag = (c) => (c ? `<span class="lv lv${c.rank}">${esc(c.lvl)}</span>` : '<span class="lv lv0">실시간 값 없음</span>');
function drawCalm() {
  const rows = areaRows();
  const cur = rows.find((r) => r.key === area.key);
  const p = cur && cur.promise;
  $('prom').classList.toggle('hidden', !p);
  // 상인회 화면의 '참여 n곳'과 지도의 '불 켜진 가게 n곳'이 다른 숫자로 보이지 않게 둘을 한 줄에(둘 다 화면에 있는 값 · 겹치는 가게는 셈하지 않음)
  if (p) $('promTx').textContent = `오늘은 같이 여는 날 · 약속한 가게 ${p.count}곳 · 지금 켜진 불 ${cur ? cur.n : 0}곳${p.demo ? ' · 시연' : ''}`;
  const b = $('calmBtn');
  if (!rows.some((r) => r.congest)) { b.classList.add('hidden'); return; }   // 혼잡도를 하나도 못 받으면 줄을 숨김
  const go = calmerThan(rows, area.key);
  if (SKIN) { b.innerHTML = `<span class="now">${cur && cur.congest ? `지금 ${esc(cur.congest.lvl)}` : ''}</span><span class="go">덜 붐비는 골목부터</span>`; b.classList.remove('hidden'); return; }   // 새 판: 신호등 색 점 없이 글로만(초록 · 노랑 · 빨강은 사장님 신호에만)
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
  openSheet($('trainSheet'), { bg: $('bg'), history: !auto });
}
$('tband').addEventListener('click', openTrain);

// ── 내 불 찾기(12/18 사용성) — 내가 켠 체험 불 · 테스트 매장 불에 보라 고리 한 번 + '내 체험 불' · '내 가게 불' 이름표(확인된 진짜 가게 불이면 보라를 쓰지 않음) · 역 이름 · 내 위치 점보다 위 · 실제 매장 불보다 밝게 하지는 않음(번짐 없음) ──
const isMine = (l) => !!(l.flags && l.flags.mine) && (l.kind === 'trial' || l.kind === 'real');
const isOpen1 = (l) => !!openId && (l.store || l.id) === openId;
const myLight = () => shownLights().filter(isMine).sort((a, b) => (isOpen1(b) - isOpen1(a)) || Date.parse(b.lit_at || 0) - Date.parse(a.lit_at || 0))[0] || null;   // 카드를 연 불 → 가장 나중에 켠 불
// 지도에 넘기는 불: 이름표를 붙이는 내 불에는 지도 그림의 '내 가게' 글을 안 붙임(같은 말 두 번)
const mapLights = () => { const my = auto ? null : myLight(); return shownLights().map((l) => (isMine(l) && (l.kind === 'trial' || l === my) ? { ...l, flags: { ...l.flags, mine: false } } : l)); };
let markedId = null;       // 고리를 이미 한 번 퍼뜨린 불
function markMine() {
  const box = map && map.el.querySelector('.nm-labels');
  if (!box) return;
  let m = box.querySelector('.mytrial');
  const l = auto ? null : myLight();
  const s = l && (l.lat != null ? l : storeOf(l));
  if (!s || s.lat == null) { if (m) m.remove(); return; }
  if (!m) { m = document.createElement('div'); m.className = 'mytrial'; m.setAttribute('aria-hidden', 'true'); m.innerHTML = '<i></i><b></b>'; }
  m.lastChild.textContent = l.kind === 'trial' ? '내 체험 불' : '내 가게 불';
  m.classList.toggle('sure', l.kind === 'real' && !l.test);   // 확인된 진짜 가게 = 보라 대신 등불색
  const id = lightKey(l);
  m.classList.toggle('once', markedId !== id || m.classList.contains('once')); markedId = id;
  const [x, y] = map.project(s.lat, s.lng); const { W } = map.size();
  m.style.left = `${x.toFixed(1)}px`; m.style.top = `${y.toFixed(1)}px`;
  m.style.setProperty('--shift', `${(Math.max(50, Math.min(W - 50, x)) - x).toFixed(1)}px`);   // 판 가장자리에서 이름표가 잘리지 않게
  box.append(m);   // 늘 맨 뒤(역 이름보다 위)
}
// 카드를 연 가게의 불이 카드 · 위 띠에 가리지 않게 지도를 위아래로 옮김(다시 그리지 않고 옮기기만)
function liftMap() {
  const el = $('map'), sh = $('sheet');
  if (skin) skin.lift(openId && isOpen(sh) && !matchMedia(WIDE_MQ).matches ? sh.offsetHeight : 0);   // 새 판 골목길 판: 누른 가게 간판이 카드 위에 남게
  if (!map || !openAt || openAt.lat == null || !isOpen(sh) || matchMedia(WIDE_MQ).matches) { el.style.transform = ''; if (skin && skin.clash) skin.clash(); return; }   // 넓은 화면 · 휴대폰 가로는 카드가 지도를 안 덮음(near.html 반응형과 같은 조건)
  const [, y] = map.project(openAt.lat, openAt.lng);
  const H = innerHeight, topH = document.querySelector('.top').offsetHeight, shH = sh.offsetHeight;
  const want = (topH + (H - shH)) / 2;
  const dy = Math.max(-shH + 40, Math.min(0, want - y - el.offsetTop));
  el.style.transform = dy ? `translateY(${Math.round(dy)}px)` : '';
  if (skin && skin.clash) skin.clash();
}
// 지도가 스스로 다시 그린 뒤(칸 크기 · 길 받음) 위에 얹은 것들을 다시 맞춤
function afterMap() { if (!map) return; markMine(); if (skin) skin.redraw(); liftMap(); }
if (typeof ResizeObserver === 'function') new ResizeObserver(() => requestAnimationFrame(afterMap)).observe($('map'));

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
    stores: shownStores(), lights: mapLights(), me: me || (atVenue ? VENUE : null), glowCounts: glowCounts(),
    stations: uniq, ariaLabel: `${area.label} 밤 지도`,
    onTap: (it) => openCard(it.light, it.store),
    inset: mapInset,
    fitPoints: refStation() ? [refStation()] : [],   // 골목 대표역이 골목 밖에 있어도 판 안에(사당1동 = 사당역)
  };
  if (!feats.length && area.center) { const c = area.center; opts.bounds = { s: c.lat - 0.004, n: c.lat + 0.004, w: c.lng - 0.005, e: c.lng + 0.005 }; delete opts.areaKey; }
  // 밤 지도: 골목 전체 대신 켜진 불에 맞춤(불이 적은 골목도 비어 보이지 않게 · 가장 좁을 때 약 330m)
  if (document.documentElement.classList.contains('v4-night') && !matchMedia(WIDE_MQ).matches) {
    const pts = mapLights().filter((l) => l.kind !== 'tip').map((l) => (l.lat != null ? l : storeOf(l))).filter((p) => p && p.lat != null);
    if (pts.length) {
      const la = pts.map((p) => p.lat), ln = pts.map((p) => p.lng); const b = { s: Math.min(...la), n: Math.max(...la), w: Math.min(...ln), e: Math.max(...ln) };
      const gy = Math.max(0, 0.003 - (b.n - b.s)) / 2, gx = Math.max(0, 0.0042 - (b.e - b.w)) / 2;
      opts.bounds = { s: b.s - gy, n: b.n + gy, w: b.w - gx, e: b.e + gx }; opts.pad = 0.06; opts.fitPoints = [];
    }
  }
  if (focusAt) { const c = focusAt; opts.bounds = { s: c.lat - 0.0016, n: c.lat + 0.0016, w: c.lng - 0.0016, e: c.lng + 0.0016 }; opts.fitPoints = []; opts.pad = 0; }   // 둘레 약 180m
  map = createSvgMap(el, opts);
  markMine();
  if (skin) skin.attach(map);
  liftMap();
}
// 지도를 덮는 위 띠 · 아래 목록 높이(휴대폰 세로만 · 넓은 화면 · 가로는 왼쪽 칸이라 0) — 골목을 그 사이에 맞춤(J9-다)
function mapInset() {
  if (matchMedia(WIDE_MQ).matches) return { top: 0, bottom: 0 };
  if (document.documentElement.classList.contains('v4-night')) return { top: 56, bottom: 34 };   // 밤 지도 칸: 지도가 제 칸을 가짐 · 위 = 골목 이름 줄 · 아래 = 어두워지며 글로 이어지는 자리
  const top = document.querySelector('.top');
  const st = $('strip');
  return { top: top ? top.offsetHeight : 0, bottom: st ? Math.max(0, st.offsetHeight - (SKIN ? 0 : 20)) : 0 };   // 목록 위 20px = 투명하게 번지는 띠(새 판 V2 는 한지 판이 위부터 꽉 차서 0)
}
// 위 띠 · 아래 목록 높이가 바뀌면(골목 바꿈 · 카드 줄 · 약속 줄) 지도를 다시 맞춤 — 8px 넘게 바뀔 때만
let lastInset = '';
if (typeof ResizeObserver === 'function') {
  const ro = new ResizeObserver(() => {
    const v = mapInset(); const k = `${Math.round(v.top / 8)}:${Math.round(v.bottom / 8)}`;
    if (k === lastInset) return;
    const first = !lastInset; lastInset = k;
    if (!first && map) { map.redraw(); afterMap(); }
  });
  ro.observe(document.querySelector('.top')); ro.observe($('strip'));
}
// 길 · 장소 이름(OSM · stage-data/streets/<골목키>.json) — 골목을 고를 때 그 골목 것만 받음 · 없으면 지금 판 그대로(12/18 다감님 "어딘지 정도는 알아 볼 수 있어야")
// 12/18 조종석이 '1 은은'으로 고름 · ?st=0 = 끔(인터넷 없는 시험) · 2 또렷 · 3 장소 위주는 견주기용으로 남김
const ST = { 1: { op: .55, names: 4, pois: 6 }, 2: { op: .95, mw: '3px', names: 6, pois: 6, name: '#b3bdd8' }, 3: { op: .6, names: 0, pois: 8 } };
const stKey = Q.get('st') ?? '1';
const streetMemo = new Map();
async function loadStreets(a) {
  if (!ST[stKey]) return null;
  const parts = await Promise.all(a.keys.map((k) => { if (!streetMemo.has(k)) streetMemo.set(k, get('/stage-data/streets/' + encodeURIComponent(k) + '.json')); return streetMemo.get(k); }));
  const ok = parts.filter((p) => p && Array.isArray(p.ways) && p.ways.length);   // 받지 못한 골목(빈 파일)은 뺌
  return ok.length ? { ways: ok.flatMap((p) => p.ways), pois: ok.flatMap((p) => p.pois || []) } : null;
}
function applyStreets(a) {
  const v = ST[stKey];
  if (!v) return;
  const el = $('map');
  el.style.setProperty('--st-op', v.op); if (v.mw) el.style.setProperty('--st-mw', v.mw); if (v.name) el.style.setProperty('--st-name', v.name);
  loadStreets(a).then((st) => { if (skin && skin.streets && area === a) skin.streets(st); if (st && area === a && map) { map.update({ streets: st, streetOpts: { names: v.names, pois: v.pois } }); afterMap(); } });
}
function refreshMap() { if (map) { map.update({ lights: mapLights(), stores: shownStores(), me: me || (atVenue ? VENUE : null), glowCounts: glowCounts() }); markMine(); } }

// ── 초대(J31 · 12/18 다감님 "고객이 많을수록 사장님들은 저절로 쓰게 되는 구조") ──
// 링크 = POST /api/invite {kind:'guest', vid, area, store?} 가 준 url(…/near?inv=코드&area=골목) · 서버가 없거나 안 되면 inv 없이 그 골목 주소(공유는 됨)
// 위치 값은 링크에 안 실음 · 가게 이름은 카드에 보이는 이름 그대로(가린 시연 불은 가린 이름표) · vid = guide.js 와 같은 localStorage 'nh.vid'(22자)
function myVid() {
  const make = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; let s = ''; const r = new Uint32Array(22); crypto.getRandomValues(r); for (const x of r) s += c[x % c.length]; return s; };
  try { let v = localStorage.getItem('nh.vid'); if (!/^[A-Za-z0-9]{22}$/.test(v || '')) { v = make(); localStorage.setItem('nh.vid', v); } return v; } catch { return null; }
}
async function inviteUrl(areaKey, storeId) {
  let url = null;
  const vid = myVid();
  if (vid) {
    try {
      const r = await fetch('/api/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'guest', vid, area: areaKey }) });
      if (r.ok) { const k = await r.json(); if (k && typeof k.url === 'string' && /^https?:\/\//.test(k.url)) url = k.url; }
    } catch { /* 서버가 없으면 그냥 골목 주소 */ }
  }
  if (!url) url = `${location.origin}/near?area=${encodeURIComponent(areaKey)}`;
  if (storeId && !/[?&]store=/.test(url)) url += (url.includes('?') ? '&' : '?') + 'store=' + encodeURIComponent(storeId);   // 받은 사람에게 그 가게 카드가 바로 열림
  return url;
}
async function shareInvite({ areaKey, areaLabel, name, storeId }) {
  const url = await inviteUrl(areaKey, storeId);
  const text = name ? `지금 ${areaLabel}에 불 켜진 가게가 있어요 — ${name} · 밤장사 신호등` : `지금 ${areaLabel}에 불 켜진 가게가 있어요 · 밤장사 신호등`;
  if (navigator.share) {
    try { await navigator.share({ title: '밤장사 신호등', text, url }); return '보냈어요 · 친구가 들어오면 골목 사장님들께 손님 수로 보여요'; }
    catch (e) { if (e && e.name === 'AbortError') return ''; }
  }
  try { await navigator.clipboard.writeText(`${text} ${url}`); return '링크를 복사했어요 · 카톡 · 문자에 붙여 넣어 보내세요'; } catch { /* 복사도 못 하면 주소를 보여 줌 */ }
  return `이 주소를 보내 주세요 · ${url}`;
}
// 내가 보낸 링크로 들어온 분(0 이면 숨김 · 서버가 없으면 숨김)
async function drawInvN() {
  const el = $('invN');
  const vid = (() => { try { return localStorage.getItem('nh.vid'); } catch { return null; } })();
  if (!el || auto || !/^[A-Za-z0-9]{22}$/.test(vid || '')) return;
  const k = await get('/api/invite/stats?vid=' + encodeURIComponent(vid));
  const n = k && Number(k.visits ?? k.n);   // 서버 꼴 = {ok, code, visits}
  if (n > 0) { el.textContent = `내가 보낸 링크로 들어온 분 ${n}명`; el.classList.remove('hidden'); } else el.classList.add('hidden');
}

// ── 불빛 카드 ──
function openCard(light, store) {
  const sh = $('sheet');
  const s = store || (light ? storeOf(light) : null);
  if (!light && !s) return;
  closeSheet($('areaSheet'), true); closeSheet($('legend'), true); closeSheet($('trainSheet'), true); $('bg').classList.remove('show');
  renderLightCard(sh, {
    light, store: s, band: table, nowDate: now(), from: cardFrom(), fromLabel: cardFromLabel(), rules, howUrl: '/how', device: lightsUrl().split('device=')[1] || undefined,
    onClose: () => closeSheet(sh),
    onWalk: auto ? undefined : (w) => startWalk(w),
    onShare: auto ? undefined : ({ store: st, name }) => shareInvite({ areaKey: area.key, areaLabel: area.label, name, storeId: st && st.id }).then((m) => { drawInvN(); return m; }),   // [친구에게 보내기](J31)   // [길 안내 시작] — 위치는 누른 뒤에만 묻고 이 휴대폰 안에서만 씀(무대 휴대폰 틀에서는 단추 없음)
    onReport: (act, res) => { if (res && res.ok && !res.dup) poll().catch(() => null); },   // 제보 불 · 확인 수가 지도 · 목록에 바로 보이게(카드의 고마워요 글은 그대로)
  });
  openId = (light && (light.store || light.id)) || (s && s.id) || null;
  openAt = light && light.lat != null ? { lat: light.lat, lng: light.lng } : s && s.lat != null ? { lat: s.lat, lng: s.lng } : null;
  if (light && map) map.select(lightKey(light));
  if (skin) skin.pick(light ? openId : null);
  openSheet(sh, { history: !auto, onClose: () => { openId = null; openAt = null; if (focusAt) { focusAt = null; document.body.classList.remove('arrive'); mountMap(); applyStreets(area); } if (map) map.select(null); if (skin) skin.pick(null); $('map').style.transform = ''; if (skin && skin.clash) skin.clash(); $('strip').classList.remove('away'); document.body.classList.remove('card-open'); drawStrip(); } });
  $('strip').classList.add('away');
  document.body.classList.add('card-open');   // 넓은 화면(1280px~)에서 지도가 카드 칸만큼 비켜남(near.html 반응형)
  // 누른 불이 카드에 가리지 않게 지도를 위로 살짝 올림(다시 그리지 않고 옮기기만)
  requestAnimationFrame(liftMap);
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
  $('playBtn').href = '/play?area=' + encodeURIComponent(a.key);   // 미니게임은 지금 고른 골목에서
  if (!opts.keepUrl && !atVenue) NH.mem.set('near.area', a.key);
  closeSheet($('sheet'));
  const tk = a.trial ? 'seongsu_stn' : a.keys[0];
  if (!tableMemo.has(tk)) tableMemo.set(tk, await get('/api/lasttrain/table?area=' + encodeURIComponent(tk)));
  if (area !== a) return;   // 그 사이 다른 골목을 골랐으면 버림
  table = tableMemo.get(tk);
  mountMap(); drawBand(); drawStrip(); applyStreets(a);
}
function drawAreaList() {
  const rows = lessCrowdedFirst(areaRows());
  const t = rows.map((r) => congestTime(r.congest)).find(Boolean);
  $('areaSrc').textContent = t ? `덜 붐비는 골목부터 · 혼잡도 = 서울시 실시간 도시데이터 ${t} 기준(실제 지금 값)` : '혼잡도를 아직 못 받았어요 · 불 많은 골목부터';
  if (SKIN) {   // 새 판: 딱지 대신 이름 아래 작은 글 한 줄
    $('areaSrc').textContent = t ? `덜 붐비는 골목부터예요. ${t}에 받은 서울시 실시간 혼잡도예요` : '혼잡도를 아직 못 받아서 불 많은 골목부터예요';
    $('areaList').innerHTML = rows.map(({ a, n, congest, promise }) => {
      const s = [promise ? '오늘은 같이 여는 날' : '', a.trial ? '현장 체험 골목' : a.dalbit ? '달빛야장 골목' : ''].filter(Boolean).join(', ');
      return `<button type="button" data-k="${esc(a.key)}" class="${area && a.key === area.key ? 'on' : ''}"><span><b>${esc(a.label)}</b>${s ? `<em>${s}</em>` : ''}</span><small>${congest ? esc(congest.lvl) : '혼잡도 없음'}<br>${n ? `${n}곳 열림` : '아직 조용해요'}</small></button>`;
    }).join('');
    return;
  }
  $('areaList').innerHTML = rows.map(({ a, n, congest, promise, glow }) => {
    return `<button type="button" data-k="${esc(a.key)}" class="${area && a.key === area.key ? 'on' : ''}"><span>${esc(a.label)}${a.trial ? '<span class="pill trial-t">체험</span>' : a.dalbit ? '<span class="pill dalbit">달빛야장</span>' : ''}${promise ? '<span class="pill lamp">같이 여는 날</span>' : ''}${glow ? `<span class="pill glow-t">골목 빛 ${glow}단계</span>` : ''}</span><small>${lvTag(congest)} 불 ${n}곳</small></button>`;
  }).join('');
}
const openAreas = () => { drawAreaList(); openSheet($('areaSheet'), { bg: $('bg'), history: !auto }); };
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
  if (!legendDrawn) { if (skin) skin.legend($('legendBody'), rules || DEFAULT_RULES); else renderLegend($('legendBody'), rules || DEFAULT_RULES, { short: true }); legendDrawn = true; }   // 새 판(V2)은 지도에 그리는 등불 꼴 그대로
  openSheet($('legend'), { bg: $('bg'), history: !auto });
});

// ── 내 근처 — [내 근처]를 누를 때 + 처음 열 때 한 번 저절로(12/18 다감님 "시연화면에서 손님으로 보면 위치 정보 동의 바로 · 내 근처 누르기 전에") ──
// 위치는 이 휴대폰 안에서 거리 계산에만 씀(서버로 보내지 않음 · 지금 원칙 그대로)
function locate(autoAsk) {
  if (!navigator.geolocation) { if (!autoAsk) say('이 브라우저는 위치를 못 받아요 · 골목을 골라 주세요'); return Promise.resolve(false); }
  say('위치는 이 휴대폰에서만 거리 계산에 써요 · 서버로 보내지 않아요', 0);
  return new Promise((done) => {
    navigator.geolocation.getCurrentPosition((pos) => {
      me = { lat: pos.coords.latitude, lng: pos.coords.longitude }; meAt = Date.now();
      $('meBtn').classList.add('on');
      let best = null, bd = Infinity;
      for (const a of AREAS) { if (!a.center) continue; const d = distM(me, a.center); if (d < bd) { bd = d; best = a; } }
      if (best && bd <= NEAR_AREA_M) {
        say(SKIN ? `가장 가까운 골목은 ${best.label}${yeyo(best.label)}` : `가장 가까운 골목 = ${best.label} · 직선 ${metres(bd)}`);
        if (best !== area) setArea(best); else { refreshMap(); drawBand(); drawStrip(); }
      } else {
        say(best && SKIN ? `가장 가까운 ${best.label}까지 직선 ${metres(bd)}예요` : best ? `가까운 골목(${best.label})까지 직선 ${metres(bd)}예요 · ${area.label}${eulReul(area.label)} 보여 드려요` : '가까운 골목을 못 찾았어요');
        refreshMap(); drawStrip();
      }
      done(true);
    }, () => {
      say(SKIN ? '위치를 켜면 가까운 골목부터 보여 드려요' : autoAsk ? `위치 없이 ${area.label}${eulReul(area.label)} 보여 드려요 · [내 근처]로 다시 물을 수 있어요` : `위치를 못 받았어요 · ${area.label}${eulReul(area.label)} 보여 드려요`);
      done(false);
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  });
}
$('meBtn').addEventListener('click', () => { locate(false); });
// 새 판의 하나뿐인 큰 단추 [가장 가까운 골목으로 가기] — 누르면 꼭 다음 화면이 열림(12/18 사용성: 이미 가장 가까운 골목이면 아무 일도 안 일어나던 것)
//   다른 골목이 더 가까우면 그 골목으로(멀어도) · 이미 그 골목이면 가장 가까운 가게 카드 · 켜진 가게가 없거나 위치가 없으면 '어느 골목을 볼까요' 판
let meAt = 0;   // 위치를 받은 때(2분 안이면 다시 묻지 않고 바로)
async function goNearest() {
  const before = area;
  if (!(me && Date.now() - meAt < 120000) && !(await locate(false))) { openAreas(); return; }
  let best = null, bd = Infinity;
  for (const a of AREAS) { if (!a.center) continue; const d = distM(me, a.center); if (d < bd) { bd = d; best = a; } }
  if (best && best !== area) { setArea(best); say(`가장 가까운 골목은 ${best.label}${yeyo(best.label)}`); return; }
  if (area !== before) return;   // 위치를 받으면서 이미 그 골목으로 옮겨 감
  const first = $('cards').querySelector('.ncard:not(.tip)');
  if (first) first.click(); else openAreas();
}
// 처음 열 때 한 번: 골목 · 가게를 짚은 주소(?area= · /s/가게) · 무대 휴대폰 틀(auto=1) · iframe(촬영 도구) · ?nogeo=1(점검 · 촬영 · 자동 시연 도구)은 묻지 않음
// 이미 거절했으면(Permissions API = denied) 다시 묻지 않음 · 아이폰 사파리처럼 그 API 가 약하면 이 탭(세션)에서 한 번만
async function autoLocate() {
  if (NH.q('area') || auto || sharedId || window.parent !== window || Q.get('nogeo') === '1') return false;
  try { if (sessionStorage.getItem('nh.geoAsked')) return false; sessionStorage.setItem('nh.geoAsked', '1'); } catch { /* 저장 못 하면 그냥 한 번 물음 */ }
  try {
    if (navigator.permissions && navigator.permissions.query) {
      const st = await navigator.permissions.query({ name: 'geolocation' });
      if (st.state === 'denied') return false;
    }
  } catch { /* API 없음 → 그냥 물음 */ }
  return locate(true);
}

// ── 불 다시 받기 ──
async function poll() {
  const j = await get(lightsUrl());
  if (!j) return;
  lightsOk = true;
  setNow(j.now);
  takeLights(j);
  refreshMap(); drawBand(); refreshOpenCard();
  if (!isOpen($('sheet'))) drawStrip(); else { setCount(shownLights().filter((l) => l.kind !== 'tip').length); drawGlowTx(); }
}

// ── 시작 ──
// 가게 목록은 처음엔 보여 줄 골목 것만(46KB) → 화면이 뜬 뒤 나머지(154KB) — 공개 주소는 느려서 다 기다리면 첫 화면이 3초쯤 늦어짐(12/17)
const useStores = (all) => { allStores = (all && all.stores) || []; byId = new Map(allStores.map((s) => [s.id, s])); };
function firstKeys() {
  if (sharedId) return null;                     // 공유 주소의 가게는 어느 골목인지 모르므로 다 받음
  const k = NH.q('area') || (atVenue ? 'seongsu' : null) || NH.mem.get('near.area', null) || 'kondae';
  return k === 'seongsu' || SEONGSU.includes(k) ? SEONGSU : [k];
}
async function start() {
  const part = firstKeys();
  const [cfg, lg, g, all, first] = await Promise.all([
    NH.config().catch(() => null), get('/api/legend'), get('/stage-data/areas-8.geojson'), get(part ? `/api/stores-all?area=${part.map(encodeURIComponent).join(',')}` : '/api/stores-all'), get(lightsUrl()),
  ]);
  legendRes = lg; rules = rulesOf(lg); geo = g;
  // 미니게임 칩(J16): light-rules.json "game": {"on": true} 일 때만 · 무대 휴대폰 틀(auto)에서는 숨김
  if (rules && rules.game && rules.game.on === true && !auto) { $('playBtn').classList.remove('hidden'); $('row1').classList.add('has-play'); }
  if (cfg) setNow(cfg.now);
  if (first) { setNow(first.now); lightsOk = true; } else lightsOk = false;
  useStores(all);
  if (first) takeLights(first);
  AREAS = buildAreas(first);
  if (!AREAS.length) { geoDone(false); $('cards').className = 'empty'; $('cards').innerHTML = '<b>지도를 불러오지 못했어요</b><span>잠시 뒤 새로고침해 주세요</span>'; return; }

  // 시연 시계가 켜져 있으면 보라 띠
  if (cfg && cfg.demo && cfg.demo.on) {
    demoOn = true;
    const k = kst(new Date(cfg.demo.anchor_demo));
    $('demoBand').textContent = `시연 중이에요. 시계를 ${k.mo}/${k.d}(${DOW[k.dow]}) ${k.h}:${String(k.m).padStart(2, '0')}에 맞췄어요`;
    $('demoBand').classList.remove('hidden');
  }

  // 처음 골목: 공유 주소의 가게 → ?area → ?at=venue 성수 → 지난번 고른 곳 → 건대
  const sharedStore = sharedId ? byId.get(sharedId) : null;
  const sharedLight = sharedId ? allLights.find((l) => l.store === sharedId || l.id === sharedId) : null;
  const firstArea = areaByKey((sharedStore && sharedStore.area) || (sharedLight && sharedLight.area))
    || areaByKey(NH.q('area')) || (atVenue ? areaByKey('seongsu') : null) || areaByKey(NH.mem.get('near.area', null)) || areaByKey('kondae') || AREAS[0];
  // 체험 · 사장님 화면에서 내가 켠 불을 보러 온 때(?store=가게 번호 또는 불 번호) = 그 불을 한가운데에 두고 카드는 조금 낮게(near.html body.arrive)
  if (sharedLight && (isMine(sharedLight) || sharedLight.noSpot || sharedLight.test)) {
    const p = sharedLight.lat != null ? sharedLight : sharedStore;
    if (p && p.lat != null) { openId = sharedLight.store || sharedLight.id; focusAt = { lat: p.lat, lng: p.lng }; document.body.classList.add('arrive'); }
  }
  if (skinReady) { await skinReady; if (skin && focusAt) skin.setView(true); }   // 내 불을 보러 왔으면 지도부터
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
  if (part) get('/api/stores-all').then((full) => { if (!full || !full.ok) return; useStores(full); refreshMap(); if (!isOpen($('sheet'))) drawStrip(); });
  setInterval(poll, auto ? 3000 : 10000);
  setInterval(() => { drawBand(); if (!isOpen($('sheet'))) drawStrip(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.__nearReady = true;
  // 초대(J31): 목록 머리 [친구에게 보내기] · 보낸 링크 방문 수(무대 휴대폰 틀은 안 보임)
  if (!auto) {
    $('shareArea').classList.remove('hidden');
    $('shareArea').addEventListener('click', async () => { const m = await shareInvite({ areaKey: area.key, areaLabel: area.label }); if (m) say(m); drawInvN(); });
    drawInvN();
  }
  // 지도 · 목록이 기본 골목으로 다 그려진 뒤에 위치를 물음(기다리는 동안 빈 화면 · 0곳 없음) · 사용 방법 판(guide.js)은 window.__nearGeo 가 끝난 뒤 열면 위치 창이 먼저
  autoLocate().catch(() => false).then(geoDone);
}
start();
