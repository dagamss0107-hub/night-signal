// 사장님 오늘 밤(v2 · 12/15 B02) — 신호 V2(/api/signal) · 어두운 판(시안 mock-owner-night) · 알림 켜기(NH.pushOn) · 등록 끝 서버 저장
// 숫자는 화면에서 다시 셈하지 않아요: 신호 · 머리말 · 남는 돈 · 근거 줄 · 막차 · 라스트오더는 서버 값 그대로(글 꼴만 바꿈)
// 주소 칸(시험 · 시연 · 저장 안 함): ?store=상가업소번호 · ?area|target=골목 · ?industry=업종 · ?date=YYYY-MM-DD
//   · ?close= · ?staff= · ?wage= · ?util= · ?ingredient= · ?tables= · ?per_table=
// 내 가게 정보: 이 휴대폰(localStorage nh.owner) + 서버(POST /api/owner/profile · A07 전에는 404 → 조용히 넘김)
(function () {
  const $ = (id) => document.getElementById(id);
  const { esc, mem } = NH;
  const MINUS = '−';

  // ── 글 꼴(서버 app/lib/reasons.mjs 와 같은 꼴 · 셈이 아니라 보이는 글만) ──
  function man(v) {
    if (v == null || !Number.isFinite(Number(v))) return '?';
    const t = Math.round(Math.abs(Number(v)) / 1000) / 10;
    const s = Number.isInteger(t) ? String(t) : t.toFixed(1);
    return `${Number(v) < 0 && t !== 0 ? MINUS : ''}${s}만`;
  }
  function manSigned(v) {
    const s = man(v);
    return Number(v) > 0 && s !== '0만' ? `+${s}` : s;
  }
  const won = (v) => `${Number(v) < 0 ? MINUS : ''}${Math.abs(Math.round(Number(v) || 0)).toLocaleString('ko-KR')}원`;
  function hourText(h) {
    const n = Number(h);
    if (!Number.isFinite(n)) return '?시';
    const hh = Math.floor(n);
    const mm = Math.round((n - hh) * 60);
    const tail = mm ? ` ${mm}분` : '';
    if (hh >= 25) return `새벽 ${hh - 24}시${tail}`;
    if (hh >= 21) return `밤 ${hh - 12}시${tail}`;
    if (hh >= 18) return `저녁 ${hh - 12}시${tail}`;
    if (hh >= 12) return `오후 ${hh === 12 ? 12 : hh - 12}시${tail}`;
    if (hh >= 6) return `오전 ${hh}시${tail}`;
    return `새벽 ${hh}시${tail}`;
  }
  // 22 → '밤 10시~11시'
  function rangeText(h) {
    const a = hourText(h); const b = hourText(h + 1);
    const pa = a.split(' ')[0]; const pb = b.split(' ')[0];
    return `${a}~${pa === pb ? b.slice(pb.length + 1) : b}`;
  }
  const IND_SHORT = {
    한식음식점: '한식', 중식음식점: '중식', 일식음식점: '일식', 양식음식점: '양식', 제과점: '제과',
    패스트푸드점: '패스트푸드', 치킨전문점: '치킨', 분식전문점: '분식', '호프-간이주점': '호프', '커피-음료': '카페',
  };
  const indShort = (ind) => IND_SHORT[ind] || '외식';
  // ══ 새 판(?skin=v2 · 12/18 다감님이 통과시킨 사장님 화면 = inbox/muse/design-review/02-owner.html) ══
  //   셈 · 흐름 · 부르는 길은 그대로 · 보이는 글과 자리만 다름(V2 가 아니면 아래 v2… 는 하나도 안 돎)
  const V2 = document.documentElement.getAttribute('data-skin') === 'v2';
  const OPEN_TX = V2 ? '오늘 밤 열게요' : '엽니다';
  const SHOP_KO = { 한식음식점: '한식집', 중식음식점: '중식집', 일식음식점: '일식집', 양식음식점: '양식집', 제과점: '제과점', 패스트푸드점: '패스트푸드점', 치킨전문점: '치킨집', 분식전문점: '분식집', '호프-간이주점': '호프집', '커피-음료': '카페' };
  // 108,416 → '10만 8천 원'(man() 과 같은 천 원 단위 반올림 · 부호는 따로)
  function wonKo(v) {
    if (v == null || !Number.isFinite(Number(v))) return '?';
    const k = Math.round(Math.abs(Number(v)) / 1000); const m = Math.floor(k / 10); const c = k % 10;
    return `${m ? `${m.toLocaleString('ko-KR')}만` : ''}${m && c ? ' ' : ''}${c ? `${c}천` : ''}${!m && !c ? '0' : ''} 원`;
  }
  const signKo = (v) => { const s = wonKo(v); return s === '0 원' ? s : `${Number(v) < 0 ? MINUS : '+'}${s}`; };
  // 23,000 → '2만 3천 명' · 4,300 → '4,300명'
  function headsKo(n) {
    if (n < 10000) return `${(Math.round(n / 100) * 100).toLocaleString('ko-KR')}명`;
    const k = Math.round(n / 1000); const m = Math.floor(k / 10); const c = k % 10;
    return `${m}만${c ? ` ${c}천` : ''} 명`;
  }
  const moneyTx = (v) => (V2 ? wonKo(v) : `${man(v)} 원`);
  const hmOfMs = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(11, 16);

  const SIG = {
    green: { cls: 'go', name: '초록', lamp: '.g' },
    yellow: { cls: 'wait', name: '노랑', lamp: '.y' },
    red: { cls: 'stop', name: '빨강', lamp: '.r' },
    grey: { cls: 'grey', name: '회색', lamp: null },
  };
  // 등록 전 예시 = 사당1동 먹자골목 한식(기획안의 계산 예시 · 첫 시범 골목 · 가게 이름 없이 골목 · 업종 평균으로)
  const DEMO = { target: 'sadang1', industry: '한식음식점' };
  const DEFAULTS = { close: 22, staff: 2, wage: 25000, util: 10000, ing: 40.7, tables: null, per_table: null };   // 재료비 40.7% = 외식업 평균(농식품부 2025 외식업체 경영실태조사)
  const TABLE_MID = { '0~1': 1, '2~3': 2.5, '4~5': 4.5, '6+': 6 };
  const OWNER_KEYS = ['close', 'staff', 'wage', 'util', 'ingredient', 'tables', 'per_table'];

  // ── 선 아이콘 ──
  const IC = {
    people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2 .7 3 2.8 3 6"/></svg>',
    coin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7l3 10 3-8 2 6 2-6 3 8 3-10M3 11h18"/></svg>',
    bill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
    event: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a2 2 0 0 0 0 4v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4a2 2 0 0 0 0-4V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1z"/><path d="M14 4v14" stroke-dasharray="2 2.5"/></svg>',
    train: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l-2-4M15 21l2-4"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  };

  // ── 상태 ──
  const URLQ = new URLSearchParams(location.search);
  const urlStore = NH.q('store');
  const urlArea = NH.q('target');
  const urlInd = URLQ.get('industry');
  const urlPreview = !!(urlStore || urlArea || urlInd);
  let P = loadProfile();       // 내 가게(등록했으면)
  let last = null;              // 마지막 신호 응답
  let lit = 0;                  // 골목 오늘 불 켠 수
  let mine = false;             // 내 가게 불을 켰는지
  let targets = [];
  let allStores = null;
  let owner = null;             // GET /api/owner 답(등록한 기기만 · 없으면 null)
  let myLight = null;           // /api/lights 안의 내 가게 불(칩 · 처음 켠 불 줄)
  let firstNote = '';           // '처음 켠 불이라 더 밝게 켜졌어요(n/3)'
  let rested = false;           // 오늘은 쉬어요를 눌렀는지
  const mode = () => (urlPreview ? 'preview' : P ? 'mine' : 'demo');

  function loadProfile() {
    const p = mem.get('owner', null);
    if (p && (p.store || p.shop)) return p;
    const old = mem.get('profile', null); // 12/14 초안 꼴 → 한 번 옮김
    if (old && old.shop) {
      return {
        store: old.storeId || null, shop: old.shop, target: old.target, industry: old.industry || null, lat: old.lat ?? null, lng: old.lng ?? null,
        close: old.close ?? 22, staff: old.staff ?? 2, wage: old.wage ?? 25000, util: old.etc ?? 10000, ing: old.ing ?? 40.7,
        tables: null, per_table: null, alert: !!old.alert, serverSaved: false,
      };
    }
    return null;
  }
  function save() { if (P) mem.set('owner', P); }

  // ── 시작 ──
  async function init() {
    if (V2) v2Init();
    $('editBtn').addEventListener('click', () => openSetup(P && !urlPreview ? 2 : 1, { store: previewStore() }));
    $('menuBtn').addEventListener('click', () => $('myShop').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('previewBtn').addEventListener('click', onPreviewBtn);
    $('lightBtn').addEventListener('click', lightOn);
    // 번호 확인이 끝나면(lib/sms-panel.js 가 알림) 막혔던 [엽니다]를 이어서 켬 — 누르지 않고 확인만 한 때는 다음 할 일 한 줄(12/18 J54)
    document.addEventListener('nh:phone-verified', () => {
      const waiting = pendingLight && Date.now() - pendingLight < PENDING_MS;
      pendingLight = 0;
      if (waiting) { lightOn({ afterVerify: true }); return; }
      if (!mine && window.NHSms && window.NHSms.hint) window.NHSms.hint(`이제 [${OPEN_TX}]를 누르면 손님 지도에 내 가게 불이 켜져요`);
    });
    $('restBtn').addEventListener('click', restOn);
    $('alertSwitch').addEventListener('change', onAlertSwitch);
    $('sheetBg').addEventListener('click', () => closeSheet());
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* 알림 없이도 화면은 됨 */ });
    try { await NH.config(); } catch { /* 시계 차이 없이 */ }
    paintDemoBand().then(() => { if (V2) v2Head(); });
    paintAlertState();
    // '사장님이세요? 1분 등록' 주소(/owner/start) = 아직 등록 안 한 기기면 등록 판을 바로 엶(신호 계산을 기다리지 않음)
    if (location.pathname === '/owner/start' && !P && !urlPreview) openSetup(1);
    loadMissionRule();
    await run();
    await loadOwner();
    loadLights();
    setInterval(loadLights, 15000);
  }

  // ── 서버의 내 기록(GET /api/owner · 등록 전 · 미리 보기면 부르지 않음 · 404 는 조용히) ──
  async function loadOwner() {
    owner = null;
    if (mode() === 'mine' && P.serverSaved) {
      try { owner = await NH.get('/api/owner?device=' + encodeURIComponent(NH.device())); } catch { owner = null; }
    }
    if (owner && owner.tonight) {
      if (owner.tonight.decided === 'open') { mine = true; rested = false; }
      else if (owner.tonight.decided === 'rest') rested = true;
    }
    paintMission(owner && owner.mission);
    paintChips();
    if (mine) markDone(); else if (rested) markRest();
  }
  // 불 켜기 미션 규칙 카드: 규칙 숫자(처음 N번 · 주 N밤 · 요일)는 /api/legend 의 light-rules(firstN · weekStar params), 진행은 서버 답 mission{firstN, weekNights, star, starTonight}
  //   weekNights = 이번 주(월요일부터) 신호를 보고 정한 밤 수 — [엽니다] · [오늘은 쉬어요] 둘 다 셈(서버 lib/lights.mjs weekNights)
  //   등록 전 · 미리 보기(진행 값 없음)면 규칙만 보여 줌(숫자를 지어내지 않음)
  let missionRule = { maxNth: 3, nights: 5, days: ['fri', 'sat'] };   // 규칙을 못 받았을 때만 쓰는 값(light-rules.json v1 과 같음)
  let lastMission = null;
  const DAY_KO = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' };
  async function loadMissionRule() {
    try {
      const lg = await NH.get('/api/legend');
      const st = ((lg && (lg.rules || lg)).states) || [];
      const f = st.find((x) => x.id === 'firstN'), w = st.find((x) => x.id === 'weekStar');
      const maxNth = Number(f && f.params && f.params.maxNth), nights = Number(w && w.params && w.params.nights);
      const days = w && w.params && Array.isArray(w.params.days) ? w.params.days : null;
      missionRule = { maxNth: maxNth > 0 ? maxNth : missionRule.maxNth, nights: nights > 0 ? nights : missionRule.nights, days: days && days.length ? days : missionRule.days };
    } catch { /* 기본 규칙 값으로 */ }
    paintMission(lastMission);
  }
  function paintMission(m) {
    lastMission = m || null;
    const el = $('mission');
    const R = missionRule;
    const days = R.days.map((d) => DAY_KO[d] || d).join(V2 ? ', ' : ' · ');
    const has = !!m && Number.isFinite(Number(m.weekNights));
    const wn = has ? Math.max(0, Number(m.weekNights)) : 0;
    const wnShow = Math.min(R.nights, wn);
    const fn = has ? Math.max(0, Math.min(R.maxNth, Number(m.firstN) || 0)) : 0;
    const dots = (n, max) => `<span class="dots" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
    let s1, s2, s3;
    if (!has) {
      s1 = `가게를 등록하고 [${OPEN_TX}]를 누르면 세기 시작해요`;
      s2 = V2 ? '여는 날도 쉬는 날도, 신호를 보고 정하면 하룻밤으로 세어요' : '[엽니다] · [오늘은 쉬어요] 어느 쪽이든 신호를 보고 정한 밤을 세어요';
      s3 = `${R.nights}밤을 채운 주의 ${days} 밤에 불을 켜면 보여요`;
    } else {
      s1 = fn >= R.maxNth ? `처음 ${R.maxNth}번을 모두 켰어요` : fn > 0 ? `${fn}번 켰어요. 다음 ${R.maxNth - fn}번도 더 밝게 켜져요` : '아직 켠 밤이 없어요. 처음 켜는 불부터 더 밝아요';
      s2 = V2 ? `월요일부터 새로 세어요${wn < R.nights ? `. ${R.nights - wn}밤 남았어요` : ''}` : `[엽니다] · [오늘은 쉬어요] 둘 다 세어요 · 월요일부터 새로 세어요${wn < R.nights ? ` · ${R.nights - wn}밤 남았어요` : ''}`;
      s3 = m.starTonight ? (mine ? '채웠어요. 지금 내 불 옆에 별이 반짝여요' : `채웠어요. 오늘 밤 [${OPEN_TX}]를 누르면 별이 반짝여요`)
        : m.star ? `채웠어요. ${days} 밤에 켜면 별이 반짝여요` : `${R.nights}밤을 채운 주의 ${days} 밤에 불을 켜면 보여요`;
    }
    el.innerHTML = `<div class="mhead"><div class="h2">불 켜기 미션</div>${has ? `<span class="pill lamp${m.star ? ' star' : ''}">이번 주 ${wnShow}/${R.nights}</span>` : '<span class="pill">등록하면 세기 시작해요</span>'}</div>
      <div class="rule"><span class="n">1</span><div><b>처음 ${R.maxNth}번은 불이 더 밝게</b>${has ? `<span class="mrow">${dots(fn, R.maxNth)}<span>처음 켠 불 ${fn}/${R.maxNth}</span></span>` : ''}<small>${esc(s1)}</small></div></div>
      <div class="rule"><span class="n">2</span><div><b>이번 주 신호 보고 정한 밤 ${has ? `${wnShow}/${R.nights}` : `${R.nights}번`}</b>${has ? `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${R.nights}" aria-valuenow="${wnShow}" aria-label="이번 주 정한 밤"><span style="width:${Math.round((wnShow / R.nights) * 100)}%"></span></div>` : ''}<small>${esc(s2)}</small></div></div>
      <div class="rule"><span class="n">3</span><div><b>${R.nights}밤을 채우면 ${esc(days)} 밤에 반짝이는 불</b><small>${esc(s3)}</small></div></div>
      <p class="mnote">손님 지도에 그대로 보여요. <a href="/how#lights">불빛 읽는 법 ›</a></p>`;
    el.classList.remove('hidden');
  }
  // 칩(술집 · 온누리 · 응원 골목): 서버가 준 가게 줄 · 내 불의 값으로만(없으면 안 붙임)
  function paintChips() {
    const box = $('tags');
    box.querySelectorAll('[data-chip]').forEach((n) => n.remove());
    if (mode() === 'demo') return;
    const s = (owner && owner.store) || {};
    const f = (myLight && myLight.flags) || {};
    const kind = s.kind || (last && last.store && last.store.kind);
    const out = [];
    if (f.bar || kind === 'bar' || s.bar_hint) out.push('<span class="pill bar-t" data-chip title="손님 지도에 술집으로 보여요 · 청소년에게는 술을 팔지 않아요">술집</span>');
    const on = f.onnuri !== undefined && f.onnuri !== null ? f.onnuri : s.onnuri;
    if (on === 'match' || on === true) out.push('<span class="pill onnuri" data-chip title="온누리 공식 명단과 이름 · 주소가 맞아요 · 결제 전 가게에 확인">온누리</span>');
    else if (on === 'owner') out.push('<span class="pill onnuri owner" data-chip title="사장님 표시 · 확인 전">온누리 · 사장님 표시</span>');
    if (f.help || s.help) out.push('<span class="pill help-t" data-chip title="서울시 데이터로 고른 응원 골목 · 손님 지도에서 조금 더 밝게 보여요">응원 골목</span>');
    box.insertAdjacentHTML('beforeend', out.join(''));
  }

  async function paintDemoBand() {
    try {
      const c = await NH.config();
      const ad = c && c.demo && c.demo.on ? String(c.demo.anchor_demo || '') : '';
      if (!ad) return;
      const h = Number(ad.slice(11, 13)); const m = ad.slice(14, 16);
      const when = `${hourText(h).replace(/\s?\d+시$/, '')} ${h % 12 || 12}:${m}`;
      $('demoBand').textContent = V2 ? `시연 중이에요. 시계를 ${NH.md(ad.slice(0, 10))} ${when}에 맞췄어요` : `시연 · ${NH.md(ad.slice(0, 10))} ${when}부터 흐르는 시계`;
      $('demoBand').classList.remove('hidden');
    } catch { /* 띠 없이 */ }
  }

  // ── 신호 받기 ──
  function ownerParams(p, q) {
    const v = { close: p.close, staff: p.staff, wage: p.wage, util: p.util, ingredient: p.ing != null ? Number(p.ing) / 100 : null, tables: p.tables, per_table: p.per_table };
    for (const k of OWNER_KEYS) if (v[k] != null && v[k] !== '') q.set(k, String(v[k]));
  }
  function signalQuery() {
    const q = new URLSearchParams();
    if (urlPreview) {
      if (urlStore) q.set('store', urlStore);
      if (urlArea) q.set('area', urlArea);
      if (urlInd) q.set('industry', urlInd);
      for (const k of OWNER_KEYS) { const v = URLQ.get(k); if (v) q.set(k, v); }
    } else if (P) {
      // 목록에 없는 가게(직접 적음)는 서버 기록에 업종이 없어서 고른 업종을 같이 보냄(안 보내면 '외식 전체 평균'으로 셈 · 12/18 J7)
      if (P.serverSaved) { q.set('device', NH.device()); if (!P.store && P.industry) q.set('industry', P.industry); }
      else {
        if (P.store) q.set('store', P.store);
        else { q.set('area', P.target || DEMO.target); if (P.industry) q.set('industry', P.industry); }
        ownerParams(P, q);
      }
    } else {
      q.set('area', DEMO.target); q.set('industry', DEMO.industry);
    }
    const d = URLQ.get('date');
    if (d) q.set('date', d);
    return q.toString();
  }
  async function run() {
    const qs = signalQuery();
    try {
      const d = await NH.get('/api/signal?' + qs);
      last = d;
      mem.set('lastSignal', { q: qs, at: Date.now(), d });
      render(d);
    } catch (e) {
      // 서버가 내 기기를 모르면(초기화 등) 주소 칸 계산으로
      if (e.status === 404 && mode() === 'mine' && P.serverSaved) { P.serverSaved = false; save(); return run(); }
      const c = mem.get('lastSignal', null);
      if (c && c.q === qs && c.d) {
        last = c.d; render(c.d);
        toast('연결이 끊겼어요', `${hmOfMs(c.at)}에 받은 신호를 보여 드려요`);
        return;
      }
      document.body.className = 'grey is-owner';
      $('headline').textContent = '신호를 받지 못했어요';
      $('subline').textContent = e.status === 404 ? `${e.message} · 가게 설정에서 다시 골라 주세요` : `${e.message} · 잠시 뒤 새로고침해 주세요`;
    }
  }

  // ── 그리기 ──
  function headHtml(d) {
    if (d.signal === 'grey') return '오늘 밤 신호를<br><em>계산 못 해요</em>';
    let t = esc(d.headline || '');
    t = t.replace(/^(오늘은|평소대로) /, '$1<br>');
    t = t.replace(/((?:밤|새벽|저녁) \d+시(?: \d+분)?(?:까지|에))/, '<em>$1</em>');
    if (d.signal === 'red') t = t.replace('연장하지 마세요', '<em>연장하지 마세요</em>');
    return t;
  }
  function render(d) {
    const s = SIG[d.signal] || SIG.grey;
    document.body.className = `${s.cls} is-owner`;
    document.querySelectorAll('#lamp i').forEach((i) => i.classList.remove('on'));
    if (s.lamp) $('lamp').querySelector(s.lamp).classList.add('on');
    $('lamp').setAttribute('aria-label', `오늘 밤 신호 ${s.name}`);

    const m = mode();
    const nm = (d.store && d.store.nm) || (m === 'mine' && P.shop) || '예시 가게';
    $('shopName').textContent = nm;
    $('closeNote').textContent = `평소 ${hourText(d.close_h)} 마감`;
    const before18 = !d.fixed_at && NH.now() < Date.parse(`${d.date}T18:00:00+09:00`);
    $('sigPill').innerHTML = `<span class="sn">${esc(s.name)}</span><span class="sd"> · </span>${esc(NH.md(d.date))} 밤`;   // 나눈 까닭: 새 판(v2) 휴대폰에서 두 줄로 놓을 때 점만 남지 않게(보이는 글은 그대로)
    $('headline').innerHTML = headHtml(d);
    const p = d.profit;
    $('subline').innerHTML = d.signal === 'green' ? `한 시간 더 열면 약 <b>${manSigned(p)} 원</b> 남아요(대략)`
      : d.signal === 'yellow' ? `한 시간 더 열어도 남는 돈 <b>${manSigned(p)} 원</b> 안팎이에요(대략)`
        : d.signal === 'red' ? `한 시간 더 열면 약 <b>${man(-p)} 원</b> 모자라요(대략)`
          : esc(d.grey_reason || d.headline || '');

    // 딱지: 골목 · 업종 · 기준 · 회색(오늘 밤 사람 자료) · 미리 보기
    const tags = [];
    if (d.target && d.target.label) tags.push(`<span class="pill">${esc(d.target.label)}</span>`);
    tags.push(`<span class="pill">${esc(indShort(d.store && d.store.ind))}</span>`);
    if (d.B && d.B.label) tags.push(`<span class="pill base-t">${esc(d.B.label)}</span>`);
    if (d.I && d.I.grey) {
      const lab = d.I.label || `평소 ${d.dow}요일 기준`;
      tags.push(`<span class="pill grey-t">${esc(d.I.mode === 'none' ? `실시간 장소 없음 · ${lab}` : lab)}</span>`);
    }
    if (d.fixed_at) tags.push('<span class="pill">저녁 6시 신호 그대로</span>');
    else if (before18) tags.push('<span class="pill grey-t">6시 전 미리 보기</span>');
    $('tags').innerHTML = tags.join('');

    // 미리 보기 · 예시 안내
    const pv = $('previewBtn');
    $('previewRow').classList.toggle('hidden', m === 'mine');
    // 예시로 볼 때는 '내 가게로 시작하기'를 주 단추로(실제 사장님이 내 가게로 쓰는 화면으로 읽히게 · 12/18 J21)
    pv.className = m === 'demo' ? 'btn lampb sm' : 'btn ghost sm';
    if (m === 'demo') pv.textContent = '예시 가게로 보는 중 · 내 가게 1분 등록 ›';
    else if (m === 'preview') pv.textContent = P ? '미리 보기 · 내 가게로 돌아가기 ›' : '미리 보기 · 이 가게로 등록 ›';

    renderMoney(d);
    renderWhy(d); renderHours(d);

    // 단추
    const untilH = openUntilH(d);
    const until = hourText(untilH);
    const strong = d.signal === 'green' || d.signal === 'yellow';
    $('lightBtn').className = strong ? 'btn' : 'btn ghost';
    $('lightBtn').innerHTML = strong ? `엽니다 <small>· ${esc(until)}까지</small>` : '그래도 엽니다';
    // 예시 · 미리 보기에서는 [엽니다]가 등록 시트를 여니(lightOn) 글도 그대로 말함(J25 · 뮤즈 심사 M5)
    $('ctaNote').innerHTML = m === 'mine' ? `누르면 손님 지도에 ${esc(until)}까지 내 가게 불이 켜져요`
      : m === 'demo' ? '예시예요 · 내 가게를 등록하면 불이 켜져요' : '미리 보기예요 · 이 가게로 등록하면 불이 켜져요';
    $('restBtn').textContent = '오늘은 쉬어요';
    $('restBtn').classList.remove('on');
    $('notifMsg').textContent = notifText(d);
    paintChips();
    if (V2) v2Render(d);
    if (mine) markDone(); else if (rested) markRest();
    paintLit();
  }

  function renderMoney(d) {
    const grey = d.signal === 'grey' || d.E == null;
    $('moneyLabel').textContent = V2 ? '한 시간 더 열면 남는 돈' : `한 시간 더 열면 남는 돈 · ${rangeText(d.close_h)}`;
    if (grey) {
      $('profitBig').textContent = '계산 못 해요';
      $('mstack').innerHTML = '';
      $('rows').innerHTML = `<p class="grey-money">${esc((d.lines && d.lines[2]) || '자료가 준비되면 남는 돈을 계산해요')}</p>
        <div style="margin-top:12px"><button class="btn ghost sm" id="numsBtn">테이블 수 넣기 ›</button></div>`;
      $('numsBtn').onclick = () => openSetup(P && !urlPreview ? 2 : 1, { store: previewStore() });
      $('diff').textContent = d.diff_line ? `오늘 밤 사람 · ${d.diff_line}` : '';
      return;
    }
    const E = d.E;
    const after = d.calc && d.calc.after_ingredient != null ? d.calc.after_ingredient : null;
    const ing = after != null ? E - after : null;
    const cost = d.cost;
    const p = d.profit;
    $('profitBig').textContent = `${manSigned(p)} 원`;
    // 막대 = 예상 매출을 재료비 · 연장 비용 · 남는 돈으로 나눈 그림(모자라면 신호 색 칸 = 모자란 만큼)
    const a = Math.max(0, ing || 0); const c = Math.max(0, p >= 0 ? cost : E - a); const r = Math.abs(p);
    const tot = Math.max(1, a + c + r);
    const w = (x) => `${((x / tot) * 100).toFixed(1)}%`;
    $('mstack').innerHTML = `<span class="s-ing" style="width:${w(a)}"></span><span class="s-cost" style="width:${w(c)}"></span><span class="s-pro" style="width:${w(r)}"></span>`;
    $('rows').innerHTML = `
      <div class="row"><span><i class="sw" style="background:var(--sig)"></i>예상 매출${V2 ? ',' : ' ·'} ${esc(rangeText(d.close_h))}</span><b>${moneyTx(E)}</b></div>
      ${ing != null ? `<div class="row"><span><i class="sw" style="background:#8a93ad"></i>재료비 ${Math.round(d.ingredient * 1000) / 10}%${mode() === 'mine' ? '<button class="lnk" id="ingEdit" type="button">바꾸기</button>' : ''}</span><b>${MINUS}${moneyTx(ing)}</b></div>` : ''}
      <div class="row"><span><i class="sw" style="background:#5b6581"></i>${V2 ? '사람, 전기, 가스' : '사람 · 전기 · 가스'}</span><b>${MINUS}${moneyTx(cost)}</b></div>
      <div class="row total"><span>남는 돈</span><b>${V2 ? signKo(p) : `${manSigned(p)} 원`}</b></div>`;
    // 등록한 사장님은 재료비 줄에서 바로 상세 설정을 펼쳐 바꿈
    if ($('ingEdit')) $('ingEdit').onclick = () => openSetup(2, { adv: true });
    const dl = String(d.diff_line || '');
    const diffHtml = esc(dl).replace(/([+−]\d+%)/, '<b>$1</b>');
    $('diff').innerHTML = dl ? (dl.startsWith('골목 사람') ? `오늘 밤 ${diffHtml}` : `오늘 밤 사람 · ${diffHtml}`) : '';
  }

  // ── 시간대별 매출(12/17) — 이 골목 · 내 업종은 언제 잘 팔리나(서울 상권 추정매출 2025 · 막대 = 시간당) ──
  let hoursJob = null; let subwayJob = null;
  const BAND = ['새벽 0~6시', '아침 6~11시', '낮 11~2시', '낮 2~5시', '저녁 5~9시', '밤 9~12시'];
  const BAND_S = ['0~6', '6~11', '11~14', '14~17', '17~21', '21~24'];
  const INDN = { '호프-간이주점': '호프 · 주점', '커피-음료': '커피 · 음료', '외식 전체': '음식점' };
  async function renderHours(d) {
    const card = $('hoursCard');
    hoursJob = hoursJob || fetch('/stage-data/hours-8.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const H = await hoursJob;
    const a = H && H.areas && H.areas[d.area];
    const ind = a && a[d.industry] ? d.industry : '외식 전체';
    const v = a && a[ind];
    if (!v) { card.classList.add('hidden'); return; }
    const name = INDN[ind] || ind.replace(/(음식점|전문점)$/, '');
    const per = v.map((x, i) => x / H.meta.hours[i]); const max = Math.max(...per);
    const pct = (i) => Math.round(v[i] / 10);
    const avg = v.reduce((s, x) => s + x, 0) / 24; const times = (i) => `${(per[i] / avg).toFixed(1)}배`;   // 하루 평균 한 시간 매출 = 1배
    $('hoursTitle').textContent = `${(d.target && d.target.label) || '이 골목'} ${name}, 언제 잘 팔리나`;
    const lead = (i) => { $('hoursLead').innerHTML = `<b>${BAND[i]}</b> 한 시간 매출은 하루 평균의 <b>${times(i)}</b>${per[i] === max ? '로, 가장 잘 팔리는 때예요' : V2 ? '예요' : ''}<br>하루 매출의 ${pct(i)}%가 이때 나와요`; };
    $('hoursBars').innerHTML = v.map((x, i) => `<button type="button" class="${i === 5 ? 'night' : ''}" aria-pressed="${i === 5}" aria-label="${BAND[i]} · 하루 평균의 ${times(i)} · 하루 매출의 ${pct(i)}%"><span class="plot">${i === 5 || per[i] === max ? `<em>${times(i)}</em>` : ''}<i style="height:${Math.max(2, Math.round((per[i] / max) * 104))}px"></i></span><span class="t">${BAND_S[i]}</span></button>`).join('');
    [...$('hoursBars').children].forEach((b, i) => b.addEventListener('click', () => { [...$('hoursBars').children].forEach((x, k) => x.setAttribute('aria-pressed', String(k === i))); lead(i); }));
    lead(5);
    card.classList.remove('hidden');
    // 밤 9~12시 대표역 승하차(서울 열린데이터 지하철 승하차 · 하루 평균) — 밤에도 사람이 오간다는 근거 한 줄
    subwayJob = subwayJob || fetch('/stage-data/subway-8.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const W = await subwayJob; const stn = W && W.meta.of[d.area]; const w = stn && W.stations[stn];
    $('hoursSub').classList.toggle('hidden', !w);
    if (w) { const n = w.night.on + w.night.off; $('hoursSub').innerHTML = `밤 9~12시 ${esc(stn)}역에서 타고 내리는 사람은 하루 평균 <b>약 ${n >= 10000 ? `${Math.round(n / 1000) / 10}만` : (Math.round(n / 100) * 100).toLocaleString('ko-KR')} 명</b>이에요<small>서울 열린데이터 지하철 승하차, ${Number(String(W.meta.month).slice(4))}월 평균</small>`; }
  }

  function renderWhy(d) {
    const L = d.lines || [];
    const exampleNums = (d.assumptions || []).some((a) => a.startsWith('사장님 숫자가 없어'));
    const smallB = !d.B || d.B.source == null ? '서울 상권 추정매출 2025'
      : d.B.source === 'owner' ? '사장님 입력 × 이 골목 요일 모양(서울 상권 추정매출 2025)'
        : d.B.source === 'food_total' ? '서울 상권 추정매출 2025 · 이 골목 음식점 전체의 한 곳 평균'
          : '서울 상권 추정매출 2025 · 가게 한 곳 평균(프랜차이즈 포함)';
    const smallI = d.I && d.I.mode === 'forecast'
      ? `서울 실시간 도시데이터 · ${(d.inputs_from && d.inputs_from.today) || '저녁 6시 예측'}`
      : (d.I && d.I.why) || '서울 실시간 도시데이터';
    const smallC = `${d.staff}명 × ${won(d.wage)} + 전기 · 가스 ${won(d.util)} · ${exampleNums ? '예시 값 · 가게 설정에서 바꿔요' : '사장님 입력'}`;
    const items = d.signal === 'grey'
      ? [[IC.info, L[0], '이 골목 · 업종 자료'], [IC.people, L[1], smallI], [IC.bill, L[2], '가게 설정에서 넣어요']]
      : [[IC.coin, L[0], smallB], [IC.people, L[1], smallI], [IC.bill, L[2], smallC]];
    const li = items.filter((x) => x[1]).map(([ic, t, s]) => `<li><span class="ic">${ic}</span><div><b>${esc(t)}</b><small>${esc(s)}</small></div></li>`);
    // 근거 3줄과 나눔(12/17) · 머리 말은 서버 행사 줄과 같은 낱말로 한 번만 — 행사 줄 끝의 같은 말은 떼고 보여 줌(12/18 J7-1)
    if (d.event_line || d.lasttrain_line) li.push('<li class="ref">참고 · 계산에는 안 넣어요</li>');
    if (d.event_line) li.push(`<li class="ev"><span class="ic">${IC.event}</span><div><b>${esc(String(d.event_line).replace(/\s*·\s*계산에는 안 넣어요\s*$/, ''))}</b><small>서울시 문화행사 정보 · 근거로만 보여 줘요</small></div></li>`);
    if (d.lasttrain_line) {
      const isTrain = /막차 \d/.test(d.lasttrain_line) || /라스트오더|마지막 주문/.test(d.lasttrain_line);
      li.push(`<li class="train"><span class="ic">${IC.train}</span><div><b>${esc(d.lasttrain_line)}</b><small>${isTrain ? '서울 열린데이터광장 지하철 시간표 · 예정 시각 · 마지막 주문 시각은 가정' : '서울 상권 추정매출 2025 · 0시 뒤 매출'}</small></div></li>`);
    }
    $('why').innerHTML = V2 ? v2Why(d, { smallB, smallI, smallC }) : li.join('');
    $('eq').innerHTML = (d.formula || []).map((f) => {
      const t = esc(f);
      return `<div>${t.replace(/^(이번 계산:)/, '<code>$1</code>')}</div>`;
    }).join('');
    $('assume').innerHTML = (d.assumptions || []).map((a) => `<li>${esc(a)}</li>`).join('');
    $('src').textContent = `출처 · ${(d.sources || []).join(' / ')}${d.fixed_at ? ` · 저녁 6시 기록 ${String(d.fixed_at).slice(11, 16)}` : ''} · 계산 ${String(d.now || '').slice(11, 16)}`;
  }

  function notifText(d) {
    const s = SIG[d.signal] || SIG.grey;
    if (d.signal === 'grey') return `오늘 밤 신호 · 회색 · ${d.grey_reason || d.headline || '계산 못 해요'}`;
    const head = String(d.headline || '').replace(/^오늘은\s*/, '');
    return `오늘 밤 ${s.name} · ${head} · ${manSigned(d.profit)} 원(대략)`;
  }

  // ── 골목 창 그림(창 하나 = 오늘 불 켠 가게 하나 · 점선 창 = 내 가게) ──
  const BLDS = [[0, 34, 52], [54, 18, 44], [100, 40, 58], [160, 24, 40], [202, 10, 62], [266, 30, 46], [314, 20, 40], [356, 36, 34]];
  const WINS = (() => {
    const out = [];
    for (const [x, y, wd] of BLDS) for (let r = 0; r < 2; r++) for (let c = 0; c < Math.floor(wd / 20); c++) out.push({ x: x + 6 + c * 20, y: y + 10 + r * 20 });
    return out;
  })();
  const ME = 11;
  const ORDER = WINS.map((_, i) => i).filter((i) => i !== ME).sort((a, b) => ((a * 37) % 23) - ((b * 37) % 23));
  function paintLit() {
    const others = Math.max(0, Math.min(ORDER.length, lit - (mine ? 1 : 0)));
    const on = new Set(ORDER.slice(0, others));
    const svg = $('alley');
    svg.innerHTML = '<defs><linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1020"/><stop offset="1" stop-color="#151b30"/></linearGradient></defs>'
      + '<rect x="0" y="0" width="390" height="92" fill="url(#dusk)"/>'
      + BLDS.map(([x, y, wd]) => `<rect class="bld" x="${x}" y="${y}" width="${wd}" height="${92 - y}"/>`).join('')
      + WINS.map((w, i) => {
        const cls = i === ME ? (mine ? 'win me lit' : 'win me') : on.has(i) ? 'win lit' : 'win';
        return `<rect class="${cls}" x="${w.x}" y="${w.y}" width="10" height="9" rx="1.5"${i === ME && mine ? ' style="fill:var(--lamp)"' : ''}/>`;
      }).join('')
      + '<rect class="ground" x="0" y="86" width="390" height="6"/>';
    $('alleyName').textContent = (last && last.target && last.target.label) || '골목';
    $('litCount').textContent = `${lit}곳`;
    if (V2) v2State();
  }
  // ── 지금 이 일대 사람 한 줄(12/18 J41 · 멘토님 "사장님이 지금 골목의 유동인구를 실시간으로") ──
  //   값 = /api/lights 답의 areas[].congest {lvl, min, max, time, from} = 서울시 실시간 도시데이터(서버가 서울 API 를 5분 캐시)
  //   새 요청을 더하지 않음(아래 loadLights 가 15초마다 받는 답에서 읽음) · 값(혼잡도 · 범위 · 기준 시각)이 바뀔 때만 다시 그림
  //   사람 수는 '골목'이 아니라 서울시 실시간 장소의 값이라 '지금 건대입구역 일대'처럼 그 장소 이름으로 적음 · 서울시가 주는 범위 그대로 · 기준 시각과 출처를 줄에 적음
  //   숨김: 값이 없음(실시간 장소가 없는 골목) · 기준 시각이 90분 넘게 지남('지금'이라고 못 함)
  //     견주는 시계 = 서울 API 에서 방금 받은 값(from live)은 진짜 시계 · 기록 파일 값(from cache · 촬영용 서버의 얼린 기록 포함)은 그 답의 서버 시각(시연 시계)
  let nowKey = '';
  function paintNow(a, serverNow) {
    const el = $('nowLine');
    if (!el) return;
    const c = a && a.congest;
    const m = c && /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(String(c.time || ''));
    const at = m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : NaN;
    const sv = Date.parse(serverNow || '');
    const ref = c && c.from !== 'live' && Number.isFinite(sv) ? sv : Date.now();
    const age = ref - at;
    if (!c || !c.lvl || !Number.isFinite(age) || age > 90 * 60 * 1000 || age < -15 * 60 * 1000) {
      if (nowKey !== 'x') { nowKey = 'x'; el.classList.add('hidden'); el.innerHTML = ''; }
      return;
    }
    const key = `${c.lvl}|${c.min}|${c.max}|${c.time}|${a.place || ''}`;
    if (key === nowKey) return;
    nowKey = key;
    const man = (v) => (v >= 10000 ? `${Math.round(v / 1000) / 10}만` : (Math.round(v / 100) * 100).toLocaleString('ko-KR'));
    const lo = Number(c.min), hi = Number(c.max);
    const range = lo > 0 && hi > 0 ? (lo === hi ? `약 ${man(lo)} 명` : `${man(lo)}~${man(hi)} 명`) : '';
    const clockTx = `${hourText(Number(m[4])).replace(/시$/, '')}:${m[5]}`;   // '저녁 7:40'
    const wrap = 'white-space:normal;word-break:keep-all';   // 좁은 화면에서는 낱말 사이에서만 줄을 바꿈
    const LV = { 여유: '여유로워요', 보통: '보통이에요', '약간 붐빔': '조금 붐벼요', 붐빔: '붐벼요' };   // 새 판: 서울시 혼잡도 네 단계를 문장으로
    if (V2) el.innerHTML = `<span style="${wrap}">지금 ${a.place ? `${esc(a.place)} 일대는` : '이 일대는'} <b>${esc(LV[c.lvl] || c.lvl)}</b>${range ? `. ${range}이 있어요` : ''}</span><span style="${wrap}">서울시 실시간 도시데이터, ${esc(clockTx)} 기준</span>`;
    else el.innerHTML = `<span style="${wrap}">지금 ${a.place ? `${esc(a.place)} 일대` : '이 일대'} <b>${esc(c.lvl)}</b>${range ? ` · ${range}` : ''}</span>`
      + `<span style="${wrap}">${esc(clockTx)} 기준 · 서울시 실시간 도시데이터</span>`;
    el.classList.remove('hidden');
  }
  async function loadLights() {
    const key = last && last.target && last.target.key;
    if (!key) return;
    try {
      const d = await NH.get('/api/lights?area=' + encodeURIComponent(key) + '&device=' + encodeURIComponent(NH.device()));
      // 시연 시계가 되감겼으면(서버 22:30 → 60분 앞) 이 화면 시계도 다시 맞춤
      if (d.now && Math.abs(Date.parse(d.now) - NH.now()) > 90 * 1000) NH.config(true).catch(() => null);
      const a = (d.areas || []).find((x) => x.key === key) || (d.areas || [])[0];
      lit = a ? a.lights : (d.lights || []).length;
      paintNow(a, d.now);
      if (V2) v2Near(a, d.now);
      if (mode() === 'mine') {
        myLight = (d.lights || []).find((l) => l.kind === 'real' && (l.flags ? (l.flags.by_me ?? l.flags.mine) : (P.shop && l.shop === P.shop) || (P.store && l.store === P.store))) || null;   // 진짜 불만(제보 · 시연 · 체험 불이 켜진 가게를 골라도 [엽니다]가 남게) · 이름만 같은 남의 불도 아님(J54 · 서버 flags.mine 을 먼저)
        mine = !!myLight;
        const fn = myLight && myLight.flags ? Number(myLight.flags.firstN) : 0;
        if (fn >= 1 && fn <= 3) firstNote = `처음 켠 불이라 더 밝게 켜졌어요(${fn}/3)`;
        paintChips();
        if (mine) { rested = false; markDone(); }
      }
      paintLit();
    } catch { /* 다음 번에 */ }
  }

  // ── 엽니다 · 쉬어요 ──
  // 켤 시각 = 평소 마감 + 1시간 · 그 시각이 벌써 지났으면(늦게 들어온 밤) 지금부터 한 시간 뒤를 정각으로 올린 시각(서버 until_next 와 같은 셈 · 22:05 → 24시) — 지난 시각으로 켜면 '켜졌어요'라고 해 놓고 지도에는 안 뜸(12/18 서버 문자 창이 찾음)
  function openUntilH(d) {
    const h = d.close_h + 1; const k = new Date(NH.now() + 9 * 3600 * 1000);
    const n = k.getUTCHours() + k.getUTCMinutes() / 60; const now = n < 4 ? n + 24 : n;   // 새벽 4시 전은 전날 밤(운행일)
    return h > now ? h : Math.min(28, Math.ceil(now + 1));
  }
  // 켠 불의 끝 시각 = 저장된 시각(myLight.until '23:00' · '24:00' · '01:00') — 켠 뒤 평소 마감을 바꿔도 손님 지도와 같은 말 · 아직 못 받았으면 마감 + 1시간
  function litUntil() {
    const m = /^(\d{1,2}):(\d\d)/.exec(String((myLight && myLight.until) || ''));
    if (!m) return hourText(openUntilH(last));
    const h = Number(m[1]); return hourText((h < 6 ? h + 24 : h) + Number(m[2]) / 60);
  }
  function markDone() {
    if (!last) return;
    const until = litUntil();
    $('lightBtn').className = 'btn done';
    $('lightBtn').innerHTML = `켰어요 <small>· ${esc(until)}까지</small>`;
    $('ctaNote').innerHTML = `${firstNote ? `<span class="first">${esc(firstNote)}</span>` : ''}손님 지도에 ${esc(until)}까지 보여요 · 오늘 <b>${lit}곳</b> · <a href="/owner/platforms">지도 앱 영업시간도 고치러 가기 ›</a>`;
    $('restBtn').classList.remove('on');
    if (V2) { $('lightBtn').textContent = '지도에서 내 불 보기'; $('ctaNote').innerHTML = '<a href="/owner/platforms">지도 앱 시간도 맞추기</a>'; }
    $('restBtn').textContent = '오늘은 쉬어요';   // [쉬어요] → [엽니다] 순서면 '✓'가 남지 않게(12/18 메인 길 시험)
  }
  function markRest(line) {
    if (!last) return;
    $('restBtn').classList.add('on');
    $('restBtn').textContent = V2 && v2Closing(last) ? '평소대로 닫아요 ✓' : '오늘은 쉬어요 ✓';
    const say = line || `오늘은 평소대로 ${hourText(last.close_h)}에 닫아요 · 신호를 보고 정한 밤으로 셌어요`;
    $('ctaNote').textContent = V2 ? say.split(' · ')[0] : say;   // 새 판은 한 문장만
  }
  let pendingLight = 0;   // [엽니다]가 번호 확인에 막힌 시각(ms · 0 = 없음 · J54) — 15분 안에 확인이 끝나면 이어서 켬 · [오늘은 쉬어요]를 누르면 거둠
  const PENDING_MS = 15 * 60000;
  async function lightOn(o) {
    if (!last) return;
    const afterVerify = !!(o && o.afterVerify === true);   // 단추로 누르면 o 는 클릭 이벤트
    if (mode() !== 'mine') { openSetup(1, { fromLight: true, store: previewStore() }); return; }
    if (V2 && ((window.NHLamp && window.NHLamp.busy()) || posting)) return;   // 켜지는 동안 · 보내는 동안 두 번 누름은 흘려보냄
    if (V2 && mine && !afterVerify) { location.href = v2MapHref(); return; }   // 새 판: 켠 뒤 같은 단추 = [지도에서 내 불 보기]
    const untilH = openUntilH(last);
    const until = `${String(untilH > 24 ? untilH - 24 : untilH).padStart(2, '0')}:00`;   // 24시는 '24:00' 그대로
    posting = true;
    try {
      const r = await NH.post('/api/lights', {
        device: NH.device(), store: P.store || null, kind: 'real', until,
        target: last.target.key, shop: P.shop, industry: (last.store && last.store.ind) || P.industry || null, lat: P.lat ?? null, lng: P.lng ?? null,
      });
      mine = true; rested = false; v2Fresh = true;
      document.dispatchEvent(new CustomEvent('nh:lit'));   // 불이 켜진 순간(단추로든 번호 확인 뒤에든) — 손님 고리(lib/guest-loop.js)가 바로 다시 물어 '오고 있는 손님'을 놓치지 않게
      if (r && r.light) myLight = r.light;   // 저장된 끝 시각 · 번호를 바로(다음 /api/lights 를 기다리지 않게)
      lit = r && Number.isFinite(r.today_count) ? r.today_count : lit + 1;
      const fn = Number(r && (r.firstN ?? (r.mission && r.mission.firstN) ?? (r.light && r.light.flags && r.light.flags.firstN)));
      if (fn >= 1 && fn <= 3) firstNote = `처음 켠 불이라 더 밝게 켜졌어요(${fn}/3)`;
      if (r && r.mission) paintMission(r.mission); else loadOwner();
      paintLit(); markDone();
      loadLights();
      if (!V2) { try { if (navigator.vibrate) navigator.vibrate(30); } catch { /* 진동 없음 */ } }   // 새 판은 lib/lamp-fx.js 가 불이 켜지는 순간에
      if (V2) v2Lit(afterVerify); else toast('켰어요', firstNote || `${P.shop} · 손님 지도에 ${hourText(untilH)}까지 보여요`);
      pendingLight = 0;
      if (!V2 && afterVerify && window.NHSms && window.NHSms.lit) window.NHSms.lit({ area: last.target.key, until: hourText(untilH), id: (r && r.light && r.light.id) || null });
    } catch (e) {
      // 번호 확인 전 테스트 매장(공개 주소 스위치 · 서버 403 why 'phone_required' · J21) → 번호 인증 판을 엶
      if (e && e.body && e.body.why === 'phone_required' && window.NHSms && window.NHSms.open({ reason: 'phone_required', message: e.message })) { pendingLight = Date.now(); toast('번호 확인이 먼저예요', '번호를 확인하면 바로 이어서 불을 켜 드려요'); return; }
      toast('불을 켜지 못했어요', e.message);
    } finally { posting = false; }
  }
  async function restOn() {
    if (!last) return;
    pendingLight = 0;   // 쉬기로 했으면 번호 확인 뒤에 저절로 켜지지 않게
    const line = `오늘은 평소대로 ${hourText(last.close_h)}에 닫아요`;
    if (mode() === 'mine' && P.serverSaved) {
      try {
        const r = await NH.post('/api/owner/rest', { device: NH.device() });
        rested = true; mine = false; myLight = null; firstNote = '';
        if (r && r.mission) paintMission(r.mission);
        render(last);
        markRest((r && r.line) || `${line} · 신호를 보고 정한 밤으로 셌어요`);
        loadLights();
        return;
      } catch { /* 아래 글로 */ }
    }
    $('ctaNote').textContent = V2 || mode() === 'mine' ? line : `${line} · 내 가게를 등록하면 정한 밤으로 세어요`;
  }

  // ══ 새 판 그리기 ══
  let posting = false;      // 불 켜기를 보내는 중
  let v2Fresh = false;      // 방금 눌러 켰는지(켜지는 순간만 깜빡 · 다시 들어온 때는 켜진 그림 그대로)
  let v2Heads = null;       // 지금 이 일대 사람 {place, words}(서울시 실시간 도시데이터 범위의 가운데)
  function v2Init() {
    const col = document.querySelector('.grid > .col'); const hero = $('hero'); const stack = document.querySelector('.col.stack-y');
    // 간판 그림(꺼짐 → 켜짐) · 켠 뒤 글 · 근거 두 줄
    col.insertAdjacentHTML('afterbegin', '<div class="v2pic" aria-hidden="true"><img class="off" data-src="/media/owner-off.jpg" alt=""><img class="on" data-src="/media/owner-on.jpg" alt=""></div>');
    hero.insertAdjacentHTML('beforeend', '<div class="litsay" id="litSay" role="status"></div><div class="duo" id="duo"></div>');
    // 아래로 내리는 것: 골목 줄 · 딱지 · 가게 숫자 고치기(첫 화면에는 문장 하나 · 예상치 하나 · 단추 하나)
    const now = document.createElement('section'); now.className = 'card'; now.id = 'nowCard'; now.setAttribute('aria-label', '지금 골목');
    now.innerHTML = '<div class="h2">지금 골목</div>'; now.append(document.querySelector('#hero .alley-wrap')); stack.append(now);
    const links = document.querySelector('#myShop .mylinks');
    links.before($('tags'));
    links.insertAdjacentHTML('afterbegin', '<button type="button" class="v2row" id="v2Edit"><span id="v2EditTx">내 가게 등록하기</span></button>');
    $('v2Edit').addEventListener('click', () => $('editBtn').click());
    const sum = document.querySelector('#formula summary'); if (sum) sum.textContent = '계산식 그대로 보기';
    const hs = document.querySelector('#hoursCard .src'); if (hs) hs.textContent = '막대는 한 시간 매출이에요. 하루 평균을 1배로 봤어요. 서울 상권 추정매출 2025';
    document.addEventListener('nh:guest-owner', () => { const box = $('glOwner'); if (box) box.style.display = v2Guest() ? '' : 'none'; v2Duo(); v2LitSay(!!mine); });   // 다른 골목 답이면 아래쪽 '알림을 켠 손님 n명' 줄도 감춤
    if (window.NHLamp) window.NHLamp.first();
    v2Keyboard();
    v2Head();
  }
  // 자판이 올라오면 아래 판을 자판 위로 — 아이폰 · 갤럭시 크롬은 자판이 화면을 덮기만 하고 fixed 자리를 안 올려 줌 · 두 손가락 확대는 뺌
  function v2Keyboard() {
    const vv = window.visualViewport; if (!vv) return; const root = document.documentElement;
    const fit = () => {
      const kb = Math.round(root.clientHeight - vv.height - vv.offsetTop); const on = kb > 120 && vv.scale < 1.05;
      root.classList.toggle('kb', on);
      if (on) { root.style.setProperty('--kb', `${kb}px`); root.style.setProperty('--vvh', `${Math.round(vv.height)}px`); }
    };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  }
  // 머리줄 높이(시연 줄이 있으면 그만큼 더) — 첫 화면을 정확히 한 장으로
  function v2Head() {
    const b = document.querySelector('header.bar');
    const h = b ? b.getBoundingClientRect().bottom + window.scrollY : 56;
    document.documentElement.style.setProperty('--hdr', `${Math.round(h)}px`);
  }
  const v2Closing = (d) => !!d && (d.signal === 'yellow' || d.signal === 'red');
  const v2Kind = (d) => (d.B && d.B.source === 'food_total' ? '음식점' : SHOP_KO[(d.store && d.store.ind) || d.industry] || '음식점');
  function v2Render(d) {
    const p = d.profit; const lab = (d.target && d.target.label) || '이 골목';
    const before18 = !d.fixed_at && NH.now() < Date.parse(`${d.date}T18:00:00+09:00`);
    const basis = before18 ? '저녁 6시에 오늘 밤 사람 수로 한 번 더 계산해요'
      : d.B && d.B.source === 'owner' ? '사장님이 넣은 숫자로 계산했어요'
        : `${lab} ${v2Kind(d)} 평균으로 ${mode() === 'demo' ? '본 예시예요' : '계산했어요'}`;
    $('subline').innerHTML = d.signal === 'grey' || p == null ? `<span class="w">${esc(d.grey_reason || (d.lines && d.lines[2]) || '자료가 준비되면 예상 금액을 보여 드려요')}</span>`
      : `<span class="k">한 시간 더 열면 예상</span><b>${signKo(p)}</b><span class="w">${esc(basis)}</span>`;
    $('lightBtn').textContent = d.signal === 'green' ? OPEN_TX : '그래도 열게요';   // 노랑 · 빨강 문장은 '닫으세요'라서 큰 자리는 [평소대로 닫을게요](= 오늘은 쉬어요 동작) · 여는 쪽은 작은 글
    if (v2Closing(d)) $('restBtn').textContent = '평소대로 닫을게요';
    $('ctaNote').textContent = '';
    $('v2EditTx').textContent = mode() === 'mine' ? '마감 시각과 비용 바꾸기' : '내 가게 등록하기';
    if (window.NHLamp) window.NHLamp.later();   // 신호 카드가 뜬 뒤 한가할 때 간판 그림을 받음
    v2Duo();
  }
  // 손님 고리 답(lib/guest-loop.js)은 이 화면의 골목 것일 때만 씀 — 성수에서 1분 체험을 켠 휴대폰으로 열면 서버가 성수 값을 주어, 사당1동 신호 밑에 성수 사람 수가 나오던 것(12/19 재기 시험 창)
  function v2Guest() {
    const g = window.NHGuestOwner; const key = last && last.target && last.target.key;
    return g && g.area && key && g.area === key ? g : null;
  }
  // 근거 두 줄 — ① 오늘 밤 골목 사람(평소 같은 요일과 견줌) ② 지금 켜면 몇 명에게(손님 알림 서버가 센 수) → 적으면 지금 이 일대 사람 → 둘 다 없으면 골목에 켜진 불
  function v2Duo() {
    const box = $('duo'); const d = last; if (!box || !d) return;
    const pm = /([+−-])\s?(\d+)%/.exec(String(d.diff_line || ''));
    const people = !d.I || d.I.mode !== 'forecast' ? `평소 ${d.dow}요일 기준이에요` : pm ? `평소 ${d.dow}요일보다 ${pm[2]}% ${pm[1] === '+' ? '많아요' : '적어요'}` : `평소 ${d.dow}요일과 비슷해요`;
    const G = v2Guest(); const r = (G && G.reach) || null; const near = (r && r.area) || v2Heads;
    const two = !mine && r && r.enough ? ['지금 켜면', `<em>약 ${Number(r.n).toLocaleString('ko-KR')}명</em>에게 보여요`, r.note]
      : !mine && near && near.words ? [`지금 ${near.place} 일대`, `<em>약 ${esc(near.words)}</em>이 있어요`]
        : ['골목에 켜진 불', lit > 0 ? `${lit}곳이 켰어요` : '첫 불을 켜 보세요'];
    const html = [['오늘 밤 골목 사람', esc(people)], two].map(([a, b, n]) => `<div><span>${esc(a)}</span><strong>${b}</strong>${n ? `<small>${esc(n)}</small>` : ''}</div>`).join('');
    if (box.innerHTML !== html) box.innerHTML = html;
  }
  // /api/lights 답의 혼잡도 범위 → 가운데 값(90분 넘게 지난 값 · 실시간 장소가 없는 골목은 줄을 안 씀 · paintNow 와 같은 조건)
  function v2Near(a) {
    const c = a && a.congest; const shown = !$('nowLine').classList.contains('hidden');
    v2Heads = shown && c && Number(c.min) > 0 && Number(c.max) > 0 && a.place ? { place: a.place, words: headsKo((Number(c.min) + Number(c.max)) / 2) } : null;
    v2Duo();
  }
  // 근거 세 줄 — 서버 줄과 같은 값을 읽는 말로(줄 꼴이 다르면 서버 줄 그대로)
  function v2Why(d, S) {
    const L = d.lines || []; const lab = (d.target && d.target.label) || '이 골목'; const B = d.B || {}; const I = d.I || {};
    const pm = /([+−-])\s?(\d+)%/.exec(String(d.diff_line || ''));
    const plain = (s) => String(s || '').replace(/\s*·\s*/g, ', ').replace(/\(([^()]*)\)$/, ', $1');
    const row = (t, s) => `<li><div><b>${esc(t)}</b><small>${esc(s)}</small></div></li>`;
    const out = [];
    if (d.signal === 'grey' || d.E == null) { L.filter(Boolean).forEach((t) => out.push(row(plain(t), '이 골목과 업종 자료'))); return out.join(''); }
    out.push(row(B.source === 'owner' || B.value == null ? plain(L[0]) : `${lab} ${v2Kind(d)}은 평소 ${d.dow}요일 밤 한 시간에 ${wonKo(B.value)}어치 팔아요`.replace('카페은', '카페는'), plain(S.smallB)));
    out.push(row(I.mode === 'forecast' ? (pm ? `오늘 밤은 사람이 ${pm[2]}% ${pm[1] === '+' ? '더 많아요' : '적어요'}` : '오늘 밤 사람은 평소와 비슷해요') : plain(L[1]), plain(S.smallI)));
    out.push(row(`그래서 ${wonKo(d.E)} 팔고, 재료비 ${Math.round(d.ingredient * 1000) / 10}%와 더 여는 데 드는 돈 ${wonKo(d.cost)}을 빼면 ${wonKo(d.profit)}이 ${d.profit < 0 ? '모자라요' : '남아요'}`, plain(S.smallC)));
    if (d.event_line || d.lasttrain_line) out.push('<li class="ref">참고만 하세요. 계산에는 안 넣었어요</li>');
    if (d.event_line) out.push(row(plain(String(d.event_line).replace(/\s*·\s*계산에는 안 넣어요\s*$/, '')), '서울시 문화행사 정보'));
    const lt = /^(\S+)(.*?) (\S+)까지 막차 ([\d:]+) · (?:라스트오더|마지막 주문) ([\d:]+) 추천\(가정\)(?: · (.+))?$/.exec(String(d.lasttrain_line || ''));   // 서버 글 꼴이 맞을 때만 문장으로 나눔(아니면 서버 글 그대로)
    const ltMore = lt && lt[6] ? `. ${lt[6].replace(/ · (?![^()]*\))/g, '. ').replace(/ · /g, ', ')}` : '';   // 토요일 안내 · 막차 뒤 손님(괄호 안은 쉼표)
    if (lt) out.push(row(`${lt[1]}${lt[2]}에서 ${lt[3]}까지 가는 막차는 ${lt[4]}이에요. 마지막 주문은 ${lt[5]}까지 받는 걸 추천해요${ltMore}`, `서울 열린데이터광장 지하철 시간표, 마지막 주문 시각은 저희가 정해 본 값${/매출/.test(ltMore) ? ', 매출은 서울 상권 추정매출 2025' : ''}`));
    else if (d.lasttrain_line) out.push(row(d.lasttrain_line, /막차 \d|라스트오더|마지막 주문/.test(d.lasttrain_line) ? '서울 열린데이터광장 지하철 시간표' : '서울 상권 추정매출 2025'));
    return out.join('');
  }
  // 손님 지도에서 내 불 — 불 번호가 있으면 카드까지 바로(번호 판의 길과 같음)
  function v2MapHref() {
    const q = new URLSearchParams(); if (last && last.target) q.set('area', last.target.key);
    if (myLight && myLight.id) q.set('store', myLight.id); else if (P && P.store) q.set('store', P.store);
    return `/near?${q}`;
  }
  // 켠 뒤 글 — 손님이 [지금 갈게요]를 누르면 "오고 있는 손님 n팀, n명쯤"이 문장 바로 아래 크게(값 · 글 = 손님 고리 lib/guest-loop.js 의 답 그대로 · 0팀이면 '밤 n시까지 …')
  function v2LitSay(on) {
    const el = $('litSay'); const c = (on && v2Guest() && v2Guest().lit && v2Guest().coming) || {};
    const teams = Number(c.teams) || 0; const came = Number(c.arrived) || 0; const num = (s) => esc(s).replace(/\d+/g, '<em>$&</em>');
    const wait = Number(on && v2Guest() && v2Guest().waiting) || 0;   // 이 골목 불 알림을 켠 기기 수
    document.documentElement.classList.toggle('come', on && (teams > 0 || came > 0));
    if (!on || !last) return;
    const big = teams > 0 ? ['오고 있는 손님', `${teams}팀, ${Number(c.people) || 0}명쯤`] : ['가게 앞에 도착한 손님', `${came}팀`];
    const html = `<p class="t">불이 켜졌어요</p>${teams > 0 || came > 0
      ? `<p class="come"><span>${big[0]}</span> <b>${num(big[1])}</b></p>${teams > 0 && came > 0 ? `<p>가게 앞에 ${came}팀이 도착했어요</p>` : ''}<p class="fine">최근 ${Number(c.window_min) || 30}분에 [지금 갈게요]를 누른 손님이에요. 예약 확정이 아니에요.</p>`
      : wait > 0 ? `<p>${esc(litUntil())}까지 켜져요. 알림을 켜 둔 손님들께 알림이 가요.</p><p class="fine">이 골목에 ${wait}명이 켜 두셨어요. 30분에 한 번 묶어서 보내 드려요.</p>`
        : `<p>${esc(litUntil())}까지 켜져요. 이 골목 알림을 켠 손님이 계시면 알려 드려요.</p>`}`;   // 글은 손님 알림 창이 사실 확인(12/19 · 바로가 아니라 30분 묶음 · 0명이면 약속하지 않음)
    if (el.dataset.k !== html) { el.dataset.k = html; el.innerHTML = html; }   // 바뀔 때만(읽어 주는 줄이라 같은 말을 되풀이하지 않게 · 수가 바뀌면 한 번 켜짐)
  }
  // 켜짐 표시는 <html> 에(body class 는 render 가 통째로 덮음)
  function v2State() {
    const root = document.documentElement; const on = !!mine;
    $('cta').classList.toggle('v2close', !on && v2Closing(last));
    v2LitSay(on);
    if (on && window.NHLamp) window.NHLamp.load();
    if (on !== root.classList.contains('lit')) { root.classList.toggle('lit', on); if (on && v2Fresh && window.NHLamp) window.NHLamp.lit(); else root.classList.remove('litnow'); }
    v2Fresh = false;
    if (!on && last && $('lightBtn').classList.contains('done')) { render(last); return; }
    v2Duo();
  }
  // 켠 순간 — 번호 판에서 왔으면 판을 접고 맨 위 켜진 간판으로
  function v2Lit(fromGate) {
    if (fromGate) { const o = $('smsOpen'); if (o && o.getAttribute('aria-expanded') === 'true') o.click(); }
    window.scrollTo(0, 0);   // 켜지는 장면이 처음부터 보이게 바로 맨 위로
  }

  // ── 알림 켜기(NH.pushOn · A03) ──
  function showRes(html, ok) {
    const el = $('alertRes');
    el.innerHTML = html;
    el.classList.remove('hidden');
    el.classList.toggle('ok', !!ok);
  }
  async function pushOnRole(out) {
    if (typeof NH.pushOn !== 'function') { out('알림 도구를 불러오지 못했어요 · 새로고침해 주세요', false); return { ok: false }; }
    out('알림 허락을 묻는 중이에요…', false);
    const r = await NH.pushOn('owner');
    if (r.ok) {
      out('켜졌어요. 금요일과 토요일은 저녁 6시에 꼭, 다른 날은 평소와 다를 때만 와요', true);
      if (P) { P.alert = true; save(); }
    } else if (r.reason === 'inapp' && r.openUrl) {
      out(`${esc(r.message)} · <a href="${esc(r.openUrl)}">크롬으로 열기 ›</a>`, false);
    } else {
      out(esc(r.message || '알림을 켜지 못했어요'), false);
    }
    return r;
  }
  async function subscription() {
    try {
      if (!('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return null;
      const reg = await navigator.serviceWorker.getRegistration('/');
      return reg && reg.pushManager ? await reg.pushManager.getSubscription() : null;
    } catch { return null; }
  }
  async function paintAlertState() {
    $('alertSwitch').checked = !!(await subscription());
  }
  async function onAlertSwitch(e) {
    const want = e.target.checked;
    if (want) {
      e.target.checked = false; // 결과가 오면 켬
      const r = await pushOnRole(showRes);
      e.target.checked = !!r.ok;
      return;
    }
    const sub = await subscription();
    if (sub) {
      try { await NH.post('/api/push/unsubscribe', { device: NH.device(), endpoint: sub.endpoint }); } catch { /* 서버 기록은 다음에 */ }
      try { await sub.unsubscribe(); } catch { /* 이미 풀림 */ }
    }
    if (P) { P.alert = false; save(); }
    showRes('알림을 껐어요. 다시 켜면 저녁 6시에 와요', false);
  }

  // ── 토스트(알림 꼴) ──
  let toastT = null;
  function toast(t, m) {
    const el = $('toast');
    el.innerHTML = `<div class="notif"><span class="app"><i></i></span><div><div class="t">${esc(t)}</div><div class="m">${esc(m)}</div></div></div>`;
    el.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove('show'), 4200);
  }

  // ── 미리 보기 · 예시 단추 ──
  function previewStore() {
    if (!urlPreview || !last || !last.store || !last.store.id) return null;
    return { store: last.store.id, shop: last.store.nm, target: last.target.key, industry: last.store.ind };
  }
  function onPreviewBtn() {
    if (mode() === 'preview' && P) { location.href = '/owner'; return; }
    openSetup(1, { store: previewStore() });
  }

  // ── 내 가게 등록(3단계: 가게 → 숫자 → 알림) ──
  let draft = null;
  let advOpen = false;          // 등록 2단계의 '상세 설정'을 펼친 채 열지
  function openSetup(step, opts = {}) {
    advOpen = !!opts.adv;
    draft = Object.assign({}, DEFAULTS, P || { target: (last && last.target && last.target.key) || DEMO.target }, { fromLight: !!opts.fromLight });
    if (opts.store) Object.assign(draft, opts.store);
    if (draft.ing == null || !Number.isFinite(Number(draft.ing))) draft.ing = DEFAULTS.ing; // 재료비가 비어 저장된 옛 값 → 기본값
    if (step === 2 && draft.shop) stepNums(); else if (step === 3) stepAlert(); else stepFind();
    $('sheetBg').classList.add('show'); $('sheet').classList.add('show'); regPush();
    $('sheet').scrollTop = 0;
  }
  function closeSheet(byPop) {
    $('sheetBg').classList.remove('show'); $('sheet').classList.remove('show');
    if (V2 && byPop !== true && !urlPreview && history.state && history.state.nhReg) { skipPop = true; history.back(); }   // 단추 · 끌기로 닫으면 넣어 둔 기록 한 칸도 거둠
  }
  // 휴대폰 [뒤로](새 판) — 화면을 떠나지 않게 판을 열 때 기록 한 칸을 넣음 · 1단계 = 판만 닫힘 · 2 · 3단계 = 앞 단계로(적은 것은 그대로)
  let regStep = 0; let skipPop = false;
  function regPush() { if (V2 && !(history.state && history.state.nhReg)) { try { history.pushState({ nhReg: 1 }, ''); } catch { /* 기록 없이 */ } } }
  if (V2) addEventListener('popstate', () => {
    if (skipPop) { skipPop = false; return; }
    if (!$('sheet').classList.contains('show')) return;
    if (regStep >= 2) { regPush(); if (regStep === 3) stepNums(); else stepFind(); } else closeSheet(true);
  });
  // 단계가 바뀌면 판을 맨 위부터(앞 단계에서 내린 자리가 남아 제목이 잘리던 것)
  const stepDots = (n) => { regStep = n; if (V2) requestAnimationFrame(() => { $('sheet').scrollTop = 0; }); return `<div class="grab"></div><div class="steps">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`; };
  const tLabel = (key) => (targets.find((t) => t.key === key) || {}).label || '';

  // 빈 칸 알림 한 줄 — 그 칸 바로 아래(칩은 바로 위) · 고르거나 적으면 사라짐 · 보이는 자리로 내려 줌
  function needSay(el, text) {
    $('sheet').querySelectorAll('.need').forEach((x) => x.remove());
    const p = document.createElement('p'); p.className = 'need'; p.setAttribute('role', 'alert'); p.style.cssText = 'margin:8px 0;font-size:16px;font-weight:700;color:var(--text)'; p.textContent = text;
    if (el.classList.contains('chips')) el.before(p); else el.after(p);
    el.addEventListener(el.classList.contains('chips') ? 'click' : 'input', () => p.remove(), { once: true });
    (el.closest('.field') || el).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function stepFind() {
    if (!targets.length) { try { targets = (await NH.loadTargets()).targets || []; } catch { targets = []; } }
    // 새 판: 2단계와 같은 작은 제목(.field > .lab)으로 골목과 업종을 나눔 · 지금까지의 판(옛 판)은 그대로
    const grp = (name, chips) => (V2 ? `<div class="field" role="group" aria-label="${name}"><div class="lab">${name}</div>${chips}</div>` : chips);
    $('sheet').innerHTML = `${stepDots(1)}
      <h3>어느 가게 사장님이세요?</h3>
      <p class="lead">${V2 ? (draft.fromLight ? '불을 켜려면 내 가게를 먼저 골라 주세요' : '달빛야장 6곳과 성수 2곳 골목에서 찾아요') : `${draft.fromLight ? '불을 켜려면 내 가게를 먼저 골라 주세요 · ' : ''}달빛야장 6곳 · 성수 2곳 골목 가게 목록에서 찾아요`}</p>
      <div class="field"><input class="inp" id="q" placeholder="가게 이름을 적어 주세요" autocomplete="off" value="${esc(draft.shop || '')}"></div>
      <div class="results" id="res"><p class="tiny">가게 목록을 불러오는 중…</p></div>
      ${V2 ? '<div style="height:20px"></div>' : '<p class="tiny" style="margin:14px 0 8px">목록에 없으면 골목과 업종을 고르고 이름을 적어 주세요</p>'}
      ${grp('골목', `<div class="chips" id="tchips">${targets.map((t) => `<button class="chip ${t.key === draft.target ? 'on' : ''}" data-k="${esc(t.key)}">${esc(t.label)}</button>`).join('')}</div>`)}
      ${grp('업종', `<div class="chips" id="ichips"${V2 ? '' : ' style="margin-top:8px"'}>${Object.keys(IND_SHORT).map((k) => `<button class="chip ${k === draft.industry ? 'on' : ''}" data-k="${esc(k)}">${esc(IND_SHORT[k])}</button>`).join('')}</div>`)}
      <div class="row2" style="margin-top:20px"><button class="btn ghost" id="cancel">닫기</button><button class="btn lampb" id="next">다음</button></div>`;
    $('cancel').onclick = () => closeSheet();
    $('tchips').querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
      draft.target = b.dataset.k; draft.store = null; draft.lat = draft.lng = null;
      $('tchips').querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('ichips').querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
      draft.industry = b.dataset.k;
      $('ichips').querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('next').onclick = () => {
      const typed = $('q').value.trim();
      if (!typed) { needSay($('q'), '가게 이름을 먼저 적어 주세요'); $('q').focus(); return; }
      if (typed !== draft.shop) { draft.shop = typed; draft.store = null; }
      // 목록에서 고른 가게는 업종 · 골목이 이미 있음 — 이름만 적은 가게는 골라야 그 업종으로 계산(비면 골목 음식점 전체 평균이 됨)
      if (!draft.store && !draft.target) { needSay($('tchips'), '골목을 골라 주세요'); return; }
      if (!draft.store && !draft.industry) { needSay($('ichips'), '업종을 골라 주세요'); return; }
      stepNums();
    };
    if (!allStores) { try { allStores = (await NH.get('/api/stores-all')).stores || []; } catch { allStores = []; } }
    const show = () => {
      const qv = $('q').value.replace(/\s/g, '').toLowerCase();
      if (!qv) { $('res').innerHTML = `<p class="tiny">${allStores.length.toLocaleString('ko-KR')}곳에서 찾아요${V2 ? '. 없으면 아래에서 골라 주세요' : ''}</p>`; return; }
      const hit = allStores.filter((s) => `${s.nm}${s.br || ''}`.replace(/\s/g, '').toLowerCase().includes(qv)).slice(0, 30);
      $('res').innerHTML = hit.length
        ? hit.map((s, i) => `<button data-i="${i}" class="${s.id === draft.store ? 'on' : ''}"><span><b>${esc(s.nm)}${s.br ? ' ' + esc(s.br) : ''}</b><br><small>${esc(s.sc || '')}</small></span><small>${esc(tLabel(s.t || s.area))}</small></button>`).join('')
        : '<p class="tiny">목록에 없어요. 아래에서 골목과 업종을 고르고 다음을 누르세요</p>';
      $('res').querySelectorAll('button').forEach((b) => (b.onclick = () => {
        const s = hit[Number(b.dataset.i)];
        Object.assign(draft, { shop: s.nm + (s.br ? ' ' + s.br : ''), store: s.id, target: s.t || s.area, industry: s.ind || draft.industry, lat: s.lat, lng: s.lng });
        stepNums();
      }));
    };
    $('q').oninput = show;
    show();
  }

  // 상세 설정(12/18 다감님 "그런건 상세 설정에서 이후에 변경") — 재료비처럼 기본값으로 시작하고 나중에 바꾸는 값은 등록 2단계의 접힌 칸에 둔다
  // 칩에 없는 값으로 저장돼 있던 가게(옛 25% · 40%)는 그 값 칩을 끼워 넣어 고른 값이 보이게
  function ingChips(cur) {
    const list = [[30, '30%'], [35, '35%'], [40.7, '평균 40.7%'], [45, '45%'], [50, '50%']];
    const n = Number(cur);
    if (cur != null && cur !== '' && Number.isFinite(n) && !list.some(([v]) => v === n)) { list.push([n, `${n}%`]); list.sort((a, b) => a[0] - b[0]); }
    return list;
  }
  function chipRow(id, list, cur) {
    return `<div class="chips" id="${id}">${list.map(([v, l]) => `<button class="chip ${String(v) === String(cur) ? 'on' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  }
  function stepNums() {
    const costLine = () => `${draft.staff ? `${draft.staff}명 × ${man(draft.wage)}` : '나 혼자(인건비 0)'} + 전기 · 가스 ${man(draft.util)}`;
    const costOf = () => (Number(draft.staff) || 0) * (Number(draft.wage) || 0) + (Number(draft.util) || 0);
    $('sheet').innerHTML = `${stepDots(2)}
      <h3>${esc(draft.shop)}<br>숫자 몇 개만 알려 주세요</h3>
      <p class="lead">약 25초 · 모르는 칸은 예시 값으로 계산해요</p>
      <div class="field"><span class="q">평소 몇 시에 닫으세요?</span>${chipRow('cClose', [[21, '밤 9시'], [22, '10시'], [23, '11시'], [24, '12시'], [25, '새벽 1시'], [26, '2시']], draft.close)}</div>
      <div class="field"><span class="q">한 시간 더 열면 같이 남는 분은요?</span>${chipRow('cStaff', [[0, '나 혼자'], [1, '1명'], [2, '2명'], [3, '3명']], draft.staff)}</div>
      <div class="field"><span class="q">한 사람 시간당 인건비</span>${chipRow('cWage', [[11000, '1.1만'], [15000, '1.5만'], [20000, '2만'], [25000, '2.5만']], draft.wage)}</div>
      <div class="field"><span class="q">전기 · 가스(한 시간)</span>${chipRow('cUtil', [[0, '0원'], [5000, '5천 원'], [10000, '1만 원'], [20000, '2만 원']], draft.util)}</div>
      <div class="sum"><span>한 시간 더 열면 드는 돈<small id="costLine">${esc(costLine())}</small></span><b id="costOut">${man(costOf())} 원</b></div>
      <div class="field"><span class="q">평일(월~목) 보통 날, 문 닫기 전 마지막 한 시간에 몇 테이블 받으세요? <small class="tiny">권함</small></span>${chipRow('cTables', [['0~1', '0~1'], ['2~3', '2~3'], ['4~5', '4~5'], ['6+', '6 이상'], ['none', '모르겠어요']], draft.tables || (draft.tablesAsked ? 'none' : ''))}</div>
      <div class="field" id="perField"><span class="q">한 테이블에 보통 얼마 나와요?</span>${chipRow('cPer', [[30000, '3만'], [50000, '5만'], [80000, '8만'], [120000, '12만']], draft.per_table)}</div>
      <div class="note-box" id="mNote" style="margin-bottom:18px"></div>
      <details class="adv" id="adv"${advOpen ? ' open' : ''}>
        <summary><span>상세 설정</span><small id="advSum"></small></summary>
        <div class="field"><span class="q">재료비(매출 중)</span>${chipRow('cIng', ingChips(draft.ing), draft.ing)}</div>
        <p class="tiny">평균 40.7% = 외식업 평균(농식품부 · 한국농촌경제연구원 2025년 외식업체 경영실태조사 · 2024년 실적) · 가게마다 다르니 아는 값으로 바꿔 주세요 · 언제든 다시 바꿀 수 있어요</p>
      </details>
      <div class="row2"><button class="btn ghost" id="back">이전</button><button class="btn lampb" id="next">저장하고 다음</button></div>`;
    const bind = (id, key, num) => $(id).querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
      draft[key] = num ? Number(b.dataset.v) : b.dataset.v;
      $(id).querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
      upd();
    }));
    function upd() {
      $('costOut').textContent = `${man(costOf())} 원`;
      $('costLine').textContent = costLine();
      $('advSum').textContent = `재료비 ${draft.ing}%`;
      const noT = !draft.tables || draft.tables === 'none';
      $('perField').classList.toggle('hidden', draft.tables === 'none');
      if (noT) {
        $('mNote').textContent = draft.tables === 'none'
          ? '골목 평균에는 밤에 일찍 닫는 가게까지 들어가서 대부분 빨강이 나와요 · 대략이라도 넣으시면 훨씬 잘 맞아요'
          : '테이블 수를 넣으면 골목 평균 대신 사장님 숫자로 계산해요';
      } else if (!draft.per_table) {
        $('mNote').textContent = '한 테이블 금액도 골라 주세요';
      } else {
        $('mNote').textContent = `평일 마지막 한 시간 약 ${man(TABLE_MID[draft.tables] * draft.per_table)} 원으로 계산할게요`;
      }
    }
    bind('cClose', 'close', true); bind('cStaff', 'staff', true); bind('cWage', 'wage', true); bind('cUtil', 'util', true); bind('cIng', 'ing', true);
    bind('cTables', 'tables', false); bind('cPer', 'per_table', true);
    upd();
    // 신호 카드의 '재료비 바꾸기'로 들어왔으면 상세 설정을 펼쳐 그 자리로
    if (advOpen) setTimeout(() => { const a = $('adv'); if (a) a.scrollIntoView({ block: 'center' }); }, 480);
    $('back').onclick = stepFind;
    $('next').onclick = async () => {
      const tablesOk = draft.tables && draft.tables !== 'none' && draft.per_table;
      const { fromLight, tablesAsked, ...rest } = draft;
      P = Object.assign({}, rest, {
        tables: tablesOk ? draft.tables : null, per_table: tablesOk ? draft.per_table : null,
        serverSaved: !!(P && P.serverSaved && P.store === rest.store), alert: !!(P && P.alert),
      });
      save();
      // 등록 끝 = 서버 저장(A07 전에는 404 → 조용히 넘김 · 이 휴대폰 값으로 계산)
      try {
        // 목록에 없는 가게(직접 적음 · store 없음)는 고른 골목(area)으로 저장 — 빠지면 서버가 400(12/18 J4)
        const r = await NH.post('/api/owner/profile', {
          // 직접 적은 가게는 고른 업종도 같이(서버 J12 가 받음 · 안 보내면 6시 알림이 '외식 전체 평균'으로 셈 · 12/18 J15)
          device: NH.device(), store: P.store || null, area: P.store ? null : (P.target || null), industry: P.store ? null : (P.industry || null),
          close: P.close, staff: P.staff, wage: P.wage, util: P.util,
          ingredient: Number(P.ing) / 100, tables: P.tables, per_table: P.per_table,
        });
        if (r && r.ok !== false) { P.serverSaved = true; save(); }
      } catch (e) {
        if (e.status !== 404) toast('서버에 저장하지 못했어요', '이 휴대폰 값으로 계산해요');
      }
      stepAlert();
    };
  }

  function stepAlert() {
    const until = hourText((Number(draft.close) || 22) + 1);
    $('sheet').innerHTML = `${stepDots(3)}
      <h3>저녁 6시에<br>오늘 밤 신호를 보내 드릴까요?</h3>
      <p class="lead">금 · 토는 6시에 꼭 · 다른 날은 평소와 다를 때만 와요</p>
      <div class="notif" style="margin-bottom:14px"><span class="app"><i></i></span><div><div class="t">밤장사 신호등 · 오후 6:00</div><div class="m">오늘 밤 신호 · ${esc(until)}까지 열면 얼마 남는지 알려 드려요${tLabel(draft.target) ? ` (${esc(tLabel(draft.target))})` : ''}</div></div></div>
      <div class="result alert-res hidden" id="stepRes" style="margin-bottom:14px"></div>
      ${window.NHSms && window.NHSms.ready ? '<p style="margin:-6px 0 12px"><button type="button" class="rest-link" id="smsStep">시연 문자 한 번 받아 보기 ›</button></p>' : ''}
      <div class="row2"><button class="btn ghost" id="no">나중에</button><button class="btn lampb" id="yes">알림 받기</button></div>`;
    const out = (html, ok) => { const el = $('stepRes'); el.innerHTML = html; el.classList.remove('hidden'); el.classList.toggle('ok', !!ok); };
    $('no').onclick = () => finish();
    // 문자로도 받기(J21) — 등록을 마치고 신호 아래 '시연 문자 받기' 판을 엶
    if ($('smsStep')) $('smsStep').onclick = async () => { const shop = draft && draft.shop; await finish(); if (window.NHSms) window.NHSms.open({ shop }); };
    $('yes').onclick = async () => {
      $('yes').disabled = true;
      const r = await pushOnRole(out);
      $('yes').disabled = false;
      if (r.ok) setTimeout(finish, 900);
      else { $('yes').textContent = '다시 해 보기'; $('no').textContent = '알림 없이 시작'; }
    };
  }

  async function finish() {
    const fromLight = draft && draft.fromLight;
    closeSheet();
    if (urlPreview) { location.href = '/owner'; return; } // 주소 미리 보기 → 내 가게 화면으로
    await run();
    await loadOwner();
    await loadLights();
    paintAlertState();
    // 예시를 보고 누른 [엽니다]는 등록 뒤 저절로 켜지 않음 — 내 가게 신호(노랑 · 빨강일 수 있음)를 보고 다시 누르게(12/18 J4)
    if (fromLight) {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { window.scrollTo(0, 0); }
      if (V2) $('ctaNote').textContent = '내 가게 신호가 나왔어요. 보고 정해 주세요';
      else $('ctaNote').innerHTML = `<b>내 가게 신호가 나왔어요</b> · 보고 정해 주세요 · ${$('ctaNote').innerHTML}`;
      toast('등록했어요', V2 ? '내 가게 신호가 나왔어요. 보고 오늘 밤을 정해 주세요' : '내 가게 신호를 보고 [엽니다]를 다시 눌러 주세요');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
