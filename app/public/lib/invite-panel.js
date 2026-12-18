// 사장님 화면 · 옆 가게 사장님 초대(12/18 J31 · 다감님 "상권 내의 사장님들끼리 연계도 되고, 초대 기능으로 혜택도" · "고객이 많을수록 사장님들은 저절로 쓰게 되는 구조")
//   ① 초대 카드: 번호 확인된 테스트 매장만 — [초대 링크 보내기](휴대폰 공유 창 → 안 되면 링크 복사) · 확인 전이면 인증 판 여는 한 줄
//   ② 숫자 두 줄(서버가 실제로 센 것만): 내 초대로 들어온 분 · 번호 확인한 가게 / 우리 골목 지금 n곳 · m곳 더 켜지면 골목 빛 다음 단계
//   ③ 초대받고 들어온 사장님(?inv=): 위쪽 띠 → 초대 열쇠는 이 탭(sessionStorage)에만 → 번호 확인을 마친 순간 accept 한 번 → 주소에서 inv 지움
//   ④ 손님이 많을수록: 신호 카드 아래 "오늘 손님 지도를 연 분 n명"(0 이면 숨김)
//   서버 = app/routes/invite.mjs(음원 창) — 꼴이 굳으면 아래 API 칸 이름만 맞춤 · 길이 없으면('없는 API') 모두 숨김
//   촬영 · 장표 · 점검 길(nh.guide.seen = 'all' · ?noguide=1)에서는 그리지 않음 · [엽니다] 띠 · 촬영 도구가 누르는 곳은 건드리지 않음
(function () {
  const $ = (id) => document.getElementById(id);
  const NH = window.NH; if (!NH) return;
  const { esc } = NH;
  const Q = new URLSearchParams(location.search);
  const off = () => { if (Q.has('noguide')) return true; try { return localStorage.getItem('nh.guide.seen') === 'all'; } catch { return false; } };
  const noApi = (e) => !!(e && e.status === 404 && e.body && e.body.error === '없는 API');
  // 서버 꼴(12/18 19:0x 음원 창이 굳힘)
  const API = {
    link: () => NH.post('/api/invite', { kind: 'owner', device: NH.device() }),                       // → {ok, kind, code, url, area} · 번호 확인 전 403 why 'phone_required'
    stats: () => NH.get(`/api/invite/stats?device=${encodeURIComponent(NH.device())}`),                 // → {ok, code, visits, owners, area, lit, next:{step, need}}
    accept: (code) => NH.post('/api/invite/accept', { device: NH.device(), code }),                     // → {ok, counted}
    visit: () => NH.get('/api/visit/today'),                                                           // → {ok, near_devices, all_devices}
  };
  // 골목 키 → 이름(화면이 이미 받는 /api/targets)
  async function areaLabel(key) {
    if (!key) return '';
    try { const t = (await NH.loadTargets()).targets || []; const f = t.find((x) => x.key === key); return f ? f.label : ''; } catch { return ''; }
  }
  let card = null; let linkCache = null; let apiOff = false;

  function css() {
    if ($('invCss')) return;
    const s = document.createElement('style'); s.id = 'invCss';
    s.textContent = `
      #inviteCard .ihead { display: grid; gap: 4px; }
      #inviteCard .ihead b { font-size: 17px; font-weight: 800; line-height: 1.35; word-break: keep-all; }
      #inviteCard .ihead small { font-size: 15px; color: var(--sub); line-height: 1.45; word-break: keep-all; }
      #inviteCard .ibtns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
      #inviteCard .ibtns .btn { width: auto; flex: 1 1 auto; }
      #inviteCard .ilink { margin-top: 10px; display: grid; gap: 6px; }
      #inviteCard .in2 { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
      #inviteCard .inums { margin-top: 14px; display: grid; gap: 6px; }
      #inviteCard .inums p { font-size: 15px; line-height: 1.5; word-break: keep-all; }
      #inviteCard .inums b { font-weight: 800; color: var(--text); }
      #inviteCard .tiny { margin-top: 8px; word-break: keep-all; }
      #inviteCard .lnk, .invband .lnk { min-height: var(--tap); padding: 0; background: none; border: 0; font: inherit; font-size: 15px; font-weight: 750; color: var(--lamp-ink); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
      .invband { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin: 0 0 12px; padding: 10px 14px; border-radius: 14px; background: rgba(255, 181, 71, .12); border: 1px solid color-mix(in srgb, var(--lamp) 45%, transparent); font-size: 15px; font-weight: 700; line-height: 1.45; word-break: keep-all; }
      .visitline { margin: 0; padding: 0 20px 14px; font-size: 15px; font-weight: 700; color: var(--sub); word-break: keep-all; }
      .visitline b { color: var(--text); }
    `;
    document.head.appendChild(s);
  }

  // ── ③ 초대받고 들어온 사장님 ──
  function invCode() {
    const fromUrl = (Q.get('inv') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
    try { if (fromUrl) sessionStorage.setItem('nh.inv', fromUrl); return fromUrl || sessionStorage.getItem('nh.inv') || ''; } catch { return fromUrl; }
  }
  function dropInv() {
    try { sessionStorage.removeItem('nh.inv'); } catch { /* 이 탭만 */ }
    const sp = new URLSearchParams(location.search);
    if (sp.has('inv')) { sp.delete('inv'); try { history.replaceState(null, '', location.pathname + (sp.toString() ? `?${sp}` : '') + location.hash); } catch { /* 주소 그대로 */ } }
  }
  function band() {
    const wrap = document.querySelector('main.wrap'); if (!wrap || $('invBand')) return;
    const el = document.createElement('div'); el.className = 'invband'; el.id = 'invBand'; el.setAttribute('role', 'status');
    el.innerHTML = '<span>옆 가게 사장님이 초대했어요. 번호를 확인하고 같이 켜 보세요</span><button class="lnk hidden" type="button" id="invBandBtn">번호 확인하기 ›</button>';
    wrap.prepend(el);
    const b = $('invBandBtn');
    const on = () => { if (window.NHSms && window.NHSms.ready) { b.classList.remove('hidden'); b.onclick = () => window.NHSms.open(); } };
    on(); document.addEventListener('nh:sms-ready', on, { once: true });
  }
  async function accept(code) {
    try {
      await API.accept(code);
      const el = $('invBand'); if (el) el.innerHTML = '<span>초대를 받아 같이 켰어요. 이제 옆 가게도 초대해 보세요</span>';
    } catch (e) {
      const el = $('invBand');
      if (el && e && !noApi(e)) el.innerHTML = `<span>${esc(e.status === 400 ? '초대 링크가 맞지 않아 초대 숫자에는 들어가지 않았어요. 번호 확인은 끝났어요' : (e.message || '초대를 받지 못했어요'))}</span>`;   // 꼴 틀린 링크는 쉬운 말로 · 그 밖은 서버 글 그대로
    }
    dropInv();
    paintCard();
  }

  // ── ① · ② 초대 카드 ──
  const verified = () => !!(window.NHSms && typeof window.NHSms.verified === 'function' && window.NHSms.verified());
  function shareText(url, label) { return `밤장사 신호등이에요. ${label ? `${label} ` : ''}사장님이 초대했어요. 오늘 밤 한 시간 더 열면 남는지 같이 봐요 ${url}`; }
  async function getLink() {
    if (linkCache) return linkCache;
    const r = await API.link();
    if (!r || !r.url) throw new Error('초대 링크를 만들지 못했어요');
    linkCache = { url: r.url, label: await areaLabel(r.area || (profileArea())) };
    return linkCache;
  }
  const profileArea = () => { try { const p = NH.mem.get('owner', null); return p && p.target ? p.target : ''; } catch { return ''; } };
  // 링크 칸은 늘 보여 둠(공유 창이 없거나 막혀도 길게 눌러 복사할 수 있게) + [링크 복사]
  function showLink(L, msg) {
    $('invOut').innerHTML = `${msg ? `<div class="result ok">${esc(msg)}</div>` : ''}
      <div class="ilink"><label class="tiny" for="invLink">초대 링크</label><div class="in2"><input class="inp" id="invLink" readonly value="${esc(L.url)}"><button class="btn ghost sm" type="button" id="invCopy">링크 복사</button></div></div>`;
    $('invCopy').onclick = async () => {
      const text = shareText(L.url, L.label);
      try { await navigator.clipboard.writeText(text); $('invCopy').textContent = '복사했어요'; }
      catch { const i = $('invLink'); i.focus(); i.select(); $('invCopy').textContent = '길게 눌러 복사'; }
    };
  }
  async function send() {
    const b = $('invSend');
    b.disabled = true; const label = b.textContent; b.textContent = '링크 만드는 중…';
    try {
      const L = await getLink();
      showLink(L, '');
      b.disabled = false; b.textContent = label;
      if (navigator.share) {
        try { await navigator.share({ title: '밤장사 신호등 초대', text: shareText(L.url, L.label) }); showLink(L, '초대 링크를 보냈어요. 받은 사장님이 번호를 확인하면 숫자가 올라가요'); }
        catch (e) { if (!(e && e.name === 'AbortError')) showLink(L, ''); }
      } else showLink(L, '휴대폰 공유 창이 없는 화면이에요. [링크 복사]로 카톡이나 문자에 붙여 보내 주세요');
      stats();
    } catch (e) {
      $('invOut').innerHTML = `<div class="result">${esc((e && e.message) || '초대 링크를 만들지 못했어요')}</div>`;
      if (e && e.body && e.body.why === 'phone_required' && window.NHSms) window.NHSms.open({ reason: 'phone_required', message: e.message });
      b.disabled = false; b.textContent = label;
    }
  }
  async function stats() {
    const box = $('invNums'); if (!box) return;
    try {
      const r = await API.stats();
      const a = Number(r.visits) || 0; const v = Number(r.owners) || 0;
      const n = Number(r.lit); const need = Number(r.next && r.next.need);
      const lab = (await areaLabel(r.area)) || '우리 골목';
      const rows = [a > 0 ? `<p>내 초대로 <b>${a}명</b>이 들어왔고, <b>${v}곳</b>이 번호를 확인했어요</p>` : `<p>아직 내 초대로 들어온 분이 없어요</p>`];
      if (Number.isFinite(n)) rows.push(`<p>${esc(lab)} ${n > 0 ? `지금 <b>${n}곳</b>이 켜져 있어요` : '아직 켠 가게가 없어요'}${Number.isFinite(need) && need > 0 ? `. <b>${need}곳</b> 더 켜지면 골목 빛이 한 단계 밝아져요` : Number.isFinite(need) ? '. 골목 빛이 가장 밝은 단계예요' : ''}</p>`);
      box.innerHTML = rows.join('');
    } catch (e) {
      if (noApi(e)) { apiOff = true; card.classList.add('hidden'); return; }
      box.innerHTML = '';
    }
  }
  function paintCard() {
    if (!card || apiOff) return;
    if (!(window.NHSms && window.NHSms.ready)) { card.classList.add('hidden'); return; }   // 번호 인증 판이 없는 판(서버 a26)이면 숨김
    if (!verified()) {
      card.innerHTML = `<div class="ihead"><b>옆 가게 사장님 초대</b><small>혼자 켜면 한 집, 같이 켜면 골목이에요</small></div>
        <p class="tiny" style="margin-top:10px">번호를 확인하면 옆 가게를 초대할 수 있어요. <button class="lnk" type="button" id="invVerify">번호 확인하기 ›</button></p>`;
      $('invVerify').onclick = () => window.NHSms.open();
      card.classList.remove('hidden');
      return;
    }
    card.innerHTML = `<div class="ihead"><b>옆 가게 사장님 초대</b><small>혼자 켜면 한 집, 같이 켜면 골목이에요. 옆 가게 사장님께 보내 보세요</small></div>
      <div class="ibtns"><button class="btn lampb" type="button" id="invSend">초대 링크 보내기</button></div>
      <div id="invOut" role="status" aria-live="polite" style="margin-top:10px"></div>
      <div class="inums" id="invNums"></div>
      <p class="tiny">같이 켜면 골목이 밝아져요. 켠 가게가 3곳, 5곳, 10곳이 될 때마다 손님 지도에서 우리 골목이 더 밝게 보여요</p>`;
    $('invSend').onclick = send;
    card.classList.remove('hidden');
    stats();
  }

  // ── ④ 오늘 손님 지도를 연 분 ──
  async function visit() {
    try {
      const r = await API.visit();
      const n = Number(r && (r.near_devices ?? r.near));
      if (!(n > 0)) return;
      const hero = $('hero'); if (!hero || $('visitLine')) return;
      const p = document.createElement('p'); p.className = 'visitline'; p.id = 'visitLine';
      p.innerHTML = `오늘 손님 지도를 연 분 <b>${n.toLocaleString('ko-KR')}명</b>`;
      hero.appendChild(p);
    } catch { /* 길 없음 · 실패 → 줄 없음 */ }
  }

  async function init() {
    if (off()) return;
    card = $('inviteCard');
    // 서버 판 a27 아래면 부르지 않음(없는 길을 불러 오류 줄이 남지 않게)
    try { const c = await NH.config(); const n = Number((String((c && c.version) || '').match(/\.a(\d+)$/) || [])[1]); if (!(n >= 27)) return; } catch { return; }
    css();
    visit();
    const code = invCode();
    if (code) band();
    // 번호 인증 판이 준비되면 카드를 그림 · 번호 확인을 마치면 다시 그림(+ 초대받은 사장님은 accept)
    const ready = () => paintCard();
    if (window.NHSms && window.NHSms.ready) ready(); else document.addEventListener('nh:sms-ready', ready, { once: true });
    document.addEventListener('nh:phone-verified', () => { const c2 = invCode(); if (c2) accept(c2); else paintCard(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
