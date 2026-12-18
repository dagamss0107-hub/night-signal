// 밤장사 신호등 · 손님 · 사장님 고리(J51 · 12/18 밤 · '손님 알림' 창) — common.js 다음에 <script src="/lib/guest-loop.js" defer></script> 한 줄
//   손님 지도(/near)에서: ① 목록 머리 아래 [이 골목 불 켜지면 알림](골목 3곳까지 · 30분에 한 번 묶어서 · 하루 4번 · 한 번 더 누르면 꺼짐)
//                        ② 그 골목에 불이 켜지면 화면 위 띠(지도를 연 동안) — 웹 푸시가 안 되는 기기도 봄 · "홈 화면에 추가하면 닫아 둬도 받아요"
//                        ③ 불 켜진 가게 카드에 [지금 갈게요] → 인원(1 · 2 · 3~4 · 5명 넘게) → 사장님 화면에 숫자로만(번호 · 이름 안 받음 · 30분 뒤 사라짐 · 취소 됨)
//                        ③-1 지도를 연 기기 세기(POST /api/guest/look · 서버가 look:true 일 때만) → 사장님 화면 "지금 켜면 약 N명에게 보여요"
//                        ④ 걷기 안내가 '도착했어요'가 되면 도착했다는 사실만 한 번 보냄(위치는 안 보냄)
//   사장님 화면(/owner)에서: ⑤ 단추 판(#cta) 바로 뒤(휴대폰 = 신호 칸 아래 · 넓은 화면 = [엽니다] 아래) "오고 있는 손님 n팀 · m명쯤(최근 30분)" · "이 골목 불 알림을 켠 손님 n명"(0 이면 숨김)
//                          ⑥ '지금 ○○ 일대' 줄 끝에 "평소 금요일 이 시각보다 18% 많아요"(서버가 평소 값을 알 때만)
//                          ⑦ 받은 답을 document 이벤트 'nh:guest-owner'(detail) · window.NHGuestOwner 로 나눠 줌(reach = 지금 켜면 약 N명 · 그리는 것은 owner.js)
//   남의 파일을 고치지 않음: 화면이 이미 그린 것(#areaName · #playBtn 의 골목 키 · #sheet 불빛 카드 · .walk 걷기 안내 · #nowLine · #ctaNote)을 읽고 그 옆에 붙임
//   서버 = app/routes/guest-loop.mjs · 길이 없으면('없는 API') 아무것도 안 그림
//   끄는 길: 무대 휴대폰 틀(?auto=1) · iframe · ?noguide=1 · localStorage 'nh.guide.seen' = 'all'(촬영 · 장표 · 점검 도구) · ?gl=0 — ?gl=1 이면 도구 길에서도 켬
(function () {
  const NH = window.NH;
  if (!NH) return;
  const $ = (id) => document.getElementById(id);
  const { esc } = NH;
  const Q = new URLSearchParams(location.search);
  const toolPath = () => { if (Q.has('noguide')) return true; try { return localStorage.getItem('nh.guide.seen') === 'all'; } catch { return false; } };
  if (Q.get('gl') === '0' || Q.get('auto') === '1' || window.parent !== window) return;
  if (Q.get('gl') !== '1' && toolPath()) return;

  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* 이 창에서만 */ } },
  };
  // 손님에게 기기 열쇠를 미리 만들지 않음 — 이미 있으면 읽고, 알림을 켜거나 [지금 갈게요]를 누를 때만 만듦
  const savedDevice = () => { const d = (ls.get('nh.device') || '').replace(/"/g, ''); return /^[A-Za-z0-9]{22}$/.test(d) ? d : null; };
  const noApi = (e) => !!(e && e.status === 404 && e.body && e.body.error === '없는 API');
  const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const PARTY = [['1', '1명'], ['2', '2명'], ['3-4', '3~4명'], ['5+', '5명 넘게']];
  const partyWord = (p) => (PARTY.find((x) => x[0] === String(p)) || [null, ''])[1];
  const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0"/></svg>';

  function css() {
    if ($('glCss')) return;
    const s = document.createElement('style'); s.id = 'glCss';
    s.textContent = `
      .gl-bell { padding: 2px 14px 0; display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; }
      .gl-bellbtn { display: inline-flex; align-items: center; gap: 6px; min-height: var(--tap, 44px); padding: 0 12px; border-radius: 999px; font: inherit; font-size: 15px; font-weight: 750; color: var(--lamp2, #ffd58a); background: rgba(255, 181, 71, .10); border: 1px solid color-mix(in srgb, var(--lamp, #ffb547) 55%, transparent); cursor: pointer; white-space: nowrap; }
      .gl-bellbtn svg { width: 18px; height: 18px; flex: none; }
      .gl-bellbtn[aria-pressed="true"] { background: var(--lamp, #ffb547); border-color: var(--lamp, #ffb547); color: #1a1206; }
      .gl-bellbtn[aria-busy="true"] { opacity: .6; }
      .gl-bellbtn .gl-dot { margin-right: 0; }
      .gl-bell small { flex: 1 1 180px; min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.4; color: var(--sub, #a3abc0); word-break: keep-all; }
      .gl-bell small:empty { display: none; }
      .gl-bell .gl-how { min-height: var(--tap, 44px); margin: -12px 0; padding: 0 2px; background: none; border: 0; font: inherit; font-weight: 750; color: var(--lamp2, #ffd58a); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; white-space: nowrap; }
      html[data-skin="v2"] .gl-bell .gl-how { color: inherit; }
      html[data-skin="v2"] .gl-bell { padding: 0 var(--sp-5, 20px); }
      html[data-skin="v2"] .gl-bellbtn { border-radius: var(--r, 4px); border: var(--bw, 1.5px) solid var(--ink, #170E08); background: none; color: var(--ink, #170E08); font-size: var(--fs-body, 16px); font-weight: 700; }
      html[data-skin="v2"] .gl-bellbtn[aria-pressed="true"] { background: var(--ink, #170E08); border-color: var(--ink, #170E08); color: var(--hanji, #F6E9CF); }
      html[data-skin="v2"] .gl-bell small { color: var(--sub-ink, #5A4636); }

      .gl-band { position: fixed; left: 50%; top: max(10px, env(safe-area-inset-top)); z-index: 70; width: min(460px, calc(100% - 20px)); transform: translate(-50%, -180%); transition: transform .45s cubic-bezier(.2, .9, .2, 1.05); display: grid; gap: 4px; padding: 12px 14px; border-radius: 16px; background: #141b30; color: #f3f5fb; border: 1px solid color-mix(in srgb, var(--lamp, #ffb547) 60%, transparent); box-shadow: 0 16px 40px rgba(0, 0, 0, .5); word-break: keep-all; }
      .gl-band.show { transform: translate(-50%, 0); }
      .gl-band b { font-size: 16px; font-weight: 800; line-height: 1.35; }
      .gl-band span { font-size: 15px; line-height: 1.45; color: #c9d0e2; }
      .gl-band small { font-size: 14px; line-height: 1.4; color: #a3abc0; }
      .gl-band .gl-acts { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 2px; }
      .gl-band .gl-acts a, .gl-band .gl-acts button { min-height: var(--tap, 44px); display: inline-flex; align-items: center; padding: 0; background: none; border: 0; font: inherit; font-size: 15px; font-weight: 750; color: var(--lamp2, #ffd58a); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
      .gl-band .gl-acts button { color: #c9d0e2; min-width: var(--tap, 44px); }
      html[data-skin="v2"] .gl-band { border-radius: var(--r, 4px); background: var(--ink, #170E08); color: var(--hanji, #F6E9CF); border: var(--bw, 1.5px) solid var(--lamp, #F7C459); }
      html[data-skin="v2"] .gl-band span, html[data-skin="v2"] .gl-band small, html[data-skin="v2"] .gl-band .gl-acts button { color: color-mix(in srgb, var(--hanji, #F6E9CF) 82%, transparent); }
      html[data-skin="v2"] .gl-band .gl-acts a { color: var(--lamp, #F7C459); }
      @media (prefers-reduced-motion: reduce) { .gl-band { transition: none; } }

      .lcard .btnrow.one.gl-two { grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); }
      .lcard .gl-slot { display: grid; min-width: 0; }
      .lcard .gl-slot .btn { width: 100%; height: 100%; white-space: normal; line-height: 1.25; padding: 8px 6px; text-align: center; }
      .lcard .gl-slot .btn small { display: block; margin: 0; }
      .lcard .btnrow.gl-two > .btn, .lcard .gl-slot .btn { flex-direction: column; justify-content: center; align-items: center; gap: 2px; }
      .lcard .btnrow.gl-two > .btn small { display: block; margin: 0; }
      .lcard .gl-slot .btn[aria-expanded="true"] { border-color: var(--lamp); }
      .lcard .gl-slot .btn.gl-on { border-color: var(--lamp); color: var(--text); }
      .lcard .gl-slot .btn:disabled { opacity: 1; cursor: default; }
      .lcard .gl-go { display: grid; gap: 6px; }
      .lcard .gl-go:empty { display: none; }
      .lcard .gl-go:not(:empty) { margin-top: 8px; }
      .lcard .gl-q { font-size: 15px; font-weight: 750; color: var(--text); }
      .lcard .gl-party { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
      .lcard .gl-party .btn { width: 100%; padding: 8px 2px; white-space: nowrap; min-height: var(--tap, 44px); }
      .lcard .gl-go small.gl-n { font-size: 14px; line-height: 1.4; color: var(--sub); word-break: keep-all; }
      /* 작은 등불 점 — 켜질 때 한 번 깜빡이고 머묾(이 서비스의 움직임 문법 '켜진다') */
      .gl-dot { display: inline-block; width: 9px; height: 9px; margin-right: 6px; border-radius: 50%; background: var(--lamp, #ffb547); vertical-align: 1px; animation: gl-lit .9s ease-out 1; }
      html:not([data-skin="v2"]) .gl-dot { box-shadow: 0 0 8px var(--lamp, #ffb547); }
      html:not([data-skin="v2"]) .gl-bellbtn[aria-pressed="true"] .gl-dot { background: #1a1206; box-shadow: none; }
      @keyframes gl-lit { 0% { opacity: 0; } 18% { opacity: 1; } 34% { opacity: .25; } 55%, 100% { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { .gl-dot { animation: none; } }

      .gl-owner { margin: 12px 2px 0; display: grid; gap: 6px; text-align: left; }
      .gl-owner[hidden] { display: none; }
      .gl-owner p { margin: 0; font-size: 15px; font-weight: 700; line-height: 1.5; color: var(--sub); word-break: keep-all; }
      .gl-owner p b { color: var(--text); font-weight: 800; }
      .gl-owner p.gl-coming b { font-size: 17px; }
      .gl-owner p small { display: block; font-size: 14px; font-weight: 600; color: var(--sub); }
      .gl-crowd { white-space: normal; word-break: keep-all; }
      .gl-crowd b { font-weight: 800; }
    `;
    document.head.appendChild(s);
  }

  // ───────────────────────── 손님 지도 ─────────────────────────
  function nearMode(SRV) {
    const strip = $('strip'); const sheet = $('sheet'); const areaName = $('areaName');
    if (!strip || !sheet || !areaName) return;
    css();
    const S = { areas: [], max: 3, visit: null, pushRole: null, off: false, seen: Number(ls.get('nh.gl.news')) || 0, first: true, timer: null,
      push: ls.get('nh.gl.push') === '1', asking: false };   // push = 닫아 둬도 알림이 오는 기기(서버에 구독이 있고 허락됨) · asking = 허락 창에 답하는 중
    const pushed = () => S.push && 'Notification' in window && Notification.permission === 'granted';
    // push-client.js 는 이 화면에 없으므로 미리 받아 둠(누른 그 손짓 안에서 알림 허락을 물어야 해서)
    if (!NH.pushOn) { const sc = document.createElement('script'); sc.src = '/lib/push-client.js'; document.head.appendChild(sc); }

    // 지금 보고 있는 골목 = near.js 가 그린 것에서 읽음(골목 이름 #areaName · 골목 키는 #playBtn 주소의 area)
    function curArea() {
      let key = null;
      try { key = new URL($('playBtn').href, location.href).searchParams.get('area'); } catch { key = null; }
      return { key, label: (areaName.textContent || '').trim() };
    }

    // ── ① 종 단추 ──
    const row = document.createElement('div'); row.className = 'gl-bell'; row.id = 'glBell';
    row.innerHTML = `<button class="gl-bellbtn" id="glBellBtn" type="button" aria-pressed="false">${BELL}<span>이 골목 불 켜지면 알림</span></button><small id="glBellNote" role="status" aria-live="polite"></small>`;
    const anchor = $('glowTx') || strip.querySelector('h2');
    if (anchor) anchor.after(row); else strip.prepend(row);
    const btn = $('glBellBtn'); const note = $('glBellNote');
    let noteT = null;
    let lookKey = null; let lookAt = 0; let lookT = null; let lookTry = 0;
    // 설명은 늘 한 줄(여러 줄이면 아래 목록이 올라와 지도 불빛을 덮었음 · 사용성 12번) — 더 할 말은 [방법 보기]를 누르면 위쪽 띠로
    function say(msg, ms = 9000, how = '') {
      clearTimeout(noteT); note.textContent = msg || '';
      if (msg && how) { const b = document.createElement('button'); b.type = 'button'; b.className = 'gl-how'; b.textContent = '닫아도 받기 ›'; b.onclick = () => showBand('닫아 둬도 알림을 받으려면', how); note.append(' ', b); }
      if (msg && ms) noteT = setTimeout(() => { note.textContent = ''; }, ms);
    }
    function paintBell() {
      const a = curArea();
      const on = !!a.key && S.areas.includes(a.key);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      // 닫아 두면 알림이 못 오는 기기에는 '켜 둠'이라고만 하지 않음(되는 줄 알게 됨)
      btn.querySelector('span').textContent = !on ? '이 골목 불 켜지면 알림' : pushed() ? '불 켜지면 알림 켜 둠' : S.asking ? '알림 허락을 기다려요' : '이 화면에서만 알림 켜 둠';
      btn.dataset.state = !on ? 'off' : pushed() ? 'push' : S.asking ? 'asking' : 'here';   // 대리 단추(새 판 near-skin.js)가 읽는 값 · here = 이 화면을 연 동안만
      if (btn.dataset.on !== String(on)) { btn.dataset.on = String(on); const ic = btn.firstElementChild; if (ic && ic.tagName !== 'SPAN') ic.remove(); btn.insertAdjacentHTML('afterbegin', on ? '<i class="gl-dot" aria-hidden="true"></i>' : BELL); }
      btn.title = on ? '한 번 더 누르면 꺼져요' : '이 골목에 불이 켜지면 30분에 한 번 묶어 하루 4번까지 알려 드려요';
      row.style.display = a.key ? '' : 'none';
      if (a.key && a.key !== lookKey) lookSoon();
    }
    new MutationObserver(() => { say(''); paintBell(); }).observe(areaName, { childList: true, characterData: true, subtree: true });
    const pb = $('playBtn'); if (pb) new MutationObserver(paintBell).observe(pb, { attributes: true, attributeFilter: ['href'] });

    const howTo = (r) => {
      const why = r && r.reason;
      if (why === 'ios_home') return '사파리 공유 단추에서 [홈 화면에 추가]를 눌러 주세요. 그다음 홈 화면 아이콘으로 열어 알림을 다시 켜 주세요.';
      if (why === 'inapp') return isIos() ? '다른 앱 안에서는 알림을 켤 수 없어요. 사파리로 열어 홈 화면에 추가해 주세요.' : '다른 앱 안에서는 알림을 켤 수 없어요. 크롬으로 열어 주세요.';
      if (why === 'denied') return isIos() ? '아이폰 설정 → 알림 → 밤장사 신호등을 켜 주세요' : '주소창 왼쪽 아이콘 → 권한 → 알림을 허용하고, 종을 껐다 다시 켜 주세요';
      if (why === 'dismissed') return '종을 껐다 다시 켜면 허락 창이 또 떠요. 그때 [허용]을 눌러 주세요.';
      if (why === 'unsupported' || why === 'insecure') return '이 브라우저는 알림을 받지 못해요. 크롬으로 열어 주세요.';
      return '종을 껐다 다시 켜 주세요';
    };
    // ── 지도를 연 기기 세기("지금 켜면 약 N명에게 보여요" · 사장님 화면) — 골목을 볼 때 한 번 · 계속 열어 두면 20분에 한 번 · 위치 · 이름 없음
    //    방문 번호(nh.vid · guide.js 가 만든 것)와, 있으면 기기 열쇠를 같이 보내 한 사람이 둘로 세어지지 않게 · 새 번호를 만들지 않음 · 실패해도 조용히
    function lookSoon() { clearTimeout(lookT); lookT = setTimeout(() => look(), 1500); }
    function look(force) {
      if (!SRV || !SRV.look || document.hidden) return;
      const a = curArea(); const now = Date.now();
      if (!a.key || (!force && a.key === lookKey && now - lookAt < 20 * 60000)) return;
      const v = ls.get('nh.vid') || ''; const vid = /^[A-Za-z0-9]{22}$/.test(v) ? v : undefined; const device = savedDevice() || undefined;
      if (!vid && !device) { if (lookTry++ < 3) { clearTimeout(lookT); lookT = setTimeout(() => look(), 4000); } return; }
      lookKey = a.key; lookAt = now;
      NH.post('/api/guest/look', { vid, device, area: a.key }).catch(() => { /* 세지 못해도 화면은 그대로 */ });
    }
    setInterval(() => look(), 5 * 60000);
    btn.addEventListener('click', async () => {
      const a = curArea();
      if (!a.key || btn.getAttribute('aria-busy') === 'true') return;
      const wasOn = S.areas.includes(a.key);
      btn.setAttribute('aria-busy', 'true');
      if (!wasOn && !pushed()) S.asking = true;
      // 알림 허락은 누른 그 손짓 안에서 물어야 해서 먼저 부름(켤 때만) — 사장님으로도 쓰는 기기는 그 역할을 그대로 둠
      const pushP = !wasOn && typeof NH.pushOn === 'function' ? NH.pushOn(S.pushRole === 'owner' ? 'owner' : 'guest').catch(() => ({ ok: false, reason: 'error' })) : Promise.resolve(null);
      try {
        const r = await NH.post('/api/guest/alley', { device: NH.device(), area: a.key, on: !wasOn });
        S.areas = r.areas || []; S.max = r.max || S.max;
        paintBell();
        if (wasOn) say(`${a.label} 알림을 껐어요`);
        else {
          S.first = false;
          look(true);   // 이제 기기 열쇠가 있으니 방문 번호로 센 것을 그쪽으로 옮김
          if (pushed()) say('불이 켜지면 하루 4번까지 알려 드려요');
          // 허락 창은 손님이 답할 때까지 걸릴 수 있어 기다리지 않음 — 답이 오면 그때 단추 글과 한 줄을 맞춤
          pushP.then((pr) => {
            S.asking = false;
            if (pr) { S.push = !!pr.ok; ls.set('nh.gl.push', pr.ok ? '1' : '0'); }
            paintBell();
            if (!S.areas.includes(a.key)) return;
            if (pushed()) say('불이 켜지면 하루 4번까지 알려 드려요'); else say('화면을 연 동안만 알려 드려요', 16000, howTo(pr));
          });
        }
        loop();
      } catch (e) {
        S.asking = false;
        if (noApi(e)) { S.off = true; row.remove(); return; }
        paintBell();
        say(e && e.status === 409 ? `골목은 ${S.max}곳까지 켤 수 있어요. 다른 골목을 먼저 꺼 주세요.` : ((e && e.message) || '지금은 못 켰어요. 잠시 뒤 다시 눌러 주세요.'));
      } finally { btn.removeAttribute('aria-busy'); }
    });

    // ── ② 화면 위 띠 ──
    let band = null; let bandT = null;
    function showBand(title, body, { url = null, hint = '' } = {}) {
      if (!band) { band = document.createElement('div'); band.className = 'gl-band'; band.setAttribute('role', 'status'); band.setAttribute('aria-live', 'polite'); document.body.appendChild(band); }
      band.innerHTML = `<b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}${hint ? `<small>${esc(hint)}</small>` : ''}`
        + `<div class="gl-acts">${url ? `<a href="${esc(url)}">골목 지도 보기 ›</a>` : ''}<button type="button" data-gl="band-x">닫기</button></div>`;
      band.querySelector('[data-gl="band-x"]').onclick = hideBand;
      requestAnimationFrame(() => band.classList.add('show'));
      clearTimeout(bandT); bandT = setTimeout(hideBand, 15000);
    }
    function hideBand() { clearTimeout(bandT); if (band) band.classList.remove('show'); }
    function showNews(n) {
      const a = curArea();
      const same = a.key && n.area === a.key;
      const hint = pushed() ? '' : (isIos() && !standalone() ? '홈 화면에 추가하면 닫아 둬도 받아요' : '알림을 허용하면 닫아 둬도 받아요');
      showBand(n.title, n.body, { url: same ? null : n.url, hint });
    }

    // ── 서버와 맞추기(알림을 켠 골목 · 내 방문 예고 · 새 소식) ──
    async function sync() {
      const d = savedDevice();
      if (!d || S.off) return;
      try {
        const r = await NH.get(`/api/guest/loop?device=${d}&after=${S.seen}`);
        S.areas = r.areas || []; S.max = r.max || 3; S.pushRole = r.push_role || null;
        if (!S.asking) { S.push = !!r.push_role; ls.set('nh.gl.push', S.push ? '1' : '0'); }   // 서버에 구독이 있는지가 기준(지워졌으면 '켜 둠'이라고 하지 않음)
        S.visit = r.visit || null;
        const news = r.news || [];
        if (news.length) {
          const last = news[news.length - 1];
          S.seen = Math.max(S.seen, ...news.map((x) => Number(x.id) || 0)); ls.set('nh.gl.news', String(S.seen));
          if (!S.first) showNews(last);   // 처음 열었을 때의 지난 소식은 띠로 띄우지 않음(지도가 이미 보여 줌)
        }
        S.first = false;
        paintBell(); paintGo();
      } catch (e) { if (noApi(e)) { S.off = true; row.remove(); stop(); } }
    }
    function stop() { if (S.timer) clearInterval(S.timer); S.timer = null; }
    function loop() {
      const want = !S.off && (S.areas.length > 0 || !!S.visit);
      if (want && !S.timer) S.timer = setInterval(() => { if (!document.hidden) sync(); }, 12000);
      if (!want) stop();
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden && S.timer) sync(); });

    // ── ③ 불빛 카드의 [지금 갈게요] ──
    //   단추 = [걷기 안내 시작] 줄의 옆 칸(그 줄이 없는 카드는 단추 줄 위에 한 줄) · 인원 고르기와 알림 글은 그 줄 바로 아래 판(.gl-go)
    //   카드는 near.js 가 그릴 때마다 통째로 새로 그려지므로(innerHTML) 그때마다 다시 붙임
    let picking = null;   // 인원을 고르는 중인 가게
    let goNote = ''; let goNoteT = null;
    function goParts() {
      if (!sheet.classList.contains('lcard') || !sheet.querySelector('[data-act="open_ok"]')) return null;   // 불 켜진 가게 카드만
      let slot = sheet.querySelector('.gl-slot'); let panel = sheet.querySelector('.gl-go');
      if (!slot || !panel) {
        const first = sheet.querySelector('.btnrow');
        if (!first) return null;
        slot = document.createElement('div'); slot.className = 'gl-slot';
        panel = document.createElement('div'); panel.className = 'gl-go';
        if (first.classList.contains('one') && first.querySelector('[data-act="walk"]')) {
          first.classList.add('gl-two'); first.appendChild(slot); first.after(panel);
        } else {
          const own = document.createElement('div'); own.className = 'btnrow one gl-ownrow'; own.appendChild(slot);
          first.before(own); own.after(panel);
        }
      }
      return { slot, panel };
    }
    // 누른 뒤 글(서버 답의 kind: real · test · trial · seed)
    const sentNote = (kind) => (kind === 'seed' ? '시연용 불이라 실제 가게에는 전해지지 않아요.'
      : kind === 'trial' ? '체험으로 켠 불이라 실제 가게에는 전해지지 않아요.'
      : `${kind === 'test' ? '테스트 매장 ' : ''}사장님께 몇 분이 오시는지만 보여요. 예약 확정이 아니고, 30분 뒤 저절로 사라져요.`);
    function setGoNote(msg, ms = 9000) {
      clearTimeout(goNoteT); goNote = msg || '';
      if (goNote && ms) goNoteT = setTimeout(() => { goNote = ''; paintGo(); }, ms);
    }
    function paintGo() {
      if (S.off) return;
      const p = goParts();
      if (!p) return;
      const store = sheet.getAttribute('data-store') || '';
      const mine = !!S.visit && String(S.visit.store) === store;
      const pick = !mine && picking === store;
      const key = `${store}|${mine ? `done|${S.visit.party}|${S.visit.arrived}` : pick ? 'pick' : 'idle'}|${goNote}`;
      // '가는 중' · '도착' 단추의 data-n = 오늘 밤 이 골목에 [지금 갈게요]를 누른 손님 수(서버 값 · 시연 불이면 없음) — 새 판(near-skin.js)이 읽어 한 줄로 보여 줌
      const setN = () => { const b = p.slot.querySelector('.gl-on'); if (!b) return; const n = S.visit ? Number(S.visit.alley_n) : 0; if (n > 0) { if (b.dataset.n !== String(n)) b.dataset.n = String(n); } else delete b.dataset.n; };
      if (p.panel.dataset.k === key) { setN(); return; }
      p.panel.dataset.k = key;
      if (mine) {
        p.slot.innerHTML = S.visit.arrived
          ? `<button class="btn ghost sm gl-on" type="button" disabled><i class="gl-dot" aria-hidden="true"></i>${esc(partyWord(S.visit.party))} 도착</button>`
          : `<button class="btn ghost sm gl-on" type="button" data-gl="cancel"><i class="gl-dot" aria-hidden="true"></i>${esc(partyWord(S.visit.party))} 가는 중<small>누르면 취소</small></button>`;
      } else {
        p.slot.innerHTML = `<button class="btn ghost sm" type="button" data-gl="go" aria-expanded="${pick ? 'true' : 'false'}">지금 갈게요<small>인원만 알려요</small></button>`;
      }
      setN();
      p.panel.innerHTML = pick
        ? `<div class="gl-q">몇 분이 오세요?</div><div class="gl-party">${PARTY.map(([v, w]) => `<button class="btn ghost sm" type="button" data-gl="party" data-p="${v}">${w}</button>`).join('')}</div>`
          + '<small class="gl-n">번호와 이름은 받지 않아요. 사장님께는 몇 분이 오시는지만 보이고, 예약 확정이 아니에요.</small>'
        : (goNote ? `<small class="gl-n" role="status">${esc(goNote)}</small>` : '');
    }
    new MutationObserver(() => { if (!sheet.querySelector('.gl-go')) { picking = null; setGoNote(''); } paintGo(); }).observe(sheet, { childList: true });
    sheet.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-gl]');
      if (!b || !sheet.contains(b)) return;
      ev.stopPropagation();
      const act = b.getAttribute('data-gl');
      const store = sheet.getAttribute('data-store') || '';
      if (act === 'go') { picking = picking === store ? null : store; setGoNote(''); paintGo(); return; }
      if (b.getAttribute('aria-busy') === 'true') return;
      b.setAttribute('aria-busy', 'true');
      try {
        if (act === 'party') {
          const r = await NH.post('/api/guest/visit', { device: NH.device(), store, party: b.getAttribute('data-p') });
          S.visit = r.visit || null; picking = null;
          setGoNote((r.moved && r.moved_from ? `${r.moved_from}에 알린 것은 이 가게로 옮겼어요. ` : '') + sentNote(r.kind), 12000);
        } else if (act === 'cancel') {
          await NH.post('/api/guest/visit/cancel', { device: NH.device() });
          S.visit = null; setGoNote('취소했어요', 5000);
        }
      } catch (e) {
        if (noApi(e)) { S.off = true; sheet.querySelectorAll('.gl-slot, .gl-go, .gl-ownrow').forEach((x) => x.remove()); return; }
        picking = null;
        setGoNote((e && e.message) || '지금은 못 보냈어요. 잠시 뒤 다시 눌러 주세요.');
      } finally { b.removeAttribute('aria-busy'); }
      paintGo(); loop();
    });

    // ── ④ 걷기 안내가 도착하면(가게 앞 30m 안 · 판단은 휴대폰 안 lib/walk.js) 도착했다는 사실만 한 번 ──
    let walkObs = null;
    function watchWalk(root) {
      if (walkObs) walkObs.disconnect();
      const check = () => {
        if (!S.visit || S.visit.arrived || !root.querySelector('[data-w="dist"].done')) return;
        const name = ((root.querySelector('h3') || {}).textContent || '').trim();
        if (!name || name !== S.visit.nm) return;   // 방문 예고한 가게로 걷는 중일 때만
        S.visit.arrived = true;
        NH.post('/api/guest/visit/arrive', { device: NH.device(), store: S.visit.store })
          .then((r) => { if (r && r.arrived) { setGoNote(''); paintGo(); showBand('가게 앞에 도착했어요', '도착으로 셌어요. 위치는 보내지 않았어요.'); } })
          .catch(() => { S.visit.arrived = false; });
      };
      walkObs = new MutationObserver(check);
      walkObs.observe(root, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true });
      check();
    }
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('walk')) watchWalk(n);
    }).observe(document.body, { childList: true });

    paintBell();
    sync().then(loop);
  }

  // ───────────────────────── 사장님 화면 ─────────────────────────
  function ownerMode() {
    const cta = $('ctaNote'); const lightBtn = $('lightBtn');
    if (!cta || !lightBtn) return;
    css();
    const box = document.createElement('div'); box.className = 'gl-owner'; box.id = 'glOwner'; box.hidden = true;
    ($('cta') || cta).after(box);   // 고정 단추 판(#cta) 밖 — 판 안에 넣으면 휴대폰에서 판이 커져 신호를 가림
    let last = null; let off = false; let timer = null; let key = '';
    const nowLine = $('nowLine');

    function paint() {
      if (!last) return;
      const c = last.coming || {}; const lines = [];
      if (last.lit && (c.teams > 0 || c.arrived > 0)) {
        const came = c.arrived > 0 ? `가게 앞에 ${c.arrived}팀이 도착했어요` : '';
        const head = c.teams > 0 ? `오고 있는 손님 ${c.teams}팀, ${c.people}명쯤` : came;
        lines.push(`<p class="gl-coming"><i class="gl-dot" aria-hidden="true"></i><b>${head}</b>${c.teams > 0 && came ? `<small>${came}</small>` : ''}<small>최근 ${c.window_min || 30}분에 [지금 갈게요]를 누른 손님이에요. 예약 확정이 아니에요.</small></p>`);
      }
      if (last.waiting > 0) {
        lines.push(`<p class="gl-wait">이 골목 불 알림을 켠 손님이 <b>${last.waiting}명</b> 있어요. ${last.lit ? '새로 켜진 불은 30분에 한 번 묶어서 알려 드려요.' : '불을 켜면 그분들께 알림이 가요.'}</p>`);
      }
      const k = lines.join('');
      if (k !== key) { key = k; box.innerHTML = k; box.hidden = !k; }
      paintCrowd();
    }
    // ⑥ '지금 ○○ 일대' 줄(owner.js paintNow 가 그림) 끝에 평소와 견준 말 — 그 줄이 같은 장소를 말할 때만
    function paintCrowd() {
      if (!nowLine) return;
      const had = nowLine.querySelector('.gl-crowd');
      const c = last && last.crowd;
      const ok = c && c.word && !nowLine.classList.contains('hidden') && nowLine.textContent.includes(c.place);
      if (!ok) { if (had) had.remove(); return; }
      const html = `<b>${esc(c.word)}</b>`;
      if (had) { if (had.dataset.k !== c.word) { had.dataset.k = c.word; had.innerHTML = html; had.title = c.basis || ''; } return; }
      const sp = document.createElement('span'); sp.className = 'gl-crowd'; sp.dataset.k = c.word; sp.title = c.basis || ''; sp.innerHTML = html;
      nowLine.appendChild(sp);
    }
    if (nowLine) new MutationObserver(() => { if (!nowLine.querySelector('.gl-crowd')) paintCrowd(); }).observe(nowLine, { childList: true, attributes: true, attributeFilter: ['class'] });

    // 내 불이 켜져 있는 동안만 5초마다(손님이 [지금 갈게요]를 누르면 바로 보이게) · 그 밖은 20초 · 화면이 안 보이면 안 부름 · 앞 답을 기다리는 중이면 겹쳐 부르지 않음
    let busy = false; let again = false;
    const plan = () => { clearTimeout(timer); if (!off) timer = setTimeout(load, last && last.lit ? 5000 : 20000); };
    async function load() {
      if (off) return;
      if (document.hidden) { plan(); return; }
      if (busy) { again = true; return; }
      busy = true;
      try {
        const label = (($('alleyName') || {}).textContent || '').trim();
        last = await NH.get(`/api/guest/owner?device=${encodeURIComponent(NH.device())}${label && label !== '골목' ? `&label=${encodeURIComponent(label)}` : ''}`);
        window.NHGuestOwner = last;
        document.dispatchEvent(new CustomEvent('nh:guest-owner', { detail: last }));
        paint();
      } catch (e) { if (noApi(e)) { off = true; box.remove(); } }
      busy = false;
      if (again) { again = false; load(); } else plan();
    }
    lightBtn.addEventListener('click', () => { setTimeout(load, 1800); });
    document.addEventListener('nh:lit', () => { setTimeout(load, 300); });   // owner.js 가 불이 켜진 순간 쏨 — 번호 확인 뒤에 이어서 켜지면 단추 click 이 없어 20초 간격으로 남았음
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    setTimeout(load, 1200);   // 신호 카드가 먼저 그려진 뒤에
    // 등록 안 한 기기는 신호 카드가 골목 이름을 정한 뒤에야 어느 골목인지 앎 — 공개 주소가 느리면 위 1.2초가 먼저라 빈 답을 받고 20초를 기다렸음 → 이름이 바뀌는 순간 한 번 더 받음
    const nameEl = $('alleyName'); let nameSeen = nameEl ? nameEl.textContent : '';
    if (nameEl) new MutationObserver(() => { const t = nameEl.textContent; if (t === nameSeen) return; nameSeen = t; load(); }).observe(nameEl, { childList: true, characterData: true, subtree: true });
  }

  function start() {
    const near = !!($('strip') && $('sheet'));
    const owner = !near && !!($('lightBtn') && $('ctaNote'));
    if (!near && !owner) return;
    // 서버에 이 고리가 켜져 있을 때만 그림(꺼진 서버는 {on:false}) — 길이 없는 서버(아직 안 올린 판)에서는 화면에 아무것도 붙이지 않음
    fetch('/api/guest/loop', { cache: 'no-store' })
      .then((r) => (r.status === 200 ? r.json() : null))
      .then((j) => { if (!j || j.on === false) return; try { if (near) nearMode(j); else ownerMode(); } catch { /* 이 고리는 덧붙임일 뿐 — 실패해도 원래 화면은 그대로 */ } })
      .catch(() => { /* 서버에 못 닿으면 안 그림 */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
