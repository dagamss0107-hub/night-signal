// 밤장사 신호등 · 걷기 안내(/near 불빛 카드 [길 안내 시작]) — 의존성 = ./shared/walk-judge.mjs · ui.css(.walk-flash · 토큰)
// startWalk({store:{lat,lng}, name, kakaoUrl, onEnd}) → {stop()}
//   · 누른 뒤에만 위치를 물음(geolocation watch) · 위치는 이 휴대폰 안에서 거리 · 방향 셈에만 씀(서버로 보내지 않음 · 이 파일은 서버를 부르지 않음)
//   · 신호 두 번: 가게 쪽으로 걷는 중(1번 깜빡) → 30m 안 도착(3번 깜빡) — 판단은 shared/walk-judge.mjs
//   · 신호 수단: 화면 가장자리 번쩍(늘) + 손전등([손전등으로도 받기]를 누른 사람만 · 안드로이드 크롬) → 손전등이 안 되면 진동 → 둘 다 안 되면 화면 번쩍만
//     무엇으로 알렸는지 화면에 그대로 적음(아이폰은 손전등 · 진동을 웹에서 못 써 화면 번쩍만)
//   · 카메라는 손전등 불빛을 켤 때만 잠깐 열고 바로 끔(사진 · 영상을 찍지도 보내지도 않음) · 끝낼 때 남은 트랙도 끔
//   · 직선 거리 · 방향만 알려 줌(길은 지도 앱) — 카드와 같은 [카카오맵에서 보기] 링크(lib/shared/kakao-link.mjs)를 같이 보여 줌
//   · 길 안내 불빛(J34 · 12/18): 화면 끝자락 여덟 자리(변 4 + 모서리 4) 가운데 가게 쪽 한 자리가 등불색으로 머물러 빛남 · 몸을 돌리면 따라 옮겨 가고 위에 오면 '이 방향이에요'
//       방위 = 방향 센서(나침반 · 아이폰은 [길 안내 시작] 누름 안에서 허락을 물음) → 걷는 방향 → 위가 북쪽 · 셈은 shared/walk-judge.mjs · 방향도 이 휴대폰 안에서만 씀(서버로 안 보냄)
//       **기본 켜짐**(12/19 00:50 다감님 "가장자리에 불빛이 은은하게 생겨서 방향을 잃지 않을 수 있게") · 주소 ?edge=0 이면 끔 · 시험용 ?edgehead=90(방향 센서가 없는 브라우저에서 휴대폰 방위를 정해 줌)
//       신호 번쩍(.walk-flash · 가장자리 전체가 잠깐)과 다름: 방향 불빛은 한 자리에 머무름 · 도착하면 가장자리 전체가 켜짐
import { createWalkJudge, walkMinutes, metresText, compass8, signalWords, ARRIVE_M, EDGE_KEYS, relAngle, createEdgePicker, createHeadingSmoother, compassHeading, pickHeading, edgeWords, basisWords } from './shared/walk-judge.mjs';

const CSS = `
.walk { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 0; background: rgba(3, 5, 10, .86); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
.walk-panel { width: min(520px, 100%); max-height: 100%; overflow: auto; display: grid; gap: 14px; padding: 32px 30px max(32px, env(safe-area-inset-bottom)); padding-top: max(32px, env(safe-area-inset-top));   /* 가장자리 24px 번쩍 테두리에 글이 가리지 않게 안쪽으로 */ background: #0e1322; border: 1px solid var(--line); border-radius: 26px; box-shadow: var(--shadow); }
@media (max-width: 559px) { .walk { place-items: stretch; } .walk-panel { border-radius: 0; border: 0; align-content: start; min-height: 100%; } }
.walk-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.walk-top .to { font-size: 14px; font-weight: 700; color: var(--sub); }
.walk-top h3 { font-size: 22px; font-weight: 850; letter-spacing: -.035em; line-height: 1.25; word-break: keep-all; overflow-wrap: anywhere; }
.walk-main { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 16px; align-items: center; padding: 16px; border-radius: var(--r); background: var(--card); border: 1px solid var(--line); }
.walk-arrow { width: 96px; height: 96px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle, rgba(255, 181, 71, .16), transparent 70%); border: 1px solid rgba(255, 181, 71, .35); }
.walk-arrow svg { width: 56px; height: 56px; color: var(--lamp); transition: transform .5s; filter: drop-shadow(0 0 8px rgba(255, 181, 71, .6)); }
.walk-arrow.wait svg { opacity: .3; }
.walk-dist { font-size: 44px; font-weight: 880; letter-spacing: -.045em; line-height: 1.05; color: var(--lamp); font-variant-numeric: tabular-nums; }
.walk-dist.done { color: var(--text); font-size: 32px; }
.walk-sub { font-size: 15px; font-weight: 650; color: var(--sub); margin-top: 4px; word-break: keep-all; }
.walk-state { font-size: 17px; font-weight: 800; line-height: 1.4; word-break: keep-all; }
.walk-state small { display: block; font-size: 14px; font-weight: 600; color: var(--sub); margin-top: 2px; }
.walk-steps { display: grid; gap: 8px; list-style: none; }
.walk-steps li { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px; align-items: start; font-size: 15px; line-height: 1.45; color: var(--sub); word-break: keep-all; }
.walk-steps li i { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-style: normal; font-size: 14px; font-weight: 800; background: var(--card2); border: 1px solid var(--line); color: var(--sub); }
.walk-steps li.on { color: var(--text); }
.walk-steps li.on i { background: var(--lamp); border-color: var(--lamp); color: #1b1203; box-shadow: 0 0 10px rgba(255, 181, 71, .6); }
.walk-steps li b { display: block; font-weight: 750; }
.walk-btns { display: grid; gap: 8px; }
.walk-btns .btn { width: 100%; white-space: normal; text-align: center; line-height: 1.25; }
.walk-note { font-size: 14px; color: var(--sub); line-height: 1.55; word-break: keep-all; }
/* 새 판(통과본 문법) — 밤 바탕 한 장 · 남은 거리를 가장 크게 · 큰 단추 하나([그만하기]) · 나머지는 글 · 상자 · 번짐 · 블러 없음 */
html[data-skin="v2"] .walk { background: var(--bg); backdrop-filter: none; -webkit-backdrop-filter: none; }
html[data-skin="v2"] .walk-panel { padding-inline: var(--sp-7);   /* 32 = 가장자리 24px 번쩍 테두리에 글이 안 가리게 */ gap: var(--sp-5); background: var(--bg); border: 0; border-radius: 0; box-shadow: none; }
html[data-skin="v2"] .walk-top .to { font-size: var(--fs-cap); font-weight: 600; }
html[data-skin="v2"] .walk-top h3 { font-size: var(--fs-h2s); letter-spacing: var(--ls-disp); line-height: var(--lh-snug); }
html[data-skin="v2"] .walk-main { padding: 0; gap: var(--sp-5); border: 0; border-radius: 0; background: none; }
html[data-skin="v2"] .walk-arrow { background: none; border: var(--stroke) solid var(--lamp); }
html[data-skin="v2"] .walk-arrow svg { filter: none; }
html[data-skin="v2"] .walk-arrow.wait { border-color: var(--line); }
html[data-skin="v2"] .walk-dist { font-family: var(--numf); font-size: var(--fs-num-xl); font-weight: var(--fw-heavy); letter-spacing: -.05em; line-height: var(--lh-num); font-variant-numeric: normal; }
html[data-skin="v2"] .walk-dist small { margin-left: 2px; font-family: var(--textf); font-size: var(--fs-h2s); font-weight: var(--fw-heavy); letter-spacing: 0; }
html[data-skin="v2"] .walk-arrow.wait + div .walk-dist { color: var(--mute); }
html[data-skin="v2"] .walk-dist.done { font-family: var(--disp); font-size: var(--fs-h1c); letter-spacing: var(--ls-disp); line-height: var(--lh-disp); }
html[data-skin="v2"] .walk-sub { font-size: var(--fs-cap); font-weight: var(--fw-body); margin-top: var(--sp-1); line-height: var(--lh-snug); }
html[data-skin="v2"] .walk-state { font-size: var(--fs-h3); font-weight: var(--fw-heavy); letter-spacing: var(--ls-h3); line-height: var(--lh-snug); }
html[data-skin="v2"] .walk-state small { margin-top: var(--sp-1); font-weight: var(--fw-body); letter-spacing: 0; line-height: var(--lh-body); }
html[data-skin="v2"] .walk-steps { gap: var(--sp-3); padding-top: var(--sp-5); border-top: var(--bw) solid var(--line); }
html[data-skin="v2"] .walk-steps li { grid-template-columns: minmax(0, 1fr); font-size: var(--fs-cap); line-height: var(--lh-body); }
html[data-skin="v2"] .walk-steps li i { display: none; }
html[data-skin="v2"] .walk-steps li b { font-size: var(--fs-body); font-weight: var(--fw-strong); color: var(--text); }
html[data-skin="v2"] .walk-steps li.on b { color: var(--lamp); }
html[data-skin="v2"] .walk-btns { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 var(--sp-6); }
html[data-skin="v2"] .walk-btns .btn { width: auto; min-height: var(--tap); padding: 0; border: 0; background: none; font-size: var(--fs-cap); font-weight: 600; color: var(--sub); line-height: var(--lh-snug); }
html[data-skin="v2"] .walk-btns .btn.lampb { order: -1; width: 100%; min-height: var(--btn); margin-bottom: var(--sp-1); background: var(--lamp); color: #1C1300; font-size: var(--fs-lead); font-weight: var(--fw-heavy); }   /* #1C1300 = 불빛 단추 글자(theme.css .big 과 같은 값) */
html[data-skin="v2"] .walk-note { color: var(--mute); line-height: var(--lh-body); }
html[data-skin="v2"] .walk-note + .walk-note { margin-top: calc(var(--sp-3) * -1); }
`;
// 길 안내 불빛(J34) — 스위치가 켜진 때만 넣는 CSS · 누름을 가로채지 않는 막(pointer-events none) · 안쪽으로 옅어져 글 · 단추를 가리지 않음
const EDGE_CSS = `
.walk-edge { position: fixed; inset: 0; z-index: 85; pointer-events: none; --eg: clamp(44px, 13vmin, 96px); --ec: clamp(96px, 28vmin, 210px); --el: rgba(255, 181, 71, .95); --em: rgba(255, 181, 71, .4); --ew: rgba(255, 228, 176, 1); }
.walk-edge i { position: absolute; opacity: 0; transition: opacity .25s; }
.walk-edge i.on, .walk-edge.all i { opacity: 1; }
.walk-edge i.on { animation: walk-edge-breathe 2.6s ease-in-out infinite; }
.walk-edge .t { top: 0; left: 16%; right: 16%; height: var(--eg); background: radial-gradient(46% 16% at 50% 0, var(--ew), transparent 100%), radial-gradient(55% 100% at 50% 0, var(--el), var(--em) 42%, transparent 80%); }
.walk-edge .b { bottom: 0; left: 16%; right: 16%; height: var(--eg); background: radial-gradient(46% 16% at 50% 100%, var(--ew), transparent 100%), radial-gradient(55% 100% at 50% 100%, var(--el), var(--em) 42%, transparent 80%); }
.walk-edge .l { left: 0; top: 16%; bottom: 16%; width: var(--eg); background: radial-gradient(16% 46% at 0 50%, var(--ew), transparent 100%), radial-gradient(100% 55% at 0 50%, var(--el), var(--em) 42%, transparent 80%); }
.walk-edge .r { right: 0; top: 16%; bottom: 16%; width: var(--eg); background: radial-gradient(16% 46% at 100% 50%, var(--ew), transparent 100%), radial-gradient(100% 55% at 100% 50%, var(--el), var(--em) 42%, transparent 80%); }
.walk-edge .tl { top: 0; left: 0; width: var(--ec); height: var(--ec); background: radial-gradient(22% 22% at 0 0, var(--ew), transparent 100%), radial-gradient(100% 100% at 0 0, var(--el), var(--em) 40%, transparent 74%); }
.walk-edge .tr { top: 0; right: 0; width: var(--ec); height: var(--ec); background: radial-gradient(22% 22% at 100% 0, var(--ew), transparent 100%), radial-gradient(100% 100% at 100% 0, var(--el), var(--em) 40%, transparent 74%); }
.walk-edge .bl { bottom: 0; left: 0; width: var(--ec); height: var(--ec); background: radial-gradient(22% 22% at 0 100%, var(--ew), transparent 100%), radial-gradient(100% 100% at 0 100%, var(--el), var(--em) 40%, transparent 74%); }
.walk-edge .br { bottom: 0; right: 0; width: var(--ec); height: var(--ec); background: radial-gradient(22% 22% at 100% 100%, var(--ew), transparent 100%), radial-gradient(100% 100% at 100% 100%, var(--el), var(--em) 40%, transparent 74%); }
@keyframes walk-edge-breathe { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(.72); } }
@media (prefers-reduced-motion: reduce) { .walk-edge i { transition: none; } .walk-edge i.on { animation: none; } }
.walk-edge-tx { font-size: 17px; font-weight: 800; line-height: 1.4; word-break: keep-all; color: var(--lamp); }
.walk-edge-tx small { display: block; font-size: 14px; font-weight: 600; color: var(--sub); margin-top: 2px; }
.walk-arrow.live svg { transition: transform .18s linear; }
html[data-skin="v2"] .walk-edge { --eg: clamp(72px, 24vmin, 150px); --ec: clamp(170px, 56vmin, 320px); --el: rgba(255, 178, 36, .5); --em: rgba(255, 178, 36, .17); --ew: rgba(243, 227, 189, .7); }   /* 은은하게 = 넓고 옅게: 불빛색(--lamp) 50% · 17%, 맨 끝만 켜진 간판 색(--lamp-hot) 70% */
html[data-skin="v2"] .walk-edge :is(.t, .b) { left: 4%; right: 4%; }
html[data-skin="v2"] .walk-edge :is(.l, .r) { top: 12%; bottom: 12%; }
html[data-skin="v2"] .walk-edge-tx { font-size: var(--fs-h3); letter-spacing: var(--ls-h3); line-height: var(--lh-snug); color: var(--text); }
html[data-skin="v2"] .walk-edge-tx small { font-weight: var(--fw-body); letter-spacing: 0; line-height: var(--lh-body); }
html[data-skin="v2"] .walk-edge-tx + .walk-state { font-size: var(--fs-body); font-weight: var(--fw-strong); letter-spacing: 0; }   /* 큰 글은 방향 한 줄만 · 나머지 상태는 한 단계 작게 */
`;
// 스위치: 기본 켜짐 · 주소 ?edge=0 이면 끔
function edgeSwitch() {
  try { return new URLSearchParams(location.search).get('edge') !== '0'; } catch { return true; }
}
// 시험용: ?edgehead=90 → 방향 센서가 없는 브라우저(창 없는 점검)에서 휴대폰 방위를 정해 줌(불빛이 켜진 때만 읽음)
function edgeTestHeading() {
  try { const v = new URLSearchParams(location.search).get('edgehead'); return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null; } catch { return null; }
}
const ARROW = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l7 17.5-7-4-7 4z"/></svg>';
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function injectCss(doc) {
  if (doc.getElementById('walk-css')) return;
  const s = doc.createElement('style'); s.id = 'walk-css'; s.textContent = CSS; doc.head.append(s);
}

let current = null;   // 한 번에 하나만

export function startWalk(opts = {}) {
  if (current) current.stop();
  const doc = document;
  injectCss(doc);
  const store = opts.store || {};
  const name = opts.name || store.nm || '가게';
  const target = { lat: Number(store.lat), lng: Number(store.lng) };
  const judge = createWalkJudge(target);
  let watchId = null, wake = null, stopped = false;
  let torchOk = false;          // 손전등을 쓰기로 골랐고 실제로 켜졌던 기기
  const tracks = new Set();     // 열려 있는 카메라 트랙(끝낼 때 모두 끔)
  const sent = [];              // 낸 신호 [{kind, how}]
  // 길 안내 불빛(J34 · 스위치가 켜진 때만 · 꺼져 있으면 아래 값은 하나도 안 쓰임)
  const EDGE = edgeSwitch();
  const testHead = EDGE ? edgeTestHeading() : null;
  const smoother = createHeadingSmoother(400);   // 방위를 0.4초 고르게
  const picker = createEdgePicker();             // 칸 경계를 8도 넘게 지나야 옮김
  let edgeEl = null, edgeTimer = null, edgeRaf = 0, sensorOn = false;
  let compass = null, compassAt = 0, course = null, courseAt = 0, lastRes = null;
  let shownKey = '', arrowDeg = null, arrowRel = null;
  if (EDGE && !doc.getElementById('walk-edge-css')) { const s = doc.createElement('style'); s.id = 'walk-edge-css'; s.textContent = EDGE_CSS; doc.head.append(s); }

  const root = doc.createElement('div');
  root.className = 'walk'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `${name}까지 걷기 안내`);
  root.innerHTML = `<div class="walk-panel">
    <div class="walk-top"><div><div class="to">걷기 안내</div><h3>${esc(name)}</h3></div><button class="icon-btn" type="button" data-w="stop" aria-label="걷기 안내 그만하기">${X}</button></div>
    <div class="walk-main">
      <div class="walk-arrow wait" data-w="arrowBox" role="img" aria-label="가게 방향">${ARROW}</div>
      <div><div class="walk-dist" data-w="dist">–</div><div class="walk-sub" data-w="sub">위치를 묻는 중이에요</div></div>
    </div>
    ${EDGE ? '<div class="walk-edge-tx" data-w="edgeTx" role="status" aria-live="polite">위치를 받으면 가게 쪽 화면 끝이 빛나요<small>빛나는 쪽으로 몸을 돌려 보세요</small></div>' : ''}
    <div class="walk-state" data-w="state" role="status" aria-live="polite">위치를 허락하면 가게까지 남은 거리와 방향을 보여 드려요<small>위치는 이 휴대폰 안에서만 써요 · 서버로 보내지 않아요</small></div>
    <ol class="walk-steps">
      <li data-w="s1"><i>1</i><div><b>가게 쪽으로 걷기 시작하면 한 번</b><span data-w="s1t">맞는 방향이면 알려 드려요</span></div></li>
      <li data-w="s2"><i>2</i><div><b>가게 앞 ${ARRIVE_M}m 안에 들어오면 또 한 번</b><span data-w="s2t">도착하면 알려 드려요</span></div></li>
    </ol>
    <div class="walk-btns">
      ${EDGE ? '<button class="btn ghost sm" type="button" data-w="sensor" style="display:none">방향 센서 켜기</button>' : ''}
      <button class="btn ghost sm" type="button" data-w="torch">손전등으로도 신호 받기</button>
      ${opts.kakaoUrl ? `<a class="btn ghost sm" href="${esc(opts.kakaoUrl)}" target="_blank" rel="noopener">카카오맵에서 보기</a>` : ''}
      <button class="btn lampb sm" type="button" data-w="stop">그만하기</button>
    </div>
    <p class="walk-note" data-w="how">신호는 화면 가장자리가 번쩍이는 것으로 알려요 · 진동이 되는 휴대폰은 진동도 같이 울려요</p>
    <p class="walk-note">직선 거리 · 방향만 알려 드려요(길은 지도 앱에서) · 걸을 때는 화면 말고 앞을 보세요 · 횡단보도에서는 멈춰서 확인하세요</p>
  </div>`;
  const flash = doc.createElement('div');
  flash.className = 'walk-flash'; flash.setAttribute('aria-hidden', 'true');
  doc.body.append(root, flash);
  const $ = (k) => root.querySelector(`[data-w="${k}"]`);

  // ── 길 안내 불빛(J34) ──
  if (EDGE) {
    edgeEl = doc.createElement('div');
    edgeEl.className = 'walk-edge'; edgeEl.setAttribute('aria-hidden', 'true');
    edgeEl.innerHTML = EDGE_KEYS.map((k) => `<i class="${k}"></i>`).join('');
    doc.body.append(edgeEl);
    $('arrowBox').classList.add('live');
  }
  // 지금 쓸 방위: 방향 센서 → 걷는 방향 → 위가 북쪽
  function edgeNow() {
    if (testHead != null) return { src: 'compass', heading: testHead };
    return pickHeading({ compass, compassAt, course, courseAt, now: Date.now() });
  }
  function screenAngle() {
    try { if (screen.orientation && Number.isFinite(screen.orientation.angle)) return screen.orientation.angle; } catch { /* 없는 브라우저 */ }
    return Number.isFinite(window.orientation) ? window.orientation : 0;
  }
  function paintEdge() {
    edgeRaf = 0;
    if (!EDGE || stopped || !edgeEl || !lastRes || lastRes.bearing == null) return;
    const h = edgeNow();
    const rel = relAngle(lastRes.bearing, h.heading, h.src === 'compass' ? screenAngle() : 0);   // 화면을 돌려 든 만큼은 방향 센서 기준일 때만 뺌
    const idx = lastRes.arrived ? -1 : picker.pick(rel);
    // 동그라미 속 화살표도 같은 방위(359 → 0 을 넘을 때 한 바퀴 돌지 않게 이어 붙임)
    if (rel != null) {
      const d = arrowRel == null ? 0 : ((rel - arrowRel + 540) % 360) - 180;
      arrowDeg = arrowDeg == null ? rel : arrowDeg + d; arrowRel = rel;
      $('arrowBox').querySelector('svg').style.transform = `rotate(${Math.round(arrowDeg)}deg)`;
    }
    const dirWord = compass8(lastRes.bearing);
    const key = `${idx}|${h.src}|${dirWord}`;
    if (key === shownKey) return;   // 글 · 낭독은 칸이나 기준이 바뀔 때만
    shownKey = key;
    edgeEl.classList.toggle('all', idx === -1);
    EDGE_KEYS.forEach((k, i) => edgeEl.querySelector(`.${k}`).classList.toggle('on', i === idx));
    const tx = $('edgeTx');
    if (idx === -1) tx.innerHTML = '도착했어요 · 화면 끝이 모두 빛나요<small>간판을 찾아보세요</small>';
    else if (h.src === 'north') tx.innerHTML = `가게는 ${esc(dirWord)}쪽이에요<small>${esc(basisWords('north'))} · 걷기 시작하면 걷는 방향으로 알려 드려요</small>`;
    else tx.innerHTML = `${esc(edgeWords(idx))}<small>${esc(dirWord)}쪽 · ${esc(basisWords(h.src))} · 빛나는 화면 끝이 가게 쪽이에요</small>`;
    root.dataset.edge = idx === -1 ? 'all' : EDGE_KEYS[idx];
    root.dataset.edgeSrc = h.src;
  }
  const queueEdge = () => { if (EDGE && !stopped && !edgeRaf) edgeRaf = requestAnimationFrame(paintEdge); };
  function onOri(ev) {
    const hd = compassHeading(ev);
    if (hd == null) return;
    const now = Date.now();
    compass = smoother.push(hd, now); compassAt = now;
    queueEdge();
  }
  function listenSensor() {
    if (sensorOn) return;
    sensorOn = true;
    addEventListener('deviceorientationabsolute', onOri);   // 안드로이드 크롬(북 기준)
    addEventListener('deviceorientation', onOri);           // 아이폰 사파리(webkitCompassHeading)
  }
  // 아이폰은 누른 직후에만 허락을 물을 수 있음 — 거절하면 걷는 방향 · 위가 북쪽으로 조용히 넘어가고 [방향 센서 켜기] 단추만 보임
  async function askSensor(fromButton) {
    const D = window.DeviceOrientationEvent;
    if (!D) return;
    if (typeof D.requestPermission !== 'function') { listenSensor(); return; }
    let res = 'denied';
    try { res = await D.requestPermission(); } catch { res = 'ask'; }
    if (stopped) return;
    const btn = $('sensor');
    if (res === 'granted') { listenSensor(); if (btn) btn.style.display = 'none'; }
    else if (btn) { btn.style.display = ''; if (fromButton) btn.textContent = '방향 센서가 꺼져 있어요 · 걷는 방향으로 알려 드려요'; }
  }

  // ── 신호 ──
  function screenFlash(times) {
    flash.classList.remove('on');
    flash.style.animationIterationCount = String(times);
    void flash.offsetWidth;   // 같은 움직임을 다시 시작
    flash.classList.add('on');
    setTimeout(() => flash.classList.remove('on'), times * 500 + 600);
    return true;
  }
  function vibrate(times) {
    if (typeof navigator.vibrate !== 'function') return false;
    const pat = [];
    for (let i = 0; i < times; i += 1) { pat.push(80); if (i < times - 1) pat.push(420); }
    try { return navigator.vibrate(pat) === true; } catch { return false; }
  }
  // 손전등: 뒤 카메라를 잠깐 열어 불빛만 켰다 끔 → 바로 트랙을 끔(못 켜면 false)
  async function torchBlink(times) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) return false;
      tracks.add(track);
      const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
      if (caps && caps.torch === false) return false;
      for (let i = 0; i < times; i += 1) {
        await track.applyConstraints({ advanced: [{ torch: true }] });
        await wait(200);
        await track.applyConstraints({ advanced: [{ torch: false }] });
        if (i < times - 1) await wait(300);
      }
      const st = typeof track.getSettings === 'function' ? track.getSettings() : {};
      return 'torch' in st || !!(caps && caps.torch);   // 손전등 칸이 없는 기기는 켜진 것으로 치지 않음
    } catch { return false; }
    finally { if (stream) for (const t of stream.getTracks()) { try { t.stop(); } catch { /* 이미 꺼짐 */ } tracks.delete(t); } }
  }
  async function signal(kind) {
    const times = kind === 'arrive' ? 3 : 1;
    const used = { screen: screenFlash(times), torch: false, vibrate: false };
    if (torchOk) used.torch = await torchBlink(times);
    if (!used.torch) used.vibrate = vibrate(times);
    const how = signalWords(used);
    sent.push({ kind, how });
    const li = $(kind === 'arrive' ? 's2' : 's1'), tx = $(kind === 'arrive' ? 's2t' : 's1t');
    li.classList.add('on');
    tx.textContent = `${kind === 'arrive' ? '도착' : '맞는 방향'} 신호를 ${how}으로 알렸어요`;
    root.dataset.signals = String(sent.length);
    root.dataset.last = `${kind}:${how}`;
  }

  // 위치를 못 쓰면(꺼짐 · 자리 값 없음) 새 판의 큰 단추는 [그만하기] 대신 [카카오맵에서 보기](옛 판은 그대로)
  function kakaoFirst() {
    const k = root.querySelector('.walk-btns a.btn'), st = root.querySelector('.walk-btns [data-w="stop"]');
    if (doc.documentElement.dataset.skin !== 'v2' || !k || !st) return;
    k.classList.replace('ghost', 'lampb'); st.classList.replace('lampb', 'ghost');
  }

  // ── 위치 ──
  function onFix(pos) {
    if (stopped) return;
    const c = pos.coords;
    const r = judge.step({ lat: c.latitude, lng: c.longitude, acc: c.accuracy });
    if (r.dist == null) return;
    const box = $('arrowBox');
    box.classList.remove('wait');
    // 걷는 방향을 휴대폰이 알려 주면(heading) 그 기준, 아니면 위가 북쪽
    const moving = Number.isFinite(c.heading) && Number.isFinite(c.speed) && c.speed > 0.4;
    const rot = moving ? r.bearing - c.heading : r.bearing;
    if (EDGE) { if (moving) { course = c.heading; courseAt = Date.now(); } lastRes = r; }
    else box.querySelector('svg').style.transform = `rotate(${Math.round(rot)}deg)`;
    const dirWords = `${compass8(r.bearing)}쪽`;
    box.setAttribute('aria-label', `가게 방향 ${dirWords}`);
    if (r.arrived) {
      $('dist').textContent = '도착했어요'; $('dist').classList.add('done');
      $('sub').textContent = `가게 앞 직선 ${metresText(r.dist)}`;
    } else {
      const dt = metresText(r.dist), um = /^([\d.,]+)\s*(.*)$/.exec(dt);
      if (doc.documentElement.dataset.skin === 'v2' && um) { $('dist').textContent = um[1]; const u = doc.createElement('small'); u.textContent = um[2]; $('dist').append(u); }   // 새 판 숫자 글꼴에는 소문자가 없어 단위만 본문 글꼴로
      else $('dist').textContent = dt;
      $('sub').textContent = EDGE ? `직선 거리 · 걸어서 약 ${walkMinutes(r.dist)}분 · ${dirWords}`
        : `직선 거리 · 걸어서 약 ${walkMinutes(r.dist)}분 · ${dirWords}(${moving ? '화살표 = 걷는 방향 기준' : '화살표 = 위가 북쪽'})`;
    }
    const acc = Number.isFinite(c.accuracy) ? ` · 위치 오차 약 ${Math.round(c.accuracy)}m` : '';
    const words = {
      start: ['가게 쪽으로 걸어 보세요', '거리가 줄어들면 맞는 방향이에요'],
      same: ['가게 쪽으로 걸어 보세요', '거리가 줄어들면 맞는 방향이에요'],
      closer: ['가까워지고 있어요 · 맞는 방향이에요', `${ARRIVE_M}m 안에 들어오면 한 번 더 알려 드려요`],
      away: ['멀어지고 있어요 · 방향을 확인해 보세요', '화살표 쪽이 가게예요'],
      arrived: ['가게 앞이에요', '간판을 찾아보세요 · 안내를 끝내려면 [그만하기]'],
    }[r.trend] || ['', ''];
    $('state').innerHTML = `${esc(words[0])}<small>${esc(r.weak ? '위치가 아직 정확하지 않아 신호는 잠시 미뤄요' : words[1])}${esc(acc)}</small>`;
    root.dataset.trend = r.trend;
    if (EDGE) paintEdge();
    if (r.event) signal(r.event);
    if (typeof opts.onFix === 'function') opts.onFix({ lat: c.latitude, lng: c.longitude }, r);
  }
  function onGeoErr(err) {
    if (stopped) return;
    const denied = err && err.code === 1;
    $('arrowBox').classList.add('wait');
    $('sub').textContent = denied ? '위치 허락이 꺼져 있어요' : '위치를 아직 못 받았어요';
    $('state').innerHTML = denied
      ? '위치 허락이 꺼져 있어 거리 안내는 못 해요<small>브라우저 주소창의 자물쇠 › 위치를 허용으로 바꾸거나, 아래 [카카오맵에서 보기]를 쓰세요</small>'
      : '위치 신호를 기다리는 중이에요<small>건물 안이면 창가나 밖에서 잘 잡혀요 · 아래 [카카오맵에서 보기]도 쓸 수 있어요</small>';
    root.dataset.geo = denied ? 'denied' : 'wait';
    if (denied) { kakaoFirst(); if (EDGE) $('edgeTx').style.display = 'none'; }
    if (denied && watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  }

  // ── 손전등 고르기(누른 뒤에만 카메라를 물음) ──
  async function chooseTorch(btn) {
    btn.disabled = true;
    btn.textContent = '손전등을 확인하는 중…';
    const ok = await torchBlink(1);
    torchOk = ok;
    btn.disabled = false;
    if (ok) {
      btn.textContent = '손전등으로도 신호 받아요 ✓';
      btn.dataset.on = '1';
      $('how').textContent = '신호는 손전등 깜빡 + 화면 번쩍으로 알려요 · 카메라는 불빛을 켤 때만 잠깐 열고 바로 꺼요(사진 · 영상은 찍지 않아요)';
    } else {
      const vib = typeof navigator.vibrate === 'function';
      btn.textContent = '이 휴대폰 브라우저는 손전등을 못 켜요';
      btn.dataset.on = 'no'; btn.setAttribute('aria-disabled', 'true');
      $('how').textContent = vib
        ? '손전등은 안드로이드 크롬에서만 켜져요(카메라 허락도 필요) · 이 휴대폰은 진동 + 화면 번쩍으로 알려요'
        : '손전등 · 진동을 이 브라우저에서 쓸 수 없어요(아이폰은 둘 다 안 돼요) · 화면 번쩍으로만 알려요';
    }
    root.dataset.torch = ok ? 'on' : 'no';
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    for (const t of tracks) { try { t.stop(); } catch { /* 이미 꺼짐 */ } }
    tracks.clear();
    if (wake) { try { wake.release(); } catch { /* 이미 풀림 */ } wake = null; }
    if (EDGE) {
      removeEventListener('deviceorientationabsolute', onOri); removeEventListener('deviceorientation', onOri);
      if (edgeTimer) clearInterval(edgeTimer);
      if (edgeRaf) cancelAnimationFrame(edgeRaf);
      if (edgeEl) edgeEl.remove();
    }
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(0); } catch { /* 무시 */ }
    doc.removeEventListener('keydown', onKey);
    removeEventListener('pagehide', stop);
    root.remove(); flash.remove();
    if (current === api) current = null;
    if (typeof opts.onEnd === 'function') opts.onEnd({ signals: sent.slice(), arrived: judge.arrived });
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    if (b.dataset.w === 'stop') stop();
    else if (b.dataset.w === 'torch' && !b.dataset.on && !b.disabled) chooseTorch(b);
    else if (b.dataset.w === 'sensor') askSensor(true);
  });
  doc.addEventListener('keydown', onKey, true);
  addEventListener('pagehide', stop);

  // 시작: 위치 보기(이 함수는 [길 안내 시작]을 누른 바로 뒤에 불림)
  if (!Number.isFinite(target.lat) || !Number.isFinite(target.lng)) {
    $('state').innerHTML = '이 가게는 자리 값이 없어 거리 안내를 못 해요<small>아래 [카카오맵에서 보기]를 쓰세요</small>';
    kakaoFirst();
    if (EDGE) $('edgeTx').style.display = 'none';
  } else if (!navigator.geolocation) {
    $('sub').textContent = '이 브라우저는 위치를 못 받아요';
    $('state').innerHTML = '거리 안내는 못 해요<small>아래 [카카오맵에서 보기]를 쓰세요</small>';
    root.dataset.geo = 'none';
    kakaoFirst();
    if (EDGE) $('edgeTx').style.display = 'none';
  } else {
    watchId = navigator.geolocation.watchPosition(onFix, onGeoErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    // 걷는 동안 화면이 꺼지면 위치가 멈춰서, 되는 기기는 화면을 켜 둠(끝내면 풂)
    if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then((w) => { if (stopped) w.release(); else wake = w; }).catch(() => { /* 없어도 됨 */ });
  }

  // 길 안내 불빛: 방향 센서 켜기([길 안내 시작] 누름 안이라 아이폰도 여기서 물을 수 있음) · 1초마다 한 번 더 봄(센서가 끊기면 걷는 방향 · 위가 북쪽으로 넘어가게)
  if (EDGE) { askSensor(false); edgeTimer = setInterval(queueEdge, 1000); }

  const api = { stop, get signals() { return sent.slice(); } };
  current = api;
  return api;
}
