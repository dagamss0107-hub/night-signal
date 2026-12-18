// 아래 판을 손으로 끌어내려 닫기(12/19 누나분 "바텀싯 … 실제로 드래그 안먹는 페이지도 있고 먹긴하는데 안닫히고 x눌러야 내려가는 페이지도 있어 · 전체적으로 점검하라") — 새 판 휴대폰 · 태블릿 폭의 모든 판에 같은 동작
//   guide.js 가 부름 · 화면마다 따로 넣지 않음. 대상 = 아래에서 올라오는 판(.sheet.show) + 아래에 붙는 대화 판(읽는 법 · 사용 방법 작은 판)
//   손을 따라 내려옴 → 반 넘게 내리거나 빠르게 튕기면 닫힘 · 아니면 제자리로. 안쪽 글을 굴리는 중이면(맨 위가 아니면) 끌기를 시작하지 않음 · 글자 칸 · 자판이 올라온 동안도 안 함
//   닫기는 그 판의 원래 닫기([닫기] 단추 · 없으면 뒤 어둠막)를 눌러서 함 → 뒤로 가기 기록 · 초점 · 멈춘 뒤 화면 풀기가 원래대로
(function () {
  'use strict';
  if (window.NHSheetDrag) return;
  var WHAT = '.sheet, dialog.nh-read, dialog.nh-guide';   // 대화 판은 속(.box · .gbox)을 다시 그리므로 바깥 틀에 걺
  var wide = function () { return matchMedia('(min-width: 960px), (orientation: landscape) and (max-height: 520px) and (min-width: 640px)').matches; };   // 넓은 화면의 판은 옆 · 가운데에 떠서 끌지 않음
  var calm = function () { return matchMedia('(prefers-reduced-motion: reduce)').matches; };
  var st = null, bound = new WeakSet();

  function open(s) { var d = s.closest('dialog'); return d ? d.open : s.classList.contains('show'); }
  function bgOf(s) { return s.closest('dialog') ? null : document.querySelector('.sheet-bg.show'); }
  function shut(s) {
    var d = s.closest('dialog'); if (d) { d.close(); return; }
    var x = s.querySelector(':scope > .icon-btn.x, :scope > [data-close], :scope > button[aria-label="닫기"], .icon-btn[aria-label="닫기"]');
    if (x) { x.click(); if (!open(s)) return; }
    var b = bgOf(s); if (b) b.click();
  }
  // 손이 닿은 곳에서 판까지 사이에 이미 굴려 내려간 칸이 있으면 그 칸을 굴리는 것이 먼저
  function scrolled(el, s) { for (var e = el; e; e = e.parentElement) { if (e.scrollTop > 0 && e.scrollHeight > e.clientHeight + 1) return true; if (e === s) return false; } return false; }

  function down(e) {
    var host = e.currentTarget, s = host.tagName === 'DIALOG' ? host.querySelector('.box, .gbox') : host;
    if (!s || !s.contains(e.target) || host.matches('.nh-guide:not(.small)')) return;   // 가운데에 뜨는 큰 사용 방법 판은 끌지 않음
    if (e.touches.length !== 1 || st || wide() || !open(s) || document.documentElement.classList.contains('kb')) return;
    if (e.target.closest('textarea, select, input[type="range"], input:focus')) return;
    var t = e.touches[0], r = s.getBoundingClientRect(), top = t.clientY - r.top < 44;   // 위 44px(손잡이 자리)에서 잡으면 안쪽이 굴러가 있어도 끌림
    if (!top && scrolled(e.target, s)) return;
    st = { host: host, s: s, x: t.clientX, y: t.clientY, dy: 0, h: r.height, on: false, t: e.timeStamp, ly: t.clientY, lt: e.timeStamp, v: 0, top: top };
  }
  function move(e) {
    if (!st || e.currentTarget !== st.host) return;
    var t = e.touches[0], dy = t.clientY - st.y, dx = t.clientX - st.x;
    if (!st.on) {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      if (dy <= 0 || Math.abs(dx) > dy) { st = null; return; }   // 위로 밀기 · 옆으로 밀기 = 원래 굴리기
      st.on = true; st.y = t.clientY; dy = 0; st.s.style.transition = 'none'; st.bg = bgOf(st.s); if (st.bg) st.bg.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    if (e.timeStamp > st.lt) { st.v = .5 * st.v + .5 * (t.clientY - st.ly) / (e.timeStamp - st.lt); st.ly = t.clientY; st.lt = e.timeStamp; }
    st.dy = Math.max(0, dy); st.s.style.translate = '0 ' + st.dy + 'px'; if (st.bg) st.bg.style.opacity = String(Math.max(.15, 1 - st.dy / st.h));
  }
  function up(e) {
    if (!st || e.currentTarget !== st.host) return;
    var c = st; st = null; if (!c.on) return;
    var s = c.s, quick = calm() ? 0 : 200, still = e.timeStamp - c.lt > 90 ? 0 : c.v;   // 멈췄다 놓으면 튕김이 아님
    var bye = e.type !== 'touchcancel' && (c.dy > c.h / 2 || (c.dy > 36 && still > .4));
    var clear = function () { s.style.translate = ''; s.style.transition = ''; if (c.bg) { c.bg.style.opacity = ''; c.bg.style.transition = ''; } };
    s.style.transition = 'translate ' + quick + 'ms cubic-bezier(.2,.9,.3,1)'; if (c.bg) c.bg.style.transition = 'opacity ' + quick + 'ms';
    if (!bye) { s.style.translate = '0 0'; if (c.bg) c.bg.style.opacity = '1'; setTimeout(clear, quick + 20); return; }
    s.style.translate = '0 ' + (c.h + 40) + 'px'; if (c.bg) c.bg.style.opacity = '0';
    setTimeout(function () { s.style.transition = 'none'; shut(s); requestAnimationFrame(function () { requestAnimationFrame(clear); }); }, quick);
  }
  function bind() {
    document.querySelectorAll(WHAT).forEach(function (s) {
      if (bound.has(s)) return; bound.add(s);
      s.addEventListener('touchstart', down, { passive: true }); s.addEventListener('touchmove', move, { passive: false }); s.addEventListener('touchend', up); s.addEventListener('touchcancel', up);
    });
  }
  window.NHSheetDrag = { bind: bind };
  function watch() { bind(); new MutationObserver(bind).observe(document.body, { childList: true }); }   // 판은 모두 body 바로 아래에 붙음(저절로 뜨는 판도 놓치지 않게)
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  addEventListener('load', bind);
})();
