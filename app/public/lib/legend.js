// 밤장사 신호등 · 불빛 범례 — 의존성 = ./light.js · 규칙 = /api/legend 응답 또는 light-rules.json(고정판 v1 · 상태 20 · 12/18 골목 빛 더함)
// renderLegend(el, rules, {stage:true})  → 무대 범례 한 줄(legend_stage 4가지 + '점선 = 시연' · '보라 점 = 체험')
// renderLegend(el, rules, {stage:false}) → 손님 [불빛 읽는 법] 시트 · /how 표(상태마다 그림 + 이름 + 모양 + 언제)
//   {short:true} = 손님 지도 시트 짧은 판(J9 · 12/18) — sheet_short:false 상태는 빼고 비슷한 줄은 한 줄로 합친 글(EASY_SHORT) · 지도 그림은 그대로
// renderLegend(el, rules, {board:true})  → 20가지 상태 한 판(평소 · 움직임 줄이기 나란히 · 무대 ?legend=1)
import { lightLayers, drawLight, isReduced, rulesOf, ensureDefs } from './light.js';

const NS = 'http://www.w3.org/2000/svg';

// 상태마다 보여 줄 견본 flags(그림이 없는 화면 상태는 따로 그림)
export const SAMPLE = {
  base: { kind: 'real' },
  trial: { kind: 'trial' },
  seed: { kind: 'seed' },
  justLit: { kind: 'real', justLit: true },
  firstN: { kind: 'real', firstN: true },
  weekStar: { kind: 'real', weekStar: true },
  help: { kind: 'real', help: true },
  onnuri: { kind: 'real', onnuri: 'match' },
  onnuriOwner: { kind: 'real', onnuri: 'owner' },
  tip: { kind: 'tip', tipCount: 1 },
  dalbit: { kind: 'real', dalbit: 'match', dalbitHour: true },
  bar: { kind: 'real', bar: true },
  closingSoon: { kind: 'real', closingSoon: true },
  reported: { kind: 'real', reported: true },
  gone: { kind: 'real', gone: true },
  mine: { kind: 'real', mine: true },
};

// 손님이 읽는 한 줄(손님 [불빛 읽는 법] 시트 · /how 표) — 규칙 파일의 look · trigger 는 만드는 쪽 설명(색 번호 · px)이라 그대로 보이지 않음
// 숫자(10분 · 30분 · 3번 · 5밤)는 규칙 params 에서 읽음 · 여기 없는 상태는 색 번호 · px 를 뗀 글로
const openName = () => (typeof document !== 'undefined' && document.documentElement.dataset.skin === 'v2' ? '오늘 밤 열게요' : '엽니다');   // 사장님 화면 큰 단추 이름(새 판 · 옛 판)
const EASY = {
  base: () => ['켜진 불', `사장님이 오늘 [${openName()}]를 누른 가게 — 마감 시각까지 은은하게 숨 쉬어요`],
  trial: () => ['체험 · 테스트 매장 불', '체험으로 켜 본 불이나 휴대폰 번호만 확인한 테스트 매장 불 — 작은 보라 점 · 실제로 여는지는 가게에 확인'],
  seed: () => ['시연 불', '시연용으로 미리 심은 불 — 점선으로 그려요'],
  justLit: (p) => ['방금 켠 불', `${p.windowMin || 10}분 동안 고리가 퍼져요`],
  firstN: (p) => ['새로 켠 가게', `처음 ${p.maxNth || 3}번 켜는 밤은 조금 더 밝아요`],
  weekStar: (p) => [`주 ${p.nights || 5}밤 반짝`, `이번 주 ${p.nights || 5}밤 이상 신호를 보고 정한 가게([오늘은 쉬어요]도 세요) — 금 · 토 밤에 작은 별이 반짝여요`],
  help: () => ['응원 골목', '도움이 필요한 골목의 불은 조금 더 밝아요 — 기준은 응원 골목 표에'],
  onnuri: () => ['온누리상품권', '공식 명단과 이름 · 주소가 맞은 가게 — 크림색 고리'],
  onnuriOwner: () => ['온누리(사장님 표시)', '명단에는 없지만 사장님이 받는다고 표시한 가게 — 점선 고리 · 확인 전'],
  tip: () => ['손님 제보 불', '손님이 열려 있다고 알려 준 가게 — 작은 흰 점 · 확인 전 · 두 명 넘게 알리면 조금 밝아져요'],
  dalbit: () => ['달빛상품권', '달빛야장 골목의 가맹점 — 17~24시에만 초승달이 붙어요'],
  bar: () => ['술집', '불 안에 작은 잔 — 청소년에게는 술을 팔지 않아요'],
  closingSoon: (p) => ['곧 닫는 불', `마감 ${p.minutes || 30}분 전부터 흐려져요`],
  reported: () => ['닫혀 있었다는 제보', '손님이 가 보니 닫혀 있었다고 알려 준 불 — 흐리게 보여요'],
  gone: () => ['마감 지난 불', '마감 시각이 지나면 지도에서 사라져요'],
  together: () => ['같이 여는 날 골목', '상인회가 같이 열기로 약속한 골목 — 밝은 테두리'],
  areaGlow: () => ['골목 빛', '같이 켠 가게가 3 · 5 · 10곳이 되면 골목 전체가 한 단계씩 밝아져요 — 오늘 같이 열기로 약속한 가게 수도 쳐요'],
  mine: () => ['내 가게', '사장님 화면에서 내 가게는 흰 테두리로 보여요'],
};
// 짧은 판(손님 지도 시트)에서 합친 줄 — 뺀 상태(새로 켬 · 온누리 사장님 표시 · 닫혔다는 신고 · 같이 여는 날 테두리)의 뜻을 여기 담음
const EASY_SHORT = {
  weekStar: (p) => ['꾸준히 켜는 불', `처음 켜는 3밤은 조금 더 밝고, 이번 주 ${p.nights || 5}밤 이상 신호를 보고 정한 가게는 금 · 토 밤에 작은 별이 반짝여요`],
  onnuri: () => ['온누리상품권', '크림색 고리 = 공식 명단과 맞은 가게 · 점선 고리 = 사장님이 받는다고 표시(확인 전)'],
  closingSoon: (p) => ['흐린 불', `곧 닫는 불(마감 ${p.minutes || 30}분 전부터)이나 손님이 가 보니 닫혀 있었다고 알려 준 불`],
  areaGlow: () => ['골목 빛', '같이 켠 가게가 3 · 5 · 10곳이 되면 골목 전체가 한 단계씩 밝아져요 · 같이 여는 날 골목은 밝은 테두리도 붙어요'],
};
const plain = (s) => String(s || '').replace(/\s*#[0-9A-Fa-f]{6}\b/g, '').replace(/\s*(지름|반지름)?\s*[+×]?\d+(\.\d+)?px/g, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();
export function easyLine(st, short) {
  const f = (short && EASY_SHORT[st.id]) || EASY[st.id];
  if (f) return f(st.params || {});
  return [st.name, plain(`${String(st.look || '').split('·')[0].trim()} — ${st.trigger || ''}`)];
}

const CSS = `
.lg-sheet { display: grid; gap: 4px; }
.lg-row { display: grid; grid-template-columns: 56px 1fr; gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px dashed var(--line); }
.lg-row:last-child { border-bottom: 0; }
.lg-pic { position: relative; display: block; line-height: 0; }
.lg-tx { position: absolute; transform: translate(-50%, -50%); font-size: 14px; font-weight: 700; line-height: 1; white-space: nowrap; pointer-events: none; }
.lg-row svg { width: 56px; height: 56px; overflow: visible; }
.lg-row b { display: block; font-size: 16px; font-weight: 800; }
.lg-row span { display: block; font-size: 14px; color: var(--sub); line-height: 1.45; }
.lg-board { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 12px; }
.lg-cell { position: relative; display: grid; grid-template-columns: 78px minmax(0, 1fr); grid-template-rows: auto 1fr; column-gap: 12px; row-gap: 4px; align-content: start;
  padding: 12px 14px; border-radius: 18px; background: rgba(255,255,255,.04); border: 1px solid var(--line); min-width: 0; overflow: hidden; }
.lg-cell .pics { grid-row: 1 / span 2; display: grid; gap: 4px; align-content: start; }
.lg-cell .pic { display: grid; justify-items: center; gap: 0; }
.lg-cell .pic svg { width: 78px; height: 64px; overflow: visible; background: radial-gradient(circle, #0b1020, #05070d 70%); border-radius: 12px; }
.lg-cell .pic i { font-style: normal; font-size: 14px; color: var(--sub); line-height: 1.3; text-align: center; }
.lg-cell .no { position: absolute; right: 12px; top: 10px; font-size: 14px; color: var(--sub); font-weight: 700; }
.lg-cell b { font-size: 18px; font-weight: 850; letter-spacing: -.02em; line-height: 1.25; padding-right: 22px; }
.lg-cell b small { display: block; font-size: 14px; color: var(--lamp); font-weight: 700; margin: 2px 0 0; }
.lg-cell span { font-size: 14px; color: var(--sub); line-height: 1.42; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 7; overflow: hidden; }
.lg-cell.stage-on { border-color: rgba(255,181,71,.45); }
@media (max-width: 700px) { .lg-board { grid-template-columns: 1fr; } }
.lg-scr { fill: #0b1020; stroke: rgba(255,255,255,.18); }
`;
function injectCss(doc) {
  if (doc.getElementById('lg-css')) return;
  const s = doc.createElement('style'); s.id = 'lg-css'; s.textContent = CSS; doc.head.append(s);
}
function mk(doc, name, attrs, parent) {
  const n = doc.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, String(v));
  if (parent) parent.append(n);
  return n;
}
const quoted = (s) => { const m = /'([^']+)'/.exec(s || ''); return m ? m[1] : null; };

/** 상태 하나의 그림을 svg 안에 그림(붙은 뒤에 불러야 글자 14px 셈이 맞음) */
export function drawSample(svg, st, R, { reduced = false, zoom = 1.2, scale = 1.6 } = {}) {
  const doc = svg.ownerDocument;
  const C = R.colors || {};
  const id = st.id;
  if (id === 'together') {
    // 골목 면 테두리(이 색은 이 뜻에만) + 안쪽 아주 옅은 빛
    const p = (st.params || {});
    mk(doc, 'path', { d: 'M-22,-14 L8,-20 L22,-4 L14,18 L-16,16 Z', fill: C.together || '#FFD58A', 'fill-opacity': p.fillOpacity ?? 0.05, stroke: C.together || '#FFD58A', 'stroke-width': p.width || 2, 'stroke-linejoin': 'round' }, svg);
    drawLight(svg, -4, 0, lightLayers({ kind: 'real' }, R), { zoom, reduced, rules: R, scale: 0.9 });
    return;
  }
  if (id === 'areaGlow') {
    // 골목 면 + 그 골목 전체를 덮는 호박빛 번짐 + 불 셋(골목 빛 2단계쯤)
    ensureDefs(doc, R);
    mk(doc, 'ellipse', { cx: 0, cy: 0, rx: 30, ry: 26, fill: 'url(#lt-area)', opacity: 0.7 }, svg);
    mk(doc, 'path', { d: 'M-20,-12 L6,-18 L20,-4 L13,16 L-15,14 Z', fill: 'none', stroke: '#c9d6ff', 'stroke-opacity': 0.35, 'stroke-width': 1, 'stroke-linejoin': 'round' }, svg);
    for (const [x, y] of [[-8, -4], [7, -7], [2, 8]]) drawLight(svg, x, y, lightLayers({ kind: 'real' }, R), { zoom, reduced: true, rules: R, scale: 0.55 });
    return;
  }
  if (id === 'walkFlash') {
    // 화면 가장자리 호박 테두리(정지 그림 · 실제는 0.2초 켜짐 · 0.3초 꺼짐 · 최대 3번)
    mk(doc, 'rect', { class: 'lg-scr', x: -15, y: -26, width: 30, height: 52, rx: 5 }, svg);
    mk(doc, 'rect', { x: -13, y: -24, width: 26, height: 48, rx: 4, fill: 'none', stroke: C.lamp || '#FFB547', 'stroke-width': 3 }, svg);
    return;
  }
  if (id === 'demoBand') {
    mk(doc, 'rect', { class: 'lg-scr', x: -15, y: -26, width: 30, height: 52, rx: 5 }, svg);
    mk(doc, 'rect', { x: -15, y: -26, width: 30, height: 8, rx: 3, fill: '#1c1838', stroke: C.trial || '#A99BFF', 'stroke-width': 0.8 }, svg);
    mk(doc, 'circle', { cx: -10, cy: -22, r: 1.6, fill: C.trial || '#A99BFF' }, svg);
    return;
  }
  const f = SAMPLE[id] || { kind: 'real' };
  const L = lightLayers(f, R);
  if (id === 'gone') {
    // 정지 그림: 흐린 불 + 점선 테두리(실제는 0.6초 동안 사라짐)
    const g = drawLight(svg, 0, 0, lightLayers({ kind: 'real' }, R), { zoom, reduced: true, rules: R, scale });
    g.setAttribute('opacity', '0.28');
    mk(doc, 'circle', { r: 13, fill: 'none', stroke: '#a3abc0', 'stroke-dasharray': '2 3', 'stroke-width': 1 }, svg);
    return;
  }
  if (id === 'tip') {
    drawLight(svg, -9, 0, L, { zoom, reduced, rules: R, scale });
    drawLight(svg, 12, 2, lightLayers({ kind: 'tip', tipCount: 2 }, R), { zoom, reduced, rules: R, scale: scale * 0.8 });
    return;
  }
  drawLight(svg, 0, 0, L, { zoom, reduced, rules: R, scale, pop: id === 'mine' });
}

/**
 * el = 넣을 곳 · rules = /api/legend 응답 또는 규칙 · opts = {stage, board, only:[id], reduced, loop(무대 판에서 방금 켬 · 사라짐 다시 보이기 · 기본 true)}
 * 반환 = {count(그린 상태 수), stop()}
 */
export function renderLegend(el, rules, opts = {}) {
  const doc = el.ownerDocument || document;
  injectCss(doc);
  const R = rulesOf(rules) || {};
  const states = (R.states || []).filter((s) => !opts.only || opts.only.includes(s.id));
  const reduced = opts.reduced ?? isReduced();
  el.textContent = '';
  let timer = null;

  // ① 무대 한 줄
  if (opts.stage && !opts.board) {
    el.classList.add('legend');
    for (const st of states.filter((s) => s.legend_stage)) {
      const it = doc.createElement('span'); it.className = 'it'; it.setAttribute('data-state', st.id);
      const sv = mk(doc, 'svg', { viewBox: '-20 -20 40 40', 'aria-hidden': 'true' }); it.append(sv);
      it.append(st.legend_label || st.name);
      el.append(it);
      // 방금 켬은 범례에서 정지 고리로(1초 2번 넘는 깜빡임 0 · 무대 범례가 계속 퍼지지 않게)
      drawSample(sv, st, R, { reduced: st.id === 'justLit' ? true : reduced, zoom: 1.2, scale: 1.25 });
    }
    // legend_note 가 "무대 범례 끝 '…'" 꼴인 것만('무대 범례에는 넣지 않음' 은 뺌)
    const notes = states.filter((s) => !s.legend_stage && /무대 범례 끝/.test(s.legend_note || '') && quoted(s.legend_note));
    for (const st of notes) {
      const it = doc.createElement('span'); it.className = 'it note'; it.setAttribute('data-state', st.id);
      const sv = mk(doc, 'svg', { viewBox: '-20 -20 40 40', 'aria-hidden': 'true' }); it.append(sv);
      it.append(quoted(st.legend_note) || st.name);
      el.append(it);
      drawSample(sv, st, R, { reduced, zoom: 1.2, scale: 1.25 });
    }
    return { count: el.children.length, stop() {} };
  }

  // ② 손님 시트 · /how 표
  if (!opts.board) {
    const wrap = doc.createElement('div'); wrap.className = 'lg-sheet';
    el.append(wrap);
    const list = states.filter((s) => s.channel !== 'screen' && !(opts.short && s.sheet_short === false));
    for (const st of list) {
      const r = doc.createElement('div'); r.className = 'lg-row'; r.setAttribute('data-state', st.id);
      const [nm, line] = easyLine(st, !!opts.short);
      const sv = mk(doc, 'svg', { viewBox: '-28 -28 56 56', role: 'img', 'aria-label': nm });
      const tx = doc.createElement('div');
      const b = doc.createElement('b'); b.textContent = nm;
      const sp = doc.createElement('span'); sp.textContent = line;
      const pic = doc.createElement('span'); pic.className = 'lg-pic'; pic.append(sv);
      tx.append(b, sp); r.append(pic, tx); wrap.append(r);
      drawSample(sv, st, R, { reduced, zoom: 1.7, scale: 1.5 });
      // 그림 안 글자(온 · 달빛 · 내 가게)는 같은 자리에 HTML 글자 14px 로 다시 얹음 — SVG 글자는 그림 배율 때문에 글꼴 값이 6px 로 잡혀(보이는 크기는 14px) 글자 크기 검사에 걸림
      for (const t of sv.querySelectorAll('text')) {
        const pb = pic.getBoundingClientRect(), tb = t.getBoundingClientRect();
        if (!pb.width || !tb.width) continue;   // 아직 화면에 안 붙었으면 SVG 글자 그대로
        const s = doc.createElement('span'); s.className = 'lg-tx'; s.setAttribute('aria-hidden', 'true'); s.textContent = t.textContent;
        s.style.left = `${(tb.left + tb.width / 2 - pb.left).toFixed(1)}px`; s.style.top = `${(tb.top + tb.height / 2 - pb.top).toFixed(1)}px`;
        s.style.color = t.getAttribute('fill') || getComputedStyle(t).fill || '';
        pic.append(s); t.remove();
      }
    }
    return { count: list.length, stop() {} };
  }

  // ③ 20가지 한 판(평소 · 움직임 줄이기)
  const board = doc.createElement('div'); board.className = 'lg-board';
  el.append(board);
  const cells = [];
  states.forEach((st, i) => {
    const c = doc.createElement('div'); c.className = 'lg-cell' + (st.legend_stage ? ' stage-on' : ''); c.setAttribute('data-state', st.id);
    const no = doc.createElement('div'); no.className = 'no'; no.textContent = String(i + 1);
    const pics = doc.createElement('div'); pics.className = 'pics';
    const mkPic = (cap) => { const p = doc.createElement('div'); p.className = 'pic'; const sv = mk(doc, 'svg', { viewBox: '-30 -30 60 60', role: 'img', 'aria-label': `${st.name} · ${cap}` }); const t = doc.createElement('i'); t.textContent = cap; p.append(sv, t); pics.append(p); return sv; };
    const s1 = mkPic(reduced ? '움직임 줄이기(기기 설정)' : '평소');
    const s2 = reduced ? null : mkPic('움직임 줄이기');
    const b = doc.createElement('b'); b.textContent = st.name;
    if (st.legend_stage) { const sm = doc.createElement('small'); sm.textContent = '무대 범례'; b.append(sm); }
    const sp = doc.createElement('span'); sp.textContent = `언제: ${st.trigger} — ${st.look}${st.motion && st.motion !== '없음' ? ' · 움직임: ' + st.motion : ''}`;
    c.title = `${st.name} · 언제: ${st.trigger} · 모양: ${st.look} · 움직임: ${st.motion}`;
    c.append(no, pics, b, sp); board.append(c);
    cells.push({ st, s1, s2 });
  });
  const paint = (onlyMoving) => {
    for (const { st, s1, s2 } of cells) {
      if (onlyMoving && !['justLit', 'mine'].includes(st.id)) continue;
      s1.textContent = ''; drawSample(s1, st, R, { reduced, zoom: 1.8, scale: 1.7 });
      if (s2 && !onlyMoving) { s2.textContent = ''; drawSample(s2, st, R, { reduced: true, zoom: 1.8, scale: 1.7 }); }
    }
  };
  paint(false);
  // 방금 켬 · 내 가게 퍼짐은 4초마다 한 번 다시(1초 2번 넘지 않음) · 움직임 줄이기면 다시 안 함
  if (!reduced && opts.loop !== false) timer = setInterval(() => paint(true), 4000);
  return { count: cells.length, stop() { if (timer) clearInterval(timer); } };
}
