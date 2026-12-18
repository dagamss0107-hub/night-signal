// 떠 있는 단추(12/19 누나분 "스크롤 아래로 내리기 시작하면 '오늘 밤 열게요'를 플로팅 배너로 하단에 띄워주라") — 새 판 · 휴대폰 폭 · 사장님 /owner 와 1분 체험 /try
//   첫 화면의 단추 줄(#cta)이 위로 지나가면 아래에 예상 금액 한 줄 + 같은 단추가 뜸 · 다시 올라오면 사라짐 · 누르면 원래 단추를 누른 것과 같음(큰 단추는 여전히 하나 — 그림자일 뿐)
//   따라가는 단추 = 그 화면에서 가장 큰 것: 초록 [오늘 밤 열게요] · 노랑과 빨강은 [평소대로 닫을게요](문장이 "닫으세요"라서 · owner.js v2Closing)
//   안 뜨는 때: 이미 켠 뒤(html.lit) · 쉬기로 정한 뒤 · 판이나 사용 방법이 열린 동안 · 글자를 넣는 동안 · 무대와 촬영의 휴대폰 틀(iframe) · ?nofloat=1
//   아래 메뉴 줄(lib/tabbar.js)이 있으면 그 바로 위(--tabh · 없으면 0)
(function () {
  'use strict';
  const root = document.documentElement; const $ = (id) => document.getElementById(id);
  const cta = $('cta'); const open = $('lightBtn') || $('openBtn'); const rest = $('restBtn');
  let framed = false; try { framed = window.self !== window.top; } catch { framed = true; }
  if (!cta || !open || framed || root.getAttribute('data-skin') !== 'v2' || !('IntersectionObserver' in window) || new URLSearchParams(location.search).has('nofloat')) return;
  const css = document.createElement('style'); css.id = 'floatCss';
  css.textContent = `
    .nh-float { display: none; }
    @media (max-width: 959px) and (min-height: 481px) {
      .nh-float { position: fixed; left: 0; right: 0; bottom: var(--tabh, 0px); z-index: 30; display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-2) var(--pad) max(var(--sp-2), calc(env(safe-area-inset-bottom, 0px) - var(--tabh, 0px))); background: var(--bg); border-top: var(--bw) solid var(--line); transform: translateY(100%); visibility: hidden; transition: transform .25s cubic-bezier(.2, .9, .2, 1), visibility 0s .25s; }
      .nh-float.on { transform: none; visibility: visible; transition: transform .25s cubic-bezier(.2, .9, .2, 1); }
      .nh-float p { flex: none; margin: 0; font-size: var(--fs-cap); line-height: var(--lh-snug); color: var(--sub); }
      .nh-float p:empty { display: none; }
      .nh-float p b { display: block; font-size: var(--fs-h3); font-weight: 800; letter-spacing: -.04em; color: var(--sig-ink); white-space: nowrap; }
      .nh-float .big { flex: 1; min-width: 0; padding-left: var(--sp-2); padding-right: var(--sp-2); white-space: nowrap; }
      html.lit .nh-float, html.kb .nh-float, body.sms-typing .nh-float, html:has(.sheet.show, dialog[open]) .nh-float { display: none; }
      html[data-skin="v2"] body:has(.nh-float.on) :is(.foot, main.wrap:last-of-type:not(:has(~ .foot))) { padding-bottom: calc(96px + var(--tabh, 0px)); }   /* 맨 끝 글이 떠 있는 단추에 안 가리게 */
    }
    @media (prefers-reduced-motion: reduce) { .nh-float, .nh-float.on { transition: none; } }`;
  document.head.appendChild(css);
  const bar = document.createElement('div'); bar.className = 'nh-float'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', '오늘 밤 정하기'); bar.inert = true;
  bar.innerHTML = '<p></p><button class="big" type="button"></button>';
  const tx = bar.querySelector('p'); const go = bar.querySelector('button'); let past = false;
  const main = () => (rest && cta.classList.contains('v2close') ? rest : open);
  function sync() {
    const b = main(); const decided = !!(rest && rest.classList.contains('on')); const ready = b.textContent.trim() && !cta.classList.contains('hidden');
    const t = b.textContent.trim().replace(/\s+/g, ' '); if (go.textContent !== t) go.textContent = t; go.disabled = b.disabled;
    const m = document.querySelector('#subline b, #v2sub b'); const won = m ? m.textContent.trim() : '';   // 첫 화면 예상치와 같은 글
    if (bar.dataset.m !== won) { bar.dataset.m = won; tx.textContent = ''; if (/\d/.test(won)) { tx.append('한 시간 더 열면', Object.assign(document.createElement('b'), { textContent: won })); } }
    const on = past && ready && !decided; bar.classList.toggle('on', on); bar.inert = !on;
  }
  go.addEventListener('click', () => { const b = main(); b.click(); if (b === rest) window.scrollTo({ top: 0, behavior: 'smooth' }); });   // 닫기로 정하면 '평소대로 닫아요' 한 줄이 첫 화면에 나오니 위로
  document.body.appendChild(bar); sync();
  const watch = new MutationObserver(sync); const opt = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class', 'disabled'] };
  watch.observe(cta, opt); const sub = $('subline') || $('v2sub'); if (sub) watch.observe(sub, opt);
  new IntersectionObserver((es) => { const e = es[es.length - 1]; past = !e.isIntersecting && e.boundingClientRect.bottom < window.innerHeight / 2; sync(); }).observe(cta);   // 위로 지나간 때만
})();
