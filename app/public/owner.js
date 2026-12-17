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
  const hmOfMs = (ms) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(11, 16);

  const SIG = {
    green: { cls: 'go', name: '초록', lamp: '.g' },
    yellow: { cls: 'wait', name: '노랑', lamp: '.y' },
    red: { cls: 'stop', name: '빨강', lamp: '.r' },
    grey: { cls: 'grey', name: '회색', lamp: null },
  };
  // 등록 전 예시 = 사당1동 먹자골목 한식(기획안의 계산 예시 · 첫 시범 골목 · 가게 이름 없이 골목 · 업종 평균으로)
  const DEMO = { target: 'sadang1', industry: '한식음식점' };
  const DEFAULTS = { close: 22, staff: 2, wage: 25000, util: 10000, ing: 35, tables: null, per_table: null };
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
        close: old.close ?? 22, staff: old.staff ?? 2, wage: old.wage ?? 25000, util: old.etc ?? 10000, ing: old.ing ?? 35,
        tables: null, per_table: null, alert: !!old.alert, serverSaved: false,
      };
    }
    return null;
  }
  function save() { if (P) mem.set('owner', P); }

  // ── 시작 ──
  async function init() {
    $('editBtn').addEventListener('click', () => openSetup(P && !urlPreview ? 2 : 1, { store: previewStore() }));
    $('menuBtn').addEventListener('click', () => $('myShop').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('previewBtn').addEventListener('click', onPreviewBtn);
    $('lightBtn').addEventListener('click', lightOn);
    $('restBtn').addEventListener('click', restOn);
    $('alertSwitch').addEventListener('change', onAlertSwitch);
    $('sheetBg').addEventListener('click', closeSheet);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* 알림 없이도 화면은 됨 */ });
    try { await NH.config(); } catch { /* 시계 차이 없이 */ }
    paintDemoBand();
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
    const days = R.days.map((d) => DAY_KO[d] || d).join(' · ');
    const has = !!m && Number.isFinite(Number(m.weekNights));
    const wn = has ? Math.max(0, Number(m.weekNights)) : 0;
    const wnShow = Math.min(R.nights, wn);
    const fn = has ? Math.max(0, Math.min(R.maxNth, Number(m.firstN) || 0)) : 0;
    const dots = (n, max) => `<span class="dots" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
    let s1, s2, s3;
    if (!has) {
      s1 = '가게를 등록하고 [엽니다]를 누르면 세기 시작해요';
      s2 = '[엽니다] · [오늘은 쉬어요] 어느 쪽이든 신호를 보고 정한 밤을 세요';
      s3 = `${R.nights}밤을 채운 주의 ${days} 밤에 불을 켜면 보여요`;
    } else {
      s1 = fn >= R.maxNth ? `처음 ${R.maxNth}번을 모두 켰어요` : fn > 0 ? `${fn}번 켰어요 · 다음 ${R.maxNth - fn}번도 더 밝게 켜져요` : '아직 켠 밤이 없어요 · 처음 켜는 불부터 더 밝아요';
      s2 = `[엽니다] · [오늘은 쉬어요] 둘 다 세요 · 월요일부터 새로 세요${wn < R.nights ? ` · ${R.nights - wn}밤 남았어요` : ''}`;
      s3 = m.starTonight ? (mine ? '채웠어요 · 지금 내 불 옆에 별이 반짝여요' : '채웠어요 · 오늘 밤 [엽니다]를 누르면 별이 반짝여요')
        : m.star ? `채웠어요 · ${days} 밤에 켜면 별이 반짝여요` : `${R.nights}밤을 채운 주의 ${days} 밤에 불을 켜면 보여요`;
    }
    el.innerHTML = `<div class="mhead"><div class="h2">불 켜기 미션</div>${has ? `<span class="pill lamp${m.star ? ' star' : ''}">이번 주 ${wnShow}/${R.nights}</span>` : '<span class="pill">등록하면 세요</span>'}</div>
      <div class="rule"><span class="n">1</span><div><b>처음 ${R.maxNth}번은 불이 더 밝게</b>${has ? `<span class="mrow">${dots(fn, R.maxNth)}<span>처음 켠 불 ${fn}/${R.maxNth}</span></span>` : ''}<small>${esc(s1)}</small></div></div>
      <div class="rule"><span class="n">2</span><div><b>이번 주 신호 보고 정한 밤 ${has ? `${wnShow}/${R.nights}` : `${R.nights}번`}</b>${has ? `<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${R.nights}" aria-valuenow="${wnShow}" aria-label="이번 주 정한 밤"><span style="width:${Math.round((wnShow / R.nights) * 100)}%"></span></div>` : ''}<small>${esc(s2)}</small></div></div>
      <div class="rule"><span class="n">3</span><div><b>${R.nights}밤을 채우면 ${esc(days)} 밤에 반짝이는 불</b><small>${esc(s3)}</small></div></div>
      <p class="mnote">손님 지도에 그대로 보여요 · <a href="/how#lights">불빛 읽는 법 ›</a></p>`;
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
      $('demoBand').textContent = `시연 · ${NH.md(ad.slice(0, 10))} ${when}부터 흐르는 시계`;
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
      if (P.serverSaved) q.set('device', NH.device());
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
      $('subline').textContent = e.status === 404 ? `${e.message} · 가게 설정에서 다시 골라 주세요` : `${e.message} · 잠시 뒤 새로 고침해 주세요`;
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
    $('sigPill').textContent = `${s.name} · ${NH.md(d.date)} 밤`;
    $('headline').innerHTML = headHtml(d);
    const p = d.profit;
    $('subline').innerHTML = d.signal === 'green' ? `한 시간 더 열면 약 <b>${manSigned(p)} 원</b> 남아요(어림)`
      : d.signal === 'yellow' ? `한 시간 더 열어도 남는 돈 <b>${manSigned(p)} 원</b> 안팎이에요(어림)`
        : d.signal === 'red' ? `한 시간 더 열면 약 <b>${man(-p)} 원</b> 모자라요(어림)`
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
    if (m === 'demo') pv.textContent = '예시로 보는 중 · 내 가게 등록 ›';
    else if (m === 'preview') pv.textContent = P ? '미리 보기 · 내 가게로 돌아가기 ›' : '미리 보기 · 이 가게로 등록 ›';

    renderMoney(d);
    renderWhy(d);

    // 단추
    const untilH = d.close_h + 1;
    const until = hourText(untilH);
    const strong = d.signal === 'green' || d.signal === 'yellow';
    $('lightBtn').className = strong ? 'btn' : 'btn ghost';
    $('lightBtn').innerHTML = strong ? `엽니다 <small>· ${esc(until)}까지</small>` : '그래도 엽니다';
    $('ctaNote').innerHTML = `누르면 손님 지도에 ${esc(until)}까지 내 가게 불이 켜져요`;
    $('restBtn').textContent = '오늘은 쉬어요';
    $('restBtn').classList.remove('on');
    $('notifMsg').textContent = notifText(d);
    paintChips();
    if (mine) markDone(); else if (rested) markRest();
    paintLit();
  }

  function renderMoney(d) {
    const grey = d.signal === 'grey' || d.E == null;
    $('moneyLabel').textContent = `한 시간 더 열면 남는 돈 · ${rangeText(d.close_h)}`;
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
      <div class="row"><span><i class="sw" style="background:var(--sig)"></i>예상 매출 · ${esc(rangeText(d.close_h))}</span><b>${man(E)} 원</b></div>
      ${ing != null ? `<div class="row"><span><i class="sw" style="background:#8a93ad"></i>재료비 ${Math.round(d.ingredient * 100)}%</span><b>${MINUS}${man(ing)} 원</b></div>` : ''}
      <div class="row"><span><i class="sw" style="background:#5b6581"></i>사람 · 전기 · 가스</span><b>${MINUS}${man(cost)} 원</b></div>
      <div class="row total"><span>남는 돈</span><b>${manSigned(p)} 원</b></div>`;
    const dl = String(d.diff_line || '');
    const diffHtml = esc(dl).replace(/([+−]\d+%)/, '<b>$1</b>');
    $('diff').innerHTML = dl ? (dl.startsWith('골목 사람') ? `오늘 밤 ${diffHtml}` : `오늘 밤 사람 · ${diffHtml}`) : '';
  }

  function renderWhy(d) {
    const L = d.lines || [];
    const exampleNums = (d.assumptions || []).some((a) => a.startsWith('사장님 숫자가 없어'));
    const smallB = !d.B || d.B.source == null ? '서울 상권 추정매출 2025'
      : d.B.source === 'owner' ? '사장님 입력 × 이 골목 요일 모양(서울 상권 추정매출 2025)'
        : d.B.source === 'food_total' ? '서울 상권 추정매출 2025 · 이 골목 외식 전체 점포당 어림'
          : '서울 상권 추정매출 2025 · 점포당 어림(프랜차이즈 포함)';
    const smallI = d.I && d.I.mode === 'forecast'
      ? `서울 실시간 도시데이터 · ${(d.inputs_from && d.inputs_from.today) || '저녁 6시 예측'}`
      : (d.I && d.I.why) || '서울 실시간 도시데이터';
    const smallC = `${d.staff}명 × ${won(d.wage)} + 전기 · 가스 ${won(d.util)} · ${exampleNums ? '예시 값 · 가게 설정에서 바꿔요' : '사장님 입력'}`;
    const items = d.signal === 'grey'
      ? [[IC.info, L[0], '이 골목 · 업종 자료'], [IC.people, L[1], smallI], [IC.bill, L[2], '가게 설정에서 넣어요']]
      : [[IC.coin, L[0], smallB], [IC.people, L[1], smallI], [IC.bill, L[2], smallC]];
    const li = items.filter((x) => x[1]).map(([ic, t, s]) => `<li><span class="ic">${ic}</span><div><b>${esc(t)}</b><small>${esc(s)}</small></div></li>`);
    if (d.event_line || d.lasttrain_line) li.push('<li class="ref">참고 · 셈에는 넣지 않아요</li>');   // 근거 3줄과 나눔(12/17)
    if (d.event_line) li.push(`<li class="ev"><span class="ic">${IC.event}</span><div><b>${esc(d.event_line)}</b><small>서울시 문화행사 정보 · 근거로만 보여 줘요</small></div></li>`);
    if (d.lasttrain_line) {
      const isTrain = /막차 \d/.test(d.lasttrain_line) || /라스트오더/.test(d.lasttrain_line);
      li.push(`<li class="train"><span class="ic">${IC.train}</span><div><b>${esc(d.lasttrain_line)}</b><small>${isTrain ? '서울 열린데이터광장 지하철 시간표 · 예정 시각 · 라스트오더는 가정' : '서울 상권 추정매출 2025 · 0시 뒤 매출'}</small></div></li>`);
    }
    $('why').innerHTML = li.join('');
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
    return `오늘 밤 ${s.name} · ${head} · ${manSigned(d.profit)} 원(어림)`;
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
      if (mode() === 'mine') {
        myLight = (d.lights || []).find((l) => l.kind !== 'tip' && ((l.flags && l.flags.mine) || (P.store && l.store === P.store) || (P.shop && l.shop === P.shop))) || null;   // 손님 제보 불(tip)은 내가 켠 불이 아님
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
  function markDone() {
    if (!last) return;
    const until = hourText(last.close_h + 1);
    $('lightBtn').className = 'btn done';
    $('lightBtn').innerHTML = `켰어요 <small>· ${esc(until)}까지</small>`;
    $('ctaNote').innerHTML = `${firstNote ? `<span class="first">${esc(firstNote)}</span>` : ''}손님 지도에 ${esc(until)}까지 보여요 · 오늘 <b>${lit}곳</b> · <a href="/owner/platforms">지도 앱 영업시간도 바꾸세요 ›</a>`;
    $('restBtn').classList.remove('on');
  }
  function markRest(line) {
    if (!last) return;
    $('restBtn').classList.add('on');
    $('restBtn').textContent = '오늘은 쉬어요 ✓';
    $('ctaNote').textContent = line || `오늘은 평소대로 ${hourText(last.close_h)}에 닫아요 · 신호를 보고 정한 밤으로 셌어요`;
  }
  async function lightOn() {
    if (!last) return;
    if (mode() !== 'mine') { openSetup(1, { fromLight: true, store: previewStore() }); return; }
    const untilH = last.close_h + 1;
    const until = `${String(untilH >= 24 ? untilH - 24 : untilH).padStart(2, '0')}:00`;
    try {
      const r = await NH.post('/api/lights', {
        device: NH.device(), store: P.store || null, kind: 'real', until,
        target: last.target.key, shop: P.shop, industry: (last.store && last.store.ind) || P.industry || null, lat: P.lat ?? null, lng: P.lng ?? null,
      });
      mine = true; rested = false;
      lit = r && Number.isFinite(r.today_count) ? r.today_count : lit + 1;
      const fn = Number(r && (r.firstN ?? (r.mission && r.mission.firstN) ?? (r.light && r.light.flags && r.light.flags.firstN)));
      if (fn >= 1 && fn <= 3) firstNote = `처음 켠 불이라 더 밝게 켜졌어요(${fn}/3)`;
      if (r && r.mission) paintMission(r.mission); else loadOwner();
      paintLit(); markDone();
      loadLights();
      try { if (navigator.vibrate) navigator.vibrate(30); } catch { /* 진동 없음 */ }
      toast('켰어요', firstNote || `${P.shop} · 손님 지도에 ${hourText(untilH)}까지 보여요`);
    } catch (e) {
      toast('불을 켜지 못했어요', e.message);
    }
  }
  async function restOn() {
    if (!last) return;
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
    $('ctaNote').textContent = mode() === 'mine' ? line : `${line} · 내 가게를 등록하면 정한 밤으로 세요`;
  }

  // ── 알림 켜기(NH.pushOn · A03) ──
  function showRes(html, ok) {
    const el = $('alertRes');
    el.innerHTML = html;
    el.classList.remove('hidden');
    el.classList.toggle('ok', !!ok);
  }
  async function pushOnRole(out) {
    if (typeof NH.pushOn !== 'function') { out('알림 도구를 불러오지 못했어요 · 새로 고침해 주세요', false); return { ok: false }; }
    out('알림 허락을 묻는 중이에요…', false);
    const r = await NH.pushOn('owner');
    if (r.ok) {
      out('켜졌어요 · 금 · 토 저녁 6시에 이 휴대폰으로 와요', true);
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
    showRes('알림을 껐어요 · 다시 켜면 저녁 6시에 와요', false);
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
  function openSetup(step, opts = {}) {
    draft = Object.assign({}, DEFAULTS, P || { target: (last && last.target && last.target.key) || DEMO.target }, { fromLight: !!opts.fromLight });
    if (opts.store) Object.assign(draft, opts.store);
    if (step === 2 && draft.shop) stepNums(); else if (step === 3) stepAlert(); else stepFind();
    $('sheetBg').classList.add('show'); $('sheet').classList.add('show');
    $('sheet').scrollTop = 0;
  }
  function closeSheet() { $('sheetBg').classList.remove('show'); $('sheet').classList.remove('show'); }
  const stepDots = (n) => `<div class="grab"></div><div class="steps">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  const tLabel = (key) => (targets.find((t) => t.key === key) || {}).label || '';

  async function stepFind() {
    if (!targets.length) { try { targets = (await NH.loadTargets()).targets || []; } catch { targets = []; } }
    $('sheet').innerHTML = `${stepDots(1)}
      <h3>어느 가게 사장님이세요?</h3>
      <p class="lead">${draft.fromLight ? '불을 켜려면 내 가게를 먼저 골라 주세요 · ' : ''}달빛야장 6곳 · 성수 2곳 골목 가게 목록에서 찾아요</p>
      <div class="field"><input class="inp" id="q" placeholder="가게 이름 (예: 감동한우)" autocomplete="off" value="${esc(draft.shop || '')}"></div>
      <div class="results" id="res"><p class="tiny">가게 목록을 불러오는 중…</p></div>
      <p class="tiny" style="margin:14px 0 8px">목록에 없으면 골목과 업종을 고르고 이름을 적어 주세요</p>
      <div class="chips" id="tchips">${targets.map((t) => `<button class="chip ${t.key === draft.target ? 'on' : ''}" data-k="${esc(t.key)}">${esc(t.label)}</button>`).join('')}</div>
      <div class="chips" id="ichips" style="margin-top:8px">${Object.keys(IND_SHORT).map((k) => `<button class="chip ${k === draft.industry ? 'on' : ''}" data-k="${esc(k)}">${esc(IND_SHORT[k])}</button>`).join('')}</div>
      <div class="row2" style="margin-top:20px"><button class="btn ghost" id="cancel">닫기</button><button class="btn lampb" id="next">다음</button></div>`;
    $('cancel').onclick = closeSheet;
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
      if (!typed) { $('q').focus(); $('q').placeholder = '가게 이름을 적어 주세요'; return; }
      if (typed !== draft.shop) { draft.shop = typed; draft.store = null; }
      stepNums();
    };
    if (!allStores) { try { allStores = (await NH.get('/api/stores-all')).stores || []; } catch { allStores = []; } }
    const show = () => {
      const qv = $('q').value.replace(/\s/g, '').toLowerCase();
      if (!qv) { $('res').innerHTML = `<p class="tiny">${allStores.length.toLocaleString('ko-KR')}곳에서 찾아요</p>`; return; }
      const hit = allStores.filter((s) => `${s.nm}${s.br || ''}`.replace(/\s/g, '').toLowerCase().includes(qv)).slice(0, 30);
      $('res').innerHTML = hit.length
        ? hit.map((s, i) => `<button data-i="${i}" class="${s.id === draft.store ? 'on' : ''}"><span><b>${esc(s.nm)}${s.br ? ' ' + esc(s.br) : ''}</b><br><small>${esc(s.sc || '')}</small></span><small>${esc(tLabel(s.t || s.area))}</small></button>`).join('')
        : '<p class="tiny">목록에 없어요 · 아래에서 골목 · 업종을 고르고 다음을 누르세요</p>';
      $('res').querySelectorAll('button').forEach((b) => (b.onclick = () => {
        const s = hit[Number(b.dataset.i)];
        Object.assign(draft, { shop: s.nm + (s.br ? ' ' + s.br : ''), store: s.id, target: s.t || s.area, industry: s.ind || draft.industry, lat: s.lat, lng: s.lng });
        stepNums();
      }));
    };
    $('q').oninput = show;
    show();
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
      <div class="field"><span class="q">재료비(매출 중)</span>${chipRow('cIng', [[25, '25%'], [30, '30%'], [35, '보통 35%'], [40, '40%'], [45, '45%']], draft.ing)}</div>
      <div class="sum"><span>한 시간 더 열면 드는 돈<small id="costLine">${esc(costLine())}</small></span><b id="costOut">${man(costOf())} 원</b></div>
      <div class="field"><span class="q">평일(월~목) 보통 날, 문 닫기 전 마지막 한 시간에 몇 테이블 받으세요? <small class="tiny">권함</small></span>${chipRow('cTables', [['0~1', '0~1'], ['2~3', '2~3'], ['4~5', '4~5'], ['6+', '6 이상'], ['none', '모르겠어요']], draft.tables || (draft.tablesAsked ? 'none' : ''))}</div>
      <div class="field" id="perField"><span class="q">한 테이블에 보통 얼마 나와요?</span>${chipRow('cPer', [[30000, '3만'], [50000, '5만'], [80000, '8만'], [120000, '12만']], draft.per_table)}</div>
      <div class="note-box" id="mNote" style="margin-bottom:18px"></div>
      <div class="row2"><button class="btn ghost" id="back">이전</button><button class="btn lampb" id="next">저장하고 다음</button></div>`;
    const bind = (id, key, num) => $(id).querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
      draft[key] = num ? Number(b.dataset.v) : b.dataset.v;
      $(id).querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
      upd();
    }));
    function upd() {
      $('costOut').textContent = `${man(costOf())} 원`;
      $('costLine').textContent = costLine();
      const noT = !draft.tables || draft.tables === 'none';
      $('perField').classList.toggle('hidden', draft.tables === 'none');
      if (noT) {
        $('mNote').textContent = draft.tables === 'none'
          ? '골목 평균에는 밤에 일찍 닫는 가게까지 들어가서 대부분 빨강이 나와요 · 대충이라도 넣으시면 훨씬 맞아요'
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
        const r = await NH.post('/api/owner/profile', {
          device: NH.device(), store: P.store || null, close: P.close, staff: P.staff, wage: P.wage, util: P.util,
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
      <div class="row2"><button class="btn ghost" id="no">나중에</button><button class="btn lampb" id="yes">알림 받기</button></div>`;
    const out = (html, ok) => { const el = $('stepRes'); el.innerHTML = html; el.classList.remove('hidden'); el.classList.toggle('ok', !!ok); };
    $('no').onclick = () => finish();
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
    if (fromLight) lightOn();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
