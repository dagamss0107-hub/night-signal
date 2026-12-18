// 손님 화면 새 판(통과본 04 · 12/18 다감님 검수 · inbox/muse/design-review/04-near.html) — <html data-skin="v2"> 일 때만 near.js 가 불러 씀(없으면 아무것도 안 함)
// 하는 일(모양만 · 기능은 원래 단추를 누르는 대리 단추로):
//   ① 머리줄 [골목 이름 ⌄] … [처음으로] [사용 방법] → 한 문장 → 'n곳 열림' + 덜 붐비는 골목(#calmBtn 그대로)
//   ② 골목길 판(#cards) = 켜진 가게 이름이 길 위에 한 곳씩 · 바로 아래 마감 시각(위치를 허락한 때만 걷는 분) · 누르면 지금 카드 그대로(.ncard)
//      길 그림은 실제 지도가 아니라 배경 그림(가까운 차례로 놓음) · 실제 자리는 [지도로 보기]
//   ③ 후킹 한 줄 → 큰 단추 [가장 가까운 골목으로 가기](= 내 근처) → 작은 글 [불 켜지면 알림 받기](= 손님 고리 종) [지도로 보기] [더 보기]
//   ④ [더 보기] 종이 판 = 가게 종류 · 막차 · 불빛 읽는 법 · 친구에게 보내기 · 골목 소식 · 자료 출처
//   ⑤ 지도 = 길은 흰색 5~9% · 불은 납작한 한 점 + 옅은 고리 한 겹 · 이름은 글자만 · 붙어 있으면 'n곳' · 원래 불(.lt)은 보이지 않게만 두고 누름은 그대로
// 색: 불빛 하나 · 연보라 = 시연 · 체험 · 테스트 매장의 작은 점에만 · 손님 제보 = 흰 점
import { openSheet, closeSheet, isOpen } from '/lib/sheet.js';

const NS = 'http://www.w3.org/2000/svg';
const $ = (id) => document.getElementById(id);
const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const sv = (tag, attrs, txt) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, String(v)); if (txt != null) e.textContent = txt; return e; };
const on = (el, f, opts = { subtree: true, childList: true, characterData: true, attributes: true }) => { if (el) new MutationObserver(f).observe(el, opts); };
const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LIT_MS = 1200;   // 켜지는 시간(near.html 의 v2lit 과 같게)
const shortName = (n) => String(n || '').replace(/^[^·]{1,8} · /, '');   // '건대 · 주점 ①' → '주점 ①'(골목 이름은 머리줄에 있음)
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/** 불 하나(지도 · 불빛 읽는 법 같은 그림): 납작한 점 + 옅은 고리 한 겹 · o = {n(묶음 곳 수), mark(시연 · 체험 · 테스트 = 연보라 점), dim} */
export function lampGlyph(parent, o = {}) {
  const many = (o.n || 1) > 1;
  const g = sv('g', { class: 'v2lamp' + (many ? ' v2clu' : '') + (o.dim ? ' v2dim' : '') });
  const r = many ? 8 : 6;
  g.append(sv('circle', { class: 'v2halo', r: r + 6 }), sv('circle', { class: 'v2dot', r }), sv('circle', { class: 'v2shade', r }));
  if (o.mark) g.append(sv('circle', { class: 'v2trial', cx: r + 1, cy: -r - 1, r: 3 }));
  parent.append(g);
  return { g, half: r + 6 };
}

// ── 골목길 판의 겉모양 한곳(톤을 바꿀 때는 여기 LOOK 과 near.html 의 .v3* 규칙만 갈면 됨 · 자리 id · data-id · 누름은 board() 가 맡음) ──
const LOOK = {
  // 첫 화면 글(한 곳 · 낮은 화면에서는 줄바꿈 없이 한 줄)
  title: '골목의 불을 <br>밝혀 주세요.',
  desc: '일일이 확인하지 않아도, 불 켜진 가게와 상품권 쓸 수 있는 가게가 한눈에 보여요.',
  // 시장 골목 바탕(디자인 창 값 · 12/18 밤) — 꺼진 판 위에 켜진 판을 겹쳐 두고 [지금 갈게요] 뒤에 켜진 판을 드러냄
  //   기본 켬 · 주소 ?hero=snow · ?hero=steps 면 사진 없이(첫 화면과 같은 낱말) · 새 그림은 같은 이름으로 덮고 ?v= 를 첫 화면과 같이 올림(같은 주소라 한 번만 받음) · 그림이 없거나 못 받으면 사진 없는 지금 화면 그대로
  photo: { on: true, off: '/media/market-1.webp?v=4', lit: '/media/market-5.webp?v=4', big: '불 밝히러 가기', litTitle: '골목이 밝아졌어요.', cap: 'Meta AI로 만든 그림' },
  xs: [.08, .5, .13, .46, .2, .54, .05, .42],   // 가로 자리(왼쪽 · 오른쪽 번갈아 · 통과본 배치)
  step: [62, 92], signH: 52,                    // 간판 사이 세로 간격(가장 좁게 · 가장 넓게) · 간판 한 칸 높이
  // 배경 길: 세로 한 줄 + 가로 길 두 굵기 + 비스듬한 길(통과본 값 · 흰색 3~4.5%)
  street(h, w) {
    let s = `<i style="left:${Math.round(w * .43)}px;top:-10px;bottom:-10px;width:24px;opacity:.045"></i>`;
    for (let y = 128, k = 0; y < h + 60; y += 110, k++) s += `<i style="left:-10px;right:-10px;top:${y}px;height:${k % 2 ? 18 : 20}px;opacity:${k % 2 ? .035 : .04}"></i>`;
    for (let y = 196; y < h + 120; y += 330) s += `<i style="left:-50px;width:${w + 100}px;top:${y}px;height:14px;opacity:.03;transform:rotate(-16deg)"></i>`;
    return s;
  },
  // 이름 없는 어두운 점 = 아직 불을 안 켠 가게(수는 뜻 없이 몇 개만 · 실제 가게를 '닫음'으로 단정하지 않으려고 이름을 적지 않음)
  dots(h, w, ys) {
    let s = '';
    const free = (y) => !ys.some((v) => y > v - 14 && y < v + 58);
    for (const [fx, y] of [[.78, 26], [.3, 92], [.88, 150], [.06, 214], [.7, 262], [.34, 316], [.9, 372], [.16, 428], [.62, 486]]) if (y < h - 12 && (free(y) || fx > .74)) s += `<b style="left:${Math.round(w * fx)}px;top:${y}px"></b>`;
    return s;
  },
  // 간판 속 글: r = {name, tag(시연 · 체험 · 테스트 매장), till, walk, gift(상품권)}
  sign: (r, hasMe) => `<span class="sign-on"><i aria-hidden="true"></i><span>${esc(shortName(r.name))}</span>${r.tag ? `<em>${esc(r.tag)}</em>` : ''}</span><span class="sign-sub">${esc(r.till)}${hasMe && r.walk ? ` · ${r.walk}분` : ''}${r.gift ? `<span class="v3gift">${esc(r.gift)}</span>` : ''}</span>`,
};

export function initSkin(api = {}) {
  document.documentElement.classList.add('v2-near');

  // ── ① 머리줄(원래 #tband · #row1 · #row2 는 숨기고 대리 단추로) ──
  const proxy = (orig, label, cls, after) => {
    const b = mk('button', cls);
    b.type = 'button';
    if (orig.id) b.dataset.for = orig.id; else if (orig.dataset.f) b.dataset.for = 'f-' + orig.dataset.f; else if (orig.dataset.guide) b.dataset.for = 'guide';   // 재는 도구가 원래 단추(숨김)와 이 대리 단추를 짝지어 보게
    const sync = () => { b.classList.toggle('on', orig.classList.contains('on')); b.textContent = typeof label === 'function' ? label() : label || orig.textContent.trim(); };
    sync(); on(orig, sync);
    b.addEventListener('click', () => { if (after) after(); orig.click(); });
    return b;
  };
  const top = document.querySelector('.top');
  const head = mk('div', 'v3head');
  const place = proxy($('areaBtn'), () => $('areaName').textContent, 'v3place');
  place.setAttribute('aria-haspopup', 'dialog'); place.setAttribute('aria-label', '골목 고르기'); on($('areaName'), () => place.setAttribute('aria-label', `${$('areaName').textContent} · 골목 고르기`));
  const right = mk('div', 'v3right');
  const home = mk('a', 'v3quiet', '처음으로'); home.href = '/?nointro=1'; right.append(home);
  const guideBtn = document.querySelector('#row1 [data-guide]');
  if (guideBtn) right.append(proxy(guideBtn, '사용 방법', 'v3quiet'));
  head.append(place, right);
  top.prepend(head);

  // ── 본문: 한 문장 · n곳 열림 · 덜 붐비는 골목 ──
  const strip = $('strip'), cards = $('cards');
  const title = mk('p', 'v3title t-h1c', '불 켜진 가게를 찾고 있어요'); title.setAttribute('role', 'heading'); title.setAttribute('aria-level', '1');
  const desc = mk('p', 'v3desc', LOOK.desc);
  const sub = mk('div', 'v3sub');
  const count = mk('span', 'v3count');
  sub.append(count, $('calmBtn'));
  strip.prepend(title, desc, sub);
  // ── 후킹 · 큰 단추 · 작은 글 ──
  const foot = mk('div', 'v3foot');
  const hook = mk('p', 'hook');
  const big = mk('button', 'big', '가장 가까운 골목으로 가기'); big.type = 'button'; big.dataset.for = 'meBtn';
  big.addEventListener('click', async () => {   // 다음 화면을 여는 일은 near.js goNearest(더 가까운 골목 · 가게 카드 · 골목 고르기 판)
    if (big.getAttribute('aria-busy') === 'true') return;
    big.setAttribute('aria-busy', 'true');
    try { if (api.onBig) await api.onBig(); else $('meBtn').click(); } finally { big.removeAttribute('aria-busy'); }
  });
  const under = mk('p', 'under');
  const bell = mk('button', 'hidden', '불 켜지면 알림 받기'); bell.type = 'button'; bell.dataset.for = 'glBellBtn';
  const view = mk('button', 'v3view', '지도로 보기'); view.type = 'button';
  const more = mk('button', null, '더 보기'); more.type = 'button'; more.setAttribute('aria-haspopup', 'dialog');
  under.append(bell, view, more);
  const slot = mk('p'); slot.setAttribute('data-demo-slot', '');   // 시연 시계 = 맨 아래 가장 작은 글 한 줄(네 화면 같은 자리 · 모양은 theme.css)
  const band = $('demoBand'); if (band) { slot.append(band); band.classList.add('at-end'); }
  foot.append(hook, big, under, slot);
  cards.after(foot);

  // 골목길 ↔ 지도(휴대폰 · 넓은 화면은 둘 다 보임)
  const setView = (m) => { document.documentElement.classList.toggle('v3-map', m); view.textContent = m ? '골목길로 보기' : '지도로 보기'; };
  view.addEventListener('click', () => setView(!document.documentElement.classList.contains('v3-map')));

  // 손님 고리 종(lib/guest-loop.js 가 나중에 넣음 · 서버 길이 없으면 안 생김 → 이 글도 안 보임)
  let bellOf = null;
  const findBell = () => {
    const b = $('glBellBtn');
    if (b === bellOf) return;
    bellOf = b; bell.classList.toggle('hidden', !b);
    if (!b) return;
    const sync = () => { const o = b.getAttribute('aria-pressed') === 'true'; bell.setAttribute('aria-pressed', String(o)); const st = b.dataset.state; bell.textContent = !o ? '불 켜지면 알림 받기' : st === 'here' ? '이 화면에서만 알림' : st === 'asking' ? '알림 허락을 기다려요' : '알림 켜 둠'; };
    sync(); on(b, sync);
    on($('glBellNote'), () => {   // 종의 안내 글(숨긴 자리)을 머리줄 아래 한 줄로 · 글 안의 단추('닫아도 받기')는 원래 단추를 누름
      const note = $('glBellNote'), t = note.textContent; const s = $('say');
      if (t) { s.innerHTML = note.innerHTML; const from = note.querySelectorAll('a, button'); s.querySelectorAll('a, button').forEach((x, i) => { x.removeAttribute('id'); x.addEventListener('click', (e) => { e.preventDefault(); if (from[i]) from[i].click(); }); }); s.classList.remove('hidden'); s.dataset.bell = '1'; } else if (s.dataset.bell) { s.classList.add('hidden'); delete s.dataset.bell; } });
  };
  findBell(); on(strip, findBell, { childList: true, subtree: true });
  bell.addEventListener('click', () => { if (bellOf) bellOf.click(); });

  // ── ④ [더 보기] 종이 판 ──
  const ms = mk('div', 'sheet v3more'); ms.id = 'moreSheet'; ms.setAttribute('role', 'dialog'); ms.setAttribute('aria-label', '이 골목 더 보기'); ms.setAttribute('aria-hidden', 'true');
  ms.innerHTML = '<div class="grab" aria-hidden="true"></div><button class="icon-btn x" type="button" aria-label="닫기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h3></h3>';
  ms.querySelector('.x').addEventListener('click', () => closeSheet(ms));
  const shut = () => closeSheet(ms);
  const kinds = mk('div', 'v3kinds'); kinds.setAttribute('role', 'group'); kinds.setAttribute('aria-label', '가게 종류 고르기');
  for (const [f, t] of [['all', '전부'], ['food', '식사'], ['bar', '술집'], ['onnuri', '온누리 되는 곳']]) { const o = document.querySelector(`#row2 [data-f="${f}"]`); if (o) kinds.append(proxy(o, t, 'v3kind', shut)); }
  const line = (name, orig) => { const b = mk('button', 'v3line'); b.type = 'button'; if (orig && orig.id) b.dataset.for = orig.id; b.append(mk('b', null, name), mk('span')); b.addEventListener('click', () => { shut(); orig.click(); }); return b; };
  const train = line('지하철 막차', $('tband'));
  const updTrain = () => { const t = ($('tb1') && $('tb1').textContent) || ''; const m = /·\s*([^·]+?)까지 막차\s*(\d{1,2}:\d{2})/.exec(t) || /()막차\s*(\d{1,2}:\d{2})/.exec(t); train.lastChild.textContent = m ? `${m[1] ? m[1].trim() + '까지 ' : ''}${m[2]}` : ''; train.classList.toggle('hidden', !m); };
  updTrain(); on($('tband'), updTrain);
  const how = line('불빛 읽는 법', $('legendBtn'));
  const share = line('친구에게 보내기', $('shareArea'));
  const updShare = () => share.classList.toggle('hidden', $('shareArea').classList.contains('hidden')); updShare(); on($('shareArea'), updShare);
  const notes = mk('div', 'v3notes');
  const src = mk('p', 'tiny'); src.innerHTML = '가게 자리는 공공데이터포털 상가정보, 혼잡도는 서울시 실시간 도시데이터, 지도는 © OpenStreetMap 자료예요. <a href="/how#sources">자료 전부 보기</a>';
  ms.append(kinds, train, how, share, notes, src);
  document.body.append(ms);
  more.addEventListener('click', () => {
    ms.querySelector('h3').textContent = $('areaName').textContent;
    notes.textContent = '';
    for (const [id, tx] of [['prom', 'promTx'], ['glowTx', 'glowTx'], ['dal', 'dalTx'], ['invN', 'invN']]) { const e = $(id); if (e && !e.classList.contains('hidden')) notes.append(mk('p', null, $(tx).textContent.replace(/ · 시연$/, '. 시연용 숫자예요').replace(/ · /g, ', '))); }
    for (const s of ['areaSheet', 'legend', 'trainSheet', 'sheet']) if (isOpen($(s))) closeSheet($(s), s !== 'sheet');
    openSheet(ms, { bg: $('bg'), history: true });
  });

  // ── ② 골목길 판 ──
  const born = new Map();   // 불 → 처음 보인 시각(다시 그려도 켜지는 움직임이 처음부터 다시 돌지 않게)
  let lastKey = '', lastRows = null, lastState = null;
  function board(st) {
    lastState = st;
    const { rows, n, ok, prom, label, hasMe, others, filter, nShop, trialArea, openId } = st;
    // 문장 · 수 · 후킹 — 사실일 때만 그 문장을 씀
    const loading = ok === null, bad = ok === false;
    const lit = !loading && !bad && n > 0;
    desc.classList.toggle('hidden', !lit);
    if (lit) title.innerHTML = LOOK.title; else title.textContent = loading ? '불 켜진 가게를 찾고 있어요' : bad ? '불 켜진 가게를 아직 못 불러왔어요' : filter !== 'all' ? '고른 종류에는 켜진 불이 없어요.' : '이 골목은 아직 조용해요.';
    count.innerHTML = loading || bad ? '' : `${n ? `<b>${n}곳 열림</b> ` : ''}${prom ? '오늘은 같이 여는 날' : n ? (hasMe ? '내 위치에서 가까운 곳부터' : '가까운 곳부터') : `꺼진 가게 ${Number(nShop || 0).toLocaleString('ko-KR')}곳`}`;
    count.title = label || '';
    hook.innerHTML = loading || bad ? '' : n ? '가까운 가게는 아직 <b>열려</b> 있어요' : others ? '다른 골목은 아직 <b>켜져</b> 있어요' : '';
    // 사진 바탕에 켜진 가게가 있을 때만 시안 글(후킹 없음 · '불 밝히러 가기') · 0곳 · 못 받음 · 사진 없음은 지금 글 그대로
    const photoLit = lit && document.documentElement.classList.contains('v3-photo');
    if (photoLit) hook.innerHTML = '';
    big.textContent = photoLit ? LOOK.photo.big : '가장 가까운 골목으로 가기';
    // 간판
    const W = cards.clientWidth || 342, H = cards.clientHeight || 360;
    const key = JSON.stringify([rows, n, ok, openId, Math.round(W), Math.round(H), trialArea]);
    if (key === lastKey) return;
    lastKey = key; lastRows = rows;
    cards.className = 'cards v3board';
    if (!rows.length) {
      cards.innerHTML = `<div class="v3road" aria-hidden="true" style="height:${H}px">${LOOK.street(H, W)}${LOOK.dots(H, W, [])}</div>`
        + (loading || bad ? '' : `<div class="v3none">${trialArea ? '<a href="/try">체험으로 불 켜 보기</a>' : ''}<a href="/owner/start">사장님이세요? 1분 등록</a></div>`);
      return;
    }
    if (root.classList.contains('v3-photo')) {   // 사진 바탕: 길 그림 대신 사진이 보이니 가게는 아래쪽에 한 줄씩(이름 · 상품권 · 마감)
      cards.innerHTML = rows.map((r) => `<button class="ncard v3sign${r.tip ? ' tip' : ''}${r.dim ? ' dim' : ''}${openId && openId === r.store ? ' on' : ''}" type="button" data-id="${esc(r.id)}" data-store="${esc(r.store)}">${LOOK.sign(r, hasMe)}</button>`).join('');
      return;
    }
    const step = rows.length > 1 ? Math.min(LOOK.step[1], Math.max(LOOK.step[0], (H - LOOK.signH - 24) / (rows.length - 1))) : 0;
    const used = step * (rows.length - 1) + LOOK.signH;
    const y0 = Math.max(16, Math.min(44, (H - used) / 2));
    const full = Math.max(H - 2, Math.ceil(y0 + used + 12));
    const ys = rows.map((_, i) => Math.round(y0 + i * step));
    const now = performance.now(); let k = 0; const still = reduced();
    const html = rows.map((r, i) => {
      if (!born.has('b' + r.id)) born.set('b' + r.id, now + Math.min(k++ * 130, 1300));
      const d = born.get('b' + r.id) - now;
      return `<button class="ncard v3sign${r.tip ? ' tip' : ''}${r.dim ? ' dim' : ''}${openId && openId === r.store ? ' on' : ''}${!still && d > -LIT_MS ? ' v2new' : ''}" type="button" data-id="${esc(r.id)}" data-store="${esc(r.store)}" style="top:${ys[i]}px;--x:${LOOK.xs[i % LOOK.xs.length]};--d:${(d / 1000).toFixed(2)}s">`
        + `${LOOK.sign(r, hasMe)}</button>`;
    }).join('');
    const sc = cards.scrollTop;
    cards.innerHTML = `<div class="v3road" aria-hidden="true" style="height:${full}px">${LOOK.street(full, W)}${LOOK.dots(full, W, ys)}</div>${html}`;
    // 오른쪽에 놓인 긴 이름이 밖으로 나가면 왼쪽으로 당김(한 줄에 한 가게라 겹치지 않음)
    for (const b of cards.querySelectorAll('.v3sign')) { const w = b.offsetWidth, x = 12 + Number(b.style.getPropertyValue('--x')) * (W - 24); b.style.left = `${Math.max(4, Math.min(W - w - 8, x)).toFixed(0)}px`; }
    // 어두운 점이 간판 글(이름 · 마감 · 상품권) 뒤에 깔리면 그 점은 뺌(실제로 놓인 자리로 봄)
    const boxes = [...cards.querySelectorAll('.v3sign')].map((b) => [b.offsetLeft - 8, b.offsetTop - 8, b.offsetLeft + b.offsetWidth + 8, b.offsetTop + b.offsetHeight + 8]);
    for (const d of cards.querySelectorAll('.v3road > b')) { const x = d.offsetLeft, y = d.offsetTop; if (boxes.some((q) => hit([x, y, x + 9, y + 9], q))) d.remove(); }
    cards.scrollTop = sc;
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (lastState) board(lastState); }).observe(cards);

  // ── 시장 골목 바탕(LOOK.photo) ──
  const P = LOOK.photo; const root = document.documentElement; let litPanel = null;
  const litOff = () => root.classList.remove('v3-lit');
  // 손님 수 줄: 손님 고리가 12초마다 data-n 만 바꿔 줌 → 값이 있을 때만 보이고 바뀌면 따라감
  function setN() { const p = litPanel && litPanel.querySelector('.v3n'); if (!p) return; const g = $('sheet').querySelector('.gl-slot .gl-on'); const n = Number(g && g.dataset.n); p.classList.toggle('hidden', !(n >= 1)); p.innerHTML = n >= 1 ? `오늘 밤 이 골목을 밝힌 손님 <b>${n}팀</b>` : ''; }
  on($('sheet'), setN, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-n'] });
  function litShow() {   // [지금 갈게요]가 받아들여진 뒤: 켜진 판 + '골목이 밝아졌어요.' + 고른 가게 한 줄 + 카카오맵
    const r = (lastRows || []).find((x) => x.store === pickId); const card = $('sheet');
    if (!litPanel || !r || root.classList.contains('v3-map')) return;
    // 오늘 밤 이 골목에 간다고 한 손님 수(손님 고리가 단추에 data-n 으로 준 실제 수 · 시연 불은 안 셈 · 0 이거나 없으면 그 줄을 안 씀)
    const ka = card.querySelector('a[href*="map.kakao.com"]'), wk = card.querySelector('[data-act="walk"]');
    litPanel.innerHTML = `<p class="v3title t-h1c">${esc(P.litTitle)}</p>`
      + '<p class="v3desc v3n hidden"></p>'
      + `<div class="v3sign">${LOOK.sign(r, false)}</div>`
      + (ka ? `<a class="big" href="${esc(ka.href)}" target="_blank" rel="noopener">카카오맵에서 보기</a>` : '<button class="big" type="button" data-l="back">다른 가게 보기</button>')
      + `<p class="under">${wk ? '<button type="button" data-l="walk">걷기 안내</button>' : ''}<button type="button" data-l="cancel">못 가게 됐어요</button>${ka ? '<button type="button" data-l="back">다른 가게 보기</button>' : ''}</p>`;
    litPanel.onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b) return; const a = b.dataset.l;
      if (a === 'walk') wk.click(); else { if (a === 'cancel') { const x = card.querySelector('.gl-slot [data-gl="cancel"]'); if (x) x.click(); } litOff(); } };   // 단추는 카드 안 원래 단추를 누름(판이 닫혀도 글틀은 남아 있음)
    setN(); root.classList.add('v3-lit');
    if (!matchMedia('(min-width: 960px)').matches) closeSheet(card);   // 휴대폰은 카드를 내려 사진이 보이게 · 넓은 화면은 카드가 옆 칸이라 그대로
  }
  if ((P.on && !/[?&]hero=(snow|steps)\b/.test(location.search)) || /[?&]hero=market\b/.test(location.search)) {
    const ph = mk('div', 'v3photo'); ph.setAttribute('aria-hidden', 'true');
    const roll = mk('div', 'roll'); const im = (u) => { const i = new Image(); i.alt = ''; i.decoding = 'async'; i.src = u; return i; };
    const a = im(P.off), b = im(P.lit); b.className = 'lit';
    roll.append(a, b); ph.append(roll, mk('i', 'sh off'), mk('i', 'sh lit'));
    Promise.all([a, b].map((i) => new Promise((ok, no) => { i.onload = ok; i.onerror = no; }))).then(() => {   // 두 장 다 받은 뒤에만 사진 판으로(반쪽만 바뀌지 않게)
      document.querySelector('.side').prepend(ph);
      litPanel = mk('div', 'v3litp'); foot.before(litPanel);
      slot.classList.add('v3cap'); slot.append(mk('span', null, P.cap));
      root.classList.add('v3-photo'); lastKey = ''; if (lastState) board(lastState);
    }).catch(() => null);
  }

  board({ rows: [], n: 0, ok: null, filter: 'all' });   // 자료가 오기 전 첫 그림 = '불 켜진 가게를 찾고 있어요'(0곳으로 보이지 않게)

  // ── ⑤ 지도 위 불 층 ──
  let map = null, layer = null, last = [], pickId = null;
  const attach = (m) => {
    map = m;
    if (!map || !map.svg) return;
    layer = sv('g', { class: 'v2lamps', 'aria-hidden': 'true' });
    map.svg.append(layer);
    draw(last);
  };
  // 역 이름(div · 점 아래가 기본)이 불과 겹치면 다른 자리로(점은 제자리 · 다 막히면 이름을 숨김 · 길 이름과도 되도록 안 겹치게)
  const STN_POS = ['translate(-50%, 6px)', 'translate(-50%, calc(-100% - 8px))', 'translate(12px, -50%)', 'translate(calc(-100% - 12px), -50%)', 'translate(12px, 12px)', 'translate(calc(-100% - 12px), 12px)', 'translate(12px, calc(-100% - 12px))', 'translate(calc(-100% - 12px), calc(-100% - 12px))', 'translate(-50%, 32px)', 'translate(-50%, calc(-100% - 32px))'];
  const boxOf = (el, R0, p = 0) => { const r = el.getBoundingClientRect(); return [r.left - R0.left - p, r.top - R0.top - p, r.right - R0.left + p, r.bottom - R0.top + p]; };
  function moveStations(R0, boxes, W) {
    const roads = [...map.svg.querySelectorAll('.st-n')].map((t) => boxOf(t, R0));
    for (const el of map.el.querySelectorAll('.nm-stn')) {
      let best = null;
      for (const tf of STN_POS) {
        el.style.transform = tf;
        const b = boxOf(el, R0);
        const n = boxes.filter((q) => hit(b, q)).length * 10 + roads.filter((q) => hit(b, q)).length + (b[0] < 2 || b[2] > W - 2 ? 20 : 0);
        if (!best || n < best.n) best = { tf, n };
        if (!n) break;
      }
      el.style.transform = best.tf;
      el.style.visibility = best.n >= 10 ? 'hidden' : '';
    }
  }
  function draw(items) {
    if (items) last = items;
    if (!map || !layer) return;
    if (!layer.isConnected) map.svg.append(layer);   // 지도를 다시 그려도 맨 위에
    layer.textContent = '';
    const { W, H } = map.size();
    const pts = last.map((it) => { const [x, y] = map.project(it.lat, it.lng); return { ...it, x, y }; }).filter((p) => p.x > -20 && p.y > -20 && p.x < W + 20 && p.y < H + 20);
    // 붙어 있는 불은 한 점으로('n곳') · 내 불은 묶지 않고 따로(near.js 이름표가 붙음)
    let groups = pts.filter((p) => !p.mine).map((p) => [p]);
    const at = (g) => ({ x: g.reduce((s, p) => s + p.x, 0) / g.length, y: g.reduce((s, p) => s + p.y, 0) / g.length });
    for (let again = true; again;) {
      again = false;
      for (let i = 0; i < groups.length && !again; i++) for (let j = i + 1; j < groups.length; j++) {
        const a = at(groups[i]), b = at(groups[j]);
        if (Math.hypot(a.x - b.x, a.y - b.y) < 28) { groups[i] = groups[i].concat(groups[j]); groups.splice(j, 1); again = true; break; }
      }
    }
    const mine = pts.find((p) => p.mine);
    if (mine) groups = [...groups, [mine]];
    const now = performance.now(); let k = 0; const still = reduced();
    for (const p of pts) if (!born.has('m' + p.id)) born.set('m' + p.id, now + Math.min(k++ * 120, 1200));
    const lit = (el, g) => { if (still) return; const d = Math.min(...g.map((p) => born.get('m' + p.id))) - now; if (d > -LIT_MS) { el.classList.add('v2new'); el.style.setProperty('--d', `${(d / 1000).toFixed(2)}s`); } };
    const R0 = map.svg.getBoundingClientRect();
    const spots = [], lampBoxes = [];
    for (const g of groups) {
      const { x, y } = at(g); const one = g.length === 1 ? g[0] : null;
      const picked = !!pickId && g.some((p) => p.id === pickId);
      const { g: el, half } = lampGlyph(layer, { n: g.length, mark: g.some((p) => p.mark), dim: !!(one && one.dim) });
      el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})${picked ? ' scale(1.35)' : ''}`);
      if (picked) el.classList.add('v2pick');
      lit(el, g);
      lampBoxes.push([x - half, y - half, x + half, y + half]);
      spots.push({ x, y, half, g, one });
    }
    const my = map.el.querySelector('.mytrial b');
    if (my) lampBoxes.push(boxOf(my, R0, 2));
    for (const el of map.el.querySelectorAll('.nm-poi')) { el.style.visibility = ''; const b = boxOf(el, R0); el.style.visibility = lampBoxes.some((q) => hit(b, q)) ? 'hidden' : ''; }   // 출구 · 장소 이름은 불과 겹치면 숨김
    moveStations(R0, lampBoxes, W);
    // 이름(글자만): 가까운 여덟 곳 · 묶음은 'n곳' · 오른쪽 → 왼쪽 → 아래 → 위 가운데 비는 곳 · 없으면 안 적음
    const taken = [...lampBoxes];
    for (const el of map.el.querySelectorAll('.nm-stn, .nm-poi, .nm-attr, .nm-lab')) if (el.offsetParent !== null && el.style.visibility !== 'hidden') taken.push(boxOf(el, R0, 2));
    let n = 0;
    for (const c of spots) {
      if (c.one && c.one.mine) continue;
      if (n >= 8) break;
      const t = sv('g', { class: 'v2name' });
      const a = sv('text', { class: 'v2nm' }, c.one ? shortName(c.one.name).replace(/^(.{11}).{2,}$/, '$1…') : `${c.g.length}곳`);
      const b = c.one && c.one.until ? sv('text', { class: 'v2tm', y: 18 }, c.one.until) : null;
      t.append(a); if (b) t.append(b);
      layer.append(t);
      const w = Math.max(a.getComputedTextLength(), b ? b.getComputedTextLength() : 0), h = b ? 34 : 18, gap = c.half + 5;
      const tries = [[c.x + gap, c.y - 9, 'start'], [c.x - gap - w, c.y - 9, 'end'], [c.x - w / 2, c.y + gap, 'middle'], [c.x - w / 2, c.y - gap - h, 'middle']];
      const okAt = tries.find(([x, y]) => x > 4 && x + w < W - 4 && y > 4 && y + h < H - 4 && !taken.some((q) => hit([x - 2, y - 1, x + w + 2, y + h + 1], q)));
      if (!okAt) { t.remove(); continue; }
      const [x, y, an] = okAt; n++;
      t.setAttribute('transform', `translate(${(an === 'start' ? x : an === 'end' ? x + w : x + w / 2).toFixed(1)} ${(y + 13).toFixed(1)})`);
      t.setAttribute('text-anchor', an);
      taken.push([x - 2, y - 1, x + w + 2, y + h + 1]);
      lit(t, c.g);
    }
  }
  addEventListener('resize', () => requestAnimationFrame(() => draw()));
  const pick = (id) => { const v = id ? String(id) : null; if (v === pickId) return; pickId = v; if (!v) lift(0); for (const b of cards.querySelectorAll('.v3sign')) b.classList.toggle('on', !!v && b.dataset.store === v); draw(); };
  // 카드를 연 동안 골목길 판을 위로 올려 누른 가게 간판이 카드 위에 남게(휴대폰 · 지도 보기에서는 near.js liftMap 이 맡음)
  const side = document.querySelector('.side');
  function lift(sheetH) {
    const b = sheetH && !document.documentElement.classList.contains('v3-map') && cards.querySelector('.v3sign.on');
    if (!b || root.classList.contains('v3-photo')) { side.style.transform = ''; return; }   // 사진 바탕에서는 판을 안 올림(사진이 같이 밀려서)
    const now0 = new DOMMatrixReadOnly(getComputedStyle(side).transform).m42 || 0;
    const r = b.getBoundingClientRect(); const y = (r.top + r.bottom) / 2 - now0;
    side.style.transform = `translateY(${Math.round(Math.min(0, Math.max(40 - sheetH, (innerHeight - sheetH) / 2 - y)))}px)`;
  }
  // [지금 갈게요]가 받아들여진 순간 그 가게 불빛이 한 번 따뜻하게 번짐(0.6초 · 길이는 near.html 의 --on-dur) — 인원을 누른 뒤 손님 고리(guest-loop.js)가 '가는 중' 단추를 그리면 그때 · 이미 가는 중인 카드를 열 때는 안 번짐
  const sheet = $('sheet'); let armed = 0;
  function glow() {
    const b = cards.querySelector('.v3sign.on');
    if (b) { b.classList.remove('v3glow'); void b.offsetWidth; b.classList.add('v3glow'); setTimeout(() => b.classList.remove('v3glow'), 800); }
    const m = layer && layer.querySelector('.v2pick');
    if (m) {   // 지도 보기: 같은 빛을 그 불 뒤에 한 장
      const g = sv('radialGradient', { id: 'v3g' }); g.append(sv('stop', { offset: 0, 'stop-color': '#FFB224', 'stop-opacity': .5 }), sv('stop', { offset: .45, 'stop-color': '#FFB224', 'stop-opacity': .16 }), sv('stop', { offset: .7, 'stop-color': '#FFB224', 'stop-opacity': 0 }));
      const c = sv('circle', { class: 'v3bloom', r: 100, fill: 'url(#v3g)' }); m.prepend(g, c); setTimeout(() => { g.remove(); c.remove(); }, 800);
    }
  }
  sheet.addEventListener('click', (e) => { if (e.target.closest('.gl-party [data-p]')) armed = Date.now(); }, true);
  on(sheet, () => {   // 카드의 첫 단추 = [지금 갈게요](손님 고리가 뒤에 붙이는 칸을 맨 앞으로 · 읽는 차례도 같게)
    const s = sheet.querySelector('.btnrow.one.gl-two > .gl-slot'); if (s && s.previousElementSibling) s.parentNode.prepend(s);
    if (armed && Date.now() - armed < 8000 && sheet.querySelector('.gl-slot .gl-on')) { armed = 0; glow(); setTimeout(litShow, 350); } }, { childList: true, subtree: true });

  // ── 불빛 읽는 법(새 판) — 지도에 그리는 꼴 그대로 ──
  function legend(el, rules) {
    const st = ((rules && rules.states) || []).find((s) => s.id === 'closingSoon');
    const soonMin = (st && st.params && st.params.minutes) || 30;
    const rows = [
      [{}, '불 켠 가게', '사장님이 [오늘 밤 열게요]를 누른 가게예요'],
      [{ n: 3 }, '모여 있는 가게', '가까이 붙은 불은 한 점으로 묶고 곳 수를 적어요'],
      [{ mark: true }, '시연, 체험, 테스트 매장', '작은 연보라 점이 붙어요. 실제로 여는지는 가게에 확인해 주세요'],
      [{ dim: true }, '흐린 불', `마감 ${soonMin}분 전이거나, 손님이 가 보니 닫혀 있었다고 알려 준 가게예요`],
      ['tip', '손님 제보', '손님이 열려 있다고 알려 준 가게예요. 아직 확인 전이에요'],
      ['area', '골목 경계와 내 위치', '점선은 이 골목 상권 경계, 파란 점은 내 위치예요. 위치는 휴대폰 안에서만 써요'],
    ];
    el.textContent = '';
    const wrap = mk('div', 'v2lg');
    for (const [o, name, txt] of rows) {
      const row = mk('div', 'v2lg-row');
      const svg = sv('svg', { viewBox: '-24 -24 48 48', 'aria-hidden': 'true' });
      svg.append(sv('rect', { class: 'v2lg-bg', x: -24, y: -24, width: 48, height: 48 }));
      if (o === 'tip') svg.append(sv('circle', { class: 'v2lg-tip', r: 4 }));
      else if (o === 'area') svg.append(sv('path', { class: 'v2lg-area', d: 'M-17,-9 L5,-16 L18,-2 L10,15 L-13,13 Z' }), sv('circle', { class: 'v2lg-me', r: 4.5 }));
      else { lampGlyph(svg, o); if (o.n) svg.append(sv('text', { class: 'v2lg-n', x: 0, y: 20 }, '')); }
      const tx = mk('div'); tx.append(mk('b', null, name), mk('span', null, txt));
      row.append(svg, tx); wrap.append(row);
    }
    el.append(wrap);
    return { count: rows.length };
  }

  return { attach, render: draw, redraw: () => draw(), pick, lift, legend, board, setView, isMap: () => document.documentElement.classList.contains('v3-map') };
}
