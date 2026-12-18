// 사장님 화면 · 테스트 매장 등록(번호 인증) + 시연 문자 판(12/18 J21-화면 · 다감님 18:00 "인증이 먼저")
//   순서: 가게 이름 · 번호 · 동의 → [인증번호 받기](인증번호 문자 한 건만) → 6자리 + [확인] → "번호 확인됨 · 테스트 매장으로 등록됐어요"
//         → 그 뒤에야 문자 ① 오늘 밤 신호 · ② 1분 뒤 근처 불 안내(서버가 확인된 번호에만 보냄)
//   막다른 화면 없음: 맨 아래 [1분 체험 먼저 해 보기](/try)는 늘 보이고, 문자가 늦음(30초) · 인증번호 틀림 · 한도에 걸림이면 눈에 띄게
//   12/18 J54(사용성 막힘 2건): [엽니다]가 번호 확인에 막혀 이 판이 뜰 때 → 판이 머리줄 아래로 스스로 올라오고, 맨 위에 까닭 한 줄 +
//     [번호 없이 1분 체험 먼저 해 보기]를 둠(아래 고정 단추 줄에 가리지 않게 · 같은 상자를 위로 옮김) · 확인이 끝나면 owner.js 가 그 [엽니다]를 이어서 켜고
//     NHSms.lit({area, until, id}) 로 "내 가게 불을 켰어요 · 손님 지도에서 내 불 보기 ›" 한 줄을 띄움(누르지 않고 확인만 한 때는 NHSms.hint 로 다음 할 일)
//   API(서버 = app/routes/owner.mjs · 꼴은 서버 창이 굳히는 중 — 칸이 없으면 있는 것만 씀)
//     POST /api/owner/phone {device, phone, agree:true, shop[, area, industry, store]} → {ok, registered_now, phone(가림), shop, sms:{send, why, status, note}}
//          · {device, phone:null} = 번호 지움 · 막힘(400 · 403 · 415 · 503)은 서버 글(error)을 그대로
//     POST /api/owner/phone/verify {device, code} → {ok, verified, note?} · 틀리면 400 글
//     GET  /api/owner/phone?device= → {ok, phone(가림), shop, phone_verified, items[{kind, status, note}], verify_ready?, biz_ready?} · 404 '등록한 사장님 기기가 아니에요' = 아직 번호 없음
//     POST /api/owner/biz {device, biz_no, owner_name, open_date} → {ok, biz(가림), verified, why} · why 'biz_not_ready' 면 그 칸을 숨김
//   지킴: 번호 · 인증번호 · 사업자번호 · 대표자 이름 · 개업일 원문은 localStorage · 화면 기록에 남기지 않음(보낸 뒤 칸을 비움 · 서버가 가린 꼴만 보임)
//        · 서버에 이 길이 없으면('없는 API') 카드를 숨김 · '실명 인증'이라고 부르지 않음(번호의 주인까지만 확인)
(function () {
  const $ = (id) => document.getElementById(id);
  const NH = window.NH; if (!NH) return;
  const { esc } = NH;
  const POLL_MS = 4000;
  const SLOW_MS = 30000;   // 인증번호 문자가 이만큼 안 오면 1분 체험을 눈에 띄게
  const DONE = new Set(['sent', 'failed', 'dry', 'expired', 'blocked']);
  const KIND = { code: '인증번호', verify: '인증번호', confirm: '① 오늘 밤 신호', near: '② 근처 불 안내' };
  const LIMIT_WHY = new Set(['ip_max', 'per_number', 'device_max', 'day_max', 'limit']);
  // bizOn = 사업자 확인 칸을 보일지(번호 확인 뒤 GET /api/owner/biz 의 ready=false 면 숨김 · null 은 보이고 눌러서 503 이면 숨김)
  let card = null; let pollT = null; let slowT = null; let st = null; let bizOn = true; let built = false; let emptyN = 0;

  const noApi = (e) => !!(e && e.status === 404 && e.body && e.body.error === '없는 API');
  const digits = (v, n) => String(v || '').replace(/\D/g, '').slice(0, n);
  const fmtPhone = (v) => { const d = digits(v, 11); return d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`; };
  const fmtBiz = (v) => { const d = digits(v, 10); return d.length < 4 ? d : d.length < 6 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`; };
  const profile = () => { try { return NH.mem.get('owner', null) || null; } catch { return null; } };
  const profileShop = () => { const p = profile(); return p && p.shop ? String(p.shop) : ''; };

  function css() {
    if ($('smsCss')) return;
    const s = document.createElement('style'); s.id = 'smsCss';
    s.textContent = `
      #smsCard .shead { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      #smsCard .shead .t { min-width: 0; flex: 1 1 14em; display: grid; gap: 4px; }
      #smsCard .shead b { font-size: 17px; font-weight: 800; line-height: 1.35; word-break: keep-all; }
      #smsCard .shead small { font-size: 14px; color: var(--sub); line-height: 1.45; word-break: keep-all; }
      #smsCard .shead .btn { flex: 0 0 auto; }
      #smsCard .sbody { margin-top: 14px; display: grid; }
      #smsCard .tierline { margin: 0 0 14px; padding: 10px 12px; border-radius: 12px; background: var(--card2); border: 1px solid var(--line); font-size: 14px; line-height: 1.5; color: var(--sub); word-break: keep-all; }
      #smsCard .tierline b { color: var(--text); }
      #smsCard .agree { display: flex; align-items: flex-start; gap: 10px; min-height: var(--tap); padding: 6px 0; font-size: 15px; font-weight: 700; line-height: 1.45; word-break: keep-all; cursor: pointer; }
      #smsCard .agree input { width: 22px; height: 22px; margin-top: 1px; flex: none; accent-color: var(--lamp); }
      #smsCard .tiny { margin: 4px 0 12px; word-break: keep-all; }
      #smsCard .sres { display: grid; gap: 6px; margin-top: 12px; }
      #smsCard .sres:empty { display: none; }
      #smsCard .sres .result { word-break: keep-all; }
      #smsCard .sres .result b { font-weight: 800; }
      #smsCard .codebox { display: grid; gap: 8px; margin-top: 14px; }
      #smsCard .codebox > label, #smsCard .bizbox > .vh { font-size: 15px; font-weight: 800; }
      #smsCard .in2 { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
      #smsCard .links { display: flex; flex-wrap: wrap; gap: 4px 16px; }
      #smsCard .lnk { min-height: 40px; padding: 0; background: none; border: 0; font: inherit; font-size: 14px; font-weight: 650; color: var(--sub); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
      #smsCard .done { display: grid; gap: 6px; margin-top: 4px; }
      #smsCard .done .big { font-size: 17px; font-weight: 800; line-height: 1.4; word-break: keep-all; }
      #smsCard .done .big::before { content: '✓ '; color: var(--go); }
      #smsCard .bizbox { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line); display: grid; gap: 10px; }
      #smsCard .bizbox .field { margin-bottom: 0; }
      #smsCard .bizbox > summary { list-style: none; cursor: pointer; min-height: var(--tap); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      #smsCard .bizbox > summary::-webkit-details-marker { display: none; }
      #smsCard .bizbox > summary::after { content: '▾'; color: var(--sub); font-size: 14px; margin-left: auto; }
      #smsCard .bizbox[open] > summary::after { transform: rotate(180deg); }
      #smsCard .bizbox .msg { font-size: 14px; color: var(--sub); line-height: 1.45; word-break: keep-all; }
      #smsCard .trybox { margin-top: 16px; display: grid; gap: 6px; }
      #smsCard .trybox .why { font-size: 14px; color: var(--sub); line-height: 1.45; word-break: keep-all; }
      #smsCard .trybox.hot .why { color: var(--text); font-weight: 700; }
      #smsCard .trybox .btn { white-space: normal; }
      #smsCard { scroll-margin-top: 72px; }
      /* 입력 칸이 화면에 보이는 동안(확인 전만) 아래 고정 [엽니다] 줄을 숨김 — [인증번호 받기]가 그 밑에 깔리지 않게(J54 · 휴대폰 폭) */
      @media (max-width: 959px) and (min-height: 481px) { body.sms-typing #cta { display: none; } }
      #smsCard .trybox.gate { margin: 0 0 16px; padding: 12px 14px; border-radius: 14px; background: var(--card2); border: 1px solid var(--lamp); }
      #smsCard .trybox.gate .why { color: var(--text); font-size: 15px; font-weight: 800; }
      #smsCard .trybox.gate .btn { word-break: keep-all; text-wrap: balance; }
      #smsCard .done .next { margin: 0; font-size: 15px; font-weight: 700; line-height: 1.5; word-break: keep-all; }
      #smsCard .done .next a { color: var(--lamp-ink); text-decoration: underline; text-underline-offset: 3px; }
      .tbadge { display: flex; justify-content: flex-start; margin-top: 6px; }
      .tbadge .pill { font-size: 14px; }
    `;
    document.head.appendChild(s);
  }

  // ── 틀 ──
  function headHtml() {
    return `<div class="shead"><div class="t"><b>내 번호로 시연 문자 받아 보기</b><small>번호를 확인하면 문자 두 건이 와요. 오늘 밤 신호 예시가 먼저, 1분 뒤에 근처 불 안내예요</small></div>
      <button class="btn ghost sm" type="button" id="smsOpen" aria-expanded="false" aria-controls="smsBody">받아 보기</button></div>
      <div class="sbody hidden" id="smsBody"></div>`;
  }
  function bodyHtml() {
    return `<p class="tierline"><b>테스트 매장으로 등록돼요.</b> 실제 가게 등록은 시범 때 본인 확인과 사업자등록 확인을 거쳐요</p>
      <div id="sForm">
        <div class="field"><label for="smsShop">가게 이름</label><input class="inp" id="smsShop" maxlength="16" placeholder="예: 골목식당" autocomplete="off"></div>
        <div class="field" style="margin-bottom:8px"><label for="smsPhone">휴대폰 번호</label><input class="inp" id="smsPhone" type="tel" inputmode="numeric" maxlength="13" placeholder="휴대폰 번호 11자리" autocomplete="off"></div>
        <p class="tiny" style="margin:0 0 6px">문자로 온 인증번호 6자리를 넣으면 내 가게 불을 켤 수 있어요. 10분 안에 5번까지 넣을 수 있어요</p>
        <label class="agree"><input type="checkbox" id="smsAgree"><span>이 번호로 인증번호와 시연 문자 2건을 받을게요</span></label>
        <p class="tiny">번호는 문자를 보내는 데만 쓰고 12/19 13:00에 지워요. 문자는 시연용 휴대폰에서 보내요</p>
        <button class="btn lampb" type="button" id="smsSend">인증번호 받기</button>
      </div>
      <div id="sCode" class="hidden">
        <div class="codebox"><label for="smsCode">문자로 온 인증번호 6자리</label>
          <div class="in2"><input class="inp" id="smsCode" type="text" inputmode="numeric" maxlength="6" placeholder="000000" autocomplete="one-time-code"><button class="btn lampb sm" type="button" id="smsCodeBtn">확인</button></div>
          <div class="links"><button class="lnk" type="button" id="smsResend">인증번호 다시 받기</button><button class="lnk" type="button" id="smsChange">번호 바꾸기</button></div>
        </div>
      </div>
      <div id="sDone" class="hidden">
        <div class="done"><div class="big">번호를 확인했어요. 테스트 매장으로 등록됐어요</div>
          <p class="next hidden" id="sNext" role="status" aria-live="polite"></p>
          <p class="tiny hidden" id="sMore" style="margin:0">내 가게 마감 시각과 비용을 넣으면 예시 대신 내 가게 신호가 나와요. <button class="lnk" type="button" id="sMoreBtn" style="min-height:0;color:var(--lamp-ink)">가게 숫자 넣기 ›</button></p></div>
        <details class="bizbox" id="sBiz">
          <summary class="vh">사업자등록 확인, 안 해도 돼요 <span class="pill hidden" id="bizOk">사업자 확인됨</span></summary>
          <div class="field"><label for="bizNo">사업자등록번호</label><input class="inp" id="bizNo" inputmode="numeric" maxlength="12" placeholder="000-00-00000" autocomplete="off"></div>
          <div class="field"><label for="bizName">대표자 이름</label><input class="inp" id="bizName" maxlength="20" placeholder="사업자등록증의 대표자 이름" autocomplete="off"></div>
          <div class="field"><label for="bizDate">개업일</label><input class="inp" id="bizDate" inputmode="numeric" maxlength="10" placeholder="2019-03-05" autocomplete="off"></div>
          <button class="btn ghost" type="button" id="bizBtn">사업자등록 확인</button>
          <p class="msg" id="bizMsg">국세청 자료와 맞는지 확인만 하고, 대표자 이름과 개업일은 저장하지 않아요</p>
        </details>
        <div class="links" style="margin-top:8px"><button class="lnk" type="button" id="smsForget">이 번호 지우기</button></div>
      </div>
      <div class="sres" id="smsRes" role="status" aria-live="polite"></div>
      <div class="trybox" id="sTry"><p class="why" id="sTryWhy">${TRY_WHY}</p>
        <a class="btn ghost" id="sTryBtn" href="/try">1분 체험 먼저 해 보기</a></div>`;
  }
  function line(html, ok) { return `<div class="result${ok ? ' ok' : ''}">${html}</div>`; }

  // ── 상태 바꾸기 ──
  function stage(name) {
    $('sForm').classList.toggle('hidden', name !== 'form');
    $('sCode').classList.toggle('hidden', name !== 'code');
    $('sDone').classList.toggle('hidden', name !== 'done');
    if (name === 'done') { $('sTry').classList.add('hidden'); badge(true); $('sMore').classList.toggle('hidden', !!profileShop()); bizState(); } else $('sTry').classList.remove('hidden');
    if (!bizOn) $('sBiz').classList.add('hidden');
    stageNow = name; dockSync();
  }
  // 아래 고정 [엽니다] 줄 숨기기 — 판이 열려 있고 · 번호 확인 전이고 · 입력 칸이 화면 위쪽 65% 안에 들어와 있을 때만
  //   (판을 연 채 신호 카드로 올라가면 [엽니다]가 다시 보이게 · 확인이 끝나면 바로 다시 보이게)
  let stageNow = null; let bodyInView = false; let dockIO = null;
  function dockSync() {
    const open = !!$('smsBody') && !$('smsBody').classList.contains('hidden');
    document.body.classList.toggle('sms-typing', open && bodyInView && (stageNow === 'form' || stageNow === 'code'));
  }
  function dockWatch() {
    if (dockIO || typeof IntersectionObserver !== 'function') return;
    dockIO = new IntersectionObserver((es) => { bodyInView = es[es.length - 1].isIntersecting; dockSync(); }, { rootMargin: '-70px 0px -35% 0px' });
    dockIO.observe($('smsBody'));
  }
  // 사업자 확인 칸 — 번호 확인된 뒤에만 물음(등록 전 기기는 404 라서) · ready=false 면 숨김 · 이미 확인됐으면 딱지
  let bizAsked = false;
  async function bizState() {
    if (bizAsked) return; bizAsked = true;
    try {
      const r = await NH.get(`/api/owner/biz?device=${encodeURIComponent(NH.device())}`);
      if (r && r.ready === false) { bizOn = false; $('sBiz').classList.add('hidden'); }
      if (r && r.verified) { $('bizOk').classList.remove('hidden'); $('bizMsg').textContent = `사업자 확인됨${r.biz ? ` · ${r.biz}` : ''}`; }
    } catch (e) { if (noApi(e)) { bizOn = false; $('sBiz').classList.add('hidden'); } }
  }
  // [엽니다]가 번호 확인에 막혀 판이 뜬 때(J54) — 까닭 한 줄 + 빠지는 길 상자를 판 맨 위로 옮김(아래 고정 단추 줄에 안 가리게)
  const TRY_WHY = '번호 확인은 나중에 해도 돼요. 테스트 매장이 어떤 기능인지 먼저 둘러볼 수 있어요';
  const GATE_WHY = '테스트 매장은 휴대폰 번호 확인 뒤에 불을 켤 수 있어요';
  let gate = false;
  function gateOn() {
    const box = $('sTry'); if (!box) return;
    gate = true;
    box.classList.add('gate');
    card.insertBefore(box, card.firstChild);   // 카드 맨 위(제목보다 위) — [접기]를 눌러도 빠지는 길은 남음
    if (!box.classList.contains('hot')) $('sTryWhy').textContent = GATE_WHY;
    $('sTryBtn').textContent = '번호 없이 1분 체험 먼저 해 보기';
  }
  // 판을 머리줄 바로 아래로 올림(머리줄이 붙어 있어 그 높이만큼 띄움)
  function reveal() {
    const bar = document.querySelector('header.bar');
    card.style.scrollMarginTop = `${Math.max(0, Math.round(bar ? bar.getBoundingClientRect().bottom : 60)) + 10}px`;   // 머리줄 아래 끝(시연 띠가 떠 있으면 그 높이까지)
    try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { card.scrollIntoView(); }
  }
  // 확인됨 아래 한 줄 — owner.js 가 부름: lit = 확인 뒤 이어서 불을 켰음 · hint = 다음에 할 일
  function litNote(o = {}) {
    const el = $('sNext'); if (!el) return;
    // store = 켠 불 번호(near.js 가 받음) → 목록에 없는 가게도 내 카드가 바로 열림
    const qs = new URLSearchParams(); if (o.area) qs.set('area', o.area); if (o.id) qs.set('store', o.id);
    const href = qs.toString() ? `/near?${qs}` : '/near';
    setTimeout(() => { try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* 그대로 */ } }, 60);
    el.innerHTML = `내 가게 불을 켰어요.${o.until ? ` ${esc(o.until)}까지 손님 지도에 보여요.` : ''} <a href="${esc(href)}">손님 지도에서 내 불 보기 ›</a>`;
    el.classList.remove('hidden');
  }
  // 번호 확인됨을 화면(owner.js)에 알림 — 세 길(인증번호 확인 · 이미 확인된 같은 번호 · 다른 창에서 확인된 것을 뒤늦게 앎)이 모두 여기로 · 한 번만
  let told = false;
  function tellVerified() { if (told) return; told = true; document.dispatchEvent(new CustomEvent('nh:phone-verified')); }
  function hintNote(text) { const el = $('sNext'); if (!el || !text) return; el.textContent = String(text); el.classList.remove('hidden'); }
  // 막혔을 때 1분 체험을 눈에 띄게(막다른 화면 없게)
  function hotTry(why) {
    const box = $('sTry'); if (!box) return;
    box.classList.add('hot'); $('sTryBtn').className = 'btn lampb';
    if (why) $('sTryWhy').textContent = why;
  }
  function calmTry() {
    const box = $('sTry'); if (!box) return;
    box.classList.remove('hot'); $('sTryBtn').className = 'btn ghost';
    $('sTryWhy').textContent = gate ? GATE_WHY : TRY_WHY;
  }
  // 1분 체험 주소 — 넣던 가게 이름 · 골목 · 업종을 실어 보냄(받는 쪽 꼴이 정해지기 전엔 /try 그대로 읽힘)
  function tryHref() {
    const p = profile() || {};
    const q = new URLSearchParams();
    const shop = ($('smsShop') && $('smsShop').value.trim()) || p.shop || '';
    if (shop) q.set('shop', shop.slice(0, 16));
    if (p.target) q.set('area', p.target);
    if (p.industry) q.set('industry', p.industry);
    const s = q.toString();
    return s ? `/try?${s}` : '/try';
  }
  // 신호 카드 가게 이름 아래 작은 딱지
  function badge(on) {
    const who = document.querySelector('#hero .who'); if (!who) return;
    let el = $('testBadge');
    if (!on) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'tbadge'; el.id = 'testBadge'; el.innerHTML = '<span class="pill">번호를 확인한 테스트 매장</span>'; who.after(el); }
  }

  // 서버가 준 문자 줄을 그대로(번호 없이)
  function paintItems(head, items) {
    const rows = [];
    if (head) rows.push(line(head, true));
    for (const it of items || []) rows.push(line(`<span><b>${esc(KIND[it.kind] || it.kind || '문자')}</b> ${esc(it.note || it.status || '')}</span>`, it.status === 'sent' || it.status === 'dry'));
    $('smsRes').innerHTML = rows.join('');
  }
  const headOf = (r) => (r && r.phone ? `<span><b>${esc(r.phone)}</b>${r.shop ? `, ${esc(r.shop)}` : ''}</span>` : '');

  async function poll() {
    clearTimeout(pollT);
    try {
      const r = await NH.get(`/api/owner/phone?device=${encodeURIComponent(NH.device())}`);
      st = r;
      if (r.phone_verified && $('sDone').classList.contains('hidden')) { stage('done'); tellVerified(); }
      const items = r.items || [];
      if (!items.length) { if (++emptyN >= 5) return; pollT = setTimeout(poll, POLL_MS); return; }   // 이 기기 줄이 없으면 보이던 글을 지우지 않고 몇 번만 더 봄
      emptyN = 0;
      paintItems(headOf(r), items);
      const code = items.filter((i) => i.kind === 'code' || i.kind === 'verify').at(-1);
      if (code && code.status === 'sent') clearTimeout(slowT);
      if (code && (code.status === 'failed' || code.status === 'blocked')) hotTry('인증번호 문자를 보내지 못했어요. 1분 체험으로 먼저 둘러보세요');
      if (items.every((i) => DONE.has(i.status)) && (r.phone_verified || !code)) return;   // 다 나갔거나 막힘 → 멈춤
      pollT = setTimeout(poll, POLL_MS);
    } catch (e) {
      if (e && e.status === 404) return;
      pollT = setTimeout(poll, POLL_MS * 2);
    }
  }

  // ── 인증번호 받기(다시 받기도 같은 길) ──
  async function send() {
    const btn = $('smsSend');
    const shop = $('smsShop').value.trim();
    const phone = $('smsPhone').value.trim();
    const agree = $('smsAgree').checked;
    // 빈 번호를 보내면 서버가 '번호 지우기'로 읽으니 화면에서 먼저 막음
    const need = !phone ? ['휴대폰 번호를 넣어 주세요', 'smsPhone'] : (!shop && !(st && st.shop) && !profileShop()) ? ['가게 이름을 넣어 주세요', 'smsShop'] : !agree ? ['인증번호와 시연 문자 받기에 동의해 주세요', 'smsAgree'] : null;
    if (need) { $('smsRes').innerHTML = line(esc(need[0])); $(need[1]).focus(); return; }
    btn.disabled = true; btn.textContent = '보내는 중…';
    const p = profile();
    try {
      const body = { device: NH.device(), phone, agree, shop };
      if (p) { if (p.target) body.area = p.target; if (p.industry) body.industry = p.industry; if (p.store != null) body.store = p.store; }
      const r = await NH.post('/api/owner/phone', body);
      NH.mem.set('sms.reg', true);   // 번호를 넣은 적 있음(참 · 거짓만 · 번호는 남기지 않음) → 다음에 열 때 서버 기록을 물음
      $('smsPhone').value = '';   // 번호 원문은 화면에 남기지 않음
      if (r.shop) $('smsShop').value = r.shop;   // 서버가 거른 이름
      st = { phone: r.phone, shop: r.shop, phone_verified: !!r.phone_verified };
      const sms = r.sms || {};
      if (r.phone_verified) {   // 이미 확인된 같은 번호 → 바로 확인됨
        clearTimeout(slowT); stage('done');
        paintItems(headOf(r), []); $('smsRes').insertAdjacentHTML('beforeend', line('이미 확인된 번호예요', true));
        tellVerified();
      } else if (sms.send === false || (r.verify && r.verify.sent === false)) {
        paintItems(headOf(r), [{ kind: 'code', status: sms.status, note: sms.note }]);
        hotTry(sms.why === 'per_code' || LIMIT_WHY.has(sms.why) || sms.dup ? '오늘 이 번호로 받을 수 있는 만큼 받았어요. 1분 체험으로 먼저 둘러보세요' : '지금은 인증번호를 보낼 수 없어요. 1분 체험으로 먼저 둘러보세요');
      } else {
        paintItems(headOf(r), [{ kind: 'code', status: sms.status, note: sms.note }]);
        stage('code'); calmTry(); $('smsCode').focus();
        clearTimeout(slowT); slowT = setTimeout(() => hotTry('문자가 늦어요. 기다리는 동안 1분 체험을 먼저 해 보세요'), SLOW_MS);
        emptyN = 0; pollT = setTimeout(poll, POLL_MS);
      }
    } catch (e) {
      $('smsRes').innerHTML = line(esc((e && e.message) || '보내지 못했어요. 잠시 뒤 다시 눌러 주세요'));
      if (e && (e.status === 403 || e.status === 429 || e.status === 503)) hotTry('지금은 번호를 받을 수 없어요. 1분 체험으로 먼저 둘러보세요');
    }
    btn.disabled = false; btn.textContent = '인증번호 받기';
  }

  // ── 인증번호 확인 ──
  async function verify() {
    const code = digits($('smsCode').value, 6);
    const b = $('smsCodeBtn');
    if (code.length !== 6) { $('smsRes').innerHTML = line('문자로 온 6자리를 넣어 주세요'); $('smsCode').focus(); return; }
    b.disabled = true; b.textContent = '확인 중…';
    try {
      const r = await NH.post('/api/owner/phone/verify', { device: NH.device(), code });
      if (r && r.verified) {
        clearTimeout(slowT); stage('done');
        st = Object.assign({}, st, r.phone ? { phone: r.phone, shop: r.shop || (st && st.shop) } : {}, { phone_verified: true });
        const items = [];
        if (r.sms) items.push({ kind: r.sms.kind || 'confirm', status: r.sms.status, note: r.sms.note || '오늘 밤 신호 문자를 보냈어요' });
        if (r.sms && r.sms.next) items.push(r.sms.next);
        if (!items.length) items.push({ kind: 'confirm', status: 'sent', note: r.already ? '이미 확인된 번호예요' : '오늘 밤 신호 문자를 보냈어요. 1분쯤 뒤 근처 불 안내가 한 건 더 가요' });
        paintItems(headOf(st), items);
        emptyN = 0; pollT = setTimeout(poll, POLL_MS);
        tellVerified();
      } else { $('smsRes').innerHTML = line(esc((r && (r.note || r.error)) || '인증번호가 달라요')); hotTry('인증번호가 다르면 다시 받거나, 1분 체험을 먼저 해 보세요'); }
    } catch (e) {
      const why = e && e.body && e.body.why;
      const msg = noApi(e) ? '번호 확인 기능을 준비하고 있어요' : ((e && e.message) || '확인하지 못했어요');
      $('smsRes').innerHTML = line(esc(why === 'expired' && !(e.body && e.body.error) ? '인증번호를 받은 지 10분이 지났어요. 다시 받아 주세요' : msg));
      hotTry(why === 'too_many' ? '5번 맞지 않아 이 인증번호는 더 못 써요. 다시 받거나 1분 체험으로 먼저 둘러보세요'
        : why === 'expired' || why === 'no_code' ? "'인증번호 다시 받기'를 누르거나, 1분 체험을 먼저 해 보세요"
        : noApi(e) ? '번호 확인 기능을 준비하고 있어요. 1분 체험을 먼저 해 보세요' : '인증번호가 다르면 다시 받거나, 1분 체험을 먼저 해 보세요');
    }
    $('smsCode').value = '';   // 인증번호도 남기지 않음
    b.disabled = false; b.textContent = '확인';
  }

  // ── 사업자등록 확인(국세청 진위확인 · 키가 되면 켜짐) ──
  async function biz() {
    const no = digits($('bizNo').value, 10); const nm = $('bizName').value.trim(); const dt = digits($('bizDate').value, 8);
    const msg = $('bizMsg'); const b = $('bizBtn');
    if (no.length !== 10) { msg.textContent = '사업자등록번호 10자리를 넣어 주세요'; $('bizNo').focus(); return; }
    if (!nm) { msg.textContent = '대표자 이름을 넣어 주세요'; $('bizName').focus(); return; }
    if (dt.length !== 8) { msg.textContent = '개업일을 2019-03-05 꼴로 넣어 주세요'; $('bizDate').focus(); return; }
    b.disabled = true; b.textContent = '확인 중…';
    try {
      const r = await NH.post('/api/owner/biz', { device: NH.device(), biz_no: fmtBiz(no), owner_name: nm, open_date: `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}` });
      if (r && r.why === 'biz_not_ready') { bizOn = false; $('sBiz').classList.add('hidden'); }
      else if (r && r.verified) { $('bizOk').classList.remove('hidden'); msg.textContent = r.note || `사업자 확인됨${r.biz ? ` · ${r.biz}` : ''}`; }
      else msg.textContent = (r && (r.note || r.error)) || '국세청 자료와 맞지 않아요';
    } catch (e) {
      const why = e && e.body && e.body.why;
      if (noApi(e) || why === 'biz_not_ready') { bizOn = false; $('sBiz').classList.add('hidden'); }
      else msg.textContent = (e && e.message) || '확인하지 못했어요';
    }
    $('bizNo').value = ''; $('bizName').value = ''; $('bizDate').value = '';   // 원문은 남기지 않음
    b.disabled = false; b.textContent = '사업자등록 확인';
  }

  async function forget() {
    try { await NH.post('/api/owner/phone', { device: NH.device(), phone: null }); } catch { /* 이미 없음 */ }
    clearTimeout(pollT); clearTimeout(slowT); st = null; badge(false); NH.mem.set('sms.reg', false); told = false; if ($('sNext')) $('sNext').classList.add('hidden');
    stage('form'); calmTry();
    $('smsRes').innerHTML = line('번호를 지웠어요. 아직 안 나간 문자도 거뒀어요', true);
  }

  function build() {
    if (built) return; built = true;
    $('smsBody').innerHTML = bodyHtml();
    $('smsShop').value = (st && st.shop) || profileShop();
    $('smsPhone').addEventListener('input', (e) => { e.target.value = fmtPhone(e.target.value); });
    $('smsCode').addEventListener('input', (e) => { e.target.value = digits(e.target.value, 6); });
    $('bizNo').addEventListener('input', (e) => { e.target.value = fmtBiz(e.target.value); });
    $('smsSend').onclick = send;
    $('smsCodeBtn').onclick = verify;
    $('smsResend').onclick = () => { stage('form'); calmTry(); $('smsRes').innerHTML = line('번호를 한 번 더 넣으면 인증번호를 다시 보내요. 오늘은 한 번만 더 돼요'); $('smsPhone').focus(); };
    $('smsChange').onclick = () => { stage('form'); calmTry(); $('smsRes').innerHTML = ''; $('smsPhone').focus(); };
    $('bizBtn').onclick = biz;
    // 예시로 보던 사람 = 가게 등록 판(사장님 화면의 '내 가게 등록')을 엶 · 동작은 owner.js 그대로
    $('sMoreBtn').onclick = () => { const b = document.querySelector('#previewRow:not(.hidden) #previewBtn') || $('editBtn'); if (b) b.click(); };
    $('smsForget').onclick = forget;
    $('smsCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); verify(); } });
    $('smsPhone').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
    $('sTryBtn').addEventListener('click', () => { $('sTryBtn').href = tryHref(); });
    // 칸을 누르면 화면 가운데로 — 휴대폰 폭에서는 아래 [엽니다] 줄이 붙어 있어 [인증번호 받기] · [확인]이 그 뒤에 숨지 않게(J54)
    ['smsShop', 'smsPhone', 'smsAgree', 'smsCode'].forEach((id) => $(id).addEventListener('focus', (e) => { try { e.target.closest('.field, .agree, .codebox').scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* 그대로 */ } }));
    // 처음 상태 = 서버 기록대로
    if (st && st.phone_verified) { stage('done'); paintItems(headOf(st), st.items || []); emptyN = 0; poll(); }
    else if (st && st.phone && (!st.verify || st.verify.pending !== false)) { stage('code'); paintItems(headOf(st), st.items || []); emptyN = 0; poll(); }
    else stage('form');
  }

  function openPanel(opts = {}) {
    if (!card || card.classList.contains('hidden')) return false;
    build();
    if (opts.shop && !$('smsShop').value) $('smsShop').value = String(opts.shop).slice(0, 16);
    if (opts.reason === 'phone_required') gateOn();   // 까닭은 아래 결과 줄이 아니라 판 맨 위에
    $('smsBody').classList.remove('hidden'); $('smsOpen').setAttribute('aria-expanded', 'true'); $('smsOpen').textContent = '접기';
    dockWatch(); dockSync();
    if (opts.scroll !== false) reveal();
    return true;
  }
  function closePanel() { $('smsBody').classList.add('hidden'); $('smsOpen').setAttribute('aria-expanded', 'false'); $('smsOpen').textContent = '받아 보기'; dockSync(); }

  async function init() {
    card = $('smsCard'); if (!card) return;
    // 이 길은 서버 판 a27 부터 — 그 앞 판에서는 부르지 않고 카드를 숨김(없는 길을 불러 오류 줄이 남지 않게)
    try {
      const c = await NH.config();
      const n = Number((String((c && c.version) || '').match(/\.a(\d+)$/) || [])[1]);
      if (!(n >= 27)) return;
    } catch { return; }
    // 번호 기록은 이 기기가 사장님이거나(내 가게 등록) 여기서 번호를 넣은 적이 있을 때만 물음 — 아니면 404 줄이 남으니 묻지 않음
    if (profile() || NH.mem.get('sms.reg', false)) {
      try {
        st = await NH.get(`/api/owner/phone?device=${encodeURIComponent(NH.device())}`);
      } catch (e) {
        if (noApi(e) || !(e && e.status === 404)) return;   // 서버에 길이 없음 · 서버 오류 → 카드를 숨긴 채 끝
        st = null;   // 404 '등록한 사장님 기기가 아니에요' = 아직 번호 없음 → 보임
      }
    }
    if (st && st.biz_ready === true) bizOn = true;
    css();
    card.innerHTML = headHtml();
    card.classList.remove('hidden');
    if (st && st.phone_verified) badge(true);
    $('smsOpen').onclick = () => ($('smsBody').classList.contains('hidden') ? openPanel({ scroll: false }) : closePanel());
    window.NHSms.ready = true;
    document.dispatchEvent(new CustomEvent('nh:sms-ready'));   // 초대 카드(lib/invite-panel.js)가 기다림
    // 1분 체험 끝의 [번호 인증하고 테스트 매장으로 계속 ›] = /owner?phone=1 → 판을 열고(가게 이름 · 골목 · 업종이 실려 오면 칸에) 주소에서 지움
    const sp = new URLSearchParams(location.search);
    if (sp.get('phone') === '1') {
      openPanel({ shop: sp.get('shop') || '' });
      ['phone', 'shop', 'area', 'industry'].forEach((k) => sp.delete(k));
      try { history.replaceState(null, '', location.pathname + (sp.toString() ? `?${sp}` : '') + location.hash); } catch { /* 주소 그대로 */ }
    }
  }

  window.NHSms = { ready: false, open: openPanel, verified: () => !!(st && st.phone_verified), lit: litNote, hint: hintNote };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
