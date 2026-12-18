// 반응형: 16:9 판을 0.66배 아래로 줄여야 하는 화면(세로 · 태블릿 · 휴대폰 · 작은 창)은 흐르는 판(.portrait)으로 다시 배치 — 확대 지도도 그쪽으로 옮김
// 무대 화면(16:9 · 1920×1080 을 화면에 맞춰 줄임) — /api/lights 1.8초 폴링 · 카카오 SDK 안 씀(SVG · canvas 만)
// 왼쪽 = 큰 숫자 · 시연/방금 켠 가게 · 체험/QR · 골목별 막대 8줄 / 가운데 = 서울 밤 별(night-stars · 밝기 = n25) + 성수~건대 확대 창(svgmap)
// 오른쪽 = 휴대폰 틀(/near?at=venue&auto=1) + 큰 QR / 아래 = 범례 · 출처 · 기준 시각 · 흐르는 줄
// 주소: ?intro=1 오프닝(MM10 이야기 · S 로 건너뜀) · ?legend=1 불빛 상태 한 판 · ?still=1 움직임 줄이기 강제
// 키: F · PageDown = 휴대폰 틀 2초 가운데(틀 안에 초점이 있어도 near.js 가 보내는 {type:'nh-key', key:'f'} 로 받음)
import { lightLayers, drawLight, drawDust, isReduced, rulesOf, kst, ensureDefs, areaGlowStep } from '/lib/light.js';
import { createSvgMap, boundsOf } from '/lib/svgmap.js';
import { renderLegend } from '/lib/legend.js';
import { timeWords } from '/lib/card.js';
import { loadSeoulBase, drawSeoulBase, drawSeoulNames } from '/lib/seoul-base.js';

const Q = new URLSearchParams(location.search);
const POLL_MS = 1800;            // '2초 안에 새 불' — 서버 캐시가 POST 때 지워진다는 전제(결과 md)
const FEAT_AFTER_MS = 30000;     // 30초 새 불 없으면 기능 지도 띠
const INTRO_END_S = 54;          // MM10 intro.js END
const ZOOM_AREAS = ['seongsu_stn', 'seongsu_cafe', 'kondae'];
const ORDER = ['kondae', 'seongsu_stn', 'seongsu_cafe', 'sadang1', 'sadang_ogak', 'changdong', 'sangbong', 'sinsa'];
const SHORT = { kondae: '건대', seongsu: '성수', sadang1: '사당1동', sadang_ogak: '사당오락', changdong: '창동', sangbong: '상봉', sinsa: '신사' };
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NS = 'http://www.w3.org/2000/svg';
const reduced = isReduced();
if (reduced) document.documentElement.classList.add('reduced');

// ── 시연 시계(서버 now − 이 기기 시각 차이) ──
let offset = 0;
const demoNow = () => new Date(Date.now() + offset);
const pad = (n) => String(n).padStart(2, '0');
function clockWords(d) {
  const k = kst(d);
  const part = k.h >= 21 ? '밤' : k.h >= 18 ? '저녁' : k.h < 6 ? '새벽' : k.h >= 12 ? '오후' : '오전';
  const h12 = k.h % 12 === 0 ? 12 : k.h % 12;
  return `${k.mo}/${k.d}(${DOW[k.dow]}) ${part} ${h12}:${pad(k.m)}`;
}
const hms = (d) => { const k = kst(d); return `${pad(k.h)}:${pad(k.m)}:${pad(new Date(+d + 9 * 3600e3).getUTCSeconds())}`; };

async function getJson(url, ms = 4000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { signal: ac.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
const tryJson = (url, ms) => getJson(url, ms).catch(() => null);

// ── 화면 맞추기 · 세로 화면 ──
const FLOW_UNDER = 0.66;   // 이보다 더 줄여야 하면 글자가 14px 아래로 내려가므로 흐르는 판으로(1280×720 = 0.667 까지는 16:9 판)
function fit() {
  const k = Math.min(innerWidth / 1920, innerHeight / 1080);
  const flow = innerHeight > innerWidth * 1.05 || k < FLOW_UNDER;
  document.body.classList.toggle('is-portrait', flow);
  // 확대 지도 창은 하나 — 보이는 판 쪽으로 옮김(svgmap 이 크기 바뀜을 보고 다시 그림)
  const zw = $('zoomWin'), slot = flow ? $('pMap') : $('stage');
  if (zw && slot && zw.parentElement !== slot) { if (flow) slot.append(zw); else slot.insertBefore(zw, $('feat')); }
  $('stage').style.setProperty('--k', k.toFixed(4));
  $('fit').style.transform = `translate(${(innerWidth - 1920 * k) / 2}px, ${(innerHeight - 1080 * k) / 2}px) scale(${k})`;
}
addEventListener('resize', fit);
fit();

// ── 서울 밤 별(canvas) ──
const SKY = { CX: 1090, CY: 274, KM: 13.9, LAT0: 37.565, LNG0: 126.985 };   // 서울 전체(남북 약 30km)가 위 띠와 확대 창 사이에 다 보이게   // 8곳 표시가 확대 창(위 494px)에 안 가리게
const MX = 111.32 * Math.cos(37.56 * Math.PI / 180);
const P = (lat, lng) => [SKY.CX + (lng - SKY.LNG0) * MX * SKY.KM, SKY.CY + (SKY.LAT0 - lat) * 111 * SKY.KM];
function drawSky(stars, base) {
  const cv = $('sky'), ctx = cv.getContext('2d');
  let g = ctx.createRadialGradient(1080, 380, 80, 1080, 380, 1200);
  g.addColorStop(0, '#0a1020'); g.addColorStop(1, '#05070d');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1920, 1080);
  // 우주와 지구 가장자리(위쪽 얇은 푸른 대기 띠)
  const R = 2600, LX = 1080, LY = 54 + R;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 1920, 1080); ctx.arc(LX, LY, R, 0, Math.PI * 2, true); ctx.fillStyle = '#010104'; ctx.fill('evenodd');
  let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 90; i++) { const x = rnd() * 1920, y = rnd() * 300; if (Math.hypot(x - LX, y - LY) < R + 4) continue; ctx.fillStyle = `rgba(255,255,255,${(0.25 + rnd() * 0.6).toFixed(2)})`; ctx.fillRect(x, y, rnd() < 0.15 ? 2 : 1, rnd() < 0.15 ? 2 : 1); }
  ctx.restore();
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (const [w, a] of [[60, 0.05], [28, 0.09], [10, 0.16], [3, 0.42]]) { ctx.beginPath(); ctx.arc(LX, LY, R - w / 2 + 2, Math.PI * 1.05, Math.PI * 1.95); ctx.strokeStyle = `rgba(70,140,255,${a})`; ctx.lineWidth = w; ctx.stroke(); }
  ctx.restore();
  const at = (lng, lat) => P(lat, lng);
  drawSeoulBase(ctx, base, at, { alpha: 0.95, unit: 1.1 });   // 서울 둘레 · 구 경계 · 한강(오프닝과 같은 밑그림)
  if (stars && stars.length) {
    // 밝기 = 2025 외식 밤 9~12시 매출(n25)
    const vmax = Math.max(...stars.map((d) => d[2] || 0)) || 1;
    const pts = stars.map(([lat, lng, v]) => { const [x, y] = P(lat, lng); return { x, y, w: v > 0 ? Math.pow(v / vmax, 0.42) : 0.03 }; });
    const off = document.createElement('canvas'); off.width = 1920; off.height = 1080;
    drawDust(off.getContext('2d'), pts, { seed: 11, scale: 0.62 });
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    if ('filter' in ctx) { ctx.filter = 'blur(12px)'; ctx.globalAlpha = 0.75; ctx.drawImage(off, 0, 0); ctx.filter = 'none'; ctx.globalAlpha = 1; }
    ctx.drawImage(off, 0, 0);
    ctx.restore();
  }
  drawSeoulNames(ctx, base, at, { alpha: 1, label: 17, river: 1 });
  g = ctx.createRadialGradient(1080, 420, 420, 1080, 420, 1200);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.72)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1920, 1080);
}

// 서울 위 골목 표시(8곳 · 성수 두 곳은 하나로) + 확대 창 잇는 선
// 골목 빛(J9 · 12/18): 같이 켠 수(시연 불 포함 · 제보 빼고)와 오늘 약속 참여 수 중 큰 쪽이 3 · 5 · 10곳이면 골목 표시 뒤 번짐이 한 단계씩 커짐
let areaGeo = null;
let promByArea = {};          // 골목키 → 오늘 약속 참여 수(/api/lights areas[].promise_today.count)
let rulesNow = null;          // 골목 빛 단계 기준(light-rules areaGlow)
const linkStep = new Map();   // 골목 묶음 → 지난 단계(오를 때만 한 번 부풂)
const GLOW_R = [0, 30, 44, 60];
function drawLinks(byArea, initial) {
  const svg = $('link');
  svg.textContent = '';
  if (!areaGeo) return;
  const mk = (n, a, p = svg) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.append(e); return e; };
  // 확대 창 영역 사각형 → 창 위 두 모서리
  const zb = boundsOf(areaGeo, ZOOM_AREAS);
  if (zb) {
    const dy = (zb.n - zb.s) * 0.1, dx = (zb.e - zb.w) * 0.1;
    const [x0, y0] = P(zb.n + dy, zb.w - dx), [x1, y1] = P(zb.s - dy, zb.e + dx);
    mk('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 4, fill: 'none', stroke: '#ffd58a', 'stroke-opacity': 0.75, 'stroke-width': 1.5 });
    mk('path', { d: `M${x0},${y1} L736,494`, stroke: '#ffd58a', 'stroke-opacity': 0.35, 'stroke-width': 1.2, fill: 'none', 'stroke-dasharray': '4 5' });
    mk('path', { d: `M${x1},${y1} L1472,494`, stroke: '#ffd58a', 'stroke-opacity': 0.35, 'stroke-width': 1.2, fill: 'none', 'stroke-dasharray': '4 5' });
  }
  const groups = {};
  for (const f of areaGeo.features) {
    const k = f.properties.key.startsWith('seongsu') ? 'seongsu' : f.properties.key;
    const b = boundsOf(areaGeo, f.properties.key);
    (groups[k] ||= { lat: [], lng: [], n: 0, step: 0, op: 0 });
    groups[k].lat.push((b.s + b.n) / 2); groups[k].lng.push((b.w + b.e) / 2);
    const nKey = byArea[f.properties.key] ? byArea[f.properties.key].all : 0;
    groups[k].n += nKey;
    const g = areaGlowStep(Math.max(nKey, Number(promByArea[f.properties.key]) || 0), rulesNow);
    if (g.step > groups[k].step) { groups[k].step = g.step; groups[k].op = g.opacity; }
  }
  ensureDefs(document, rulesNow);
  for (const [k, gp] of Object.entries(groups)) {
    const lat = gp.lat.reduce((a, b) => a + b) / gp.lat.length, lng = gp.lng.reduce((a, b) => a + b) / gp.lng.length;
    const [x, y] = P(lat, lng);
    const r = 5 + Math.min(10, Math.sqrt(gp.n) * 2);
    const prev = linkStep.get(k);
    if (!initial) linkStep.set(k, gp.step);   // 자료 받기 전 빈 판은 기록하지 않음(처음 받은 단계는 부풀지 않게)
    if (gp.step) {
      const up = prev !== undefined && gp.step > prev && !reduced;
      mk('circle', { class: 'sg-glow' + (up ? ' up' : ''), cx: x, cy: y, r: GLOW_R[gp.step] || 60, fill: 'url(#lt-area)', opacity: Math.min(0.6, gp.op + 0.15), 'data-step': gp.step });
    }
    mk('circle', { cx: x, cy: y, r: r + 5, fill: 'none', stroke: '#ffb547', 'stroke-opacity': gp.n ? 0.75 : 0.3, 'stroke-width': 1.5 });
    if (gp.n) mk('circle', { cx: x, cy: y, r: 3.5, fill: '#ffb547' });
    const left = k === 'sinsa' || k === 'sadang_ogak' || k === 'seongsu';
    const dy = k === 'seongsu' ? -14 : k === 'kondae' ? 22 : 6;
    const t = mk('text', { x: left ? x - r - 10 : x + r + 10, y: y + dy, fill: '#f3f5fb', 'text-anchor': left ? 'end' : 'start' });
    t.textContent = `${SHORT[k] || k} ${gp.n}`;
  }
}

// ── 왼쪽 숫자 · 막대 ──
let labels = {};
function barsHtml(byArea, max) {
  return ORDER.map((k) => {
    const a = byArea[k] || { all: 0, seed: 0 };
    const live = a.all - a.seed;
    const tag = k.startsWith('seongsu') ? '<em>체험</em>' : '';
    return `<div class="r${k === 'kondae' ? ' main' : ''}" data-area="${k}"><span class="l">${esc(labels[k] || k)}${tag}</span><span class="tr"><i class="lv" style="width:${(live / max * 100).toFixed(1)}%"></i><i class="sd" style="width:${(a.seed / max * 100).toFixed(1)}%"></i></span><span class="n">${a.all}</span></div>`;
  }).join('');
}

let lastAll = null;
let lastTicker = '';
const known = new Map();   // id → lit_at
let firstPoll = true;
let lastNewAt = Date.now();
let zmap = null;
let storesAll = null;

function render(j) {
  const c = j.counts || {};
  const lights = (j.lights || []).filter((l) => l.kind !== 'tip');
  const byArea = {};
  for (const l of lights) { const a = (byArea[l.area || l.target] ||= { all: 0, seed: 0 }); a.all++; if (l.kind === 'seed') a.seed++; }
  promByArea = {};
  for (const a of j.areas || []) if (a && a.promise_today && a.promise_today.count) promByArea[a.key] = Number(a.promise_today.count) || 0;
  const all = c.all ?? lights.length;
  const seed = c.seed ?? lights.filter((l) => l.kind === 'seed').length;
  const fresh = (c.real ?? 0) + (c.trial ?? 0);
  $('cnt').textContent = all; $('pCnt').textContent = all;
  if (lastAll !== null && all > lastAll && !reduced) { const n = $('cnt'); n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); }
  lastAll = all;
  $('nSeed').textContent = seed; $('pSeed').textContent = seed;
  $('nNew').textContent = fresh; $('pNew').textContent = fresh;
  $('nTry').textContent = c.try_people ?? 0; $('pTry').textContent = c.try_people ?? 0;
  $('nQr').textContent = c.qr_visits ?? 0; $('pQr').textContent = c.qr_visits ?? 0;
  const max = Math.max(10, ...Object.values(byArea).map((a) => a.all));
  const bh = barsHtml(byArea, max);
  $('bars').innerHTML = bh; $('pBars').innerHTML = bh;
  $('zero').classList.toggle('hidden', all > 0);
  const now = demoNow();
  $('asof').textContent = hms(now); $('pAsof').textContent = hms(now);

  // 새 불 · 다시 찍힌 불(함께 체험) 찾기
  const news = [];
  for (const l of lights) {
    const id = String(l.id || l.store);
    const prev = known.get(id);
    if (!firstPoll && prev !== (l.lit_at || '')) news.push(l);
    known.set(id, l.lit_at || '');
  }
  firstPoll = false;
  if (news.length) {
    lastNewAt = Date.now();
    $('live').textContent = news.slice(0, 3).map((l) => `${l.nm || '가게'} 불 켰어요`).join(' · ');
  }

  // 확대 창
  if (zmap) zmap.update({ lights: lights.filter((l) => ZOOM_AREAS.includes(l.area || l.target)), promiseCounts: promByArea });

  // 서울 위 골목 표시
  drawLinks(byArea);

  // 흐르는 줄(내용이 바뀔 때만 다시 넣음 → 흐름이 매번 처음으로 안 돌아감)
  const items = (j.ticker || []).map((t) => `<span><i>${esc(t.t)}</i> <b>${esc(t.nm)}</b> ${esc(t.area_label || '')} · ${esc(timeWords(t.until))}까지${t.kind === 'seed' ? '<em>시연</em>' : t.kind === 'trial' ? '<em>체험</em>' : ''}</span>`);
  const tk = items.join('');
  if (tk !== lastTicker) {
    lastTicker = tk;
    $('run').innerHTML = items.length ? tk + tk : '<span>아직 켠 불이 없어요 · QR을 찍고 [오늘 밤 열게요]를 눌러 첫 불을 켜 보세요</span>';
    $('pList').innerHTML = (j.ticker || []).map((t) => `<li><i>${esc(t.t)}</i><b>${esc(t.nm)}</b> · ${esc(t.area_label || '')} · ${esc(timeWords(t.until))}까지${t.kind === 'seed' ? ' · 시연' : t.kind === 'trial' ? ' · 체험' : ''}</li>`).join('');
  }
}

// ── 연결 ──
let lastOkAt = null;
function connOk() { $('conn').classList.add('hidden'); $('pConn').textContent = ''; }
function connFail() {
  const t = lastOkAt ? ` · 마지막 화면 ${hms(lastOkAt)}` : '';
  $('conn').textContent = `연결 다시 시도 중${t}`;
  $('conn').classList.remove('hidden');
  $('pConn').textContent = `연결 다시 시도 중${t}`;
}
async function poll() {
  try {
    const j = await getJson('/api/lights', 4000);
    if (j.now) offset = Date.parse(j.now) - Date.now();
    lastOkAt = demoNow();
    connOk();
    render(j);
  } catch {
    connFail();
  }
  setTimeout(poll, POLL_MS);
}

// ── 30초 새 불 없으면 기능 지도 띠 ──
let features = null;
setInterval(() => {
  const show = features && features.length && Date.now() - lastNewAt > FEAT_AFTER_MS && !document.body.classList.contains('board-on');
  $('feat').classList.toggle('off', !show);
  $('feat').setAttribute('aria-hidden', show ? 'false' : 'true');
  $('clock').textContent = clockWords(demoNow());
}, 1000);
function drawFeatures(list) {
  features = Array.isArray(list) ? list : (list && list.features) || null;
  if (!features) return;
  const W = { live: '돌아감', mock: '시안', pilot: '시범 제안' };
  $('featList').innerHTML = features.map((f) => `<span class="${esc(f.grade)}" title="${esc(W[f.grade] || f.grade)} · ${esc(f.where || '')}">${esc(f.name)}</span>`).join('');
}

// ── 휴대폰 틀 2초 가운데 ──
let focusT = null;
function focusPhone() {
  if (!$('intro').classList.contains('hidden') || document.body.classList.contains('board-on')) return;
  const st = $('stage');
  st.classList.add('focus-phone');
  clearTimeout(focusT);
  focusT = setTimeout(() => st.classList.remove('focus-phone'), 2000);
}
addEventListener('keydown', (e) => {
  if (e.key === 'f' || e.key === 'F' || e.key === 'PageDown') { e.preventDefault(); focusPhone(); }
  else if (e.key === 's' || e.key === 'S') closeIntro();
});
addEventListener('message', (e) => {
  if (e.origin !== location.origin) return;
  const d = e.data || {};
  if (d.type === 'nh-key' && /^(f|pagedown)$/i.test(String(d.key || ''))) focusPhone();
});

// ── ?intro=1 오프닝(MM10 intro.html 을 그대로 띄우고 끝나면 무대로) ──
let introT = null;
async function openIntro() {
  try { const r = await fetch('/intro.html', { method: 'HEAD', cache: 'no-store' }); if (!r.ok) return; } catch { return; }
  const box = $('intro'), fr = $('introFrame');
  box.classList.remove('hidden', 'out');
  let started = false;
  fr.addEventListener('load', () => {
    try {
      const w = fr.contentWindow;
      if (/^\/stage(\.html)?$/.test(w.location.pathname)) { closeIntro(); return; } // 끝 화면 '무대 화면' 단추
      w.addEventListener('keydown', (e) => { if (e.key === 's' || e.key === 'S') closeIntro(); });
      fr.focus();
    } catch { /* 다른 출처면 시간으로만 닫음 */ }
    if (!started) { started = true; introT = setTimeout(closeIntro, (INTRO_END_S + 3) * 1000); }
  });
  fr.src = '/intro.html?stage=1' + (reduced ? '&still=1' : '');
}
function closeIntro() {
  const box = $('intro');
  if (box.classList.contains('hidden')) return;
  clearTimeout(introT);
  box.classList.add('out');
  setTimeout(() => { box.classList.add('hidden'); $('introFrame').src = 'about:blank'; }, 650);
  window.focus();
}

// ── 시작 ──
async function main() {
  if (Q.get('intro') === '1') openIntro();
  const [cfg, legend, geo, stars, feats] = await Promise.all([
    tryJson('/api/config'), tryJson('/api/legend'), tryJson('/stage-data/areas-8.geojson'), tryJson('/stage-data/night-stars.min.json', 8000), tryJson('/api/features'),
  ]);
  const rules = rulesOf(legend);
  if (cfg && cfg.now) offset = Date.parse(cfg.now) - Date.now();
  if (cfg && cfg.demo && cfg.demo.on === false) { $('band').classList.add('hidden'); $('pBand').classList.add('hidden'); document.querySelectorAll('.demo-only').forEach((x) => x.classList.add('hidden')); }   // 시연 시계가 꺼져 있으면 '시연 시계' 글도 숨김
  else if (cfg && cfg.demo && cfg.demo.anchor_demo) {
    const a = new Date(cfg.demo.anchor_demo);
    const txt = `시연 · ${clockWords(a)}부터 흐르는 시계`;
    $('band').textContent = txt; $('pBand').textContent = txt;
  }
  areaGeo = geo;
  rulesNow = rules;
  if (geo) for (const f of geo.features) labels[f.properties.key] = f.properties.label;
  drawSky(stars && stars.stars, await loadSeoulBase());
  drawLinks({}, true);

  // 범례 한 줄 · 왼쪽 작은 그림
  if (rules) renderLegend($('legend'), rules, { stage: true });
  drawLight($('lg-seed'), 0, 0, lightLayers({ kind: 'seed' }, rules), { zoom: 1.2, scale: 1.3, rules, reduced: true });
  drawLight($('lg-new'), 0, 0, lightLayers({ kind: 'real' }, rules), { zoom: 1.2, scale: 1.3, rules, reduced: true });
  drawFeatures(feats);

  // 확대 창(성수역 · 성수 카페거리 · 건대 맛의거리)
  if (geo) {
    zmap = createSvgMap($('zm'), {
      geojson: { type: 'FeatureCollection', features: geo.features.filter((f) => ZOOM_AREAS.includes(f.properties.key)) },
      // 불이 30곳쯤 켜지면 성수 쪽이 한 덩어리로 뭉쳐 보여 불 크기를 낮춤(1.15 → 0.95 · 창이 좁으면 0.8)
      areaKey: ZOOM_AREAS, pad: 0.1, rules, now: demoNow, zoom: 1.1, lightScale: ($('zm').clientWidth || 600) < 420 ? 0.8 : 0.95, reduced,
      tapStores: false, storeDots: true, ariaLabel: '성수역 ~ 건대입구역 확대 지도',
      labels: [{ area: 'seongsu_stn', text: '성수 · 지금 여기(체험)', cls: 'here' }, { area: 'kondae', text: '건대 맛의거리 · 달빛야장', cls: 'dalbit' }],
    });
  }
  // ?legend=1 상태 한 판
  if (Q.get('legend') === '1' && rules) {
    $('board').classList.remove('hidden');
    document.body.classList.add('board-on');
    const r = renderLegend($('boardBody'), rules, { board: true, reduced });
    $('boardNote').textContent = `light-rules v${rules.version || 1} · ${r.count}가지 · ${reduced ? '이 기기는 움직임 줄이기 · 모두 정지 그림' : '왼쪽 = 평소 · 오른쪽 = 움직임 줄이기'}`;
  }
  poll();
  // 휴대폰 틀은 무대가 먼저 뜬 뒤에
  setTimeout(() => { $('phone').src = '/near?at=venue&auto=1'; }, 300);
  // 가게 점 · 역(무거운 것) 나중에
  const [stores, t1, t2] = await Promise.all([tryJson('/api/stores-all', 10000), tryJson('/api/lasttrain/table?area=kondae'), tryJson('/api/lasttrain/table?area=seongsu_cafe')]);
  storesAll = stores && stores.stores ? stores.stores.filter((s) => ZOOM_AREAS.includes(s.area)) : null;
  const seen = new Set();
  const stations = [...((t2 && t2.stations) || []), ...((t1 && t1.stations) || [])].filter((s) => s && s.name && !seen.has(s.name) && seen.add(s.name)).map((s) => ({ name: s.name, lat: s.lat, lng: s.lng }));
  if (zmap) zmap.update({ ...(storesAll ? { stores: storesAll } : {}), ...(stations.length ? { stations } : {}) });
  window.__stageReady = true;
}
main();
