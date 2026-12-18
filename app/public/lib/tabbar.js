// 아래 메뉴 줄(12/19 누나분 피드백 "하단에 바텀 네비게이션 바 넣어서 주요 메뉴나 설명 바로바로 보게" · "불빛 읽는 법이 좀 더 접근이 쉬워야") — 새 판(data-skin="v2") 휴대폰 · 태블릿 폭에서만
//   guide.js 가 부름(화면마다 한 줄씩 넣지 않음) · 칸 넷 = 사장님 · 상인회 · 손님 · 읽는 법(불빛 뜻 + 계산 방법 · 판을 그 자리에서 엶)
//   높이 = 56px + 홈 표시줄 → html 의 변수 --tabh(없는 폭에서는 변수 자체가 없음) · 아래에 붙는 것은 bottom: var(--tabh, 0px)
//     사장님 · 손님 지도는 첫 그림부터 자리를 비우려고 theme.css 8절에도 같은 값이 있음(여기서 안 쓰기로 하면 html 에 data-notab 을 달아 거둠)
//   안 나오는 곳: 이야기 · 1분 체험 · 무대 · 게임 · iframe 안(촬영 휴대폰 틀) · ?notab · 960px 부터 · 낮은 가로 화면 · 자판이 올라온 동안 · 첫 화면은 세 갈래 단추를 지나 내려간 뒤에만
//   쌓이는 차례: 줄 35 < 판 뒤 어둠막 50 < 판 51(판이 열리면 판이 위를 덮음)
(function () {
  'use strict';
  var root = document.documentElement, p = location.pathname, inFrame = false;
  try { inFrame = window.top !== window.self; } catch (e) { inFrame = true; }
  if (window.NHTabs) return;
  if (root.getAttribute('data-skin') !== 'v2' || inFrame || /[?&]notab\b/.test(location.search) || /^\/(intro|try|stage|play|selftest)/.test(p)) { root.setAttribute('data-notab', ''); return; }
  var HERE = p === '/' || /^\/index/.test(p) ? 'home' : /^\/owner/.test(p) ? 'owner' : /^\/alley/.test(p) ? 'alley' : /^\/near/.test(p) ? 'near' : /^\/how/.test(p) ? 'read' : 'other';
  root.setAttribute('data-tab', HERE);

  var V = 'html[data-skin="v2"][data-tab]';
  var css = document.createElement('style');
  css.textContent = '.nh-tabs{display:none}'
    + '@media (max-width:959px) and (min-height:481px){'
    + V + ':not([data-tab="home"]){--tabh:calc(56px + env(safe-area-inset-bottom))}'
    + V + ':not([data-tab="near"]) body{padding-bottom:calc(56px + env(safe-area-inset-bottom))}'
    + '.nh-tabs{position:fixed;left:0;right:0;bottom:0;z-index:35;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));box-sizing:border-box;height:calc(57px + env(safe-area-inset-bottom));padding:0 max(8px,env(safe-area-inset-right)) env(safe-area-inset-bottom) max(8px,env(safe-area-inset-left));background:var(--bg);border-top:1px solid var(--line)}'
    + '.nh-tabs :is(a,button){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0;margin:0;padding:0;border:0;background:none;color:var(--sub);font:600 14px/1.2 var(--textf);letter-spacing:-.03em;text-decoration:none;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}'
    + '.nh-tabs svg{display:block;width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}'
    + '.nh-tabs [aria-current]{color:var(--lamp-ink);font-weight:800}.nh-tabs [aria-current] svg{stroke-width:2.2}'
    + '.nh-tabs :is(a,button):active{opacity:.6}'
    + V + ' .nh-tabs :focus-visible{outline:2px solid currentColor;outline-offset:-4px;border-radius:12px}'
    // 자판이 올라온 동안(글자를 넣는 동안)은 줄을 감추고 자리도 거둠
    + ':is(html.nh-typing,html.kb,html:has(body.sms-typing)) .nh-tabs{display:none}' + V + ':is(.nh-typing,.kb,:has(body.sms-typing)){--tabh:0px}'
    // 화면 높이를 쓰는 곳(화면 파일은 그대로 두고 여기서 줄 높이만큼 뺌)
    + V + ' .is-owner .grid > .col:first-child{min-height:calc(100svh - var(--hdr,52px) - var(--tabh))}'
    + V + ' .is-owner .cta{bottom:var(--tabh);padding-bottom:var(--sp-2)}'
    + V + ' .is-owner #saveBtn{bottom:calc(var(--tabh) + var(--sp-3))}' + V + ' body.is-owner::after{bottom:var(--tabh)}'
    + V + '[data-tab="near"] .side{bottom:var(--tabh)}' + V + '[data-tab="near"] .strip{padding-bottom:var(--sp-2)}'
    + V + '.v3-lit .v3photo .roll{transform:translateY(min(0px,calc(100svh - var(--tabh) - var(--txt) - var(--cw) * 1.342)))}'
    + V + '.v3-photo:not(.v4-night) .v3title{margin-top:clamp(0px,calc(100svh - var(--tabh) - 706px),130px)}'
    // 첫 화면: 세 갈래 단추가 보이는 동안은 숨김
    + V + '[data-tab="home"] .nh-tabs{transform:translateY(100%);visibility:hidden;transition:transform .25s,visibility 0s .25s}' + V + '[data-tab="home"].tabs-on .nh-tabs{transform:none;visibility:visible;transition:transform .25s}'
    + '}'
    + '@media (prefers-reduced-motion:reduce){' + V + '[data-tab="home"] .nh-tabs{transition:none!important}}'
    // 읽는 법 판
    + 'dialog.nh-read{border:0;padding:0;margin:auto auto 0;width:min(560px,100vw);max-width:100vw;max-height:88dvh;background:none;color:var(--ink);overflow:visible}dialog.nh-read::backdrop{background:rgba(13,15,19,.72)}'
    + '.nh-read .box{position:relative;box-sizing:border-box;max-height:88dvh;overflow:auto;overscroll-behavior:contain;padding:24px 24px max(20px,env(safe-area-inset-bottom));border-radius:24px 24px 0 0;background:var(--hanji);word-break:keep-all}'
    + '.nh-read h2{margin:0 48px 12px 0;font-size:24px;font-weight:800;line-height:1.3;letter-spacing:-.045em}'
    + '.nh-read .x{position:absolute;top:14px;right:12px;width:44px;height:44px;border:0;background:none;color:inherit;font:400 20px/1 var(--textf);cursor:pointer}'
    + '.nh-read .k{min-height:370px;--line:#DDD3C0;--sub:var(--sub-ink)}'
    + '.nh-read .go{display:flex;align-items:center;justify-content:space-between;min-height:56px;border-top:1px solid #DDD3C0;color:inherit;font-size:16px;font-weight:800;text-decoration:none}.nh-read .go::after{content:"\\203A";font-size:20px;color:var(--sub-ink)}'
    + '.nh-read :focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:8px}'
    + '@media (min-width:960px){dialog.nh-read{margin:auto}.nh-read .box{border-radius:24px}}'
    + '@media (prefers-reduced-motion:no-preference){dialog.nh-read[open] .box{animation:nhrUp .25s cubic-bezier(.2,.9,.2,1)}}@keyframes nhrUp{from{transform:translateY(24px);opacity:0}}'
    + 'html:has(dialog.nh-read[open]) body{overflow:hidden}';
  document.head.appendChild(css);

  var I = {
    owner: '<path d="M4.5 10v9a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-9M3.5 9 5.3 4.5h13.4L20.5 9a2.8 2.8 0 0 1-5.6 0 2.9 2.9 0 0 1-5.8 0 2.8 2.8 0 0 1-5.6 0zM9.5 20v-5h5v5"/>',
    alley: '<circle cx="8.6" cy="8.4" r="3.1"/><path d="M3 19.5c0-3.4 2.4-5.6 5.6-5.6s5.6 2.2 5.6 5.6M15.4 5.7a3 3 0 0 1 0 5.5M17 14.3c2.4.6 4 2.5 4 5.2"/>',
    near: '<path d="M12 20.8s6.6-5.6 6.6-11A6.6 6.6 0 0 0 5.4 9.8c0 5.4 6.6 11 6.6 11z"/><circle cx="12" cy="9.8" r="2.4"/>',
    read: '<path d="M9.4 18h5.2M10.2 20.8h3.6M12 3.2a6 6 0 0 0-3.7 10.7c.8.7 1.1 1.3 1.1 2.1h5.2c0-.8.3-1.4 1.1-2.1A6 6 0 0 0 12 3.2z"/>'
  };
  var svg = function (k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + I[k] + '</svg>'; };

  var dlg = null, from = null, mine = false;   // mine = 판을 열며 기록 한 칸을 넣음 → 휴대폰 [뒤로]가 화면을 떠나지 않고 이 판만 닫음(손님 카드와 같음)
  addEventListener('popstate', function () { if (dlg && dlg.open) { mine = false; dlg.close(); } });
  function read() {
    if (!dlg) {
      dlg = document.createElement('dialog'); dlg.className = 'nh-read'; dlg.setAttribute('aria-label', '읽는 법');
      dlg.innerHTML = '<div class="box"><button class="x" type="button" aria-label="닫기">✕</button><h2>밝고 클수록<br>늦게까지 열어요</h2>'
        + '<div class="k"></div>'   // 그림과 글 = lib/light-kinds.js(손님 지도와 같은 그림)
        + (HERE === 'read' ? '' : '<a class="go" href="/how">돈은 어떻게 계산했나요</a>') + (HERE === 'near' ? '' : '<a class="go" href="/near">불 켜진 지도 보기</a>') + '<a class="go" href="#" data-how>사용 방법</a>' + (HERE === 'home' ? '' : '<a class="go" href="/?nointro=1">처음 화면으로</a>') + '</div>';   // 손님 화면에는 [처음으로] · [사용 방법]이 따로 없어서 여기가 그 길(12/19)
      document.body.appendChild(dlg);
      import('/lib/light-kinds.js').then(function (m) { m.renderKinds(dlg.querySelector('.k')); }).catch(function () { location.href = '/how#lights'; });
      dlg.addEventListener('click', function (e) { if (e.target.closest('a[href="#"]')) e.preventDefault(); if (e.target === dlg || e.target.closest('.x,a[href="#"]')) dlg.close();
        if (e.target.closest('[data-how]') && window.NHGuide) setTimeout(function () { window.NHGuide.open(/^(owner|alley|near)$/.test(HERE) ? 'here' : 'who'); }, 60);
        var a = e.target.closest('a[href^="/"]'); if (a && mine && !e.ctrlKey && !e.metaKey) { e.preventDefault(); mine = false; location.replace(a.href); }   // 넣어 둔 칸을 그 화면으로 바꿈(뒤로 한 번에 돌아오게)
      });
      dlg.addEventListener('close', function () { if (mine) { mine = false; history.back(); } if (from && from.focus) from.focus({ preventScroll: true }); });
    }
    from = document.activeElement; dlg.showModal(); try { history.pushState({ nhRead: 1 }, ''); mine = true; } catch (e) { /* 못 넣으면 예전처럼 */ } dlg.querySelector('.box').scrollTop = 0;
  }

  function build() {
    if (document.querySelector('.nh-tabs')) return;
    var nav = document.createElement('nav'); nav.className = 'nh-tabs'; nav.setAttribute('aria-label', '메뉴');
    nav.innerHTML = [['owner', '/owner', '사장님'], ['alley', '/alley', '상인회'], ['near', '/near', '손님']].map(function (t) {
      return '<a href="' + t[1] + '"' + (t[0] === HERE ? ' aria-current="page"' : '') + '>' + svg(t[0]) + t[2] + '</a>';
    }).join('') + '<button type="button" aria-haspopup="dialog"' + (HERE === 'read' ? ' aria-current="page"' : '') + '>' + svg('read') + '읽는 법</button>';
    nav.querySelector('button').addEventListener('click', read);
    document.body.appendChild(nav);
    if (HERE === 'home') {   // 세 갈래 단추(첫 화면)를 위로 지나간 뒤에만
      var mark = document.querySelector('.hero2 nav') || document.querySelector('.hero2');
      var set = function (on) { root.classList.toggle('tabs-on', on); nav.inert = !on; };
      set(false);
      if (mark && 'IntersectionObserver' in window) new IntersectionObserver(function (es) { var e = es[es.length - 1]; set(!e.isIntersecting && e.boundingClientRect.bottom < innerHeight / 2); }).observe(mark);
    }
    var typing = function (e) { return !!e && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|date|time|file)$/.test(e.type))); };
    document.addEventListener('focusin', function (e) { root.classList.toggle('nh-typing', typing(e.target)); });
    document.addEventListener('focusout', function () { setTimeout(function () { if (!typing(document.activeElement)) root.classList.remove('nh-typing'); }, 150); });
  }
  window.NHTabs = { read: read, icon: svg };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build, { once: true }); else build();
})();
