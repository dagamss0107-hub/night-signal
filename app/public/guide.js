// 밤장사 신호등 · 처음 흐름(12/18 J22 · 다감님 17:45 "목적 → 누구 → 사용 방법")
//   ① 목적 = 오프닝 이야기('왜'만 · intro.*) ② 누구 = "어느 쪽으로 써 보시겠어요?"(오프닝 끝 화면 · 첫 화면 처음 한 번 팝업)
//   ③ 사용 방법 = 사람을 고르는 순간 그 사람이 지금 할 일 세 줄 카드 + [시작하기] → 그 화면(카드를 읽는 동안 그 화면을 미리 받아 둠)
//   카드로 들어온 사람에게는 도착한 화면에서 작은 판을 또 띄우지 않음 · 깊은 주소로 바로 온 사람에게만 그 화면 작은 판 한 번(화면 높이 1/3 안)
//   단추: data-pick="owner|alley|near|try" = ③ 카드 · data-guide="who|here" = ② 물음 / 그 화면 작은 판 · window.NHGuide.open() · pick()
//   끄는 길(촬영 · 장표 · 자동 시연 · 화면 점검 도구): localStorage 'nh.guide.seen' = 'all' → 저절로 안 뜸 · 주소 ?noguide=1 → 그 화면에서 안 뜸
//     그 밖에는 본 화면 이름을 쉼표로 쌓음(home,owner,alley,near,try · 뜬 순간에 적음) · iframe 안(무대 · 촬영 휴대폰 틀)에서는 저절로 안 뜸
//   한마디 남기기(12/18 J28): 판 맨 아래 작은 줄 · data-fb-open 단추 → /lib/feedback.js 를 그때 불러 같은 칸(받는 곳이 없으면 줄을 숨김)
//   방문 알리기(12/18 J29): 화면이 다 뜬 뒤 한 번 POST /api/visit {vid, page, inv}(keepalive · 안 되면 sendBeacon) · vid = localStorage 'nh.vid'(사장님 열쇠 nh.device 와 다른 값)
//     iframe 안에서만 안 보냄 · 이 PC 에서 연 것은 서버가 따로 셈 · 실패해도 조용히
//   접근성: <dialog> showModal(초점 가두기 · Esc) · 바깥 누르면 닫힘 · 닫으면 누른 자리로 초점 · 움직임 줄이기면 움직임 없음 · 글자 14px 이상 · 누르는 곳 44px 이상
(function () {
  'use strict';
  const KEY = 'nh.guide.seen';
  const Q = new URLSearchParams(location.search);
  const OFF = Q.has('noguide');
  let inFrame = false; try { inFrame = window.top !== window.self; } catch { inFrame = true; }
  const path = location.pathname;
  const PAGE = path === '/' || path === '/index.html' || path === '/index-v2' || path === '/index-v2.html' ? 'home'
    : path.startsWith('/owner/') ? 'other' : path.startsWith('/owner') ? 'owner' : path.startsWith('/alley') ? 'alley'
      : path.startsWith('/near') ? 'near' : path.startsWith('/try') ? 'try' : 'other';

  // ② 누구
  const PEOPLE = [
    { p: 'owner', c: 'o', who: '사장님이에요', fn: '오늘 밤 신호등', sub: '오늘 밤 한 시간 더 열면 남는지' },
    { p: 'alley', c: 'a', who: '상인회예요', fn: '골목 약속', sub: '같이 여는 날을 정하고 참여 받기' },
    { p: 'near', c: 'g', who: '손님이에요', fn: '불 켜진 골목 지도', sub: '지금 불 켜진 가게 찾기' },
  ];
  // ③ 그 사람이 지금 할 일 순서(카드 · 작은 판 같은 글)
  const DO = {
    owner: { who: '사장님', fn: '오늘 밤 신호등', href: '/owner', lines: ['오늘 밤 신호(초록 · 노랑 · 빨강)와 한 시간 더 열면 남는 돈을 봐요', '근거 세 줄로 왜 그런지 확인해요', '열기로 했으면 [엽니다] — 번호를 확인하면 테스트 매장으로 내 가게 불을 켤 수 있어요'] },
    alley: { who: '상인회', fn: '골목 약속', href: '/alley', lines: ['우리 골목을 골라요', "'같이 열기 좋은 날'에서 [이 날로 제안하기]", '가게들이 [우리 가게도 참여]를 누르면 참여 수가 바로 올라가요'] },
    near: { who: '손님', fn: '불 켜진 골목 지도', href: '/near', lines: ['지금 불 켜진 가게를 지도에서 봐요', '불빛을 누르면 닫는 시각 · 상품권 · 막차가 나와요', "[카카오맵에서 보기]로 찾아가요 · 붐비면 '덜 붐비는 골목부터'"] },
    try: { who: '처음이면', fn: '1분 체험', href: '/try', lines: ['오늘 밤만 이 가게 사장님이 돼요', '신호와 근거 세 줄을 보고 정해요', '[엽니다]를 누르면 손님 지도에 불이 켜져요'] },
  };
  // 새 판(html data-skin="v2" · 통과본 12/18 22:30) = 짧은 문장 · 작은 노란 제목 없음 · 모양은 theme.css 5절
  const V2 = document.documentElement.getAttribute('data-skin') === 'v2';
  if (V2) for (const f of ['/lib/tabbar.js?v=3', '/lib/sheet-drag.js?v=1']) { const t = document.createElement('script'); t.src = f; document.head.append(t); }   // 아래 메뉴 줄 · 판을 손으로 끌어 닫기(12/19) — 어느 화면에서 할지는 그 파일이 정함
  if (V2) {
    const moveDemo = () => { const b = document.getElementById('demoBand'), t = document.querySelector('[data-demo-slot]'); if (b && t && !t.contains(b)) { t.appendChild(b); b.classList.add('at-end'); } };   // 시연 표시 = 화면 맨 아래 작은 글(theme.css 머리줄 절)
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', moveDemo, { once: true }); else moveDemo();
    DO.owner.lines = ['신호등이 오늘 한 시간 더 열지 알려 줘요', '얼마가 남을지, 왜 그런지 바로 아래에서 봐요', '[오늘 밤 열게요]를 눌러요. 번호를 한 번 확인하면 손님 지도에 불이 켜져요'];
    DO.alley.lines = ['우리 골목을 골라요', '같이 여는 날에 우리 가게도 참여해요', '참여한 가게가 골목에 켜져요'];
    DO.near.lines = ['아직 불 켜진 가게를 봐요', '가게를 누르면 닫는 시각과 상품권이 나와요', '[지금 갈게요]를 누르면 골목이 밝아져요'];
    DO.try.lines = ['오늘 밤만 이 가게 사장님이 돼요', '신호를 보고 열지 정해요', '열면 손님 지도에 불이 켜져요'];
  }
  const NOTE = V2 ? '로그인도 설치도 없어요. 보라 점이 있으면 예시예요.' : "로그인 · 설치 없음 · 보라 띠 = 시연 시계 · '시연' 딱지 = 시연용 자료";

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const read = () => { try { return String(localStorage.getItem(KEY) || ''); } catch { return 'all'; } };
  const seenHas = (p) => { const v = read(); return v === 'all' || v.split(',').includes(p); };
  const markSeen = (p) => { try { const v = read(); if (!p || v === 'all' || seenHas(p)) return; localStorage.setItem(KEY, v ? `${v},${p}` : p); } catch { /* 사생활 모드 */ } };

  const CSS = `
dialog.nh-guide{border:0;padding:0;margin:auto;width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 24px);background:transparent;color:var(--text,#f3f5fb);overflow:visible}
dialog.nh-guide::backdrop{background:rgba(3,5,10,.72);backdrop-filter:blur(3px)}
dialog.nh-guide.small{margin:auto auto 0;width:min(560px,100vw);max-height:max(34dvh,min(62dvh,380px))}
dialog.nh-guide.small::backdrop{background:rgba(3,5,10,.28);backdrop-filter:none}
.nh-guide .gbox{position:relative;max-height:calc(100dvh - 24px);overflow:auto;border-radius:24px;padding:22px 20px 18px;background:var(--card-solid,#111a2e);border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 90px rgba(0,0,0,.6);word-break:keep-all;overscroll-behavior:contain}
.nh-guide.small .gbox{display:flex;flex-direction:column;overflow:hidden;max-height:max(34dvh,min(62dvh,380px));border-radius:22px 22px 0 0;padding:14px 16px calc(12px + env(safe-area-inset-bottom));box-shadow:0 -16px 50px rgba(0,0,0,.55)}
.nh-guide .gx{position:absolute;top:6px;right:6px;width:44px;height:44px;border-radius:50%;border:0;background:transparent;color:var(--sub,#a3abc0);font-size:20px;line-height:1;cursor:pointer;font-family:inherit}
.nh-guide .gx:focus-visible,.nh-guide .gbtn:focus-visible,.nh-guide .gp:focus-visible,.nh-guide .gmini:focus-visible{outline:3px solid var(--lamp,#ffb547);outline-offset:2px}
.nh-guide .gk{font-size:14px;font-weight:750;color:var(--lamp,#ffb547);margin:0 44px 6px 0}
.nh-guide h2{font-size:24px;font-weight:850;letter-spacing:-.04em;line-height:1.3;margin:0 44px 14px 0}
.nh-guide.small h2{font-size:18px;margin:0 44px 8px 0}
.nh-guide .gps{display:grid;gap:10px}
.nh-guide .gp{display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:12px;align-items:center;width:100%;min-height:64px;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);color:var(--text,#f3f5fb);font:inherit;text-align:left;cursor:pointer}
.nh-guide .gp i{width:14px;height:14px;border-radius:50%;background:var(--lamp,#ffb547);box-shadow:0 0 12px var(--lamp,#ffb547)}
.nh-guide .gp.a i{background:#ff9a5a;box-shadow:0 0 12px #ff9a5a}.nh-guide .gp.g i{background:#ffe6b0;box-shadow:0 0 12px #ffe6b0}
.nh-guide .gp b{display:block;font-size:18px;font-weight:850;letter-spacing:-.03em}
.nh-guide .gp span{display:block;font-size:14px;color:var(--sub,#a3abc0);margin-top:2px}
.nh-guide .gp em{font-style:normal;color:var(--lamp,#ffb547);font-size:20px}
.nh-guide .gmini{display:flex;align-items:center;justify-content:center;width:100%;min-height:44px;margin-top:6px;border:0;background:none;color:var(--text,#f3f5fb);font:inherit;font-size:15px;font-weight:750;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.nh-guide ol{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.nh-guide ol li{display:grid;grid-template-columns:28px minmax(0,1fr);gap:10px;align-items:start;font-size:16px;line-height:1.5}
.nh-guide.small ol li{font-size:15px;line-height:1.45;grid-template-columns:24px minmax(0,1fr)}
.nh-guide .gn{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;font-size:14px;font-weight:900;color:#1b1203;background:var(--lamp,#ffb547)}
.nh-guide.small .gn{width:24px;height:24px}
.nh-guide .gbtns{display:grid;grid-template-columns:1.3fr 1fr;gap:8px;margin-top:16px}
.nh-guide.small .gbtns{margin-top:10px}
.nh-guide .gbtn{display:flex;align-items:center;justify-content:center;min-height:52px;padding:0 10px;border-radius:16px;font-size:17px;font-weight:850;text-decoration:none;border:1px solid transparent;cursor:pointer;font-family:inherit;text-align:center;line-height:1.25}
.nh-guide.small .gbtn{min-height:46px;font-size:15px;border-radius:14px}
.nh-guide .gbtn.p{background:var(--lamp,#ffb547);color:#1b1203;box-shadow:0 10px 30px rgba(255,181,71,.3)}
.nh-guide .gbtn.p.busy{opacity:.85}
.nh-guide .gbtn.s{background:rgba(255,255,255,.07);color:var(--text,#f3f5fb);border-color:rgba(255,255,255,.14)}
.nh-guide .gfb{margin:6px 0 0;text-align:center}.nh-guide .gfb.hidden,.nh-guide li.ginv.hidden{display:none}
.nh-guide .gnote{margin:12px 0 0;font-size:14px;line-height:1.5;color:var(--sub,#a3abc0);text-align:center}
.nh-guide.small ol{flex:0 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain}.nh-guide.small :is(h2,.gbtns,.gfb){flex:none}
@media (max-height:760px){.nh-guide.small .gfb{display:none}}
@media (min-width:700px){.nh-guide h2{font-size:26px}}
@media (prefers-reduced-motion:no-preference){dialog.nh-guide[open] .gbox{animation:nhgIn .26s cubic-bezier(.2,.9,.2,1)}dialog.nh-guide.small[open] .gbox{animation:nhgUp .3s cubic-bezier(.2,.9,.2,1)}
@keyframes nhgIn{from{opacity:0;transform:translateY(12px) scale(.98)}to{opacity:1;transform:none}}@keyframes nhgUp{from{transform:translateY(100%)}to{transform:none}}}`;

  let dlg = null; let back = null;
  function ensure() {
    if (dlg) return dlg;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    dlg = document.createElement('dialog'); dlg.className = 'nh-guide'; dlg.setAttribute('aria-labelledby', 'nhgT');
    document.body.appendChild(dlg);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });       // 바깥(가림막) 누르면 닫힘
    dlg.addEventListener('close', () => { if (back && document.contains(back) && typeof back.focus === 'function') { try { back.focus({ preventScroll: true }); } catch { /* 자리 없음 */ } } });
    return dlg;
  }
  function close() { if (dlg && dlg.open) dlg.close(); }
  const warm = (href) => { try { if (document.querySelector(`link[rel=prefetch][href="${href}"]`)) return; const l = document.createElement('link'); l.rel = 'prefetch'; l.href = href; document.head.appendChild(l); } catch { /* 없어도 됨 */ } };
  // 사장님 줄 넷째 = 초대(12/18 J43) — 초대 서버(a28 · /api/invite)가 있을 때만 보임(없으면 숨긴 채 · 상품권 · 할인은 약속하지 않음)
  const INV = V2 ? '옆 가게 사장님을 초대하면 골목이 더 밝아져요' : '옆 가게 사장님을 초대하면 골목이 더 밝아져요(같이 켠 가게 3 · 5 · 10곳)';
  const INV_S = '옆 가게를 초대하면 골목이 더 밝아져요';   // 작은 판(화면 1/3)에는 짧게
  const lines = (d, small) => `<ol>${d.lines.map((l, i) => `<li><span class="gn" aria-hidden="true">${i + 1}</span><span>${esc(l)}</span></li>`).join('')}${d === DO.owner ? `<li class="ginv hidden"><span class="gn" aria-hidden="true">${d.lines.length + 1}</span><span>${esc(small ? INV_S : INV)}</span></li>` : ''}</ol>`;

  function view(kind, p) {
    dlg.classList.toggle('small', kind === 'here');
    let body = '';
    if (kind === 'who') {
      body = `<p class="gk">밤장사 신호등</p><h2 id="nhgT">어느 쪽으로 써 보시겠어요?</h2>
        <div class="gps">${PEOPLE.map((x) => `<button class="gp ${x.c}" type="button" data-pick="${x.p}"><i aria-hidden="true"></i><span><b>${esc(x.who)}</b><span>${V2 ? esc(x.sub) : `${esc(x.fn)} · ${esc(x.sub)}`}</span></span><em aria-hidden="true">›</em></button>`).join('')}</div>
        <button class="gmini" type="button" data-pick="try">${V2 ? '1분 체험' : '처음이면 1분 체험 ›'}</button>
        <p class="gnote">${esc(NOTE)}</p>`;
    } else if (kind === 'card') {
      const d = DO[p];
      body = `${V2 ? `<h2 id="nhgT">${p === 'try' ? '1분 체험은' : `${esc(d.who)} 화면은`}<br>이렇게 써요</h2>` : `<p class="gk">${esc(d.who)} · ${esc(d.fn)}</p><h2 id="nhgT">이렇게 써요</h2>`}${lines(d)}
        <div class="gbtns"><a class="gbtn p" href="${d.href}" data-go>${V2 ? '시작하기' : '시작하기 ›'}</a><button class="gbtn s" type="button" data-who>다른 쪽 고르기</button></div>
        <p class="gnote">${esc(NOTE)}</p>`;
    } else if (kind === 'here') {
      const d = DO[p];
      body = `<h2 id="nhgT">${V2 ? '이렇게 써요' : `${esc(d.fn)} · 이렇게 써요`}</h2>${lines(d, true)}
        <div class="gbtns"><button class="gbtn p" type="button" data-x>알겠어요</button><button class="gbtn s" type="button" data-who>다른 쪽 고르기</button></div>`;
    }
    if (kind === 'fb') body = `<p class="gk">한마디 남기기</p><h2 id="nhgT">써 보신 느낌을 들려주세요</h2><div id="nhgFb"></div><div class="gbtns" style="grid-template-columns:1fr"><button class="gbtn s" type="button" data-x>닫기</button></div>`;
    else body += '<p class="gfb hidden"><button class="gmini" type="button" data-fb>' + (V2 ? '써 보신 느낌 남기기' : '써 보신 느낌 한마디 남기기 ›') + '</button></p>';
    dlg.innerHTML = `<div class="gbox" tabindex="-1" style="outline:none"><button class="gx" type="button" data-x aria-label="닫기">✕</button>${body}</div>`;
    const inv = dlg.querySelector('li.ginv'); if (inv) invReady().then((ok) => { if (ok && inv.isConnected) inv.classList.remove('hidden'); });
    const fbl = dlg.querySelector('[data-fb]');
    if (fbl) { fbl.addEventListener('click', () => show('fb')); fbReady().then((ok) => { if (ok && fbl.isConnected) fbl.parentElement.classList.remove('hidden'); }); }
    if (kind === 'fb') fbReady().then((ok) => { const m = dlg.querySelector('#nhgFb'); if (m && ok) window.NHFeedback.mount(m, { page: location.pathname }); else if (m) m.textContent = '지금은 의견을 받지 않아요 · 고마워요'; });
    dlg.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', close));
    const w = dlg.querySelector('[data-who]'); if (w) w.addEventListener('click', () => show('who'));
    const go = dlg.querySelector('[data-go]'); if (go) go.addEventListener('click', () => { go.classList.add('busy'); go.textContent = '여는 중…'; });   // 받는 동안 멈춘 것처럼 안 보이게
    const f = dlg.querySelector('.gbox'); if (f) f.focus({ preventScroll: true });   // 판 자체에(첫 단추에 테두리가 저절로 안 뜨게 · 자판으로 옮기면 그때부터 테두리)
  }
  // kind: 'who'(② 누구) | 'card'(③ 고른 사람 카드 · p 필요) | 'here'(그 화면 작은 판)
  function show(kind, p) {
    ensure();
    if (!dlg.open) back = document.activeElement;
    if (kind === 'here' && !DO[PAGE]) kind = 'who';
    if (kind === 'card' && !DO[p]) kind = 'who';
    const page = kind === 'card' ? p : kind === 'here' ? PAGE : 'home';
    if (kind !== 'fb') markSeen(page);                                  // 뜬 순간에 봤다고 적음(카드로 들어가면 도착한 화면에서 작은 판을 또 안 띄움)
    if (kind === 'card') warm(DO[p].href);           // 카드를 읽는 동안 그 화면을 미리 받아 둠
    view(kind, kind === 'here' ? PAGE : p);
    if (kind === 'fb') dlg.classList.remove('small');
    if (!dlg.open) { try { dlg.showModal(); } catch { dlg.setAttribute('open', ''); } }
    const f = dlg.querySelector('.gbox'); if (f) f.focus({ preventScroll: true });   // 여는 순간 판 자체로(닫기 X 말고)
  }
  // 한마디 남기기 — feedback.js 를 쓸 때만 불러옴 · 받는 곳이 있는지 한 번만 물음
  // 초대 서버가 있는지 한 번만(판 번호 a28 이상)
  let invP = null;
  function invReady() {
    // 판 번호로 봄(a28 부터 초대 서버) — 없는 길을 두드려 콘솔에 404 · 400 이 남지 않게
    if (!invP) invP = fetch('/api/health', { cache: 'no-store' }).then((r) => r.json()).then((j) => { const m = /\.a(\d+)$/.exec(String((j && j.version) || '')); return !!m && Number(m[1]) >= 28; }).catch(() => false);
    return invP;
  }
  let fbP = null;
  function fbReady() {
    if (fbP) return fbP;
    fbP = new Promise((res) => {
      if (window.NHFeedback) return res();
      const s = document.createElement('script'); s.src = '/lib/feedback.js'; s.onload = () => res(); s.onerror = () => res(); document.head.appendChild(s);
    }).then(() => (window.NHFeedback ? window.NHFeedback.check() : false)).catch(() => false);
    return fbP;
  }
  // 방문 알리기(J29 · 음원 창 꼴) — 다 뜬 뒤 한 번 · 답 안 기다림 · 글 · 단추 없음 · iframe 안에서는 안 보냄(한 사람이 여러 번 세어지지 않게)
  //   이 PC 에서 연 것(촬영 · 점검 도구)은 서버가 '안쪽'으로 따로 셈 · 204 · 400 · 403 · 415 · 404(a26) 모두 무시
  let tabVid = null;
  function visit() {
    if (inFrame) return;
    let vid = null;
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const make = () => Array.from(crypto.getRandomValues(new Uint8Array(22)), (x) => A[x % 62]).join('');
    try { vid = localStorage.getItem('nh.vid'); if (!/^[A-Za-z0-9]{22}$/.test(vid || '')) { vid = make(); localStorage.setItem('nh.vid', vid); } } catch { vid = tabVid || (tabVid = make()); }   // 비밀 탭이면 그 탭 안에서만 쓰는 값
    const body = JSON.stringify({ vid, page: location.pathname, inv: Q.get('inv') || undefined });
    try { fetch('/api/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {}); }
    catch { try { navigator.sendBeacon('/api/visit', body); } catch { /* 조용히 */ } }
  }
  window.NHGuide = { open: (k) => show(k === 'here' ? 'here' : 'who'), pick: (p) => show('card', p), feedback: () => show('fb'), close, KEY };

  function boot() {
    // data-pick 은 다른 손잡이보다 먼저 받음(오프닝 끝 화면 단추가 누름을 위로 안 올려 보내서 · 잡는 단계에서 받음)
    document.addEventListener('click', (e) => {
      const pk = e.target.closest('[data-pick]');
      if (pk && DO[pk.getAttribute('data-pick')]) { e.preventDefault(); e.stopPropagation(); show('card', pk.getAttribute('data-pick')); return; }
      const g = e.target.closest('[data-guide]');
      if (g) { e.preventDefault(); e.stopPropagation(); show(g.getAttribute('data-guide') === 'here' ? 'here' : 'who'); }
    }, true);
    // 방문 알리기 — 화면이 다 뜬 뒤(느려지지 않게)
    if (document.readyState === 'complete') setTimeout(visit, 300); else addEventListener('load', () => setTimeout(visit, 300), { once: true });
    // 첫 화면 맨 아래 '한마디 남기기' 줄(data-fb-open) — 받는 곳이 있을 때만 보임
    const fbo = document.querySelector('[data-fb-open]');
    if (fbo && !OFF && read() !== 'all') { fbo.addEventListener('click', (e) => { e.preventDefault(); show('fb'); }); fbReady().then((ok) => { if (ok) fbo.closest('.fb-line').classList.remove('hidden'); }); }
    if (OFF || inFrame) return;
    if (PAGE === 'home' && !seenHas('home')) {
      // 새 첫 화면(v2 · 배경 영상)은 body 표시로 늦춤(12/18 조종석): data-guide-delay = 밀리초 · data-guide-skip-if-touched = 그 전에 누르거나 내렸으면 안 띄움([사용 방법] 단추로만) · 표시가 없으면 지금처럼 0.5초
      const bd = document.body.dataset; let delay = Number(bd.guideDelay) || 500; let touched = false;
      try { if (bd.guideDelay && (matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator.connection && navigator.connection.saveData))) delay = Math.min(delay, 3000); } catch (e) {}   // 영상 없이 그림만 보이는 기기는 3초
      if ('guideSkipIfTouched' in bd) { const t = () => { touched = true; }; ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, t, { once: true, passive: true, capture: true })); addEventListener('scroll', t, { once: true, passive: true }); }
      setTimeout(() => { if (!seenHas('home') && !touched && !(dlg && dlg.open)) show('who'); }, delay);
    }
    else if (DO[PAGE] && !seenHas(PAGE) && !(PAGE === 'near' && Q.get('store'))) {   // 가게 카드가 열린 채 도착한 손님(체험 → 지도 · 친구가 보낸 가게)에게는 저절로 안 띄움 — 방금 연 카드를 덮어서(12/18 사용성) · [사용 방법] 단추는 그대로
      // 깊은 주소로 바로 온 사람에게만 · 화면이 먼저 그려진 뒤 올라옴 · 지도는 위치 묻기(window.__nearGeo)가 끝난 뒤에(위치 창이 먼저)
      setTimeout(() => { Promise.resolve(PAGE === 'near' ? window.__nearGeo : null).catch(() => null).then(() => { if (!seenHas(PAGE) && !(dlg && dlg.open)) show('here'); }); }, 900);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
