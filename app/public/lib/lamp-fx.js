// 불 켜는 순간(새 판 · 사장님 /owner · 1분 체험 /try) — 어두운 간판 → 탁 → 천천히 밝아짐(1.65초) + 효과음 한 번 + 짧은 진동
//   12/19 다감님 "1초~1.5초 정도 걸리더라도 진짜 감성 느낌 불 켜는 효과음이랑 어두웠던거 밝혀지는거"
//   · 서버에는 누른 즉시 켜지고(owner.js lightOn · try.js openNow 그대로) 화면만 천천히 — 켜졌다는 답을 받은 순간부터 시작(실패하면 이 장면이 안 나옴)
//   · 소리 = /media/lamp-on.mp3 하나(다감님이 고르신 3번 '피아노 다섯 음' 1.7초 · 파일 맨 앞이 '탁' · 다섯 음이 0.55초까지 올라가고 1.35초까지 울림 — 밝기도 그 꼴로 · 같은 이름으로 덮으면 바뀜) · 아이폰도 나게 첫 손짓에서 소리 길을 열어 둠 · 못 틀면 조용히 넘어감
//   · 움직임 줄이기 설정 = 바로 켜진 장면 · 주소에 ?nofx=1 = 움직임 · 소리 · 진동 모두 끔(점검 · 촬영용) · 1초에 두 번 넘게 깜빡이지 않음
(function () {
  const root = document.documentElement;
  const OFF = root.getAttribute('data-skin') !== 'v2' || new URLSearchParams(location.search).has('nofx');
  const SRC = '/media/lamp-on.mp3';
  const AT = 300;      // 첫 '탁' = 소리 시작(ms) · 그 앞 0.3초는 어두운 골목
  const END = AT + 1350;   // 다 밝아짐 = 소리의 울림이 잦아드는 때
  const pct = (ms) => `${((AT + ms) / END * 100).toFixed(1)}%`;   // '탁' 뒤 몇 ms → 애니메이션 자리
  const calm = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  let ctx = null; let raw = null; let buf = null; let until = 0; let endT = null;

  // ── 간판 그림(꺼짐 109KB · 켜짐 196KB) — 첫 화면에는 안 쓰여서 신호가 뜬 뒤에 받음 · 손짓이 있거나 켜지면 바로 · 안 왔으면 기다리지 않고 어두운 바탕으로 넘어감 ──
  function load(sel) {
    document.querySelectorAll(`.v2pic img${sel || ''}[data-src]`).forEach((i) => { i.src = i.dataset.src; i.removeAttribute('data-src'); if (i.decode) i.decode().catch(() => {}); });
  }
  const first = () => { if (window.matchMedia('(min-width: 960px)').matches) load('.off'); };   // 넓은 화면은 꺼진 간판이 처음부터 보임
  let planned = false;
  function later() {
    if (planned) return; planned = true;
    const go = () => { if (window.requestIdleCallback) window.requestIdleCallback(() => { load(); fetchRaw(); }, { timeout: 2500 }); else setTimeout(() => { load(); fetchRaw(); }, 900); };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  }

  // ── 소리 ──
  async function fetchRaw() {
    if (OFF || raw || buf) return;
    try { const r = await fetch(SRC); if (r.ok) raw = await r.arrayBuffer(); } catch { /* 소리 없이 */ }
    decode();
  }
  function decode() {
    if (!ctx || !raw || buf) return;
    const a = raw; raw = null;
    try { ctx.decodeAudioData(a, (b) => { buf = b; }, () => { /* 소리 없이 */ }); } catch { /* 소리 없이 */ }
  }
  function unlock() {   // 첫 손짓 = 그림도 바로 · 소리는 손짓 안에서만 열림(아이폰) · 잠들었으면 다시 깨움
    if (OFF) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!ctx) { ctx = new AC(); if (!raw) fetchRaw(); else decode(); }
      if (ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); }
    } catch { /* 소리 없이 */ }
  }
  function sound(ms) {
    const due = performance.now() + ms;
    const go = (tries) => {
      const late = performance.now() - due;
      if (late > 350) return;   // 너무 늦은 소리는 안 냄(화면과 어긋남)
      if (!ctx || !buf || ctx.state !== 'running') { if (tries > 0) setTimeout(() => go(tries - 1), 60); return; }
      try { const s = ctx.createBufferSource(); s.buffer = buf; s.connect(ctx.destination); s.start(ctx.currentTime + Math.max(0, -late) / 1000); } catch { /* 소리 없이 */ }
    };
    go(20);
  }

  // ── 켜짐 ──
  function lit() {
    load();
    until = performance.now() + 600;   // 움직임이 없어도 두 번 톡은 막음
    if (OFF) return;
    const quick = calm();
    if (!quick) { root.classList.add('litnow'); until = performance.now() + END; clearTimeout(endT); endT = setTimeout(() => root.classList.remove('litnow'), END + 250); }
    sound(quick ? 0 : AT);
    setTimeout(() => { try { if (navigator.vibrate) navigator.vibrate(30); } catch { /* 진동 없음 */ } }, quick ? 0 : AT);
  }

  if (!OFF) {
    const s = document.createElement('style'); s.id = 'lampFx';
    s.textContent = `
      @keyframes lampOn { 0%, ${pct(0)} { opacity: 0; } ${pct(40)} { opacity: .5; } ${pct(130)} { opacity: .1; animation-timing-function: ease-in-out; } ${pct(560)} { opacity: .7; animation-timing-function: ease-out; } 100% { opacity: 1; } }
      @keyframes lampDark { from { opacity: 0; } to { opacity: 1; } }
      @keyframes lampSay { from { opacity: 0; } to { opacity: 1; } }
      html.litnow .v2pic .on { animation: lampOn ${END}ms linear both; }
      html.litnow #litSay { animation: lampSay .45s ${END - 500}ms ease-out both; }
      @media (max-width: 959px) {   /* 휴대폰: 종이 → 어두운 골목(0.24초) → 불 → 글과 단추 */
        html.litnow .v2pic { animation: lampDark .24s ease-out both; }
        html.litnow :is(.cta, .v2cap, [data-demo-slot], header.bar, #testBadge, .gl-owner) { animation: lampSay .45s ${END - 500}ms ease-out both; }
      }`;
    document.head.appendChild(s);
    ['pointerdown', 'touchend', 'click', 'keydown'].forEach((t) => document.addEventListener(t, unlock, { capture: true, passive: true }));
  }
  // busy = 켜지는 동안(두 번 톡 눌러 바로 지도로 넘어가지 않게 화면 쪽이 물어봄)
  document.addEventListener('pointerdown', () => load(), { once: true, capture: true, passive: true });
  window.NHLamp = { lit, load, first, later, busy: () => performance.now() < until, state: () => ({ off: OFF, ctx: ctx ? ctx.state : null, ready: !!buf }) };
})();
