// 밤장사 신호등 · 불빛 문법(light grammar) — 의존성 0 · ES 모듈 · 브라우저 전용(SVG · canvas)
// lightLayers(flags, rules)  : 가게 한 점의 상태 → 채널(몸통 · 밝기 · 고리 · 움직임 · 딱지)마다 하나씩 고른 '겹'
// drawLight(g, x, y, layers, {zoom, reduced}) : 그 겹을 SVG 로 그림(번짐은 겹치면 더해져 밝아짐 · 밤 위성 사진 느낌)
// 규칙 원본 = app/config/light-rules.json(채널 · 우선순위 · 크기 · 상태별 params) · 없으면 아래 DEFAULT_RULES(같은 값)
// 덤: ensureDefs · applyLimits(숨쉬는 점 60개 제한) · drawDust(canvas 빛가루 · 무대 서울 그림)
// MM3 최종(12/15 메인): MM0+MM2 판 그대로 + ① flagsOf(/api/lights 한 줄 → lightLayers 꼴 · 달빛 17~24시 · flags.dalbit 없으면 가게 줄 dalbit)
//   ② isReduced() ③ 움직임 줄이기 + 마감 지남이면 바로 숨김(사라지는 움직임 없이) ④ rulesOf(/api/legend 응답이든 규칙이든 받음)

const SVGNS = 'http://www.w3.org/2000/svg';

export const DEFAULT_RULES = {
  colors: {
    lamp: '#FFB547', together: '#FFD58A', onnuri: '#FFF1C9', dalbit: '#DCE6FF', gap: '#06080F',
    trial: '#A99BFF', star: '#FFF3D6', tip: '#FFFFFF', mine: '#FFFFFF', me: '#5AA9FF',
  },
  size: {
    body: 12, glow: 22, haze: 92, ringGap: 3, ringWidth: 1.5, gapWidth: 1, glass: 7, trialDot: 4,
    star: 6, moon: 6, tipBody: 6, tipRing: 14, flareFrom: 12, flareTo: 40,
  },
  zoom: { far: 0.8, close: 1.6 },
  priority: {
    brightness: ['closingSoon', 'reported', 'firstN', 'help', 'base'],
    motion: ['justLit', 'weekStar', 'breathe', 'none'],
  },
  states: [],
  limits: { maxFlashPerSec: 2, maxBreathing: 60, noRed: true, maxStack: 3 },
  // 골목 빛(J9 · 12/18): 같이 켠 가게 수(지도에 보이는 불 · 제보 빼고)와 오늘 약속 참여 수 중 큰 쪽이 steps 이상이면 한 단계씩
  // radius = 골목 사각형 반폭의 몇 배(1.2 넘지 않음) · opacity = 진하기(0.45 넘지 않음) · on:false 면 골목 빛만 꺼짐
  areaGlow: { on: true, steps: [3, 5, 10], radius: [0.9, 1.05, 1.2], opacity: [0.2, 0.32, 0.45], pulseSec: 1.2 },
};

// 상태별 숫자(규칙 파일 states[].params 가 있으면 그 값이 이김)
const PARAMS = {
  base: { glowMul: 1, glowOpacity: 0.45, bodyOpacity: 1, breathSec: 2.4 },
  trial: { dotOffset: [5, 5] },
  seed: { fillOpacity: 0.5, dash: [2.2, 1.6], glowMul: 0.7 },
  justLit: { flareSec: 1.2 },
  firstN: { glowMul: 1.35 },
  weekStar: { periodSec: 2.5, offset: [7, -7] },
  help: { glowMul: 1.15, glowOpacityAdd: 0.08 },
  onnuriOwner: { dash: [2.4, 2] },
  tip: { glowMul2: 1.2, minDistinct: 2 },
  dalbit: { offset: [-7, -7] },
  closingSoon: { glowMul: 0.6, bodyOpacity: 0.7 },
  reported: { bodyOpacity: 0.5, glowMul: 0.8 },
  gone: { fadeSec: 0.6 },
  mine: { popSec: 0.8 },
};

function merged(rules) {
  const r = rules || {};
  const D = DEFAULT_RULES;
  return {
    ...D, ...r,
    colors: { ...D.colors, ...(r.colors || {}) },
    size: { ...D.size, ...(r.size || {}) },
    zoom: { ...D.zoom, ...(r.zoom || {}) },
    priority: { ...D.priority, ...(r.priority || {}) },
    limits: { ...D.limits, ...(r.limits || {}) },
    areaGlow: { ...D.areaGlow, ...(r.areaGlow || {}) },
    states: Array.isArray(r.states) ? r.states : [],
  };
}
function prm(R, id) {
  const s = R.states.find((x) => x && x.id === id);
  return { ...(PARAMS[id] || {}), ...((s && s.params) || {}) };
}

/**
 * 가게 한 점의 상태 → 그릴 겹
 * flags = {kind:'real|trial|seed|tip', tipCount, justLit, firstN, weekStar, help,
 *          onnuri:'match|owner|null', dalbit:'match|owner|null', dalbitHour:bool,
 *          bar, closingSoon, reported, mine, gone}
 * 반환 = {kind, body:'solid|dashed|tip', inner:'glass|null', brightness:{glow, opacity, halo, from},
 *         ring:'solid|dashed|null', motion:'justLit|weekStar|breathe|none', dot:'trial|null',
 *         badge:'dalbit|dalbitOwner|null', mine, gone, tipCount, stack, states[]}
 */
export function lightLayers(flags = {}, rules) {
  const R = merged(rules);
  const f = flags || {};
  const kind = ['real', 'trial', 'seed', 'tip'].includes(f.kind) ? f.kind : 'real';
  const base = prm(R, 'base');
  const L = {
    kind, body: 'solid', inner: null,
    brightness: { glow: 1, opacity: 1, halo: base.glowOpacity, from: 'base' },
    ring: null, motion: 'none', dot: null, badge: null,
    mine: !!f.mine, gone: !!f.gone, tipCount: 0, stack: 0, states: [],
  };

  // 손님 제보 불: 흰 점 + 얇은 점선 고리 · 숨쉬기 없음 · 다른 겹을 얹지 않음
  if (kind === 'tip') {
    const t = prm(R, 'tip');
    const n = Math.max(1, f.tipCount | 0);
    L.body = 'tip';
    L.tipCount = n;
    const two = n >= (t.minDistinct || 2);
    L.brightness = { glow: two ? t.glowMul2 : 1, opacity: 1, halo: 0.35, from: two ? 'tip2' : 'tip' };
    L.states = ['tip'];
    return L;
  }

  // 몸통
  L.body = kind === 'seed' ? 'dashed' : 'solid';
  L.states.push(kind === 'seed' ? 'seed' : kind === 'trial' ? 'trial' : 'base');
  if (kind === 'trial') L.dot = 'trial';
  if (f.bar) { L.inner = 'glass'; L.states.push('bar'); }

  // 밝기: priority 앞에서 하나만(더하지 않음)
  const on = { closingSoon: !!f.closingSoon, reported: !!f.reported, firstN: !!f.firstN, help: !!f.help, base: true };
  const bKey = R.priority.brightness.find((k) => on[k]) || 'base';
  const bp = prm(R, bKey);
  const seedMul = kind === 'seed' ? (prm(R, 'seed').glowMul || 1) : 1;
  L.brightness = {
    glow: (bp.glowMul ?? 1) * seedMul,
    opacity: bp.bodyOpacity ?? 1,
    halo: (base.glowOpacity ?? 0.45) + (bp.glowOpacityAdd || 0),
    from: bKey,
  };
  if (bKey !== 'base') L.states.push(bKey);

  // 고리: 온누리 하나
  if (f.onnuri === 'match') { L.ring = 'solid'; L.states.push('onnuri'); }
  else if (f.onnuri === 'owner') { L.ring = 'dashed'; L.states.push('onnuriOwner'); }

  // 딱지: 달빛은 17~24시(시연 시계)일 때만
  if (f.dalbitHour && f.dalbit === 'match') { L.badge = 'dalbit'; L.states.push('dalbit'); }
  else if (f.dalbitHour && f.dalbit === 'owner') { L.badge = 'dalbitOwner'; L.states.push('dalbit'); }

  // 움직임: priority 앞에서 하나만 · 시연 불은 움직이지 않음 · 곧 닫힘 · 신고는 숨쉬기 멈춤
  const still = kind === 'seed';
  const can = {
    justLit: !!f.justLit && !still,
    weekStar: !!f.weekStar && !still,
    breathe: !still && !f.closingSoon && !f.reported,
    none: true,
  };
  L.motion = R.priority.motion.find((k) => can[k]) || 'none';
  if (L.motion === 'justLit' || L.motion === 'weekStar') L.states.push(L.motion);
  if (L.mine) L.states.push('mine');
  if (L.gone) L.states.push('gone');

  // 몸통 위 겹 = 고리 + 움직임 표시(고리 퍼짐 · 별) + 딱지 → 최대 3
  L.stack = (L.ring ? 1 : 0) + (L.motion === 'justLit' || L.motion === 'weekStar' ? 1 : 0) + (L.badge ? 1 : 0);
  return L;
}

// ── SVG 도우미 ──
function el(doc, name, attrs) {
  const n = doc.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) n.setAttribute(k, String(v));
  return n;
}
function stop(doc, off, color, op) { return el(doc, 'stop', { offset: off, 'stop-color': color, 'stop-opacity': op }); }

/** 번짐 그라데이션을 문서에 한 번만 넣음(크기 0 SVG · display:none 이 아니어야 그라데이션이 살아 있음) */
export function ensureDefs(doc = document, rules) {
  if (!doc || doc.getElementById('lt-defs')) return;
  const C = merged(rules).colors;
  const svg = el(doc, 'svg', { id: 'lt-defs', width: 0, height: 0, 'aria-hidden': 'true', focusable: 'false' });
  svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
  const defs = el(doc, 'defs');
  const glow = el(doc, 'radialGradient', { id: 'lt-glow' });
  glow.append(stop(doc, 0, '#FFE6B8', 1), stop(doc, 0.32, C.lamp, 0.9), stop(doc, 0.7, C.lamp, 0.28), stop(doc, 1, C.lamp, 0));
  const haze = el(doc, 'radialGradient', { id: 'lt-haze' });
  haze.append(stop(doc, 0, '#FFC979', 0.55), stop(doc, 0.22, '#FFA23A', 0.26), stop(doc, 0.5, '#FF8A1F', 0.09), stop(doc, 0.78, '#FF7A1A', 0.025), stop(doc, 1, '#FF7A1A', 0));
  const glowW = el(doc, 'radialGradient', { id: 'lt-glow-w' });
  glowW.append(stop(doc, 0, '#FFFFFF', 0.95), stop(doc, 0.4, '#EAF0FF', 0.45), stop(doc, 1, '#EAF0FF', 0));
  const hazeW = el(doc, 'radialGradient', { id: 'lt-haze-w' });
  hazeW.append(stop(doc, 0, '#EEF2FF', 0.22), stop(doc, 0.5, '#C9D6FF', 0.06), stop(doc, 1, '#C9D6FF', 0));
  // 골목 빛 — 골목 하나를 덮는 아주 큰 호박빛 번짐(색은 불과 같은 등불색 · 밝기 · 크기로만 단계)
  const area = el(doc, 'radialGradient', { id: 'lt-area' });
  area.append(stop(doc, 0, '#FFC979', 0.9), stop(doc, 0.35, C.lamp, 0.5), stop(doc, 0.7, '#FF8A1F', 0.16), stop(doc, 1, '#FF7A1A', 0));
  defs.append(glow, haze, glowW, hazeW, area);
  svg.append(defs);
  (doc.body || doc.documentElement).append(svg);
}

// 잔(호프 잔) · 4갈래 별 · 초승달 — 중심 (0,0) · 크기 1 기준 경로를 배율로 그림
const GLASS = 'M-0.40,-0.44 H0.22 V0.46 H-0.40 Z M0.22,-0.24 H0.36 Q0.48,-0.24 0.48,-0.12 V0.14 Q0.48,0.26 0.36,0.26 H0.22 V0.15 H0.34 V-0.13 H0.22 Z';
const STAR = 'M0,-0.5 L0.12,-0.12 L0.5,0 L0.12,0.12 L0,0.5 L-0.12,0.12 L-0.5,0 L-0.12,-0.12 Z';
const MOON = 'M0.15,-0.477 A0.5,0.5 0 1 0 0.15,0.477 A0.55,0.55 0 0 1 0.15,-0.477 Z';

/**
 * 겹을 SVG 로 그림 → 만든 <g class="lt"> 를 돌려줌
 * opts = {zoom(숫자 · 'far' · 'near' · 'close'), reduced(움직임 줄이기 · 안 주면 휴대폰 설정을 읽음),
 *         scale(그림 배율 · 기본 1), label(aria-label), phase(숨쉬기 시작 흩뜨림 초), textScale(글자 보정),
 *         focusable, pop(내 가게 [엽니다] 퍼짐), rules}
 */
export function drawLight(svgG, x, y, layers, opts = {}) {
  const R = merged(opts.rules);
  const C = R.colors, S = R.size;
  const doc = svgG.ownerDocument || document;
  ensureDefs(doc, opts.rules);
  const zoom = typeof opts.zoom === 'number' ? opts.zoom
    : opts.zoom === 'far' ? 0.5 : opts.zoom === 'close' ? 2 : 1;
  const reduced = opts.reduced ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const k = opts.scale || 1;
  const far = zoom < R.zoom.far;
  const close = zoom >= R.zoom.close;
  // 글자는 화면에서 14px 이상(그림 배율 · SVG 확대를 거꾸로 셈 · textScale 을 주면 그 값)
  let vs = opts.textScale;
  if (!vs) { try { const m = svgG.getScreenCTM && svgG.getScreenCTM(); vs = m ? Math.hypot(m.a, m.b) : 1; } catch { vs = 1; } }
  const fs = 14.2 / k / (vs || 1);
  const L = layers || lightLayers({});
  const b = L.brightness || { glow: 1, opacity: 1, halo: 0.45 };
  const motion = reduced ? 'none' : L.motion;

  const g = el(doc, 'g', {
    class: ['lt', 'lt-' + L.kind, L.gone ? 'is-gone' : '', reduced ? 'is-reduced' : ''].filter(Boolean).join(' '),
    transform: `translate(${x} ${y}) scale(${k})`,
    'data-motion': motion,
    'data-states': (L.states || []).join(' '),
    role: opts.label ? 'img' : null,                 // 이름이 있을 때만 그림으로 읽힘 · 없으면 꾸밈(옆 글이 설명) — 12/18 접근성 점검
    'aria-label': opts.label || null,
    'aria-hidden': opts.label ? null : 'true',
    tabindex: opts.focusable ? 0 : null,
  });
  const phase = opts.phase ?? 0;

  // 1) 넓은 빛가루 번짐(겹치면 더해짐)
  const tip = L.body === 'tip';
  const hazeR = (S.haze / 2) * b.glow * (tip ? 0.45 : 1);
  g.append(el(doc, 'circle', {
    class: 'lt-haze', r: hazeR.toFixed(2), fill: tip ? 'url(#lt-haze-w)' : 'url(#lt-haze)',
    opacity: (tip ? 1 : Math.min(1, 0.55 + 0.45 * b.opacity)).toFixed(2),
  }));
  // 2) 번짐(숨쉬기 대상)
  const glowR = (S.glow / 2) * b.glow;
  const glow = el(doc, 'circle', {
    class: 'lt-glow', r: (tip ? glowR * 0.62 : glowR).toFixed(2), fill: tip ? 'url(#lt-glow-w)' : 'url(#lt-glow)',
  });
  glow.setAttribute('style', `--o:${(tip ? b.halo : b.halo).toFixed(2)};opacity:${b.halo.toFixed(2)};animation-delay:${(-phase).toFixed(2)}s`);
  g.append(glow);

  // 3) 고리(온누리) — 번짐 바깥 + 안쪽 어두운 틈
  const ringR = glowR + S.ringGap;
  if (!far && L.ring) {
    g.append(el(doc, 'circle', {
      class: 'lt-gap', r: (ringR - S.ringWidth / 2 - S.gapWidth / 2).toFixed(2), fill: 'none',
      stroke: C.gap, 'stroke-width': S.gapWidth, 'stroke-opacity': 0.85,
    }));
    const dash = L.ring === 'dashed' ? (prm(R, 'onnuriOwner').dash || [2.4, 2]).join(' ') : null;
    g.append(el(doc, 'circle', {
      class: 'lt-ring', r: ringR.toFixed(2), fill: 'none', stroke: C.onnuri, 'stroke-width': S.ringWidth,
      'stroke-dasharray': dash,
    }));
  }

  // 4) 몸통
  const br = S.body / 2;
  if (tip) {
    g.append(el(doc, 'circle', { class: 'lt-body', r: S.tipBody / 2, fill: C.tip }));
    if (!far) {
      g.append(el(doc, 'circle', {
        class: 'lt-tipring', r: S.tipRing / 2, fill: 'none', stroke: C.tip, 'stroke-opacity': 0.8,
        'stroke-width': 1, 'stroke-dasharray': '1.6 1.8',
      }));
    }
  } else if (L.body === 'dashed') {
    const sp = prm(R, 'seed');
    g.append(el(doc, 'circle', {
      class: 'lt-body', r: (br - 0.75).toFixed(2), fill: C.lamp, 'fill-opacity': (sp.fillOpacity ?? 0.5) * b.opacity,
      stroke: C.lamp, 'stroke-width': 1.5, 'stroke-dasharray': (sp.dash || [2.2, 1.6]).join(' '),
    }));
  } else {
    g.append(el(doc, 'circle', { class: 'lt-body', r: br, fill: C.lamp, opacity: b.opacity }));
    if (!L.inner) g.append(el(doc, 'circle', { class: 'lt-core', r: 2.2, cx: -1.1, cy: -1.1, fill: '#FFF6E2', opacity: (0.7 * b.opacity).toFixed(2) }));
  }

  // 5) 몸통 안 잔(술집)
  if (!far && L.inner === 'glass' && !tip) {
    g.append(el(doc, 'path', {
      class: 'lt-glass', d: GLASS, fill: C.gap, 'fill-rule': 'evenodd',
      transform: `scale(${S.glass})`, opacity: Math.max(0.75, b.opacity),
    }));
  }

  // 6) 보라 점(체험)
  if (!far && L.dot === 'trial') {
    const [dx, dy] = prm(R, 'trial').dotOffset || [5, 5];
    g.append(el(doc, 'circle', { class: 'lt-trial', cx: dx, cy: dy, r: S.trialDot / 2, fill: C.trial, stroke: C.gap, 'stroke-width': 1 }));
  }

  // 7) 움직임 표시: 방금 켬(퍼지는 고리) · 주 5밤(별)
  if (L.motion === 'justLit') {
    if (reduced) {
      g.append(el(doc, 'circle', { class: 'lt-flare-still', r: 10, fill: 'none', stroke: C.lamp, 'stroke-width': 1.2, 'stroke-opacity': 0.85 }));
    } else {
      const fl = el(doc, 'circle', { class: 'lt-flare', r: S.flareFrom / 2, fill: 'none', stroke: C.lamp, 'stroke-width': 1.5 });
      fl.setAttribute('style', `--to:${(S.flareTo / S.flareFrom).toFixed(3)};animation-duration:${prm(R, 'justLit').flareSec || 1.2}s`);
      g.append(fl);
    }
  }
  if (!far && L.motion === 'weekStar') {
    const [sx, sy] = prm(R, 'weekStar').offset || [7, -7];
    g.append(el(doc, 'path', { class: 'lt-star', d: STAR, fill: C.star, transform: `translate(${sx} ${sy}) scale(${S.star})` }));
  } else if (!far && reduced && L.states && L.states.includes('weekStar')) {
    const [sx, sy] = prm(R, 'weekStar').offset || [7, -7];
    g.append(el(doc, 'path', { class: 'lt-star', d: STAR, fill: C.star, transform: `translate(${sx} ${sy}) scale(${S.star})` }));
  }

  // 8) 딱지: 달빛 초승달(왼쪽 위)
  if (!far && L.badge) {
    const [mx, my] = prm(R, 'dalbit').offset || [-7, -7];
    const owner = L.badge === 'dalbitOwner';
    g.append(el(doc, 'path', {
      class: 'lt-moon', d: MOON, transform: `translate(${mx} ${my}) scale(${S.moon})`,
      fill: owner ? 'none' : C.dalbit, stroke: owner ? C.dalbit : C.gap,
      'stroke-width': owner ? (1 / S.moon).toFixed(3) : (0.6 / S.moon).toFixed(3),
    }));
  }

  // 9) 내 가게: 흰 테두리 + 글
  if (L.mine) {
    const m = el(doc, 'circle', { class: 'lt-mine' + (opts.pop && !reduced ? ' lt-pop' : ''), r: br + 1.5, fill: 'none', stroke: C.mine, 'stroke-width': 1.5 });
    g.append(m);
    g.append(label(doc, '내 가게', 0, br + 6 + fs * 0.9, fs, 'middle'));
  }

  // 10) 가까이 보면 글자: '온' · '달빛'
  if (close && !far) {
    if (L.ring) g.append(label(doc, '온', ringR * 0.72 + 2, ringR * 0.72 + fs * 0.8, fs, 'start', C.onnuri));
    if (L.badge) g.append(label(doc, '달빛', -ringR * 0.6 - 3, -ringR * 0.6 - 2, fs, 'end', C.dalbit));
  }

  svgG.append(g);
  // 마감 지남: 움직임 줄이기면 사라지는 움직임 없이 바로 숨김
  if (L.gone && reduced) g.setAttribute('visibility', 'hidden');
  if (L.gone && opts.removeOnGone) setTimeout(() => g.remove(), reduced ? 0 : (prm(R, 'gone').fadeSec || 0.6) * 1000 + 50);
  return g;
}

/** 휴대폰 · PC 의 '움직임 줄이기' 설정(또는 주소 ?still=1) */
export function isReduced() {
  try {
    if (typeof location !== 'undefined' && /[?&]still=1\b/.test(location.search)) return true;
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

/**
 * 골목 빛 단계 — n = 같이 켠 가게 수(지도에 보이는 불 · 제보 빼고)와 오늘 약속 참여 수 중 큰 쪽
 * 반환 = {step(0~3), r(골목 반폭 배수), opacity, next(다음 단계까지 남은 곳 · 마지막이면 0)} · 꺼져 있으면 step 0
 */
export function areaGlowStep(n, rules) {
  const G = merged(rules).areaGlow || {};
  const steps = Array.isArray(G.steps) ? G.steps : [];
  const v = Number(n) || 0;
  let step = 0;
  if (G.on !== false) for (let i = 0; i < steps.length; i++) if (v >= steps[i]) step = i + 1;
  const at = (arr, d) => (Array.isArray(arr) && arr[step - 1] != null ? arr[step - 1] : d);
  const next = G.on === false ? 0 : steps[step] != null ? steps[step] - v : 0;
  return { step, r: Math.min(1.2, at(G.radius, 1)), opacity: Math.min(0.45, at(G.opacity, 0.3)), next, pulseSec: G.pulseSec || 1.2 };
}

/** /api/legend 응답({rules, onnuri}) 이든 light-rules.json 이든 규칙 객체로 */
export function rulesOf(x) {
  if (x && x.rules && Array.isArray(x.rules.states)) return x.rules;
  return x || null;
}

// 시각 'HH:MM'(24:00 · 25:30 도 됨) → 운행일 기준 분(06:00 경계 · 새벽 0~5시는 +24시간)
export function dayMin(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m) return null;
  let v = (+m[1]) * 60 + (+m[2]);
  if (v < 6 * 60) v += 24 * 60;
  return v;
}
// 시연 시계 Date → 운행일 기준 분
export function nowMin(d) {
  const t = d instanceof Date ? d : new Date(d);
  const v = kst(t).h * 60 + kst(t).m;
  return v < 6 * 60 ? v + 24 * 60 : v;
}
// 한국 시각(브라우저 시간대와 상관없이 +09:00 으로 셈)
export function kst(d) {
  const t = new Date((d instanceof Date ? d.getTime() : +new Date(d)) + 9 * 3600e3);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), m: t.getUTCMinutes(), dow: t.getUTCDay() };
}

/**
 * /api/lights 한 줄(+ /api/stores-all 가게 줄) → lightLayers 에 넣을 flags
 * light = {kind, flags:{justLit, firstN, weekStar, help, onnuri, bar, closingSoon, reported, promiseDay, mine, dalbit?}, tip_n?}
 * opts = {store(가게 줄 · dalbit · onnuri · bar_hint 보충), now(시연 시계 Date) , rules}
 * 달빛: flags.dalbit 칸이 있으면 그것, 없으면 가게 줄 dalbit('match'|'owner'|true) · 17~24시(시연 시계)에만 켬
 */
export function flagsOf(light, opts = {}) {
  const l = light || {};
  const f = l.flags || {};
  const s = opts.store || {};
  const R = merged(opts.rules);
  const st = R.states.find((x) => x && x.id === 'dalbit');
  const [h0, h1] = (st && st.params && st.params.hours) || [17, 24];
  let dalbitHour = false;
  if (opts.now) { const h = kst(opts.now).h; dalbitHour = h >= h0 && h < h1; }
  const dv = f.dalbit !== undefined ? f.dalbit : s.dalbit;
  const dalbit = dv === true ? 'match' : (dv === 'match' || dv === 'owner') ? dv : null;
  const ov = f.onnuri !== undefined ? f.onnuri : s.onnuri;
  const onnuri = ov === true ? 'match' : (ov === 'match' || ov === 'owner') ? ov : null;
  const kind = ['real', 'trial', 'seed', 'tip'].includes(l.kind) ? l.kind : 'real';
  return {
    kind,
    tipCount: l.tip_n ?? (l.tips && l.tips.n) ?? f.tipCount ?? 1,
    justLit: !!f.justLit,
    firstN: !!(f.firstN && +f.firstN > 0),
    weekStar: !!f.weekStar,
    help: !!(f.help ?? s.help),
    onnuri, dalbit, dalbitHour,
    bar: !!(f.bar ?? (s.kind === 'bar' || s.bar_hint)),
    closingSoon: !!f.closingSoon,
    reported: !!f.reported,
    mine: !!f.mine,
    gone: !!f.gone,
  };
}

function label(doc, text, x, y, size, anchor, color) {
  const t = el(doc, 'text', {
    class: 'lt-label', x: x.toFixed(2), y: y.toFixed(2), 'font-size': size.toFixed(2), 'text-anchor': anchor,
    fill: color || '#FFFFFF', stroke: '#06080F', 'stroke-width': (size / 5).toFixed(2), 'paint-order': 'stroke',
    'font-weight': 700,
  });
  t.textContent = text;
  return t;
}

/** 숨쉬는 점이 maxBreathing 을 넘으면 모두 멈춤 → {list, stopped} */
export function applyLimits(list, rules) {
  const R = merged(rules);
  const n = list.filter((l) => l && l.motion === 'breathe').length;
  const stopped = n > R.limits.maxBreathing;
  if (stopped) for (const l of list) if (l && l.motion === 'breathe') l.motion = 'none';
  return { list, stopped };
}

/**
 * canvas 빛가루(무대 서울 밤 그림) — 점마다 넓은 번짐 + 흩어진 작은 빛 알갱이를 '더하기'로 겹침
 * pts = [{x, y, w(0~1 밝기)}] · opts = {seed, scale}
 */
export function drawDust(ctx, pts, opts = {}) {
  const k = opts.scale || 1;
  let s = (opts.seed || 7) >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2832 * v); };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of pts) {
    const w = Math.max(0, Math.min(1, p.w));
    const R = (7 + 30 * w) * k;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
    g.addColorStop(0, `rgba(255,176,80,${(0.05 + 0.2 * w).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(255,140,45,${(0.02 + 0.07 * w).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 6.2832); ctx.fill();
    const n = 2 + Math.round(34 * w);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.2832;
      const d = Math.abs(gauss()) * (3 + 11 * w) * k;
      const r = (0.45 + rnd() * (0.6 + 0.9 * w)) * k;
      const t = rnd();
      ctx.fillStyle = t < 0.12 + 0.2 * w ? 'rgba(255,243,214,.9)' : t < 0.62 ? 'rgba(255,198,110,.7)' : 'rgba(255,150,55,.55)';
      ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, r, 0, 6.2832); ctx.fill();
    }
  }
  ctx.restore();
}
