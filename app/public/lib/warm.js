// 미리 받아 두기 · 연결 살려 두기(12/18 J24-가) — 이야기(오프닝) · 첫 화면이 도는 동안 다음에 누를 네 화면의 파일을 한가할 때 하나씩 받아 둠
//   ㉮ /owner(오늘 밤 신호등) · /alley(골목 약속) · /near(불 켜진 골목 지도) · /try(1분 체험)의 HTML · JS · CSS · 글꼴 · 가게 목록을 차례로 받음
//      → 서버가 ETag 로 '안 바뀜(304)'만 답하면 되어, 누른 뒤에는 본문을 다시 받지 않음(캐시 시간이 붙으면 아예 묻지도 않음)
//   ㉯ 화면이 보이는 동안 15초마다 아주 작은 요청 하나(아이콘 304)로 연결을 살려 둠 → 누를 때 TLS 를 새로 맺지 않음 · 탭이 가려지면 멈춤 · 10분 뒤 멈춤
//   ㉰ 실패해도 아무것도 안 함(화면 오류 0) · 데이터 아끼기 설정 · 2G 면 안 함
//   붙이는 법: <script src="/lib/warm.js" defer></script> · 받을 화면을 줄이려면 그 앞에 window.NH_WARM_PAGES = ['/owner'] (시험용)
(() => {
  try {
    if (window.__nhWarm) return; window.__nhWarm = 1;
    const c = navigator.connection; if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return;
    const BASE = ['/ui.css', '/common.js', '/fonts/PretendardVariable.woff2'];
    const PAGES = {
      '/owner': ['/owner', '/owner.js', '/lib/push-client.js', '/stage-data/hours-8.json', '/stage-data/subway-8.json'],
      '/alley': ['/alley', '/alley.js'],
      '/near': ['/near', '/near.js', '/lib/svgmap.js', '/lib/card.js', '/lib/legend.js', '/lib/light.js', '/lib/sheet.js', '/lib/lasttrain-band.js', '/lib/walk.js', '/lib/shared/area-order.mjs', '/lib/shared/lasttrain.mjs', '/lib/shared/walk-judge.mjs', '/api/stores-all'],
      '/try': ['/try', '/try.js'],
    };
    const want = Array.isArray(window.NH_WARM_PAGES) ? window.NH_WARM_PAGES : Object.keys(PAGES);
    const here = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
    const seen = new Set(); const list = [];
    for (const u of [...BASE, ...want.flatMap((k) => PAGES[k] || [])]) if (!seen.has(u) && u !== here) { seen.add(u); list.push(u); }
    list.sort((a, b) => a.startsWith('/api/') - b.startsWith('/api/'));   // 큰 자료(가게 목록 168KB)는 맨 끝 — 느린 중계에서 화면 파일이 먼저
    // 같은 사이트 fetch 기본값(cors · same-origin)이 글꼴(@font-face · preload crossorigin)과 같은 꼴이라 같은 저장본을 씀
    const get = (u) => fetch(u, { credentials: 'same-origin', priority: 'low' }).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
    const idle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 250));
    let i = 0; const next = () => { if (i >= list.length || document.visibilityState === 'hidden') return; const u = list[i++]; get(u).then(() => idle(next)); };
    const start = () => setTimeout(() => idle(next), 1200);   // 지금 화면이 다 뜬 뒤에 시작
    if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') idle(next); });
    // 연결 살려 두기
    const t0 = Date.now(); const ping = setInterval(() => {
      if (Date.now() - t0 > 600000) { clearInterval(ping); return; }
      if (document.visibilityState !== 'visible') return;
      fetch('/icon.svg', { cache: 'no-cache', credentials: 'same-origin', priority: 'low' }).catch(() => null);
    }, 15000);
  } catch { /* 미리 받기는 덤 — 실패해도 화면은 그대로 */ }
})();
