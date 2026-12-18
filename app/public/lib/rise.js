// 올라가기 세 단(12/19 01:4x 다감님 "조명하나에서 시작해서 점 점 올라가면 되는거 아님?" · "새로만든 서울 골목까지 올라가고" · "더 올라가면 되는 느낌")
//   ① 시장 골목이 불 하나로 작아짐 → ② 그 불에서 길을 따라 켜지며 하늘에서 본 서울 골목 → ③ 더 올라가 하늘에서 본 서울의 밤 + 지금 불 켠 가게 수
//   ② = AI 로 만든 그림(Meta AI) · ③ = 실제 값: 상권 자리 · 모양 · 2025 밤 9~12시 외식 매출로 미리 그린 빛(만드는 법 data/scripts 밖 메모 = docs/notes) + 지금 불 켠 골목 8곳의 빛과 숫자(/api/lights)
// 쓰는 법: var r = NHRise(상자, { top: 문장 윗자리를 주는 함수 }); r.load().then(ok) · r.play(시장 그림 상자, 단 바뀔 때 부를 함수) · r.back(시장 그림 상자) · r.still()
// 의존성 0 · 움직임은 크기 · 투명도 위주(한 번 돌고 끝) · 그림 = /media/rise-m|w-(off|on|sky).webp
(function () {
  if (window.NHRise) return;
  var V = 1;   // 그림을 바꾸면 올림
  // 불 하나(②의 1층 흰 간판) 자리 · ③의 골목 자리 = 그림 안 비율
  var G = {
    m: { r2: [780, 1688], lamp: [0.5256, 0.4929], r3: [1170, 1300], at: { seongsu_stn: [0.5955, 0.4932], seongsu_cafe: [0.5841, 0.5], changdong: [0.5544, 0.2134], sadang_ogak: [0.2711, 0.7744], sinsa: [0.4717, 0.5767], kondae: [0.6427, 0.5069], sadang1: [0.2876, 0.7549], sangbong: [0.6832, 0.3428] } },
    w: { r2: [1600, 900], lamp: [0.601, 0.6204], r3: [1600, 900], at: { seongsu_stn: [0.7118, 0.4286], seongsu_cafe: [0.7061, 0.4378], changdong: [0.6252, 0.1225], sadang_ogak: [0.5347, 0.9111], sinsa: [0.6484, 0.5481], kondae: [0.7476, 0.4473], sadang1: [0.5451, 0.8691], sangbong: [0.7265, 0.2491] } }
  };
  var CSS = '.rise{position:absolute;inset:0;overflow:hidden;background:#070A0E;visibility:hidden}.rise.show{visibility:visible}'
    + '.rise>div{position:absolute}.rise img{position:absolute;inset:0;width:100%;height:100%;display:block}'
    + '.rise .rs-r2{-webkit-mask:radial-gradient(closest-side,#000 52%,transparent) 50% 50%/300% 300% no-repeat;mask:radial-gradient(closest-side,#000 52%,transparent) 50% 50%/300% 300% no-repeat}'
    + '.rise .rs-r2 .rs-on{-webkit-mask:radial-gradient(closest-side,#000 58%,transparent) 0 0/0 0 no-repeat;mask:radial-gradient(closest-side,#000 58%,transparent) 0 0/0 0 no-repeat}'
    + '.rise .rs-r3 i{position:absolute;border-radius:50%;background:radial-gradient(closest-side,#FFF6DC 0,#FFDF9A 8%,rgba(255,190,70,.72) 17%,rgba(255,160,40,.24) 42%,rgba(255,140,20,0))}'
    + '.rise .rs-fog{inset:-30%;opacity:0;background:radial-gradient(38% 26% at 34% 42%,rgba(64,82,116,.85),transparent),radial-gradient(46% 24% at 66% 56%,rgba(48,64,98,.9),transparent),radial-gradient(60% 40% at 50% 48%,rgba(26,36,60,.96),transparent 92%)}'
    + '.rise .rs-orb{width:220px;height:220px;margin:-110px 0 0 -110px;border-radius:50%;opacity:0;background:radial-gradient(closest-side,#FFF8E6 0,#FFE2A0 10%,rgba(255,178,36,.75) 20%,rgba(255,150,30,.22) 48%,rgba(255,140,20,0))}'
    + '.rise .rs-sh{inset:0;background:linear-gradient(to bottom,rgba(7,10,14,.6) 0,rgba(7,10,14,0) 84px,rgba(7,10,14,0) calc(100% - var(--txt,332px) - 66px),rgba(7,10,14,.84) calc(100% - var(--txt,332px) + 36px),#070A0E calc(100% - 206px))}'
    + '.rise .rs-n{left:var(--pad,24px);top:76px;opacity:0;font-size:clamp(84px,26.6vw,120px);font-weight:900;letter-spacing:-.06em;line-height:1;color:#FFB224}.rise .rs-n{isolation:isolate}.rise .rs-n::before{content:"";position:absolute;inset:-46px -64px -44px -70px;z-index:-1;background:radial-gradient(closest-side,rgba(7,10,14,.9) 0,rgba(7,10,14,.78) 52%,rgba(7,10,14,0))}.rise .rs-n span{font-size:.5em}.rise .rs-n small{display:block;margin-top:8px;font-size:18px;font-weight:700;letter-spacing:-.03em;color:#fff}'
    + '@media (min-width:900px){.rise .rs-sh{background:linear-gradient(to right,rgba(7,10,14,.95) 0,rgba(7,10,14,.76) 26%,rgba(7,10,14,0) 50%)}.rise .rs-n{left:auto;right:var(--pad,64px);top:96px;font-size:clamp(96px,9.9vw,190px);text-align:right}}'
    + '@media (max-height:560px) and (max-width:899px){.rise .rs-n{display:none}}';
  var ease = function (k) { k = Math.min(1, Math.max(0, k)); return k * k * k * (k * (k * 6 - 15) + 10); }, span = function (t, a, b) { return ease((t - a) / (b - a)); }, mix = function (a, b, k) { return a + (b - a) * k; };
  var D = 4200, N = 56;   // 전체 길이(ms) · 움직임을 나눈 칸 수

  window.NHRise = function (host, opt) {
    opt = opt || {};
    if (!document.getElementById('nh-rise-css')) { var st = document.createElement('style'); st.id = 'nh-rise-css'; st.textContent = CSS; document.head.appendChild(st); }
    var box = document.createElement('div'); box.className = 'rise'; box.setAttribute('aria-hidden', 'true');
    box.innerHTML = '<div class="rs-r3"><img class="rs-city" alt=""></div><div class="rs-r2"><img class="rs-off" alt=""><img class="rs-on" alt=""></div><div class="rs-fog"></div><div class="rs-orb"></div><div class="rs-sh"></div><div class="rs-n"><b></b><span>곳</span><small>지금 불이 켜져 있어요</small></div>';
    var q = function (s) { return box.querySelector(s); }, r2 = q('.rs-r2'), r3 = q('.rs-r3'), on = q('.rs-on'), num = q('.rs-n'), lamp = q('.rs-orb'), fog = q('.rs-fog');
    var kind = '', areas = [], runs = [], timers = [], L = [0, 0], F = [0, 0], P = null, W = 0, H = 0, span2 = 0;
    function src(k) { return '/media/rise-' + kind + '-' + k + '.webp?v=' + V; }
    function load() {
      if (P) return P;
      kind = matchMedia('(min-width: 900px)').matches ? 'w' : 'm'; q('.rs-off').src = src('off'); on.src = src('on'); q('.rs-city').src = src('sky');
      P = Promise.all([q('.rs-off').decode(), on.decode(), q('.rs-city').decode(), fetch('/api/lights').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })]).then(function (a) {
        areas = ((a[3] && a[3].areas) || []).map(function (x) { return { k: x.area || x.key, n: Number(x.lights) || 0 }; }); host.appendChild(box); return true;
      }).catch(function () { return false; });
      return P;
    }
    function put(el, x, y, w, h) { el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.width = w + 'px'; el.style.height = h + 'px'; }
    function layout() {   // 글 윗자리에 맞춰 두 그림을 놓음
      var g = G[kind], b = host.getBoundingClientRect(), top = opt.top ? opt.top() : b.height * 0.62, w, h, x, y; W = b.width; H = b.height;
      if (kind === 'm') {
        w = W; h = w * g.r2[1] / g.r2[0]; y = Math.min(0, Math.max(H - h, top - 54 - g.lamp[1] * h)); put(r2, 0, y, w, h); L = [g.lamp[0] * w, y + g.lamp[1] * h];
        h = Math.max((top - 34 - 92) / 0.561, W * 1.12 / 0.9); w = h * g.r3[0] / g.r3[1]; x = W / 2 - 0.49 * w; y = top - 30 - 0.7744 * h; put(r3, x, y, w, h);
      } else {
        var s = Math.max(W / 1600, H / 900); w = 1600 * s; h = 900 * s; x = (W - w) / 2; y = (H - h) / 2; put(r2, x, y, w, h); put(r3, x, y, w, h); L = [x + g.lamp[0] * w, y + g.lamp[1] * h];
      }
      F = [x + g.at.kondae[0] * w, y + g.at.kondae[1] * h];
      r2.style.transformOrigin = (L[0] - parseFloat(r2.style.left)) + 'px ' + (L[1] - parseFloat(r2.style.top)) + 'px'; r3.style.transformOrigin = (F[0] - x) + 'px ' + (F[1] - y) + 'px';
      lamp.style.left = L[0] + 'px'; lamp.style.top = L[1] + 'px'; fog.style.transformOrigin = 'center';
      span2 = 3.4 * Math.max(L[0], W - L[0], L[1], H - L[1]);
      r3.querySelectorAll('i').forEach(function (e) { e.remove(); });
      var unit = kind === 'm' ? w / 585 : w / 900;
      areas.forEach(function (a) { var p = g.at[a.k]; if (!p || !a.n) return; var r = (26 + 11 * Math.sqrt(a.n)) * unit, e = document.createElement('i'); e.style.cssText = 'left:' + (p[0] * w - r) + 'px;top:' + (p[1] * h - r) + 'px;width:' + 2 * r + 'px;height:' + 2 * r + 'px'; r3.appendChild(e); });
      var n = areas.reduce(function (s, a) { return s + a.n; }, 0); num.firstChild.textContent = n || ''; num.style.display = n ? '' : 'none';
    }
    function run(el, kf, o) { var a = el.animate(kf, Object.assign({ duration: D, fill: 'both', easing: 'linear' }, o || {})); runs.push(a); return a; }
    function clear() { runs.forEach(function (a) { a.cancel(); }); runs = []; timers.forEach(clearTimeout); timers = []; }
    function rest(top) {   // 멈춘 모습을 글자 그대로 적어 둠(top = 맨 위 단) — 움직임 값으로 붙잡아 두면 크롬에서 두 번째부터 ③ 이 안 그려지는 일이 있었음(12/19 재 봄)
      r2.style.display = top ? 'none' : ''; r3.style.opacity = num.style.opacity = top ? 1 : ''; r3.querySelectorAll('i').forEach(function (e) { e.style.opacity = top ? 1 : ''; });
    }
    function frames(fn) { var o = []; for (var i = 0; i <= N; i++) o.push(Object.assign({ offset: i / N }, fn(i / N * D))); return o; }
    function maskTo(S) { var lx = L[0] - parseFloat(r2.style.left), ly = L[1] - parseFloat(r2.style.top), s = S + 'px ' + S + 'px', p = (lx - S / 2) + 'px ' + (ly - S / 2) + 'px'; return { webkitMaskSize: s, maskSize: s, webkitMaskPosition: p, maskPosition: p }; }

    function play(from, stage) {
      clear(); layout(); rest(false); if (from) from.style.opacity = ''; box.classList.add('show');
      // ① 시장 골목이 불 하나로
      if (from) {
        var b = from.getBoundingClientRect(), hb = host.getBoundingClientRect(), x = L[0] - (b.left - hb.left), y = L[1] - (b.top - hb.top), big = Math.hypot(b.width, b.height), at = ' at ' + x + 'px ' + y + 'px)';
        from.style.transformOrigin = x + 'px ' + y + 'px';
        run(from, [{ clipPath: 'circle(' + big + 'px' + at, opacity: 1 }, { clipPath: 'circle(' + big * 0.34 + 'px' + at, opacity: 1, offset: 0.42 }, { clipPath: 'circle(' + big * 0.12 + 'px' + at, opacity: 1, offset: 0.7 }, { clipPath: 'circle(34px' + at, opacity: 0, offset: 0.9 }, { clipPath: 'circle(8px' + at, opacity: 0 }], { duration: 800, easing: 'ease-in-out' });
      }
      run(lamp, frames(function (t) { return { opacity: Math.min(span(t, from ? 300 : 0, from ? 620 : 320), 1 - span(t, 1500, 2300)), transform: 'scale(' + mix(1, 0.34, span(t, 800, 2300)).toFixed(3) + ')' }; }));
      // ② 그 불에서 길을 따라 켜지며 올라감 → 멈추지 않고 ③ 쪽으로 작아짐
      var ln = Math.log;
      run(r2, frames(function (t) {
        var s = Math.exp(mix(ln(6.5), ln(1.16), span(t, 420, 2250)) + mix(0, ln(1.06 / 1.16), Math.min(1, Math.max(0, (t - 2000) / 800))) + mix(0, ln(0.15 / 1.06), span(t, 2560, 4100))), k = span(t, 2600, 3900);
        return { opacity: Math.max(0.01, from ? span(t, 540, 900) : 1) * (1 - span(t, 2900, 3480)), transform: 'translate(' + (mix(0, F[0] - L[0], k)).toFixed(1) + 'px,' + (mix(0, F[1] - L[1], k)).toFixed(1) + 'px) scale(' + s.toFixed(4) + ')' };
      }));
      // 작아지기 시작하면 그림 둘레를 둥글게 풀어 네모 테두리가 안 보이게
      var soft = function (p) { return { webkitMaskSize: p + '% ' + p + '%', maskSize: p + '% ' + p + '%' }; }; run(r2, [soft(300), soft(104)], { delay: 2380, duration: 620, easing: 'ease-in-out' });
      run(on, [maskTo(0), maskTo(span2)], { delay: 620, duration: 1750, easing: 'cubic-bezier(.5,.05,.45,1)' });
      // ②와 ③ 사이 옅은 안개 한 번
      run(fog, frames(function (t) { return { opacity: 0.74 * Math.min(span(t, 2500, 3100), 1 - span(t, 3120, 3860)), transform: 'scale(' + mix(1.9, 0.9, span(t, 2400, 4100)).toFixed(3) + ')' }; }));
      // ③ 서울의 밤 + 지금 불 켠 골목 + 숫자
      run(r3, frames(function (t) { return { opacity: Math.max(0.01, span(t, 2760, 3260)), transform: 'scale(' + Math.exp(mix(ln(5.2), 0, 1 - Math.pow(1 - Math.min(1, Math.max(0, (t - 2560) / (D - 2560))), 3))).toFixed(4) + ')' }; }));
      r3.querySelectorAll('i').forEach(function (e, i) { run(e, [{ opacity: 0.01 }, { opacity: 1, offset: 0.3 }, { opacity: 0.45, offset: 0.5 }, { opacity: 1 }], { delay: 3250 + i * 70, duration: 520 }); });
      run(num, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { delay: 3650, duration: 500, easing: 'ease-out' });
      if (stage) timers.push(setTimeout(function () { stage(3); }, 3150));
      timers.push(setTimeout(function () { clear(); rest(true); if (from) from.style.opacity = 0; }, D + 40));
      return D + 60;
    }
    function still() { clear(); layout(); rest(true); box.classList.add('show'); }
    function back(to, ms) {   // 켜진 시장 골목으로 서서히 되돌아감
      if (!to) { clear(); box.classList.remove('show'); return; }
      clear(); rest(true); to.style.opacity = ''; var a = to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms || 900, easing: 'ease' });
      a.onfinish = function () { if (!runs.length) box.classList.remove('show'); };
    }
    function resize() { if (!box.classList.contains('show')) return; var moving = runs.length > 0; if (moving) return; layout(); rest(true); }   // 도는 중에는 그대로 두고 끝난 뒤 자리만 다시 잡음
    return { el: box, load: load, play: play, still: still, back: back, resize: resize };
  };
})();
