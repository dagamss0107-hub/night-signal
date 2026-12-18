// 체험 입구(/try · QR 도착지) — 휴대폰마다 성수 가게 1곳을 받아 v2 신호를 보고 [엽니다]를 눌러 보는 화면
// 처음 열면 POST /api/try {device} → {ok, store, signal, hold_until, hold_sec, shared, lit, until_default, note}
// [엽니다] → POST /api/lights {device, store, until, kind:'trial'} → {ok, light, firstN, shared, mission}
// [다른 가게] → POST /api/try/swap {device}
// 허락 창(알림 · 위치) 0 · 설치 안내 띠 막음 · API 가 아직 없으면(404) 빈 상태 · ?mock=1 = 화면 틀 미리 보기(견본 값 · 서버에 안 씀)
(function () {
  const $ = (id) => document.getElementById(id);
  const { esc } = NH;
  const MINUS = '−';
  const VENUE = { lat: 37.544581, lng: 127.055961 };   // 성수역(지하철 시간표 좌표) — 거리는 이 화면에서만 셈
  const isMock = new URLSearchParams(location.search).get('mock') === '1';
  // 인증 판에서 넘어온 사람(/try?shop=가게 이름&area=골목 키&industry=업종 · 다 선택) — 이름 · 골목 · 업종은 이 화면 글에만 씀
  //   서버로 보내지 않음 · 읽은 뒤 주소 칸에서 지움(방문 기록 · 다른 곳으로 넘어갈 때 안 남게) · 체험 가게(성수 1곳)는 그대로(12/18 다감님 18:03)
  const FROM = (() => {
    const q = new URLSearchParams(location.search);
    const shop = String(q.get('shop') || '').trim().slice(0, 30); const area = String(q.get('area') || '').trim().slice(0, 20); const ind = String(q.get('industry') || '').trim().slice(0, 20);
    if (shop || area || ind) { ['shop', 'area', 'industry'].forEach((k) => q.delete(k)); try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '')); } catch { /* 그대로 */ } }
    return { shop, area, ind };
  })();
  // 번호 인증 판으로(뮤즈 창 · /owner?phone=1 이면 판이 저절로 열림 · 받은 이름 · 골목 · 업종을 그대로 넘기면 가게 칸을 채운 뒤 주소에서 지움)
  function verifyHref() {
    const q = new URLSearchParams({ phone: '1' });
    if (FROM.shop) q.set('shop', FROM.shop); if (FROM.area) q.set('area', FROM.area); if (FROM.ind) q.set('industry', FROM.ind);
    return '/owner?' + q.toString();
  }
  async function paintTestNote() {
    if (!FROM.shop && !FROM.area && !FROM.ind) return;
    let label = '';
    try { const t = await NH.loadTargets(); const hit = (t.targets || []).find((x) => x.key === FROM.area); label = hit ? hit.label : ''; } catch { /* 골목 이름 없이 */ }
    const indS = FROM.ind.replace(/음식점$|-간이주점$|전문점$/, '');
    const what = [label, indS].filter(Boolean).join(' · ');
    $('testNote').innerHTML = `${FROM.shop ? `<b>${esc(FROM.shop)}</b>${what ? `(${esc(what)})` : ''} 사장님 · ` : ''}번호 확인 없이 테스트 매장으로 써 보는 중이에요 · 체험은 성수 가게 한 곳으로 해요`;
  }

  // 설치 안내 띠를 띄우지 않음(체험은 설치를 권하지 않음)
  window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());

  // 화면 틀 미리 보기용 견본(?mock=1 일 때만 · 실제 가게 · 실제 값 아님)
  const MOCK = {
    ok: true, shared: false, lit: false, hold_sec: 600, until_default: '23:00', note: '체험은 초록 · 노랑 가게부터 나눠 드려요',
    store: { id: 'MOCK', nm: '예시 가게', br: '', sc: '백반/한정식', ind: '한식음식점', area: 'seongsu_stn', kind: 'food', lat: 37.5451, lng: 127.0565, onnuri: null, help: false },
    signal: {
      signal: 'green', headline: '오늘은 밤 11시까지 여세요', profit: 80000, close_h: 22, date: '2026-12-18', dow: '금',
      target: { key: 'seongsu_stn', label: '성수역' }, B: { label: '골목 평균 기준' }, I: { grey: false },
      lines: ['(예시) 평소 금요일 밤 한 시간 매출 줄', '(예시) 오늘 밤 골목 사람 줄', '(예시) 매출 × (1 − 재료비) − 연장 비용 = 남는 돈 줄'],
    },
  };

  function man(v) {
    if (v == null || !Number.isFinite(Number(v))) return '?';
    const t = Math.round(Math.abs(Number(v)) / 1000) / 10;
    const s = Number.isInteger(t) ? String(t) : t.toFixed(1);
    return `${Number(v) < 0 && t !== 0 ? MINUS : ''}${s}만`;
  }
  const manSigned = (v) => { const s = man(v); return Number(v) > 0 && s !== '0만' ? `+${s}` : s; };
  // '23:00' · '24:30' · '01:00' → '밤 11시' · '밤 12시 30분' · '새벽 1시'
  function hmWords(hm) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || ''));
    if (!m) return '';
    let h = Number(m[1]); const mm = Number(m[2]);
    if (h < 6) h += 24;
    const tail = mm ? ` ${mm}분` : '';
    if (h >= 25) return `새벽 ${h - 24}시${tail}`;
    if (h === 24) return `밤 12시${tail}`;
    if (h >= 21) return `밤 ${h - 12}시${tail}`;
    if (h >= 18) return `저녁 ${h - 12}시${tail}`;
    if (h >= 12) return `오후 ${h === 12 ? 12 : h - 12}시${tail}`;
    return `오전 ${h}시${tail}`;
  }
  function distM(a, b) {
    const R = 6371000, r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const SIG = {
    green: { cls: 'go', name: '초록', lamp: '.g' }, yellow: { cls: 'wait', name: '노랑', lamp: '.y' },
    red: { cls: 'stop', name: '빨강', lamp: '.r' }, grey: { cls: 'grey', name: '회색', lamp: null },
  };

  // ══ 새 판(?skin=v2 · 다감님이 통과시킨 사장님 화면과 같은 문법) — 값 · 흐름은 그대로 · 보이는 글과 자리만 ══
  const V2 = document.documentElement.getAttribute('data-skin') === 'v2';
  const SHOP_KO = { 한식음식점: '한식집', 중식음식점: '중식집', 일식음식점: '일식집', 양식음식점: '양식집', 제과점: '제과점', 패스트푸드점: '패스트푸드점', 치킨전문점: '치킨집', 분식전문점: '분식집', '호프-간이주점': '호프집', '커피-음료': '카페' };
  // 108,416 → '10만 8천 원'(man() 과 같은 천 원 단위 반올림)
  function wonKo(v) {
    const k = Math.round(Math.abs(Number(v)) / 1000); const m = Math.floor(k / 10); const c = k % 10;
    return `${m ? `${m.toLocaleString('ko-KR')}만` : ''}${m && c ? ' ' : ''}${c ? `${c}천` : ''}${!m && !c ? '0' : ''} 원`;
  }
  const nearHref = () => `/near?at=venue&store=${encodeURIComponent((cur && cur.store && cur.store.id) || '')}`;
  function v2Init() {
    const b = document.querySelector('.tc-b'); const a2 = document.querySelector('.tc-a2');
    b.insertAdjacentHTML('afterbegin', '<div class="v2pic" aria-hidden="true"><img class="off" data-src="/media/owner-off.jpg" alt=""><img class="on" data-src="/media/owner-on.jpg" alt=""></div><p class="v2cap">Meta AI로 만든 그림</p>');
    $('hero').prepend($('leadQ')); $('leadQ').textContent = '체험할 가게를 고르고 있어요';
    $('headline').insertAdjacentHTML('afterend', '<p id="v2sub"></p>');
    $('hero').insertAdjacentHTML('beforeend', '<div class="litsay" id="litSay" role="status"></div><div class="duo" id="duo"></div>');
    a2.prepend($('done'), $('empty'), $('why'), $('shop'), $('testNote'));   // 근거 · 가게 · 안내 글은 첫 화면 아래로
    $('why').querySelector('summary').textContent = '이렇게 셈했어요';
    $('demoBand').textContent = '체험 화면, 시연 데이터';
    if (window.NHLamp) window.NHLamp.first();
    const bar = document.querySelector('header.bar'); const fit = () => document.documentElement.style.setProperty('--hdr', `${Math.round(bar.getBoundingClientRect().bottom + window.scrollY)}px`);
    fit(); setTimeout(fit, 300);   // 시연 줄이 아래로 옮겨 간 뒤 한 번 더
  }
  function v2Render(r) {
    const s = r.store || {}; const d = r.signal || {}; const B = d.B || {};
    const nm = [s.nm, s.br].filter(Boolean).join(' ') || '이 가게';
    $('leadQ').innerHTML = `오늘 밤은 <b>${esc(nm)}</b> 사장님이에요`;
    const kind = B.source === 'food_total' ? '음식점' : SHOP_KO[s.ind || d.industry] || '음식점'; const lab = (d.target && d.target.label) || '이 골목';
    const grey = !d.signal || d.signal === 'grey' || d.profit == null;
    $('v2sub').innerHTML = grey ? `<span class="w">${esc(d.grey_reason || (d.lines && d.lines[2]) || '자료가 준비되면 예상 금액을 보여 드려요')}</span>`
      : `<span class="k">한 시간 더 열면 예상</span><b>${Number(d.profit) < 0 ? MINUS : '+'}${wonKo(d.profit)}</b><span class="w">${esc(lab)} ${kind} 평균으로 어림했어요</span>`;
    const pm = /([+−-])\s?(\d+)%/.exec(String(d.diff_line || ''));
    const people = !d.I || d.I.mode !== 'forecast' ? `평소 ${d.dow || '금'}요일 기준이에요` : pm ? `평소 ${d.dow}요일보다 ${pm[2]}% ${pm[1] === '+' ? '많아요' : '적어요'}` : `평소 ${d.dow}요일과 비슷해요`;
    const rows = [['오늘 밤 골목 사람', people]];
    if (B.value) rows.push(['평소 밤 한 시간 매출', wonKo(B.value)]);
    $('duo').innerHTML = rows.map(([a, b]) => `<div><span>${esc(a)}</span><strong>${esc(b)}</strong></div>`).join('');
    if (!lit) { $('openBtn').textContent = d.signal === 'green' ? '오늘 밤 열게요' : '그래도 열게요'; $('ctaNote').textContent = ''; $('swapBtn').textContent = '다른 가게로 해 보기'; }
  }
  // 켜짐 표시는 <html> 에 · 방금 누른 때만 깜빡 · 이미 켜 둔 가게로 들어온 때는 켜진 그림 그대로
  function v2Done(until, fresh) {
    const root = document.documentElement; const s = (cur && cur.store) || {};
    $('litSay').innerHTML = `<p class="t">불이 켜졌어요</p><p>${esc([s.nm, s.br].filter(Boolean).join(' '))}, ${esc(hmWords(until))}까지 켜져요. 이 골목 알림을 켠 손님이 계시면 알려 드려요.</p>`;
    const li = document.querySelectorAll('#done .feats li span');   // 되는 것 넷 — 새 판 단추 이름과 읽는 말로
    ['한 시간 더 열면 남는지, 셈한 근거까지 보여 드려요', '[오늘 밤 열게요]를 누르면 손님 지도에 불이 켜져요', '상인회가 정한 날에 골목이 같이 열어요 <a class="more" href="/alley">골목 약속 보기 ›</a>', '저녁 6시에 오늘 밤 신호를 알림으로 받아요'].forEach((h, i) => { if (li[i]) li[i].innerHTML = h; });
    root.classList.add('lit'); if (window.NHLamp) window.NHLamp.load(); if (fresh && window.NHLamp) window.NHLamp.lit();
    $('openBtn').textContent = '지도에서 내 체험 불 보기'; $('openBtn').removeAttribute('aria-disabled');
    $('ctaNote').innerHTML = `<a href="/alley">골목 약속 보기</a><a href="${esc(verifyHref())}">내 가게로 시작하기</a>`;
    window.scrollTo(0, 0);
  }

  let cur = null;      // 지금 받은 답(/api/try)
  let lit = false;     // 이 휴대폰이 불을 켰는지
  let busy = false;

  function headHtml(d) {
    if (d.signal === 'grey') return '오늘 밤 신호를<br><em>계산 못 해요</em>';
    let t = esc(d.headline || '');
    t = t.replace(/^(오늘은|평소대로) /, '$1<br>');
    t = t.replace(/((?:밤|새벽|저녁) \d+시(?: \d+분)?(?:까지|에))/, '<em>$1</em>');
    if (d.signal === 'red') t = t.replace('연장하지 마세요', '<em>연장하지 마세요</em>');
    return t;
  }
  const untilOf = (r) => r.until_default || (r.signal && Number.isFinite(r.signal.close_h) ? `${String((r.signal.close_h + 1) % 24).padStart(2, '0')}:00` : '23:00');

  function render(r) {
    cur = r;
    $('empty').classList.add('hidden');
    $('shop').classList.remove('hidden'); $('hero').classList.remove('hidden');
    const s = r.store || {};
    const d = r.signal || null;
    // 가게 카드: 상호 · 업종 · 거리(성수역에서 직선) · 칩
    $('nm').textContent = [s.nm, s.br].filter(Boolean).join(' ') || '가게';
    const dist = s.lat != null && s.lng != null ? distM(VENUE, s) : null;
    const isBar = s.kind === 'bar' || !!s.bar_hint;
    $('kind').textContent = [s.sc || s.ind, isBar ? '술집' : null, dist != null ? `성수역에서 직선 ${Math.round(dist / 10) * 10}m` : null].filter(Boolean).join(' · ');
    const chips = ['<span class="pill trial-t">체험</span>'];
    if (isBar) chips.push('<span class="pill bar-t">술집</span>');
    if (s.onnuri === 'match' || s.onnuri === true) chips.push('<span class="pill onnuri" title="온누리 공식 명단과 이름 · 주소가 맞아요 · 결제 전 가게에 확인">온누리</span>');
    else if (s.onnuri === 'owner') chips.push('<span class="pill onnuri owner">온누리 · 사장님 표시</span>');
    if (s.help) chips.push('<span class="pill help-t">응원 골목</span>');
    if (r.shared) chips.push('<span class="pill">같이 체험</span>');
    $('chips').innerHTML = chips.join('');
    $('barWarn').classList.toggle('hidden', !isBar);

    // 신호(서버 값 그대로 · 화면에서 다시 셈하지 않음)
    const sg = SIG[d && d.signal] || SIG.grey;
    document.body.className = sg.cls;
    document.querySelectorAll('#lamp i').forEach((i) => i.classList.remove('on'));
    if (sg.lamp) $('lamp').querySelector(sg.lamp).classList.add('on');
    $('lamp').setAttribute('aria-label', `오늘 밤 신호 ${sg.name}`);
    if (d) {
      $('headline').innerHTML = headHtml(d);
      const grey = d.signal === 'grey' || d.profit == null;
      $('bignum').classList.toggle('hidden', grey);
      $('greyline').classList.toggle('hidden', !grey);
      if (grey) $('greyline').textContent = d.grey_reason || (d.lines && d.lines[2]) || '';
      else $('profit').textContent = `${manSigned(d.profit)} 원`;
      const tags = [`<span class="pill sig"><span class="dot"></span>${esc(sg.name)}${d.date ? ` · ${esc(NH.md(d.date))} 밤` : ''}</span>`];
      if (d.target && d.target.label) tags.push(`<span class="pill">${esc(d.target.label)}</span>`);
      if (d.B && d.B.label) tags.push(`<span class="pill base-t">${esc(d.B.label)}</span>`);
      if (d.I && d.I.grey && d.I.label) tags.push(`<span class="pill grey-t">${esc(d.I.label)}</span>`);
      $('tags').innerHTML = tags.join('');
      const L = (d.lines || []).filter(Boolean).slice(0, 3);
      $('lines').innerHTML = L.map((t) => `<li>${esc(t)}</li>`).join('');
      $('why').classList.toggle('hidden', !L.length);
    } else {
      $('headline').innerHTML = '신호를 계산하지 못했어요';
      $('bignum').classList.add('hidden'); $('greyline').classList.add('hidden'); $('tags').innerHTML = ''; $('why').classList.add('hidden');
    }
    $('note').textContent = `${r.note || '체험은 초록 · 노랑 가게부터 나눠 드려요'} · 골목 평균만 보면 빨강이 더 많아요`;

    // 단추
    const until = untilOf(r);
    $('cta').classList.remove('hidden');
    lit = !!r.lit;
    if (lit) paintDone(null);
    else {
      $('done').classList.add('hidden');
      $('openBtn').className = 'btn'; $('openBtn').disabled = false; $('openBtn').removeAttribute('aria-disabled');
      $('openBtn').parentElement.classList.remove('one');
      $('openBtn').innerHTML = `엽니다 <small>· ${esc(hmWords(until))}까지</small>`;
      $('swapBtn').disabled = false; $('swapBtn').classList.remove('hidden');
      $('ctaNote').textContent = r.shared ? '이 가게는 다른 분과 같이 켜요 · 누르면 손님 지도와 무대에 다시 번져요' : '누르면 손님 지도와 무대 화면에 이 가게 불이 켜져요';
    }
    if (V2) v2Render(r);
    if (V2 && window.NHLamp) window.NHLamp.later();   // 신호가 뜬 뒤 한가할 때 간판 그림을 받음
  }

  // 켠 뒤: 처음 켠 불 줄 + 손님 지도에서 내 불 보기(주소로만 들어온 사람도 알게 · 무대 안내는 작게 · 12/18 J4)
  function paintDone(res) {
    const r = cur; const s = r.store || {};
    const until = (res && res.light && res.light.until) || untilOf(r);
    const shared = !!((res && res.shared) || r.shared);
    const fn = Number(res && (res.firstN ?? (res.light && res.light.flags && res.light.flags.firstN)));
    const first = fn >= 1 && fn <= 3 ? `처음 켠 불이라 더 밝게 켜졌어요(${fn}/3)` : '';
    const head = shared ? '이 가게는 다른 분과 같이 켜요 · 손님 지도에 다시 번져요' : (first || '불이 켜졌어요');
    $('done').innerHTML = `<b>${esc(head)}</b><span>손님 지도에 ${esc([s.nm, s.br].filter(Boolean).join(' '))} 불이 ${esc(hmWords(until))}까지 켜졌어요</span>`
      // 어떤 기능이 있나 한눈에 + 다음 단추(12/18 다감님 18:03 · 인증 못 한 사람도 테스트 매장으로 둘러보게)
      + `<div class="feats"><h3>밤장사 신호등에서 되는 것</h3><ol>`
      + `<li><i aria-hidden="true">1</i><span>오늘 밤 신호와 근거 세 줄 — 한 시간 더 열면 남는지</span></li>`
      + `<li><i aria-hidden="true">2</i><span>[엽니다] → 손님 지도에 내 가게 불이 켜져요</span></li>`
      + `<li><i aria-hidden="true">3</i><span>골목 약속 — 상인회가 정한 '같이 여는 날'에 참여 <a class="more" href="/alley">골목 약속 보기 ›</a></span></li>`
      + `<li><i aria-hidden="true">4</i><span>저녁 6시 알림으로 오늘 밤 신호 받기 · 시연 문자도 한 번</span></li></ol></div>`
      + `<div class="next2"><a class="btn lampb go" href="/near?at=venue&store=${encodeURIComponent(s.id || '')}">지도에서 내 체험 불 보기 ›</a><a class="btn ghost" href="${esc(verifyHref())}">번호 확인하고 테스트 매장으로 계속 ›</a></div>`
      + `<small class="stage-note">현장 발표 무대 화면의 서울 밤 지도에도 같이 켜져요</small>`
      + '<div id="fbMount"></div>';   // 한마디 남기기(12/18 J28 · 받는 곳이 없거나 도구 길이면 안 그림)
    $('done').classList.remove('hidden');
    if (window.NHFeedback) window.NHFeedback.mount($('fbMount'), { page: '/try' });
    $('openBtn').className = 'btn done-b'; $('openBtn').disabled = false; $('openBtn').setAttribute('aria-disabled', 'true');
    $('openBtn').parentElement.classList.add('one');
    $('openBtn').innerHTML = `켰어요 <small>· ${esc(hmWords(until))}까지</small>`;
    $('swapBtn').classList.add('hidden');
    $('ctaNote').textContent = '체험 불은 보라 점으로 보여요 · 12/19 13:00에 지워요';
    if (V2) v2Done(until, !!res); else $('done').scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function showEmpty(title, msg, retry) {
    $('shop').classList.add('hidden'); $('hero').classList.add('hidden'); $('cta').classList.add('hidden'); $('done').classList.add('hidden');
    const el = $('empty');
    el.innerHTML = `<b>${esc(title)}</b><span>${esc(msg)}</span>${retry ? '<button class="btn ghost" id="retryBtn" type="button">다시 받아 보기</button>' : ''}<div class="linkrow" style="justify-content:center;margin-top:8px"><a href="/near?at=venue">손님 지도 보기 ›</a></div>`;
    el.classList.remove('hidden');
    if (retry) $('retryBtn').onclick = () => load('/api/try');
  }

  async function load(url) {
    if (busy) return;
    busy = true;
    try {
      const r = isMock ? MOCK : await NH.post(url, { device: NH.device() });
      if (!r || r.ok === false || !r.store) showEmpty('지금은 나눠 드릴 가게가 없어요', '잠시 뒤 다시 눌러 주세요', true);
      else render(r);
    } catch (e) {
      if (e.status === 404) showEmpty('체험 준비 중이에요', '체험 가게를 나눠 주는 기능이 아직 열리지 않았어요 · 잠시 뒤 다시 열어 주세요', true);
      else if (e.status === 409 && cur) { $('ctaNote').textContent = e.message; }
      else if (e.status === 409) showEmpty('지금은 나눠 드릴 가게가 없어요', e.message, true);
      else showEmpty('연결이 끊겼어요', `${e.message} · 와이파이 · 데이터를 확인하고 다시 눌러 주세요`, true);
    } finally { busy = false; }
  }

  async function openNow() {
    if (V2 && window.NHLamp && window.NHLamp.busy()) return;   // 켜지는 동안 두 번 누름은 흘려보냄
    if (V2 && lit && cur) { location.href = nearHref(); return; }   // 새 판: 켠 뒤 같은 단추 = [지도에서 내 체험 불 보기]
    if (!cur || lit || busy) return;
    if (isMock) { lit = true; paintDone({ firstN: 1, shared: false }); return; }
    busy = true;
    $('openBtn').disabled = true;
    try {
      const res = await NH.post('/api/lights', { device: NH.device(), store: cur.store.id, until: untilOf(cur), kind: 'trial' });
      lit = true;
      if (!V2) { try { if (navigator.vibrate) navigator.vibrate(30); } catch { /* 진동 없음 */ } }
      paintDone(res);
    } catch (e) {
      $('openBtn').disabled = false;
      $('ctaNote').textContent = e.status === 404 ? '불 켜기 기능이 아직 열리지 않았어요 · 잠시 뒤 다시 눌러 주세요' : `불을 켜지 못했어요 · ${e.message}`;
    } finally { busy = false; }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (V2) v2Init();
    if (isMock) $('demoBand').textContent = '화면 틀 미리 보기 · 예시 값(실제 가게 아님)';
    $('openBtn').addEventListener('click', openNow);
    $('swapBtn').addEventListener('click', () => { if (!lit) load('/api/try/swap'); });
    NH.config().catch(() => null);
    paintTestNote();
    load('/api/try');
  });
})();
