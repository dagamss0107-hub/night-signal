// 밤장사 신호등 · 불빛 카드(손님 반쪽 시트 안) — 의존성 = ./light.js · ./svgmap.js(거리 셈)
// renderLightCard(el, {store, light, band, nowDate, ...}) → 카드 그림(0.3초 안 · 390×844 에서 스크롤 없이)
// 줄 순서(불 켠 가게): 상호 · 칩(술집 · 온누리 · 달빛 · 응원 골목 · 시연/체험 · 손님 제보) · 거리
//   / 큰 글 '지금부터 밤 11시까지 · 1시간 30분 남았어요' + 누른 시각 · 마지막 주문(식)
//   / 대표 메뉴(사장님 값 → 없으면 지도 · 플랫폼 공개 정보 앞 2~3개 · 둘 다 없으면 줄 숨김) / 막차 줄 / 상품권 줄 / 술집 주의
//   / [길 안내 시작](opts.onWalk 를 준 화면만 · 걷기 안내 lib/walk.js) / [카카오맵에서 보기] [지금 열려 있어요 확인] / 작은 링크 가 보니 닫혀 있었어요 · 정보가 달라요 · 출처
// 불 안 켠 가게: '아직 사장님이 불을 안 켰어요' + 사장님이 지도 · 플랫폼에 설정해 둔 공개 영업시간(있으면) + [불 켜졌어요 제보](휴대폰이 300m 안인지 화면이 셈 · 위치는 안 보냄)
// 손님 제보 불(tip): 제보 n명 · 확인 전 · 마지막 시각 + [저도 열려 있는 걸 봤어요] + [사장님이세요? 1분 등록 ›]
// 숫자마다 출처 딱지(사장님 · 지도 · 플랫폼 공개 정보 12/15~16 받음 · 지하철 시간표 · 명단 기준일 · 직선 거리) · 지어낸 값 0
import { kst, dayMin, nowMin } from './light.js';
import { distM } from './svgmap.js';
import { kakaoLink, isMaskedName } from './shared/kakao-link.mjs';

// 12/16 다감님: 출처는 '지도 · 플랫폼에 사장님이 설정해 둔 공개 영업시간을 가져와 등록' + 받은 기간으로 쓴다
const NAVER_TAG = '지도 · 플랫폼 공개 정보 · 12/15~16 받음';
const WALK_M_PER_MIN = 67;   // 걷는 분 = 직선 × 1.3 ÷ 67m/분(막차 · 행사와 같은 식)
const REPORT_RADIUS_M = 300;
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

const CSS = `
.lcard .kind b { color: var(--text); font-weight: 700; }
.lcard .pill.tip-t { color: var(--text); }
.lcard .pill.tip-t svg { width: 14px; height: 14px; }
.lcard .pill.help-t::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--lamp); box-shadow: 0 0 6px var(--lamp); opacity: .8; }
.lcard .time.off { color: var(--sub); }
.lcard .time.soon { color: var(--lamp); }
.lcard .time small .src-tag { margin-left: 4px; }
.lcard .lrow .src-tag { font-size: 14px; }
.lcard .btnrow { grid-template-columns: 1fr 1fr; }
.lcard .btnrow .btn { width: 100%; white-space: normal; line-height: 1.25; padding: 8px 10px; text-align: center; }
.lcard .btnrow.one { grid-template-columns: 1fr; }
.lcard .rep-note { font-size: 14px; color: var(--sub); margin-top: 6px; }
.lcard .rep-done { font-size: 15px; font-weight: 750; color: var(--text); margin-top: 8px; display: flex; gap: 8px; align-items: center; }
.lcard .rep-done::before { content: '✓'; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: #087A4E; color: #fff; font-size: 14px; font-weight: 900; flex: none; }
.lcard .linkrow { margin-top: 2px; }
.lcard .share-row button { color: var(--lamp2); text-decoration-color: color-mix(in srgb, var(--lamp2) 45%, transparent); font-weight: 750; }
/* 새 판(통과본 문법 · 12/18) — 한 문장(닫는 시각) 크게 · 먹 단추 하나 · 나머지는 선으로 나눈 줄과 글 · 출처는 맨 아래 한 줄로 모음(딱지 · 괄호 없음) */
html[data-skin="v2"] .lcard .nm { padding-right: var(--tap); font-size: var(--fs-h2s); letter-spacing: var(--ls-disp); }
html[data-skin="v2"] .lcard .kind { margin-top: var(--sp-1); font-weight: var(--fw-body); }
html[data-skin="v2"] .lcard .chips { gap: 0 var(--sp-4); margin: var(--sp-2) 0 0; }
html[data-skin="v2"] .lcard .time { margin: var(--sp-4) 0; display: grid; gap: var(--sp-1); color: var(--ink); }
html[data-skin="v2"] .lcard .time .lc-till { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--sp-3); font-size: var(--fs-num-m); line-height: var(--lh-disp); letter-spacing: var(--ls-disp); }
html[data-skin="v2"] .lcard .time .lc-till em { font-style: normal; font-size: var(--fs-body); font-weight: var(--fw-strong); letter-spacing: var(--ls-body); color: var(--sub-ink); }
html[data-skin="v2"] .lcard .time small { margin: 0; line-height: var(--lh-body); font-weight: var(--fw-body); }
html[data-skin="v2"] .lcard .btnrow.one { margin: 0 0 var(--sp-5); }
html[data-skin="v2"] .lcard .btnrow .btn { line-height: var(--lh-snug); }
html[data-skin="v2"] .lcard .btn small { font-size: var(--fs-cap); font-weight: var(--fw-body); }
html[data-skin="v2"] .lcard .lrow { grid-template-columns: minmax(0, 1fr); padding: var(--sp-3) 0; line-height: var(--lh-body); }
html[data-skin="v2"] .lcard .lrow > svg { display: none; }
html[data-skin="v2"] .lcard .lrow b { font-weight: var(--fw-strong); }
html[data-skin="v2"] .lcard .lrow.warn { padding: var(--sp-2) 0; font-size: var(--fs-cap); }
html[data-skin="v2"] .lcard .lc-links { display: flex; align-items: center; justify-content: space-between; gap: 0 var(--sp-5); margin: 0; border-top: var(--bw) solid var(--line); }
html[data-skin="v2"] .lcard :is(.lc-links, .lc-more) :is(a, button) { display: inline-flex; align-items: center; min-height: var(--btn-s); padding: 0; border: 0; background: none; color: var(--ink); font-size: var(--fs-body); font-weight: var(--fw-strong); text-decoration: none; text-align: left; }
html[data-skin="v2"] .lcard .lc-links .lc-tog { color: var(--sub-ink); }
html[data-skin="v2"] .lcard .lc-tog::after { content: ''; width: 7px; height: 7px; margin: 0 var(--sp-1) 0 var(--sp-2); border-right: var(--stroke) solid currentColor; border-bottom: var(--stroke) solid currentColor; transform: rotate(45deg) translateY(-3px); }
html[data-skin="v2"] .lcard .lc-tog[aria-expanded="true"]::after { transform: rotate(-135deg); }
html[data-skin="v2"] .lcard .lc-more { display: grid; grid-template-columns: 1fr 1fr; gap: 0 var(--sp-4); border-top: var(--bw) solid var(--line); }
html[data-skin="v2"] .lcard .lc-more.hidden { display: none; }
html[data-skin="v2"] .lcard .lc-src { margin-top: var(--sp-2); font-size: var(--fs-cap); line-height: var(--lh-body); color: var(--sub-ink); }
html[data-skin="v2"] .lcard .rep-note { margin-top: var(--sp-2); }
html[data-skin="v2"] .lcard .rep-done { font-size: var(--fs-body); font-weight: var(--fw-strong); margin: var(--sp-2) 0; }
html[data-skin="v2"] .lcard .rep-done::before { display: none; }
`;
function injectCss(doc) {
  if (doc.getElementById('lc-css')) return;
  const s = doc.createElement('style'); s.id = 'lc-css'; s.textContent = CSS; doc.head.append(s);
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── 글 만들기 도우미(밖에서도 씀) ──
/** 'HH:MM'(24:30 꼴 포함) → '밤 11시' · '밤 11시 30분' · '자정' · '새벽 1시' */
export function timeWords(hhmm) {
  const v = dayMin(hhmm);
  if (v == null) return '';
  const h = Math.floor(v / 60) % 24, m = v % 60;
  if (v === 24 * 60) return '밤 12시';   // 문구 점검 35(12/18): '밤 12시 30분'과 한 벌
  let word;
  if (v >= 24 * 60) word = h === 0 ? '밤 12시' : `새벽 ${h}시`;
  else if (h < 12) word = `오전 ${h}시`;
  else if (h < 18) word = `오후 ${h - 12}시`;
  else if (h < 21) word = `저녁 ${h - 12}시`;
  else word = `밤 ${h - 12}시`;
  return m ? `${word} ${m}분` : word;
}
/** 분 → '1시간 30분' · '25분' */
export function durWords(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60), r = m % 60;
  return h ? (r ? `${h}시간 ${r}분` : `${h}시간`) : `${r}분`;
}
/** 원 → '1만 2천 원' · '2만 원' · '9,000원' */
export function wonWords(won) {
  const n = Math.round(+won);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 10000) return n.toLocaleString('ko-KR') + '원';
  const man = Math.floor(n / 10000), rest = n % 10000;
  if (!rest) return `${man}만 원`;
  if (rest % 1000 === 0) return `${man}만 ${rest / 1000}천 원`;
  return `${man}만 ${rest.toLocaleString('ko-KR')}원`;
}
/** 카드에 적는 값: '1만 2천 원'이 한 덩어리로 줄을 넘어가게(사이 빈칸 = 안 끊기는 빈칸) */
const wonLump = (won) => wonWords(won).replace(/ /g, '\u00A0');
/** 'HH:MM'(24:22) → '0:22' */
export function clock(hhmm) {
  const v = dayMin(hhmm);
  if (v == null) return '';
  const h = Math.floor(v / 60) % 24, m = v % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}
/** 분(운행일 기준) → 'H:MM' */
function minClock(v) { const h = Math.floor(v / 60) % 24, m = v % 60; return `${h}:${String(m).padStart(2, '0')}`; }
/** 걷는 분(직선 × 1.3 ÷ 67m/분 · 올림) */
export function walkMin(m) { return m == null ? null : Math.max(1, Math.ceil((m * 1.3) / WALK_M_PER_MIN)); }

/**
 * 막차 줄 재료: /api/lasttrain/table 응답(또는 이미 고른 {station, hub, t, lat, lng}) + 가게 → 가까운 역 · 허브 · 막차
 * 반환 {station, line, hub, t('24:22'), walk(분), dist(m)} | null
 */
export function bandFor(table, store, nowDate) {
  if (!table) return null;
  if (store && (store.lat == null || store.lng == null)) store = null;   // 자리 없는 가게(직접 적은 이름) — 0,0 에서 재면 '걸어서 약 25만 분'이 됨 → 막차 시각만
  if (table.station && table.t) {
    const d = store && table.lat != null ? distM(store, table) : null;
    return { station: table.station, line: table.line, hub: table.hub, t: table.t, dist: d, walk: walkMin(d), asof: table.asof || null };
  }
  const st = (table.stations || []).filter((s) => s.lat != null);
  if (!st.length) return null;
  const dayType = table.day_type || dayTypeOf(nowDate);
  const def = table.band_default && (table.band_default[dayType] || table.band_default);
  // 막차 띠와 같은 허브(band_default.hub)로 가는 역을 먼저 — 없으면 가장 가까운 역의 첫 허브
  const withHub = def && def.hub ? st.filter((s) => s.days && s.days[dayType] && s.days[dayType].lastTo && s.days[dayType].lastTo[def.hub]) : [];
  const cand = withHub.length ? withHub : st;
  let best = cand[0], bd = Infinity;
  if (store) for (const s of cand) { const d = distM(store, s); if (d < bd) { bd = d; best = s; } }
  const day = best.days && best.days[dayType];
  if (!day) return null;
  let hub = def && def.hub && day.lastTo && day.lastTo[def.hub] ? def.hub : Object.keys(day.lastTo || {})[0];
  const lt = hub && day.lastTo[hub];
  if (!lt) return null;
  return { station: best.name, line: best.line, hub, t: lt.t, dist: store ? bd : null, walk: store ? walkMin(bd) : null, asof: table.asof || null };
}
function dayTypeOf(d) { const k = kst(d || new Date()); return k.dow === 6 ? 'sat' : k.dow === 0 ? 'holiday' : 'weekday'; }

/** 마지막 주문 = min(마감 − 30분, 막차 − 30분) · 5분 단위 내림 → 'H:MM' | null */
export function lastOrder(until, trainT) {
  const u = dayMin(until);
  if (u == null) return null;
  let v = u - 30;
  const tr = dayMin(trainT);
  if (tr != null) v = Math.min(v, tr - 30);
  v = Math.floor(v / 5) * 5;
  return { t: minClock(v), v, byTrain: tr != null && tr - 30 < u - 30 };
}

/** 지도 · 플랫폼 공개 정보 줄(가게 줄의 naver 칸 또는 따로 받은 것) */
function naverOf(store, naver) {
  if (naver && (naver.hours || naver.menus)) return naver;
  if (naver && store && naver.stores && naver.stores[store.id]) return naver.stores[store.id];
  return (store && store.naver) || null;
}
/** 대표 메뉴 앞 2~3개(대표 표시 먼저) */
function naverMenus(nv) {
  const list = ((nv && nv.menus) || []).filter((m) => m && m.name);
  list.sort((a, b) => (b.repr ? 1 : 0) - (a.repr ? 1 : 0));
  return list.slice(0, 3);
}
/** 운행일 요일(새벽 6시 전이면 어제) */
function serviceDow(nowDate) {
  const d = new Date((nowDate ? +nowDate : Date.now()) - (nowMin(nowDate || new Date()) >= 24 * 60 ? 24 * 3600e3 : 0));
  return DOW[kst(d).dow];
}

// 아이콘(누르지 않는 그림 · aria-hidden)
const IC = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 4-3 7h3v11"/></svg>',
  train: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l-2-4M15 21l2-4"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5" stroke-dasharray="2 2"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .7 3 2.8 3 6"/></svg>',
  tip: '<svg viewBox="-7 -7 14 14" aria-hidden="true"><circle r="2.6" fill="#fff"/><circle r="5.6" fill="none" stroke="#fff" stroke-dasharray="1.6 1.8"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 21c4-5 7-8 7-11.5a7 7 0 0 0-14 0C5 13 8 16 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const row = (ic, html, cls = '') => `<div class="lrow ${cls}">${IC[ic]}<div>${html}</div></div>`;

/** 기기 열쇠(common.js NH.device() 가 있으면 그것 · 없으면 같은 localStorage 칸 nh.device) */
function deviceKey() {
  try { if (window.NH && typeof window.NH.device === 'function') return window.NH.device(); } catch { /* 다음 */ }
  try {
    let k = localStorage.getItem('nh.device');
    if (!k) {
      const a = new Uint8Array(16); crypto.getRandomValues(a);
      k = btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '').slice(0, 22);
      localStorage.setItem('nh.device', k);
    }
    return k;
  } catch { return null; }
}
const sentKey = (store, type, day) => `nh.rep.${day}.${store}.${type}`;

/** POST /api/report → {ok, type(서버가 실제로 남긴 종류), dup(이미 알린 것), light, tip_n, open_ok_n, reported} · 기기 · 가게 · 운행일 · 종류마다 1번 */
export async function sendReport(type, storeId, opts = {}) {
  const body = { type, store: storeId, device: opts.device || deviceKey() };
  try {
    const r = await fetch(opts.url || '/api/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok && j.ok === true, status: r.status, type: j.type || type, dup: !!j.dup, light: j.light ?? null, tip_n: Number(j.tip_n) || 0, open_ok_n: Number(j.open_ok_n) || 0, reported: !!j.reported, error: j.error || null };
  } catch { return { ok: false, offline: true }; }
}

/** 새 판 카드 다듬기(글틀은 옛 판과 같이 만들고 모양만): 출처 딱지 → 맨 아래 한 줄 · 작은 단추들 → 글 링크 한 묶음 · 가운뎃점으로 이은 글 → 쉼표 */
function tidyV2(el, hasLo) {
  const doc = el.ownerDocument; const src = [];
  for (const t of el.querySelectorAll('.src-tag')) {
    const x = t.textContent.trim().replace(/ · /g, ' ');
    if (/^대략/.test(x)) src.push('마지막 주문은 마감과 막차의 30분 전 가운데 이른 쪽으로 계산했어요');
    else if (x !== '사장님' && !src.includes(x)) src.push(x);
    if (x === '사장님') t.replaceWith('(사장님이 적은 메뉴)'); else t.remove();
  }
  for (const n of el.querySelectorAll('.lrow > div, .time small, .kind')) { n.normalize(); for (const c of n.childNodes) if (c.nodeType === 3) c.textContent = c.textContent.replace(/\s*·\s+/g, ', ').replace(/\s{2,}/g, ' '); }
  // 글 단추는 둘만 보임: [카카오맵에서 보기](제보 불이면 '저도 봤어요') · [더 보기] → 나머지(열려 있는 걸 봤어요 · 친구에게 보내기 · 닫혀 있었어요 · 정보가 달라요 · 출처)는 펼쳐야 보임
  const links = doc.createElement('div'); links.className = 'lc-links';
  const more = doc.createElement('div'); more.className = 'lc-more hidden';
  for (const b of el.querySelectorAll('.btnrow:not(.one) > .btn, .linkrow > *')) {
    const first = b.matches('a[href*="map.kakao.com"], [data-act="lit"]'); b.className = ''; if (!first) b.textContent = b.textContent.replace(/\s*›$/, ''); (first ? links : more).append(b);
  }
  for (const r of el.querySelectorAll('.btnrow:not(.one), .linkrow')) if (!r.children.length) r.remove();
  if (more.children.length) {
    const t = doc.createElement('button'); t.type = 'button'; t.className = 'lc-tog'; t.textContent = '더 보기'; t.setAttribute('aria-expanded', 'false');
    t.addEventListener('click', (e) => { e.stopPropagation(); const open = more.classList.toggle('hidden') === false; t.setAttribute('aria-expanded', String(open)); if (open) more.scrollIntoView({ block: 'nearest' }); });
    links.append(t);
  }
  if (links.children.length) el.append(links, more);
  if (src.length) { const p = doc.createElement('p'); p.className = 'lc-src'; const lo = src.filter((x) => /^마지막 주문/.test(x)), r = src.filter((x) => !/^마지막 주문/.test(x)); p.textContent = [r.length ? `자료는 ${r.join(', ')}이에요` : '', lo[0] || ''].filter(Boolean).join('. ') + '.'; el.append(p); }
}

/**
 * el = 카드를 넣을 곳(.sheet 안 · 또는 .sheet 자체)
 * opts = {
 *   store(/api/stores-all 한 줄 · 없어도 됨), light(/api/lights 한 줄 · 없으면 '불 안 켠 가게'),
 *   band(/api/lasttrain/table 응답 또는 {station, hub, t, lat, lng}), nowDate(시연 시계 Date),
 *   naver(공개 정보 줄 · 없으면 store.naver), from({lat, lng} · 손님 위치 또는 시연 기준점 · 서버로 안 보냄),
 *   fromLabel('성수역' 같은 기준점 이름 · 있으면 거리 앞에 붙임), rules, onClose(), onReport(type, res), device, howUrl('/how'),
 *   onWalk({store, name, kakaoUrl})(주면 불 켠 가게 카드에 [길 안내 시작] 단추가 생김)
 *   onShare({store, name, light}) → Promise<알림 글>(주면 작은 링크 줄 위에 [친구에게 보내기] · J31 초대 12/18 · 이름은 카드에 보이는 이름 그대로)
 * }
 * 반환 = {el, ms(그린 시간), lines[](넣은 줄 이름)}
 */
export function renderLightCard(el, opts = {}) {
  const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const doc = el.ownerDocument || document;
  injectCss(doc);
  const { light = null, nowDate = new Date(), from = null } = opts;
  const noSpot = !!(light && light.noSpot);   // 직접 적은 가게(서버에 자리 값이 없음) — 화면이 골목 가운데 둘레에 그린 것이라 거리 · 길 안내 · 카카오맵에는 쓰지 않음
  const store = opts.store || (light ? { id: light.store || light.id, nm: light.nm, lat: noSpot ? null : light.lat, lng: noSpot ? null : light.lng, area: light.area } : null);
  if (!store) { el.innerHTML = ''; return { el, ms: 0, lines: [] }; }
  const f = (light && light.flags) || {};
  const kind = light ? (light.kind || 'real') : 'none';
  const isTip = kind === 'tip';
  const isLit = !!light && !isTip;
  const nm = (light && light.nm) || [store.nm, store.br].filter(Boolean).join(' ');
  const bar = !!(f.bar ?? (store.kind === 'bar' || store.bar_hint));
  const onnuri = (f.onnuri ?? store.onnuri) === true ? 'match' : (f.onnuri ?? store.onnuri);
  const dalbitV = f.dalbit !== undefined ? f.dalbit : store.dalbit;
  const dalbit = dalbitV === true ? 'match' : dalbitV;
  const hour = kst(nowDate).h;
  const dalbitNow = (dalbit === 'match' || dalbit === 'owner') && hour >= 17 && hour < 24;
  const help = !!(f.help ?? store.help);
  const nv = naverOf(store, opts.naver);
  const lines = [];

  // 거리(직선 · 서버로 위치를 보내지 않고 이 화면에서만 셈)
  const dist = from && store.lat != null ? distM(from, store) : null;
  const near = dist != null && dist <= REPORT_RADIUS_M;

  // 1) 머리: 상호 · 업종 · 거리
  const V2 = doc.documentElement.dataset.skin === 'v2';   // 새 판(?skin=v2)일 때만 글 모양을 바꿈 · 값은 같음
  const kindWords = [store.sc || store.ind, bar && !V2 ? '술집' : null].filter(Boolean).join(' · ');
  const distWords = dist != null ? `${opts.fromLabel ? opts.fromLabel + '에서 ' : ''}직선 ${dist < 1000 ? Math.round(dist / 10) * 10 + 'm' : (dist / 1000).toFixed(1) + 'km'} · 걸어서 약 ${walkMin(dist)}분` : '';
  let h = `<div class="grab" aria-hidden="true"></div>`;
  if (opts.onClose) h += `<button class="icon-btn x" data-act="close" aria-label="닫기" style="position:absolute;right:10px;top:12px">${IC.x}</button>`;
  h += `<div class="head"><div><div class="nm">${esc(nm)}</div><div class="kind">${esc(kindWords)}${kindWords && distWords ? ' · ' : ''}${esc(distWords)}</div></div></div>`;
  lines.push('head');

  // 2) 칩
  const chips = [];
  if (bar) chips.push('<span class="pill bar-t">술집</span>');
  if (onnuri === 'match') chips.push('<span class="pill onnuri" title="공식 명단과 이름 · 주소가 맞아요 · 결제 전 가게에 확인">온누리</span>');
  else if (onnuri === 'owner') chips.push('<span class="pill onnuri owner" title="사장님 표시 · 확인 전 · 결제 전 가게에 확인">온누리 · 사장님 표시</span>');
  if (dalbitNow) chips.push(`<span class="pill dalbit${dalbit === 'owner' ? ' owner' : ''}" title="달빛상품권 · 17~24시에만 · 결제 전 가게에 확인">달빛 17~24시</span>`);
  if (help) chips.push('<span class="pill help-t" title="서울시 데이터로 고른 응원 골목 · 기준은 /how">응원 골목</span>');
  if (kind === 'seed') chips.push('<span class="pill demo-t">시연</span>');
  if (kind === 'trial') chips.push('<span class="pill trial-t">체험</span>');
  // 테스트 매장(J44 · 12/18): 사장님 불(real)은 본선 동안 모두 휴대폰 번호만 확인한 테스트 매장(서버 light.test) — 실제 매장 불처럼 보이지 않게
  if (kind === 'real' && light && light.test) chips.push('<span class="pill trial-t" title="휴대폰 번호만 확인한 테스트 매장 · 실제로 여는지는 가게에 확인">테스트 매장 · 확인 전</span>');
  if (isTip) chips.push(`<span class="pill tip-t">${IC.tip}손님 제보 · 확인 전</span>`);
  if (chips.length) { h += `<div class="chips">${chips.join('')}</div>`; lines.push('chips'); }

  // 3) 큰 글(시각)
  const band = bandFor(opts.band, store.lat != null ? store : null, nowDate);
  if (isLit && light.until) {
    const left = dayMin(light.until) - nowMin(nowDate);
    const lo = lastOrder(light.until, band && band.t);
    const pressed = light.lit_at ? kst(new Date(light.lit_at)) : null;
    const hm = pressed ? `${pressed.h}:${String(pressed.m).padStart(2, '0')}` : '';
    const OPEN = V2 ? '오늘 밤 열게요' : '엽니다';   // 사장님 화면 큰 단추 이름(새 판에서 바뀜)
    const who = kind === 'seed' ? '시연용으로 미리 심은 불이에요'
      : kind === 'trial' ? `체험으로 ${hm ? hm + '에 ' : ''}켠 불이에요 · 실제 영업과는 상관없어요`
      : light.test ? `테스트 매장이 ${hm ? hm + '에 ' : ''}[${OPEN}]를 눌렀어요 · 실제로 여는지는 가게에 확인`
      : (pressed ? `가게에서 ${hm}에 [${OPEN}]를 눌렀어요` : `가게가 [${OPEN}]로 정한 시각이에요`);
    const okN = light.open_ok_n || (light.confirms && light.confirms.n) || 0;
    let big;
    if (left <= 0) big = `<div class="time off">${esc(timeWords(light.until))} 마감 시각이 지났어요`;
    else if (V2) big = `<div class="time${left <= 30 ? ' soon' : ''}"><span class="lc-till">${esc(timeWords(light.until))}까지 <em>${left <= 30 ? '곧 닫혀요 · ' : ''}${durWords(left)} 남았어요</em></span>`;
    else if (left <= 30) big = `<div class="time soon">곧 닫혀요 · ${esc(timeWords(light.until))}까지 ${durWords(left)} 남았어요`;
    else big = `<div class="time">지금부터 ${esc(timeWords(light.until))}까지 · ${durWords(left)} 남았어요`;
    big += `<small>${esc(who)}<span class="ok-n">${okN ? ` · 손님이 열려 있음 확인 ${okN}명` : ''}</span>${f.reported ? ' · 손님이 닫혀 있었다고 알려 줬어요' : ''}</small>`;
    if (lo && left > 0) big += lo.v <= nowMin(nowDate) ? `<small>마지막 주문 시각(약 ${lo.t})이 지났을 수 있어요 · 가게에 확인</small>` : `<small>마지막 주문 약 ${lo.t} <span class="src-tag" title="마지막 주문 = 마감 30분 전과 막차 30분 전 중 이른 쪽 · 5분 단위 내림">대략 · 마감 · 막차 30분 전 중 이른 쪽</span></small>`;
    h += big + '</div>';
    lines.push('time');
  } else if (isTip) {
    const n = light.tip_n ?? (light.tips && light.tips.n) ?? 1;
    const last = light.tip_last || (light.tips && light.tips.last) || '';
    h += `<div class="time off">손님 제보 <span class="tip-n">${n}</span>명 · 확인 전${last ? ` · 마지막 ${esc(last)}` : ''}<small>가게가 켠 불이 아니라서 마감 시각은 몰라요 · 오늘 밤이 끝나는 아침 6시에 사라져요</small></div>`;
    lines.push('tip');
  } else {
    h += `<div class="time off">아직 사장님이 불을 안 켰어요</div>`;
    lines.push('unlit');
    const hr = nv && nv.hours && nv.hours[serviceDow(nowDate)];
    if (hr && hr.start && hr.end) {
      h += row('clock', `사장님이 설정해 둔 영업시간: 오늘 <b>${esc(hr.start)}~${esc(hr.end)}</b>${hr.lastOrder ? ` · 마지막 주문 ${esc(hr.lastOrder)}` : ''} <span class="src-tag naver">${NAVER_TAG}</span>`);
      lines.push('naverHours');
    }
  }

  if (noSpot) { h += row('pin', '직접 적은 가게라 자리는 골목 가운데로 보여요'); lines.push('noSpot'); }
  const actAt = h.length;   // 새 판(V2)에서 [걷기 안내 시작] 줄이 들어갈 자리(닫는 시각 바로 아래)

  // 4) 대표 메뉴: 사장님 값(card.src '사장님') → 공개 정보 앞 2~3개 → 없으면 숨김(지어내지 않음)
  const card = store.card && store.card.src === '사장님' ? store.card : null;
  if (card) {
    const ms = (card.menus || []).map((m) => Array.isArray(m) ? { name: m[0], price: m[1] } : { name: m.nm || m.name, price: m.price }).filter((m) => m.name).slice(0, 3);
    const extra = [card.party ? `인원 ${card.party}` : null, card.price_band ? `1인 ${card.price_band}` : null].filter(Boolean).join(' · ');
    if (ms.length || extra) {
      h += row('menu', `${ms.length ? '대표 메뉴 <b>' + ms.map((m) => esc(m.name) + (m.price ? ' ' + wonLump(m.price) : '')).join(' · ') + '</b>' : ''}${ms.length && extra ? ' · ' : ''}${esc(extra)} <span class="src-tag owner">사장님</span>`);
      lines.push('menuOwner');
    }
  } else {
    const ms = naverMenus(nv).slice(0, V2 ? 2 : 3);   // 새 판은 두 개까지(한 화면에 들어오게)
    if (ms.length) {
      h += row('menu', `대표 메뉴 <b>${ms.map((m) => esc(m.name) + (m.price ? ' ' + wonLump(m.price) : '')).join(' · ')}</b> <span class="src-tag naver">${NAVER_TAG}</span>`);
      lines.push('menuNaver');
    }
  }

  // 5) 막차 줄
  if (band) {
    // 막차 줄: 가까운 역 · 걷는 분 · 허브까지 막차 · 지났으면 '끊겼어요' · 마감이 '일어날 시각'보다 늦을 때만 일어날 시각(막차 − 걷는 분 − 역 안 5분 − 넉넉히 5분 · 5분 단위 내림)
    const trLeft = dayMin(band.t) - nowMin(nowDate);
    const asofTx = band.asof ? `${Number(String(band.asof).slice(5, 7))}/${Number(String(band.asof).slice(8, 10))}` : '';
    const wakeV = band.walk ? Math.floor((dayMin(band.t) - band.walk - 10) / 5) * 5 : null;
    const untilV = isLit && light.until ? dayMin(light.until) : null;
    const wakeTx = trLeft > 0 && wakeV != null && untilV != null && untilV > wakeV ? ` · 막차를 타려면 ${minClock(wakeV)}에는 일어나세요` : '';
    h += row('train', `${esc(String(band.station).replace(/역$/, ''))}역${band.walk ? ` 걸어서 약 ${band.walk}분` : ''} · <b>${esc(band.hub)}까지 막차 ${clock(band.t)}</b>${trLeft < 0 ? ' · 끊겼어요' : ''}${wakeTx} <span class="src-tag">지하철 시간표${asofTx ? ' · ' + asofTx : ''}</span>`, trLeft < 0 ? 'warn' : undefined);
    lines.push('train');
  }

  // 6) 상품권(온누리 · 달빛) — 둘 다 '결제 전 가게에 확인'
  const gifts = [];
  if (onnuri === 'match') gifts.push('<b>온누리</b> 공식 명단과 이름 · 주소가 맞아요 <span class="src-tag">명단 10/31판</span>');
  else if (onnuri === 'owner') gifts.push('<b>온누리</b> 사장님 표시 · 확인 전');
  if (dalbitNow) gifts.push(`<b>달빛상품권</b> 17~24시에만 ${dalbit === 'owner' ? '· 사장님 표시' : '<span class="src-tag">서울사랑 가맹점 8/10판</span>'}`);
  if (gifts.length) { h += row('gift', gifts.join(' · ') + ' · 결제 전 가게에 확인'); lines.push('gift'); }

  // 7) 술집 주의
  if (bar) { h += row('warn', '청소년에게는 술을 팔지 않아요 · 술 마셨으면 운전하지 마세요', 'warn'); lines.push('bar'); }

  // 8) 단추 · 작은 링크
  // 카카오맵 링크(J20 · 12/18): 카카오 장소 번호를 받아 둔 가게(store.kakao) = 그 가게의 카카오맵 장소 페이지 · 못 받은 가게와 이름을 가린 시연 불 = 이름표 + 좌표 지도 핀
  //   (옛 link/to/이름,좌표 는 카카오맵이 '좌표 한 점 + 자동차 길찾기'로 풀어 그 점의 주소가 도착지로 떴음 · 손님 위치는 싣지 않음)
  const masked = kind === 'seed' && isMaskedName(light && light.nm, store);
  const kakao = kakaoLink({ name: nm, lat: store.lat, lng: store.lng, placeId: masked ? null : store.kakao });
  const how = opts.howUrl || '/how';
  if (isLit) {
    // 걷기 안내(화면이 onWalk 를 준 때만): 남은 거리 · 방향 + 가까워질 때 · 도착할 때 신호 — 위치는 누른 뒤에만 묻고 휴대폰 안에서만 씀
    const canWalk = typeof opts.onWalk === 'function' && store.lat != null && store.lng != null;
    const walkRow = canWalk ? `<div class="btnrow one"><button class="btn lampb sm${V2 ? ' big' : ''}" data-act="walk">걷기 안내 시작<small>가까워지면 알려 드려요</small></button></div>` : '';
    if (V2) h = h.slice(0, actAt) + walkRow + h.slice(actAt); else h += walkRow;
    h += noSpot ? `<div class="btnrow one"><button class="btn ghost sm" data-act="open_ok">열려 있는 걸 봤어요</button></div>` : `<div class="btnrow"${canWalk && !V2 ? ' style="margin-top:8px"' : ''}><a class="btn ${canWalk ? 'ghost' : 'lampb'} sm" href="${kakao}" target="_blank" rel="noopener">카카오맵에서 보기</a><button class="btn ghost sm" data-act="open_ok">열려 있는 걸 봤어요</button></div>`;
    if (typeof opts.onShare === 'function') h += `<div class="linkrow share-row"><button data-act="share">친구에게 보내기 ›</button></div>`;
    h += `<div class="linkrow"><button data-act="closed">가 보니 닫혀 있었어요</button><button data-act="wrong">정보가 달라요</button><a href="${esc(how)}#sources">출처</a></div>`;
    lines.push('buttons');
  } else {
    const label = isTip ? '저도 열려 있는 걸 봤어요' : '불 켜졌어요 제보';
    h += `<div class="btnrow${isTip ? '' : ' one'}"><button class="btn ghost sm${near ? '' : ' is-dim'}" data-act="lit" ${near ? '' : 'aria-disabled="true"'}>${label}</button>${isTip ? `<a class="btn ghost sm" href="/owner/start?store=${encodeURIComponent(store.id)}">사장님이세요? 1분 등록 ›</a>` : ''}</div>`;
    h += `<p class="rep-note">${near ? '휴대폰이 이 가게 300m 안이에요 · 위치는 보내지 않아요' : '가게 가까이에서 제보할 수 있어요(300m 안 · 위치는 휴대폰 안에서만 셈)'}</p>`;
    h += `<div class="linkrow"><button data-act="wrong">정보가 달라요</button><a href="${esc(how)}#sources">출처</a></div>`;
    lines.push('report');
  }
  el.classList.add('lcard');
  el.setAttribute('data-store', store.id);
  el.innerHTML = h;
  if (V2) tidyV2(el, !!(isLit && light.until));

  // 흐린 제보 단추: 눌러도 안 보내고 까닭만 보여 줌
  const dim = el.querySelector('.is-dim');
  if (dim) dim.style.opacity = '.45';

  // 누름 처리
  const day = (() => { const k = kst(new Date(+nowDate - (nowMin(nowDate) >= 24 * 60 ? 24 * 3600e3 : 0))); return `${k.y}${String(k.mo).padStart(2, '0')}${String(k.d).padStart(2, '0')}`; })();
  el.onclick = async (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b || !el.contains(b)) return;
    const act = b.getAttribute('data-act');
    if (act === 'close') { opts.onClose && opts.onClose(); return; }
    if (act === 'walk') { if (typeof opts.onWalk === 'function') opts.onWalk({ store, name: nm, kakaoUrl: kakao }); return; }
    if (act === 'share') {
      if (typeof opts.onShare !== 'function') return;
      b.setAttribute('aria-busy', 'true');
      const msg = await Promise.resolve(opts.onShare({ store, name: nm, light })).catch(() => '지금은 못 보냈어요 · 잠시 뒤 다시 눌러 주세요');
      b.removeAttribute('aria-busy');
      if (msg) done(b, msg);
      return;
    }
    if (act === 'lit' && !near) { const n = el.querySelector('.rep-note'); if (n) n.textContent = '가게 가까이(300m 안)에서 제보할 수 있어요 · 위치는 휴대폰 안에서만 계산해요'; return; }
    const k = sentKey(store.id, act, day);
    try { if (localStorage.getItem(k)) { done(b, '이미 알려 주셨어요 · 고마워요'); return; } } catch { /* 사생활 모드 */ }
    b.setAttribute('aria-busy', 'true');
    const res = await sendReport(act, store.id, { device: opts.device });
    b.removeAttribute('aria-busy');
    if (res.ok) { try { localStorage.setItem(k, '1'); } catch { /* 무시 */ } }
    // 서버가 실제로 남긴 종류(type)로 말함 — 불이 이미 켜진 가게의 제보는 '열려 있음 확인'으로, 불이 없는 가게의 확인은 제보로 남음
    const kindSent = res.type || act;
    const tipN = res.tip_n || 0, okNow = res.open_ok_n || 0;
    let msg;
    if (!res.ok) msg = res.status === 403 || res.status === 404 ? '이 가게는 제보를 받지 않아요' : '지금은 못 보냈어요 · 잠시 뒤 다시 눌러 주세요';
    else if (kindSent === 'lit') {
      msg = res.dup ? `이미 알려 주셨어요 · 고마워요${tipN ? ` · 지금까지 제보 ${tipN}명` : ''}`
        : tipN >= 2 ? `고마워요 · 제보 ${tipN}명째예요 · 확인 전 불로 보여요` : '고마워요 · 첫 제보예요 · 확인 전 불로 보여요';
    } else if (kindSent === 'open_ok') {
      const pre = act === 'lit' ? '사장님이 이미 불을 켠 가게예요 · ' : '';
      msg = res.dup ? `이미 알려 주셨어요 · 고마워요${okNow ? ` · 지금까지 확인 ${okNow}명` : ''}`
        : `${pre}고마워요 · 열려 있다고 남겼어요${okNow >= 2 ? ` · 확인 ${okNow}명째예요` : ''}`;
    } else if (res.dup) msg = '이미 알려 주셨어요 · 고마워요';
    else msg = kindSent === 'closed' ? '고마워요 · 닫혀 있었다고 남겼어요' : '고마워요 · 확인해 볼게요';
    // 카드 안 숫자도 그 자리에서 맞춤
    if (res.ok && kindSent === 'lit' && tipN) { const t = el.querySelector('.tip-n'); if (t) t.textContent = String(tipN); }
    if (res.ok && kindSent === 'open_ok' && okNow) { const t = el.querySelector('.ok-n'); if (t) t.textContent = ` · 손님이 열려 있음 확인 ${okNow}명`; }
    done(b, msg);
    opts.onReport && opts.onReport(act, res);
  };
  function done(b, msg) {
    let d = el.querySelector('.rep-done');
    if (!d) { d = doc.createElement('div'); d.className = 'rep-done'; d.setAttribute('role', 'status'); (b.closest('.btnrow, .linkrow, .lc-more, .lc-links') || el).after(d); }
    d.textContent = msg;
  }
  const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return { el, ms, lines };
}
