// 디자인 후보 스위치(12/18 J33 · 멘토님 "디자인이 제일 중요 · 트렌디 · AI 느낌 빼기") — 주소에 ?look=new 가 있을 때만 움직임
//   없으면 아무것도 안 함(공개 주소 8765 화면은 지금과 똑같음) · 있으면 html[data-look] + /look/look-<이름>.css + 화면 글 줄이기 · 창문 불빛 그림
//   원칙(docs/notes/20261218_design_handoff_V1.md ⑥) = 신호등 화면의 문법을 나머지로: 큰 것 하나 + 한 문장 + 단추 하나 · 설명 · 출처는 눌러야
//   흐름 · 기능 · 숫자 · 출처 글은 그대로(줄이거나 접기만) · 바깥 글꼴 · 그림 안 씀(Pretendard 그대로)
(function () {
  'use strict';
  let look = '';
  try { look = (new URLSearchParams(location.search).get('look') || '').toLowerCase(); } catch { return; }
  if (!/^(new)$/.test(look)) return;
  document.documentElement.dataset.look = look;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `/look/look-${look}.css`; document.head.appendChild(l);

  // 골목 창문 불빛 그림(사장님 화면 아래 그림과 같은 말) — 불 켠 창문 수 = 지금 불 켠 가게 수(최대 창문 수까지)
  function skyline(w, h, seed) {
    let s = seed || 7; const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute("preserveAspectRatio", "xMidYMax meet"); svg.setAttribute('class', 'lk-sky'); svg.setAttribute('aria-hidden', 'true');
    // 덜 규칙적으로(12/18 J38 · 뮤즈 '픽셀 아이콘 같음'): 뒤 건물 한 겹(창 없음) + 앞 건물 높이 · 폭 · 창 크기 · 창 간격을 건물마다 다르게 · 빈 창 · 옥상 상자
    const el = (tag, a) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); svg.appendChild(e); return e; };
    let bx = -10;
    while (bx < w) { const bw = 40 + Math.floor(rnd() * 70); const bh = Math.round(h * (0.55 + rnd() * 0.4)); el('rect', { x: bx, y: h - bh, width: bw, height: bh, class: 'lk-bb' }); bx += bw - 6; }
    let x = 0; const wins = [];
    while (x < w) {
      const bw = 26 + Math.floor(rnd() * 64); const bh = Math.round(h * (0.28 + rnd() * 0.6)); const gap = 2 + Math.floor(rnd() * 5);
      el('rect', { x, y: h - bh, width: bw - gap, height: bh, class: 'lk-b' });
      if (rnd() < 0.45) el('rect', { x: x + 4 + Math.floor(rnd() * Math.max(1, bw - 22)), y: h - bh - 5, width: 8 + Math.floor(rnd() * 8), height: 5, class: 'lk-b' });   // 옥상 상자
      const ww = 4 + Math.floor(rnd() * 3); const wh = 5 + Math.floor(rnd() * 4); const sx = ww + 4 + Math.floor(rnd() * 3); const sy = wh + 5 + Math.floor(rnd() * 4);
      const cols = Math.max(1, Math.floor((bw - gap - 8) / sx)); const rows = Math.max(1, Math.floor((bh - 12) / sy)); const ox = Math.max(3, Math.round((bw - gap - (cols - 1) * sx - ww) / 2));
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        if (rnd() < 0.12) continue;   // 빈 창(가림막 · 간판 자리)
        wins.push(el('rect', { x: x + ox + cx * sx, y: h - bh + 7 + cy * sy, width: ww, height: wh, rx: 1, class: rnd() < 0.5 ? 'lk-w' : 'lk-w lk-w2' }));
      }
      x += bw;
    }
    // 섞어서 앞에서부터 켬(불 켠 창 수 = 불 켠 가게 수 · 섞여 있어 듬성듬성)
    for (let i = wins.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [wins[i], wins[j]] = [wins[j], wins[i]]; }
    svg.light = (n) => wins.forEach((q, i) => q.classList.toggle('on', i < n));
    return svg;
  }

  function home() {
    const lead = document.querySelector('.lead'); if (!lead) return;
    const one = lead.querySelector('.one'); if (one) one.textContent = '저녁 6시, 골목 사장님께 오늘 밤 연장영업 신호를 드려요';
    // 창문 불빛 판: 그림 + 지금 불 켠 가게 수(숫자는 home.js 가 채우는 #nLit 를 그대로 따라감)
    const fig = document.createElement('figure'); fig.className = 'lk-fig';
    let sky = skyline(720, 200, 11); fig.appendChild(sky);
    const cap = document.createElement('figcaption'); cap.className = 'lk-cap'; cap.innerHTML = '<b class="lk-n" id="lkN">–</b><span>곳이 지금 불을 켰어요 · <span id="lkA">–</span>개 골목</span>';
    fig.appendChild(cap);
    const txt = lead.querySelector('.lead-txt'); if (txt) txt.after(fig);
    const sync = () => { const n = Number((document.getElementById('nLit') || {}).textContent) || 0; document.getElementById('lkN').textContent = String(n); document.getElementById('lkA').textContent = (document.getElementById('nAlley') || {}).textContent || '–'; sky.light(n); };
    // 그림은 판의 실제 크기로 다시 그림(창문 크기는 그대로 · 넓으면 건물이 많아짐)
    const redraw = () => { const w = Math.max(240, Math.round(fig.clientWidth)); const h = Math.max(90, Math.round(fig.clientHeight * 0.74)); const ns = skyline(w, h, 11); sky.replaceWith(ns); sky = ns; sync(); };
    let rt = null; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(redraw, 150); });
    const nl = document.getElementById('nLit'); if (nl) new MutationObserver(sync).observe(nl, { childList: true, characterData: true, subtree: true });
    requestAnimationFrame(redraw);
    // 문: 기능 이름은 작게 한 줄로(사람이 먼저)
    document.querySelectorAll('.door span span').forEach((sp) => { sp.textContent = sp.textContent.split(' · ')[0]; });
    // 왜 밤 9시 이후: 숫자 셋만 보이고 글은 [왜?] 를 눌러야
    const why = document.querySelector('.why-card'); const p = why && why.querySelector('p');
    if (p) { const d = document.createElement('details'); d.className = 'lk-why'; d.innerHTML = '<summary>왜 밤 9시 이후일까요?</summary>'; p.before(d); d.appendChild(p); }
    const h2 = why && why.querySelector('h2'); if (h2) h2.textContent = '되살릴 곳은 밤 9시 이후예요';
    // 출처: 맨 아래 한 줄 + 눌러서 펼침(글은 그대로)
    const foot = document.querySelector('.home-foot');
    if (foot) { const d = document.createElement('details'); d.className = 'lk-src'; d.innerHTML = '<summary>출처 · 계산 방식</summary>'; while (foot.firstChild) d.appendChild(foot.firstChild); foot.appendChild(d); }
  }

  // 상인회: 맨 위 = 오늘의 같이 여는 날 큰 숫자 + [참여] · 숫자 문단 셋 → 작은 칸 셋(출처는 눌러야) · 입력 칸 하나 · 추천 날 = 날짜 + 점수 + 이유 한 줄
  //   alley.js 가 칸 안을 다시 그려도 그릇(#demand · #proms)은 그대로라 자리 옮기기는 한 번 · 출처 모으기는 다시 그릴 때마다
  function alley() {
    const dem = document.getElementById('demand'); const pw = document.querySelector('.proms-wrap');
    if (dem && pw) pw.after(dem);
    const head = document.querySelector('.doc-head h1'); if (head) head.textContent = '같이 켜면 골목이에요';
    let src = null;
    const fold = () => {
      if (!dem) return;
      const ps = [...dem.querySelectorAll(':scope > p:not([data-lk])')];
      if (!ps.length) return;
      if (!src) { src = document.createElement('details'); src.className = 'lk-src lk-dsrc'; src.innerHTML = '<summary>이 숫자들의 출처</summary><ul></ul>'; dem.after(src); }
      // 칸마다 '굵은 숫자 + 작은 회색 한 줄'(12/18 J38 ③) — 원래 문장 · 출처는 [이 숫자들의 출처] 안에 그대로
      const rows = [];
      ps.forEach((p) => {
        const sm = p.querySelector('small'); const srcTxt = sm ? sm.innerHTML : ''; if (sm) sm.remove();
        const num = (p.querySelector('b') || {}).textContent || ''; const full = p.textContent.replace(/\s+/g, ' ').trim();
        const lab = /매출/.test(full) ? '야장 때 하루 매출' : /타고 내리는|승하차/.test(full) ? '밤 9~12시 승하차' : /검색/.test(full) ? '한 달 동네 검색' : full;   // 390 폭에서 한 줄 · 역 이름 · 기간은 출처 안에
        rows.push(`<li>${full}${srcTxt ? ` — ${srcTxt}` : ''}</li>`);
        p.innerHTML = `<b>${num}</b><span class="lk-lab">${lab}</span>`; p.setAttribute('data-lk', '1');
      });
      src.querySelector('ul').innerHTML = rows.join('');
    };
    if (dem) { new MutationObserver(fold).observe(dem, { childList: true }); fold(); }
  }

  const run = () => {
    const p = location.pathname;
    if (p === '/' || p === '/index.html') home();
    else if (p === '/alley' || p.startsWith('/alley/')) alley();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
