// 손님 미니게임 '골목 불 켜기 20초'(/play · J16 · 12/18) — 다감님 "불 켜는 게임 · 다른 기능 정상 구현 뒤 손님 쪽에"
// 실제 골목(상권 영역)의 실제 가게 자리(공공데이터포털 상가정보 점) 위에 '망설이는 불'이 잠깐 뜨고, 누르면 켜짐 → 켠 수 3 · 5 · 10 이면 골목 빛 1 · 2 · 3단계(J9 와 같은 규칙)
// 지킬 것: 게임 불은 이 휴대폰 화면에만(서버에 쓰지 않음 · GET 만) · 가게 이름 안 보임 · 화면 위 '게임 · 실제 영업과 상관없어요'
//   스위치 = light-rules.json "game": {"on": true} 일 때만 판이 열림(없거나 false 면 '지금은 쉬어요') · 8765 를 다시 켜지 않아도 바뀜
// 주소: /play?area=골목키|seongsu(기본 seongsu = 현장 체험) · 손맛 견주기용 ?gap=800-1200(뜨는 간격 ms) · ?stay=2000(머무는 ms) · ?hit=22(누르는 칸 반지름 px) · ?sec=20
// 손맛(12/18 17:40 견줌 · 사람 흉내 봇 · 390 폭): 기본(0.8~1.2초 · 2초 · 44px) = 느린 사람(반응 1.1~1.8초)도 놓침 20% 안팎 · 3단계 11~13초
//   느긋(1.0~1.4 · 2.4초 · 52px) = 놓침 거의 없고 1단계가 4초로 늦음 · 빠름(0.6~0.9 · 1.6초) = 느린 사람이 40% 놓침 → 기본으로 · 30초는 3단계 뒤 17초가 남아 20초로
import { createSvgMap } from '/lib/svgmap.js';
import { lightLayers, drawLight, rulesOf, areaGlowStep, isReduced } from '/lib/light.js';

const Q = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NS = 'http://www.w3.org/2000/svg';
const SEONGSU = ['seongsu_stn', 'seongsu_cafe'];
const reduced = isReduced();
if (reduced) document.documentElement.classList.add('reduced');

// 손맛 값(12/18 견주기로 고름 · 위 설명) — 주소로 바꿔 볼 수 있음
const num = (k, d, lo, hi) => { const v = Number(Q.get(k)); return Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
const gapQ = (Q.get('gap') || '').split('-').map(Number);
const TUNE = {
  gapMin: Number.isFinite(gapQ[0]) && gapQ[0] >= 300 ? gapQ[0] : 800,
  gapMax: Number.isFinite(gapQ[1]) && gapQ[1] >= 300 ? gapQ[1] : 1200,
  stay: num('stay', 2000, 800, 5000),
  hitR: num('hit', 22, 22, 40),          // 누르는 칸 반지름(px · 지름 44 이상)
  sec: num('sec', 20, 10, 60),
  maxOn: 3,                               // 한꺼번에 뜨는 망설이는 불 최대
  minDist: 34,                            // 불끼리 떨어진 거리(px)
};

let rules = null, geo = null, stores = [], map = null;
let area = { key: 'seongsu', keys: SEONGSU, label: '성수역 · 카페거리' };
let gGame = null;
const lit = [];          // [{s, g}] 게임으로 켠 불
const cands = new Map(); // id → {s, g, t}
let state = 'ready';     // ready · count · play · end · off
let t0 = 0, raf = 0, spawnT = 0, toastT = 0, lastStep = 0;
const stat = { spawned: 0, hit: 0, miss: 0, steps: {} };   // 견주기 · 시험용(window.__play)
window.__play = { stat, TUNE, get state() { return state; } };

const get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const rnd = (a, b) => a + Math.random() * (b - a);

function areaFrom(k, geoj) {
  if (!k || k === 'seongsu' || SEONGSU.includes(k)) return { key: 'seongsu', keys: SEONGSU, label: '성수역 · 카페거리' };
  const f = ((geoj && geoj.features) || []).find((x) => x.properties.key === k);
  return f ? { key: k, keys: [k], label: f.properties.label || k } : { key: 'seongsu', keys: SEONGSU, label: '성수역 · 카페거리' };
}

// ── 카드 ──
function card(html) { $('gcard').innerHTML = html; $('veil').classList.remove('hidden'); }
function hideCard() { $('veil').classList.add('hidden'); }
function sampleSvg() {
  return `<svg viewBox="-22 -22 44 44" aria-hidden="true"><circle r="9" fill="none" stroke="#ffd58a" stroke-width="2.2"/><circle r="4" fill="#ffb547" opacity=".6"/></svg>`;
}
function showReady() {
  state = 'ready';
  card(`<h1 id="gTitle">골목 불 켜기 ${TUNE.sec}초</h1>
    <div class="how">${sampleSvg()}<span>깜빡이는 가게를 눌러 불을 켜 주세요</span></div>
    <p>같이 켠 불이 <b>3 · 5 · 10개</b>가 되면 골목 전체가 한 단계씩 밝아져요.</p>
    <div class="btns"><button class="btn lampb" id="goBtn" type="button">시작</button></div>
    <p class="tiny">${esc(area.label)} · 점 = 실제 가게 자리(공공데이터포털 상가정보) · 게임 불은 어디에도 저장하지 않아요</p>`);
  $('goBtn').addEventListener('click', countdown);
  $('goBtn').focus({ preventScroll: true });
}
function showOff() {
  state = 'off';
  card(`<h1 id="gTitle">지금은 게임을 쉬어요</h1>
    <p>불 켜진 골목 지도에서 지금 연 가게를 볼 수 있어요.</p>
    <div class="btns"><a class="btn lampb" href="/near">손님 지도 보기 ›</a></div>`);
}
function showEnd() {
  state = 'end';
  const n = lit.length;
  const g = areaGlowStep(n, rules);
  const head = g.step ? `골목 빛 ${g.step}단계` : `골목 빛까지 ${g.next}개`;
  card(`<h1 id="gTitle">${n ? '골목에 불이 켜졌어요' : '다시 해 볼까요?'}</h1>
    <div class="big">불 ${n}개 <small>· ${esc(head)}</small></div>
    <p>실제로도 사장님들이 <b>같이 켤수록</b> 골목이 밝아져요.<br>[엽니다]를 누른 가게가 3 · 5 · 10곳이 되면 한 단계씩.</p>
    <div class="btns"><a class="btn lampb" href="/near?area=${encodeURIComponent(area.key)}">진짜 불 켜진 가게 보기 ›</a><button class="btn ghost" id="againBtn" type="button">다시 하기</button></div>
    <p class="tiny">게임 기록은 이 화면에서만 · 어디에도 저장하지 않아요</p>`);
  $('againBtn').addEventListener('click', () => { reset(); countdown(); });
}

// ── 판 ──
function hud() {
  const n = lit.length;
  $('nLit').textContent = n;
  const g = areaGlowStep(n, rules);
  const st = $('stepTx');
  st.textContent = g.step ? `골목 빛 ${g.step}단계` : `골목 빛까지 ${g.next}개`;
  st.classList.toggle('on', g.step > 0);
  const counts = {}; for (const k of area.keys) counts[k] = n;   // 게임 판은 골목 묶음 전체가 같이 밝아짐
  if (map) map.update({ glowCounts: counts });
  if (g.step > lastStep) {
    stat.steps[g.step] = Math.round((performance.now() - t0) / 100) / 10;
    toast(g.step === 3 ? '골목 빛 3단계 · 골목이 살아났어요!' : `골목 빛 ${g.step}단계!`);
  }
  lastStep = g.step;
}
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 1600);
}
function reset() {
  for (const c of cands.values()) c.g.remove();
  cands.clear();
  for (const l of lit) l.g.remove();
  lit.length = 0;
  lastStep = 0;
  stat.spawned = 0; stat.hit = 0; stat.miss = 0; stat.steps = {};
  $('tbar').style.transform = 'scaleX(1)';
  $('leftTx').textContent = `${TUNE.sec}초`;
  hud();
}
function countdown() {
  hideCard();
  state = 'count';
  const el = $('count3');
  let k = 3;
  el.textContent = k; el.classList.remove('hidden');
  const tick = () => {
    k--;
    if (k <= 0) { el.classList.add('hidden'); start(); return; }
    el.textContent = k; setTimeout(tick, 700);
  };
  setTimeout(tick, 700);
}
function start() {
  state = 'play';
  t0 = performance.now();
  spawn();
  const loop = () => {
    const el = (performance.now() - t0) / 1000;
    const left = Math.max(0, TUNE.sec - el);
    $('tbar').style.transform = `scaleX(${(left / TUNE.sec).toFixed(4)})`;
    $('leftTx').textContent = `${Math.ceil(left)}초`;
    if (left <= 0) { end(); return; }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}
function end() {
  cancelAnimationFrame(raf); clearTimeout(spawnT);
  for (const c of cands.values()) { clearTimeout(c.t); c.g.remove(); }
  cands.clear();
  showEnd();
}

// 망설이는 불 하나 띄우기 → 다음 간격 예약
function spawn() {
  if (state !== 'play') return;
  if (cands.size < TUNE.maxOn) {
    const s = pick();
    if (s) put(s);
  }
  spawnT = setTimeout(spawn, rnd(TUNE.gapMin, TUNE.gapMax));
}
function taken() {
  const pts = [];
  for (const l of lit) pts.push(map.project(l.s.lat, l.s.lng));
  for (const c of cands.values()) pts.push(map.project(c.s.lat, c.s.lng));
  return pts;
}
function pick() {
  const used = new Set([...lit.map((l) => l.s.id), ...cands.keys()]);
  const pts = taken();
  const { W, H } = map.size();
  const hudH = document.querySelector('.hud').offsetHeight;
  for (let i = 0; i < 40; i++) {
    const s = stores[(Math.random() * stores.length) | 0];
    if (!s || used.has(s.id)) continue;
    const [x, y] = map.project(s.lat, s.lng);
    if (x < TUNE.hitR || x > W - TUNE.hitR || y < hudH + TUNE.hitR || y > H - TUNE.hitR) continue;   // 위 띠 아래 · 판 안에서만(누르는 칸이 잘리지 않게)
    if (pts.some(([px, py]) => Math.hypot(px - x, py - y) < TUNE.minDist)) continue;
    return s;
  }
  return null;
}
function put(s) {
  const [x, y] = map.project(s.lat, s.lng);
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'g-cand');
  g.setAttribute('transform', `translate(${x.toFixed(1)},${y.toFixed(1)})`);
  g.setAttribute('role', 'button');
  g.setAttribute('tabindex', '0');
  g.setAttribute('aria-label', '망설이는 가게 · 눌러서 불 켜기');
  g.innerHTML = `<circle class="ring" r="10"/><circle class="dot" r="4"/><circle class="hit" r="${TUNE.hitR}"/>`;
  gGame.append(g);
  stat.spawned++;
  const c = { s, g, t: 0 };
  c.t = setTimeout(() => miss(s.id), TUNE.stay);
  cands.set(s.id, c);
  const on = (e) => { e.preventDefault(); light(s.id); };
  g.addEventListener('pointerdown', on);
  g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') on(e); });
}
function miss(id) {
  const c = cands.get(id);
  if (!c) return;
  cands.delete(id); stat.miss++;
  c.g.classList.add('out');
  setTimeout(() => c.g.remove(), 260);
}
function light(id) {
  const c = cands.get(id);
  if (!c || state !== 'play') return;
  clearTimeout(c.t); cands.delete(id); c.g.remove();
  stat.hit++;
  const [x, y] = map.project(c.s.lat, c.s.lng);
  const g = drawLight(gGame, x, y, lightLayers({ kind: 'real', justLit: !reduced }, rules), { zoom: 1.2, rules, reduced, label: '게임으로 켠 불' });
  g.setAttribute('data-flare', String(Date.now()));
  lit.push({ s: c.s, g });
  try { if (navigator.vibrate) navigator.vibrate(15); } catch { /* 진동 없음 */ }
  hud();
}
// 판 크기가 바뀌면 게임 불을 새 자리에 다시 그림(떠 있던 망설이는 불은 지움)
function relayout() {
  if (!map) return;
  for (const c of cands.values()) { clearTimeout(c.t); c.g.remove(); }
  cands.clear();
  for (const l of lit) {
    l.g.remove();
    const [x, y] = map.project(l.s.lat, l.s.lng);
    l.g = drawLight(gGame, x, y, lightLayers({ kind: 'real' }, rules), { zoom: 1.2, rules, reduced: true, label: '게임으로 켠 불' });
  }
}

async function main() {
  const lg = await get('/api/legend');
  rules = rulesOf(lg);
  if (!(rules && rules.game && rules.game.on === true)) { showOff(); return; }
  geo = await get('/stage-data/areas-8.geojson');
  area = areaFrom(Q.get('area'), geo);
  $('areaTx').textContent = area.label;
  const all = await get(`/api/stores-all?area=${area.keys.map(encodeURIComponent).join(',')}`);
  stores = ((all && all.stores) || []).filter((s) => s.lat != null && area.keys.includes(s.area));
  const feats = ((geo && geo.features) || []).filter((f) => area.keys.includes(f.properties.key));
  if (!feats.length || !stores.length) { card('<h1 id="gTitle">골목을 불러오지 못했어요</h1><p>잠시 뒤 다시 열어 주세요.</p><div class="btns"><a class="btn lampb" href="/near">손님 지도 보기 ›</a></div>'); return; }
  map = createSvgMap($('map'), {
    geojson: { type: 'FeatureCollection', features: feats }, areaKey: area.keys, pad: 0.1, rules, zoom: 1.2,
    stores, lights: [], tapStores: false, storeDots: true, ariaLabel: `${area.label} 게임 판`,
    glowCounts: Object.fromEntries(area.keys.map((k) => [k, 0])),
    inset: () => ({ top: document.querySelector('.hud').offsetHeight, bottom: 16 }),
  });
  // 길 · 장소 이름(OSM · 손님 지도와 같은 자료) — 어느 골목인지 알아보게 · 없으면 그냥 판
  $('map').style.setProperty('--st-op', '0.5');
  Promise.all(area.keys.map((k) => get('/stage-data/streets/' + encodeURIComponent(k) + '.json'))).then((parts) => {
    const ok = parts.filter((p) => p && Array.isArray(p.ways) && p.ways.length);
    if (ok.length && map) map.update({ streets: { ways: ok.flatMap((p) => p.ways), pois: ok.flatMap((p) => p.pois || []) }, streetOpts: { names: 3, pois: 4 } });
  });
  gGame = document.createElementNS(NS, 'g');
  gGame.setAttribute('class', 'g-game');
  map.svg.append(gGame);
  if (typeof ResizeObserver === 'function') {
    let w = 0, h = 0;
    new ResizeObserver(() => { const el = $('map'); if (el.clientWidth === w && el.clientHeight === h) return; w = el.clientWidth; h = el.clientHeight; requestAnimationFrame(relayout); }).observe($('map'));
  }
  reset();
  showReady();
}
main();
