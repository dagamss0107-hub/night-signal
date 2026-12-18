// 상인회 골목 약속(/alley · /alley/{골목키}) — 같이 여는 날 제안 → 가게 참여 → 참여 수가 바로 오름
//   골목 한 판 = GET /api/alley/{key}?device= → area · promises[{id, date, title, by, joins[{shop, at, mine}], count, past, mine}] · members · members_total(골목 가게 수) · help · dalbit_line · date
//   좋은 날    = GET /api/good-days?target=  → picks[{date, dow, score, reason, events[], has_promise}] · rule · events(받은 때) — 못 받으면 그 칸을 숨김(숫자를 지어내지 않음)
//   제안 넣기  = POST /api/promises {target, date, title, by, device}  (서버가 상인회 코드를 받지 않음 · 12/16 확인)
//   참여       = POST /api/promises/{id}/join {shop, device}           → {promise, already, why} · 같은 휴대폰 · 같은 가게 이름은 한 번만
//   참여 취소하기 = POST /api/promises/{id}/leave {shop, device}          → {promise, left} · 참여한 그 휴대폰에서만(mine 인 약속에만 단추)
//   12초마다 다시 받고, 참여 수가 오른 약속은 숫자를 튕기고 테두리를 한 번 밝힘
(function () {
  const $ = (id) => document.getElementById(id);
  const { esc, md, mem } = NH;
  const POLL_MS = 12000;
  const V2 = document.documentElement.getAttribute('data-skin') === 'v2';   // 새 판 미리 보기(?skin=v2 · head 고리가 붙임)
  const TRY = V2 ? (String(NH.q('try') || '').match(/^[a-f]$/) || [''])[0] : '';   // '켜는 느낌' 후보(?try=a~f · 12/18 23:0x · 다감님이 고르시면 하나만 남김)
  let Try = null;                // lib/alley-try.js(후보를 볼 때만 불러옴)
  const pathKey = (location.pathname.match(/^\/alley\/([a-z0-9_]+)$/) || [])[1] || null;

  let targets = [];
  let key = null;
  let data = null;               // 마지막 /api/alley 답
  let lastSig = '';              // 그린 것의 지문(같으면 다시 안 그림 · 움직임이 끊기지 않게)
  const lastCount = new Map();   // 약속 id → 직전 참여 수
  const lastNames = new Map();   // 약속 id → 직전 참여 가게 이름들
  let firstDraw = true;
  let pick0 = null;              // 좋은 날 추천 1번(약속 없는 골목의 큰 단추 · 새 판)
  let timer = null;
  let busy = false;

  // ── 내 가게(사장님 화면에서 등록한 가게 → 없으면 여기서 적은 이름) ──
  function ownerProfile() {
    const p = mem.get('owner', null);
    return p && p.shop ? p : null;
  }
  // '21:30' → '밤 9:30'(사장님 화면 시연 띠와 같은 꼴 · J25)
  function clock(hm) {
    const h = Number(String(hm).slice(0, 2)); const mi = String(hm).slice(3, 5);
    if (!Number.isFinite(h) || !mi) return String(hm);
    const w = h >= 21 ? '밤' : h >= 18 ? '저녁' : h >= 12 ? '오후' : h >= 6 ? '오전' : '새벽';
    return `${w} ${h % 12 || 12}:${mi}`;
  }
  const myShop = () => { const p = ownerProfile(); return (p ? p.shop : String(mem.get('shop', '') || '')).trim(); };

  function drawMyShop() {
    const p = ownerProfile();
    const el = $('myShopBody');
    if (p) {
      const other = p.target && key && p.target !== key ? targets.find((t) => t.key === p.target) : null;
      el.innerHTML = `<div class="who"><b>${esc(p.shop)}</b><span class="muted">이름으로 참여해요</span></div>`
        + (other ? `<p class="msg">내 가게는 ${esc(other.label)} 가게예요 · <a class="inl" href="/alley/${esc(other.key)}">${esc(other.label)} 약속 보기 ›</a></p>` : '')
        + `<p class="tiny">사장님 화면에서 등록한 가게예요 · <a class="inl" href="/owner">오늘 밤 신호 보기 ›</a></p>`;
      return;
    }
    el.innerHTML = `<div class="field" style="margin-bottom:6px"><label for="shop">가게 이름</label>
        <input class="inp" id="shop" maxlength="40" placeholder="예: 골목식당" value="${esc(mem.get('shop', '') || '')}">
        <span class="hint">이 이름으로 참여 가게에 올라가요</span></div>
      <p class="tiny"><a class="inl" href="/owner/start">사장님 1분 등록 ›</a> 을 하면 가게 이름이 저절로 들어와요</p>`;
    // 이름은 적는 대로 기억 · 목록은 조금 뒤에 다시 그림(이름을 적고 바로 [참여]를 누를 때 단추가 바뀌어 누름이 사라지지 않게)
    $('shop').addEventListener('input', () => mem.set('shop', $('shop').value.trim()));
    $('shop').addEventListener('change', () => setTimeout(() => { if (!busy) drawProms(); }, 500));
  }

  // ── 골목 고르기 ──
  function drawAreas() {
    // 건대 먼저 · 달빛야장 골목 · 그다음 성수
    const order = (t) => (t.key === 'kondae' ? 0 : t.dalbit ? 1 : 2);
    const list = targets.slice().sort((a, b) => order(a) - order(b));
    $('areas').innerHTML = list.map((t) => `<button type="button" class="chip${t.key === key ? ' on' : ''}" data-k="${esc(t.key)}" aria-pressed="${t.key === key}">${esc(t.label)}</button>`).join('');
    if (V2 && $('v2Pick')) { const t = targets.find((x) => x.key === key); $('v2Pick').querySelector('summary').textContent = t ? t.label : '골목 고르기'; $('v2Pick').open = false; }   // 새 판: 고르면 이름 한 줄로 접힘
  }
  $('areas').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b || b.dataset.k === key) return;
    setArea(b.dataset.k, true);
  });
  function setArea(k, push) {
    key = k;
    mem.set('alley.area', k);
    if (push) { try { history.replaceState(null, '', '/alley/' + k); } catch { /* 주소 그대로 */ } }
    pick0 = null; data = null; lastSig = ''; lastCount.clear(); lastNames.clear(); firstDraw = true;
    $('proms').innerHTML = `${V2 ? '<p class="v2-wait">불 켜진 가게를 찾고 있어요</p>' : ''}<span class="skel" style="height:96px;border-radius:22px"></span>`;
    $('areaLine').textContent = '';
    $('makeMsg').textContent = '';
    drawAreas(); drawMyShop();
    load(); loadGood(); drawDemand();
  }

  // ── 이 동네를 찾는 검색(12/17 · 네이버 검색광고 공식 API 한 달 검색 수 · 신호 셈에는 안 씀) ──
  let demandJob = null;
  const getJ = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const about = (n) => (n >= 10000 ? `${Math.round(n / 1000) / 10}만` : (Math.round(n / 100) * 100).toLocaleString('ko-KR'));
  async function drawDemand() {
    const k = key;
    demandJob = demandJob || Promise.all([getJ('/stage-data/search-8.json'), getJ('/stage-data/subway-8.json'), getJ('/stage-data/dalbit-run.json')]);
    const [S, W, D] = await demandJob;
    if (k !== key) return;                        // 그 사이 다른 골목을 고름
    const rows = [];
    // ① 달빛야장 시범 운영(서울시 발표) — 1기 6곳만
    const dr = D && D.areas && D.areas[k];
    if (dr) rows.push(dr.run
      ? `달빛야장 시범 운영 ${esc(dr.run)} · 그때 상권 하루 매출이 <b>최대 ${dr.best}%</b> 늘었어요<small>서울시 발표 12/15 · 내년 상반기 본격 운영 계획</small>`
      : '서울시가 뽑은 <b>달빛야장 1기</b> 골목이에요 · 내년 상반기 본격 운영 계획<small>서울시 발표 12/15</small>');
    // ② 밤 9~12시 대표역 승하차(서울 열린데이터 · 한 달 합계의 하루 평균)
    const stn = W && W.meta.of[k]; const w = stn && W.stations[stn];
    if (w) rows.push(`밤 9~12시 ${esc(stn)}역에서 타고 내리는 사람은 하루 평균 <b>약 ${about(w.night.on + w.night.off)} 명</b>이에요<small>서울 열린데이터 지하철 승하차 · ${Number(String(W.meta.month).slice(4))}월 평균 · 탄 사람 ${w.night.on.toLocaleString('ko-KR')} · 내린 사람 ${w.night.off.toLocaleString('ko-KR')}</small>`);
    // ③ 이 동네를 찾는 검색(네이버 검색광고 공식 API 한 달 검색 수)
    const g = S && S.meta.of[k]; const s = g && S.areas[g];
    if (s) {
      const [, m, d] = String(S.meta.fetched).split('-').map(Number);
      const two = [s.top.find((x) => /맛집$/.test(x.word)), s.top.find((x) => /술집$/.test(x.word))].filter(Boolean).map((x) => x.word.replace(/(맛집|술집)$/, ' $1'));
      rows.push(`‘${esc(two.join(' · '))}’처럼 이 동네를 찾는 검색이 한 달에 <b>약 ${Math.round(s.total / 1000) / 10}만 번</b>이에요<small>네이버 검색량 · ${esc(g)} 일대 낱말 ${s.words}개 합 · ${m}월 ${d}일 받음</small>`);
    }
    $('demand').classList.toggle('hidden', !rows.length);
    $('demand').innerHTML = rows.map((r) => `<p>${r}</p>`).join('');
  }

  // ── 골목 한 줄 ──
  function drawAreaLine() {
    const a = data.area;
    const lit = (data.members || []).filter((m) => m.lit).length;
    const parts = [`<b>${esc(a.label)}</b>`, `<span>${esc([a.gu, a.dong].filter(Boolean).join(' '))}</span>`];
    if (a.dalbit) parts.push('<span class="pill dalbit" title="달빛상품권은 17~24시에만 · 결제 전 가게에 확인">달빛야장</span>');
    if (a.key === 'seongsu_stn' || a.key === 'seongsu_cafe') parts.push('<span class="pill trial-t" title="성수역 · 성수동 카페거리 = 현장 체험 골목(손님 지도에서는 한 묶음)">현장 체험</span>');   // 12/18 J19
    if (data.help && data.help.on) parts.push('<a class="pill help-t" href="/how#help" title="서울시 데이터로 고른 응원 골목 · 기준 보기" style="min-height:44px">응원 골목 · 기준 보기 ›</a>');
    // data.lit = 손님 지도와 같은 수(이 골목에 지금 불 켜진 가게 전부 · 판 a35 부터) · 없으면 앞처럼 등록한 가게 가운데
    const nowLit = data.lit ?? lit; const reg = (data.members || []).length;
    if (reg || nowLit) parts.push(`<span>${[reg ? `등록한 가게 ${reg}곳` : '', nowLit ? `지금 불 켠 가게 ${nowLit}곳` : ''].filter(Boolean).join(' · ')}</span>`);
    const t = String(data.now || '').slice(11, 16);
    parts.push(`<span class="tick">${t ? esc(clock(t)) + ' 기준 · ' : ''}${POLL_MS / 1000}초마다 새로 받아요</span>`);
    $('areaLine').innerHTML = parts.join('');
  }

  // ── 제안된 날 ──
  function drawProms() {
    if (!data) return;
    const shop = myShop();
    const slogan = V2 && document.querySelector('.doc-head h1') ? document.querySelector('.doc-head h1').textContent : '';
    const list = (data.promises || []).slice().sort((a, b) => (a.past - b.past) || a.date.localeCompare(b.date) || String(b.created).localeCompare(String(a.created)));
    // 지금 불 켠 등록 가게 이름(화면이 이미 받는 members 만 · 없으면 줄을 안 씀 · J25)
    const mems = data.members || [];
    const litNames = new Set(mems.filter((m) => m.lit).map((m) => m.nm));
    const sig = JSON.stringify([shop, data.date, data.members_total, mems.length, [...litNames], mems.map((m) => m.until || 0), list.map((p) => [p.id, p.date, p.title, p.by, p.past, !!p.mine, p.joins.map((j) => j.shop)])]);
    if (sig === lastSig) return;
    lastSig = sig;
    const el = $('proms');
    if (!list.length) {
      el.innerHTML = `<div class="empty-box"><b>${V2 ? esc(slogan).replace(', ', ',<br>') : '아직 제안된 날이 없어요'}</b>${V2 ? (pick0 ? `${esc(v2First(pick0.reason))}` : '아직 정한 날이 없어요') : ''}${V2 ? '' : $('goodCard').classList.contains('hidden') ? '\'상인회 제안 넣기\'에서 첫 날을 올려 보세요.' : '데이터가 고른 좋은 날에서 [이 날로 제안하기]를 눌러 첫 날을 올려 보세요.'}</div>`;
      if (V2) el.insertAdjacentHTML('beforeend', `<button class="big" type="button" data-propose="${esc(pick0 ? pick0.date : '')}">${pick0 ? `${esc(md(pick0.date))}에 같이 켜자고 하기` : '같이 켤 날 정하기'}</button><p class="msg" data-pmsg role="status"></p>`);
      firstDraw = false;
      return;
    }
    const total = Number(data.members_total) > 0 ? Number(data.members_total) : null;
    // 다시 그려도 적던 가게 이름 · 커서가 사라지지 않게(J25)
    const keep = new Map([...el.querySelectorAll('[data-shopin]')].map((i) => [i.dataset.shopin, i.value]));
    const focusId = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.shopin || null : null;
    if (V2) el.innerHTML = list.map((p, i) => (i && !p.past ? v2More(p, shop) : v2Prom(p, { shop, total, mems, litNames }))).join('');   // 큰 단추는 첫 약속 하나만
    else el.innerHTML = list.map((p) => {
      const n = p.joins.length;
      const before = lastCount.get(p.id);
      const up = !firstDraw && before != null && n > before;
      const fresh = !firstDraw && before == null;
      const old = lastNames.get(p.id) || new Set();
      const mine = !!p.mine;                                             // 이 휴대폰이 참여한 약속(거둘 수 있음)
      const named = !!shop && p.joins.some((j) => j.shop === shop);       // 같은 이름으로 올라가 있음(다른 휴대폰 · 옛 참여)
      const today = p.date === data.date;
      const names = p.joins.map((j) => `<span class="pill${j.mine || j.shop === shop ? ' me' : ''}${!firstDraw && !old.has(j.shop) ? ' new' : ''}">${esc(j.shop)}</span>`).join('');
      let act = '';
      if (p.past) act = '<span class="msg">지난 약속이에요</span>';
      else if (mine) act = `<span class="joined">우리 가게 참여했어요</span><button class="btn ghost sm" type="button" data-leave="${esc(p.id)}">참여 취소하기</button>`;
      else if (named) act = '<span class="joined">우리 가게 참여했어요</span>';
      else act = `${shop ? '' : `<input class="inp shop-in" style="flex:1 1 100%" data-shopin="${esc(p.id)}" maxlength="40" placeholder="우리 가게 이름(예: 골목식당)" aria-label="참여할 가게 이름" enterkeyhint="done">`}<button class="btn lampb sm" type="button" data-join="${esc(p.id)}">우리 가게도 참여</button>`;
      const litN = mems.length && n && today && !p.past ? p.joins.filter((j) => litNames.has(j.shop)).length : null;
      return `<article class="prom${today ? ' today' : ''}${p.past ? ' past' : ''}${up || fresh ? ' flash' : ''}" data-id="${esc(p.id)}">
        <div class="head">
          <div><h3>${esc(p.title)}${p.demo ? ' <span class="pill trial-t demo-t">시연</span>' : ''}</h3><div class="when">${esc(md(p.date))}${today ? ' · 오늘 밤' : ''} · 제안 ${esc(p.by || '상인회')}</div></div>
          <div class="cnt" aria-live="polite"><b class="num${n ? '' : ' zero'}${up ? ' bump' : ''}">${n}</b>${total ? `곳 참여 · 골목 가게 ${total}곳` : '곳 참여'}</div>
        </div>
        ${names ? `<div class="names" aria-label="참여 가게">${names}</div>` : '<div class="msg">아직 참여한 가게가 없어요 · 첫 가게가 되어 주세요</div>'}
        ${litN != null ? `<div class="msg">약속한 ${n}곳 중 지금 불 켠 곳 ${litN}곳</div>` : ''}
        <div class="act">${act}<span class="msg" data-msg role="status"></span></div>
      </article>`;
    }).join('');
    for (const [id, v] of keep) { const i = el.querySelector(`[data-shopin="${CSS.escape(id)}"]`); if (i) i.value = v; }
    if (focusId) { const i = el.querySelector(`[data-shopin="${CSS.escape(focusId)}"]`); if (i) i.focus(); }
    for (const p of list) { lastCount.set(p.id, p.joins.length); lastNames.set(p.id, new Set(p.joins.map((j) => j.shop))); }
    firstDraw = false;
  }

  // 새 판: 약속 하나 = 골목 그림(다감님이 뮤즈에서 통과시킨 03-alley) — 글 자리만 바꾸고 숫자 · 참여 · 거두기 길은 위와 같음
  //   간판 = 참여한 가게(등불색 + 몇 시까지) · 등록했지만 아직인 가게(어둡게 · 미정) · 맨 끝 = 우리 가게(누르면 켜짐 / 거둠 · 이름을 모르면 간판 위에 바로 적음)
  //   후킹 한 줄은 여기 한 곳에서만 고침 — 알림은 사장님이 불을 켤 때 알림 켠 손님에게만 가므로 오늘 약속에만 씀(조종석 23:08 · 다감님이 다른 글을 고르시면 이 두 줄만)
  const HOOK = '불을 켜면 알림 켠 손님에게 바로 <b>알려요</b>';
  const HOOK_LATER = '같이 켜면 골목이 더 <b>밝아져요</b>';
  let hookOn = false;   // 골목 불 알림이 켜진 서버인지(GET /api/guest/loop) — 꺼져 있으면 알림 얘기를 하지 않음
  const V2_MAX = 5;   // 간판은 우리 가게까지 여섯 — 390×664 화면에 단추까지 들어오게(나머지는 'N곳 더')
  function v2More(p, shop) {
    const n = p.joins.length; const mine = !!p.mine; const named = !!shop && p.joins.some((j) => j.shop === shop);
    const before = lastCount.get(p.id); const up = !firstDraw && before != null && n > before;
    const names = p.joins.slice(-5).map((j) => `<b class="sign-on">${esc(p.demo ? String(j.shop).replace(/^.+? · /, '') : j.shop)}</b>`).join('');
    const act = mine ? `<p class="under"><span class="joined">우리 가게도 켜기로 했어요</span><button type="button" data-leave="${esc(p.id)}">참여 취소하기</button></p>`
      : named ? '<p class="under"><span class="joined">우리 가게도 켜기로 했어요</span></p>'
        : `<div class="v2-join">${shop ? '' : `<input class="shop-in" data-shopin="${esc(p.id)}" maxlength="40" placeholder="우리 가게 이름" aria-label="참여할 가게 이름" enterkeyhint="done">`}<button type="button" data-join="${esc(p.id)}">우리 가게도 켜기</button></div>`;
    return `<article class="prom v2-more" data-id="${esc(p.id)}"><h3>${esc(md(p.date))}${n ? '에도 같이 켜져요' : '에도 같이 켤까요?'}</h3>
        <div class="cnt" aria-live="polite"><b class="num${n ? '' : ' zero'}${up ? ' bump' : ''}">${n}</b>${n ? '곳 켜기로 했어요' : '첫 가게를 기다려요'}</div>
        ${names ? `<div class="v2-names">${names}</div>` : ''}<div class="act">${act}<span class="msg" data-msg role="status"></span></div></article>`;
  }
  function v2Prom(p, { shop, total, mems, litNames }) {
    const n = p.joins.length;
    const before = lastCount.get(p.id);
    const up = !firstDraw && before != null && n > before;
    const old = lastNames.get(p.id);
    const mine = !!p.mine;
    const named = !!shop && p.joins.some((j) => j.shop === shop);
    const today = p.date === data.date;
    const till = (String(p.title).match(/(\d{1,2})시까지/) || [])[0] || '';
    const day = today ? '오늘 밤' : md(p.date);
    const head = p.past ? esc(p.title) : !n ? `${esc(day)},<br>우리 골목 같이 켤까요?` : till ? `${esc(day)}, 우리 골목은<br>${esc(till)} 켜져요` : `${esc(day)},<br>우리 골목이 같이 켜져요`;
    const own = !p.past && /같이 (엽니다|늦게까지 열어요)/.test(p.title) ? '' : p.title;   // 상인회가 직접 쓴 한 줄은 그대로 보임(기본 글이면 위 문장과 겹쳐 뺌)
    const strip = (s) => (p.demo ? String(s).replace(/^.+? · /, '') : s);   // 시연 간판은 '건대 · 한식 ①' → '한식 ①'
    const isMe = (j) => j.mine || (!!shop && j.shop === shop);
    const others = p.joins.filter((j) => !isMe(j)); const me = p.joins.find(isMe);
    const more = Math.max(0, others.length - V2_MAX);
    const joined = new Set(p.joins.map((j) => j.shop));
    const undecided = mems.filter((m) => !joined.has(m.nm) && m.nm !== shop);
    const li = (cls, body) => `<li class="v2-sign${cls}">${body}</li>`;
    const until = (nm) => { const t = String((mems.find((m) => m.lit && m.nm === nm) || {}).until || ''); const h = Number(t.slice(0, 2)); const mi = t.slice(3, 5); return /^\d\d:\d\d$/.test(t) ? ` · ${h % 12 || 12}시${mi === '00' ? '' : mi === '30' ? ' 반' : ` ${Number(mi)}분`}까지` : ''; };   // 켠 가게의 실제 마감 시각(a35 부터 · 없으면 빈칸)
    const sub = (j) => (today && litNames.has(j.shop) ? `지금 불 켬${until(j.shop)}` : till || '같이 켜요');
    const signs = p.past ? [] : [
      ...others.slice(more).map((j) => li(old && !firstDraw && !old.has(j.shop) ? ' new' : '', `<b class="sign-on">${esc(strip(j.shop))}</b><span class="sign-sub">${esc(sub(j))}</span>`)),
      ...undecided.slice(0, Math.max(0, Math.min(3, V2_MAX - others.length))).map((m) => li(' off', `<b class="sign-off">${esc(m.nm)}</b><span class="sign-sub">아직</span>`)),
      me ? li(` own${old && !firstDraw && !old.has(me.shop) ? ' new' : ''}`, mine ? `<button type="button" data-sign="${esc(p.id)}" aria-pressed="true"><b class="sign-on">${esc(me.shop)}</b><span class="sign-sub">우리 가게 · ${esc(sub(me))}</span></button>` : `<b class="sign-on">${esc(me.shop)}</b><span class="sign-sub">우리 가게 · ${esc(sub(me))}</span>`)
        : shop ? li(' off own', `<button type="button" data-sign="${esc(p.id)}" aria-pressed="false"><b class="sign-off">${esc(shop)}</b><span class="sign-sub">우리 가게 · 아직</span></button>`)
          : li(' off own', `<input class="shop-in" data-shopin="${esc(p.id)}" maxlength="40" placeholder="우리 가게 이름" aria-label="참여할 가게 이름" enterkeyhint="done"><span class="sign-sub">우리 가게 · 아직</span>`),
    ];
    const dim = p.past ? '' : undecided.length ? ` · ${undecided.length}곳은 아직` : total ? ` · 골목 가게 ${total}곳` : '';
    const cnt = `<b class="num${n ? '' : ' zero'}${up ? ' bump' : ''}">${n}</b>${n ? `곳 ${p.past ? '참여' : '켜기로 했어요'}<span class="dim">${dim}</span>` : p.past ? '참여한 가게가 없었어요' : '첫 가게를 기다려요'}`;
    const hook = hookOn && today ? HOOK : HOOK_LATER;
    const when = `<div class="when">${own && !p.past ? `${esc(own)}<br>` : ''}${esc(p.by || '상인회')}에서 제안했어요${p.demo && !/^시연/.test(p.by || '') ? ' <span class="pill trial-t demo-t">시연</span>' : ''}</div>`;
    if (Try && !p.past) return `<article class="prom${today ? ' today' : ''}" data-id="${esc(p.id)}">${Try.html(TRY, { esc, id: p.id, shop: shop || (me && me.shop) || '', mine, named: named && !mine, head, cnt, when, hook: hookOn, today, date: p.date, till, area: data.area.label, neighbors: [...others.slice(more).map((j) => ({ nm: strip(j.shop) })), ...undecided.slice(0, Math.max(0, V2_MAX - others.length)).map((m) => ({ nm: m.nm, off: true }))] })}</article>`;
    const act = p.past ? '<span class="msg">지난 약속이에요</span>'
      : mine ? `<span class="joined">우리 가게도 켜기로 했어요</span><p class="under"><button type="button" data-leave="${esc(p.id)}">참여 취소하기</button>${today ? '<a class="v2-go" href="/owner">불 켜러 가기 ›</a>' : ''}</p>`
        : named ? '<span class="joined">우리 가게도 켜기로 했어요</span>'
          : `<button class="big" type="button" data-join="${esc(p.id)}">우리 가게도 켜기</button>${today ? '<p class="under"><a href="/owner">오늘 밤 신호 먼저 보기</a></p>' : ''}`;
    return `<article class="prom${today ? ' today' : ''}${p.past ? ' past' : ''}" data-id="${esc(p.id)}">
        <h3>${head}</h3>
        <div class="cnt" aria-live="polite">${cnt}</div>
        ${signs.length ? `<ul class="v2-road" aria-label="참여 가게">${signs.join('')}</ul>` : ''}
        ${more ? `<p class="msg">켜기로 한 가게가 ${more}곳 더 있어요</p>` : ''}
        ${p.past || mine || named ? '' : `<p class="hook">${hook}</p>`}
        <div class="act">${act}<span class="msg" data-msg role="status"></span></div>
        <div class="when">${own && !p.past ? `${esc(own)}<br>` : ''}${esc(p.by || '상인회')}에서 제안했어요${p.demo && !/^시연/.test(p.by || '') ? ' <span class="pill trial-t demo-t">시연</span>' : ''}</div>
      </article>`;
  }

  $('proms').addEventListener('click', async (e) => {
    const pr = e.target.closest('button[data-propose]');   // 새 판: 약속 없는 골목 — 좋은 날 1번을 제안 칸에 넣고 그대로 올림(아래 [이 날로 제안 올리기]와 같은 길)
    if (pr) {
      if (!pr.dataset.propose) { $('make').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      $('pdate').value = pr.dataset.propose; pr.disabled = true; pr.textContent = '올리는 중…';
      new MutationObserver((_, o) => { o.disconnect(); if (!document.contains(pr)) return; pr.disabled = false; pr.textContent = `${md(pr.dataset.propose)}에 같이 켜자고 하기`; const m = $('proms').querySelector('[data-pmsg]'); if (m && $('makeMsg').classList.contains('bad')) m.textContent = $('makeMsg').textContent; }).observe($('makeMsg'), { childList: true });
      $('form').requestSubmit(); return;
    }
    const sg = e.target.closest('button[data-sign]');   // 새 판 우리 가게 간판 = 아래 단추를 누른 것과 같음
    if (sg) { const t = sg.closest('.prom').querySelector('button[data-join], button[data-leave]'); if (t) t.click(); return; }
    const b = e.target.closest('button[data-join], button[data-leave]');
    if (!b || busy) return;
    const box = b.closest('.prom');
    const say = (t, bad) => { const m = box.querySelector('[data-msg]'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
    let shop = myShop();
    const label = b.textContent;
    const back = () => { if (document.contains(b)) { b.disabled = false; b.textContent = label; } };
    if (b.dataset.leave) {
      busy = true; b.disabled = true; b.textContent = '거두는 중…'; say('');
      try {
        const r = await NH.post(`/api/promises/${encodeURIComponent(b.dataset.leave)}/leave`, { shop, device: NH.device() });
        await load();
        if (r && !r.left) { back(); say('취소할 참여가 없어요', true); }
      } catch (err) {
        back();
        say(`거두지 못했어요 · ${err.message}`, true);   // 서버 답 그대로
      }
      busy = false;
      return;
    }
    const inl = box.querySelector('[data-shopin]');
    if (!shop && inl && inl.value.trim()) {
      shop = inl.value.trim().slice(0, 40);
      mem.set('shop', shop);
      if ($('shop')) $('shop').value = shop;
    }
    if (!shop) {
      say('가게 이름을 먼저 적어 주세요', true);
      if (inl) { inl.focus(); return; }
      const inp = $('shop');
      if (inp) { inp.focus(); $('myShop').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      return;
    }
    busy = true; b.disabled = true; b.textContent = '참여하는 중…'; say('');
    try {
      const r = await NH.post(`/api/promises/${encodeURIComponent(b.dataset.join)}/join`, { shop, device: NH.device() });
      await load();
      if (r && r.already && document.contains(b)) { back(); say(r.why === 'device' ? '이 휴대폰은 이미 참여했어요' : '같은 이름의 가게가 이미 참여했어요', true); }
    } catch (err) {
      back();
      say(`참여하지 못했어요 · ${err.message}`, true);   // 서버 답 그대로
    }
    busy = false;
  });

  $('proms').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-shopin]')) return;
    e.preventDefault();
    const b = e.target.closest('.prom') && e.target.closest('.prom').querySelector('button[data-join]');
    if (b) b.click();
  });

  // ── 이 골목에 등록한 가게 ──
  function drawMembers() {
    const ms = data.members || [];
    $('membersCard').classList.toggle('hidden', !ms.length);
    if (!ms.length) return;
    $('membersH').textContent = `이 골목에 등록한 가게 ${ms.length}곳`;
    const row = (m) => {
      const tags = [];
      if (m.lit) tags.push('<span class="pill lit"><span class="dot"></span>지금 불 켬</span>');
      if (m.kind === 'bar') tags.push('<span class="pill bar-t">술집</span>');
      if (m.onnuri === 'match') tags.push('<span class="pill onnuri">온누리</span>'); else if (m.onnuri === 'owner') tags.push('<span class="pill onnuri owner">온누리 · 사장님 표시</span>');
      if (m.dalbit === 'match') tags.push('<span class="pill dalbit">달빛</span>'); else if (m.dalbit === 'owner') tags.push('<span class="pill dalbit owner">달빛 · 사장님 표시</span>');
      if (!m.verified) tags.push('<span class="pill grey-t">확인 전</span>');
      return `<div class="mem${m.verified ? '' : ' wait'}"><b>${esc(m.nm)}</b>${tags.join('')}</div>`;
    };
    const shown = ms.slice(0, 30);
    $('members').innerHTML = shown.map(row).join('') + (ms.length > shown.length ? `<div class="mem"><span class="muted">외 ${ms.length - shown.length}곳</span></div>` : '');
  }

  // ── 받기 ──
  async function load() {
    const k = key;
    try {
      const d = await NH.get('/api/alley/' + encodeURIComponent(k) + '?device=' + encodeURIComponent(NH.device()));
      if (k !== key) return;   // 그 사이 다른 골목을 골랐으면 버림
      data = d;
      drawAreaLine(); drawProms(); drawMembers();
      if (!$('pdate').min && d.date) { $('pdate').min = d.date; if (!$('pdate').value) $('pdate').value = d.date; }
    } catch (err) {
      if (k !== key) return;
      if (!data) $('proms').innerHTML = `<div class="empty-box"><b>골목 약속을 불러오지 못했어요</b>${esc(err.message)} · 잠시 뒤 다시 받아 볼게요</div>`;
    }
  }

  // 새 판: 이유 첫 구절은 한 줄로 보이고(시간은 '밤 9~12시'로 풀어 씀), [이유 더 보기] 안에는 행사 수 한 문장 + 행사 목록(제목 한 줄 · 종류와 거리 한 줄) — 같은 문장을 두 번 쓰지 않음
  const v2First = (reason) => String(reason || '').split(' · ')[0].replace(/밤\(21~24시\)/, '밤 9~12시').replace('이 골목 평소보다', '평소보다').replace(/높음$/, '높아요').replace(/낮음$/, '낮아요');
  function v2Reason(reason, events) {
    const [, near = '', ...names] = String(reason || '').split(' · ');
    const m = near.match(/^([\d.]+km) 안 행사 (\d+)건(?:\(1~3일짜리 (\d+)건\))?$/);
    const line = m ? `${m[1]} 안에 행사가 ${m[2]}건 있어요.${m[3] ? ` 그중 ${m[3]}건은 1~3일만 열려요.` : ''}` : near;
    const list = (events || []).map((e) => [e.title, [e.src === 'KOPIS' ? '공연' : '', e.dist_km != null ? `${e.dist_km}km` : '', e.seats >= 500 ? `${Number(e.seats).toLocaleString('ko-KR')}석` : ''].filter(Boolean).join(', ')]);
    const top = names.join(' · '); if (top && !list.some(([t]) => t === top)) list.unshift([top, '']);   // 서버가 이유에 적은 행사가 목록에 없으면 맨 앞에
    const more = (line ? `<p>${esc(line)}</p>` : '') + (list.length ? `<ul class="v2-evs">${list.map(([t, d]) => `<li>${esc(t)}${d ? `<span>${esc(d)}</span>` : ''}</li>`).join('')}</ul>` : '');
    return `<p>${esc(v2First(reason))}</p>${more ? `<details class="v2-src"><summary>이유 더 보기</summary>${more}</details>` : ''}`;
  }

  // 같이 열기 좋은 날 — 서버가 준 추천만(못 받으면 칸을 숨김)
  async function loadGood() {
    const k = key;
    let d = null;
    try { d = await NH.get('/api/good-days?target=' + encodeURIComponent(k)); } catch { d = null; }
    if (k !== key) return;
    const picks = (d && d.picks) || [];
    pick0 = picks.find((p) => !p.has_promise) || null;
    $('goodCard').classList.toggle('hidden', !picks.length);
    if (!picks.length) { lastSig = ''; drawProms(); return; }
    $('good').innerHTML = picks.map((p, i) => {
      const evs = (p.events || []).map((e) => `<span class="pill">${e.src === 'KOPIS' ? '공연 · ' : ''}${esc(e.title)}${e.dist_km != null ? ` · ${esc(e.dist_km)}km` : ''}${e.seats >= 500 ? ` · ${esc(Number(e.seats).toLocaleString('ko-KR'))}석` : ''}</span>`).join('');
      return `<div class="day">
        <div class="top"><b>${i + 1}. ${esc(md(p.date))}</b><span>추천 점수 ${esc(p.score)}</span></div>
        ${V2 ? v2Reason(p.reason, p.events) : `<p>${esc(p.reason)}</p>
        ${evs ? `<div class="evs">${evs}</div>` : ''}`}
        ${p.has_promise ? '<span class="pill lamp" style="justify-self:start"><span class="dot"></span>이미 제안된 날</span>' : `<button class="btn ghost sm" type="button" data-date="${esc(p.date)}">이 날로 제안하기</button>`}
      </div>`;
    }).join('');
    const ev = d.events || {};
    const got = ev.ok ? `문화행사 ${ev.from === 'live' ? '방금 받음' : '받아 둔 것'}${ev.fetched_at ? `(${esc(NH.hhmm(ev.fetched_at))})` : ''} · 가까운 행사 ${esc(ev.near_n)}건${ev.kopis_n ? `(공연 ${esc(ev.kopis_n)}건)` : ''}` : '문화행사는 못 받았어요';
    $('goodRule').innerHTML = `${esc(d.rule || '')}<br>${d.baseline_ok ? '' : '요일 매출 기준선이 아직 없어 행사만으로 골랐어요 · '}${got}<br>출처: ${(d.sources || []).map(esc).join(' / ')}`;
    lastSig = ''; drawProms();
  }
  $('good').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-date]');
    if (!b) return;
    $('pdate').value = b.dataset.date;
    $('make').scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('makeMsg').textContent = `${md(b.dataset.date)}로 골랐어요 · [이 날로 제안 올리기]를 누르면 올라가요`;
    $('makeMsg').classList.remove('bad');
  });

  // ── 상인회 제안 넣기 ──
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('makeMsg');
    const btn = $('makeBtn');
    const by = $('by').value.trim();
    mem.set('alley.by', by);
    btn.disabled = true;
    try {
      const r = await NH.post('/api/promises', { target: key, date: $('pdate').value, title: $('title').value.trim(), by, device: NH.device() });
      msg.classList.remove('bad');
      msg.textContent = `올렸어요 · ${r && r.promise ? md(r.promise.date) + ' ' : ''}'제안된 날'에서 참여 수가 바로 보여요`;
      $('title').value = '';
      await load();
      loadGood();
      const box = r && r.promise ? document.querySelector(`.prom[data-id="${r.promise.id}"]`) : null;
      if (box && innerWidth < 960) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      msg.classList.add('bad');
      msg.textContent = `못 올렸어요 · ${err.message}`;   // 서버 답 그대로
    }
    btn.disabled = false;
  });

  // ── 시작 ──
  // ── V2 '등불 골목' 모양(12/18 21:2x · html[data-skin="v2"] 일 때만 · 글 · 숫자 · 출처는 그대로 두고 자리 · 묶음만) ──
  //   ① 골목 정보 줄(#areaLine) · 밤 숫자(#demand)를 약속 아래로 ② 숫자마다 '이름 — 굵은 숫자' 한 줄 · 원래 문장과 출처는 [이 숫자들의 출처] 안에 그대로
  //   drawDemand 가 #demand 안을 다시 그려도 그릇은 그대로라 자리 옮기기는 한 번 · 접기는 다시 그릴 때마다(MutationObserver)
  function v2Shape() {
    const dem = $('demand'); const pw = document.querySelector('.proms-wrap');
    if (!dem || !pw) return;
    pw.after($('areaLine'), dem);
    // 머리줄 하나(왼쪽 화면 이름 · 오른쪽 [처음으로] [사용 방법]) · 골목 고르기는 글 한 줄 · 시연 표시는 맨 아래(조종석 23:00)
    const links = document.querySelector('.bar .links'); const gb = document.querySelector('.nh-guide-btn');
    document.querySelector('.bar .brand').textContent = '골목 약속';
    $('backOwner').classList.add('hidden'); $('back').textContent = '처음으로'; if (gb && links) links.append(gb);   // '오늘 밤 신호'는 단추 아래 글로
    const pick = document.createElement('details'); pick.className = 'v2-pick'; pick.id = 'v2Pick'; pick.innerHTML = '<summary>골목 고르기</summary>';
    $('areas').before(pick); pick.append($('areas'));
    document.querySelector('.alley-foot').after($('demoBand'));
    let src = null;
    const syncHide = () => { if (src) src.classList.toggle('hidden', dem.classList.contains('hidden')); };
    const fold = () => {
      const ps = [...dem.querySelectorAll(':scope > p:not([data-v2])')];
      if (!ps.length) return;
      if (!src) { src = document.createElement('details'); src.className = 'v2-src'; src.innerHTML = '<summary>이 숫자들의 출처</summary><ul></ul>'; dem.after(src); }
      const rows = [];
      ps.forEach((p) => {
        const sm = p.querySelector('small'); const srcHtml = sm ? sm.innerHTML : ''; if (sm) sm.remove();
        const num = (p.querySelector('b') || {}).textContent || '';
        const full = p.textContent.replace(/\s+/g, ' ').trim();
        // 390 폭에서 한 줄 — 역 이름 · 기간 · 출처는 [이 숫자들의 출처] 안 원래 문장에 그대로
        const lab = /매출/.test(full) ? '달빛야장 때 하루 매출' : /1기/.test(full) ? '서울시가 뽑은 골목' : /타고 내리는|승하차/.test(full) ? '밤 9~12시 지하철 손님' : /검색/.test(full) ? '한 달 동네 검색' : full;
        rows.push(`<li>${esc(full)}${srcHtml ? ` — ${srcHtml}` : ''}</li>`);
        p.innerHTML = `<b>${esc(num)}${/매출/.test(full) ? ' 늘었어요' : ''}</b><span class="v2-lab">${esc(lab)}</span>`;
        p.setAttribute('data-v2', '1');
      });
      src.querySelector('ul').innerHTML = rows.join('');
      syncHide();
    };
    new MutationObserver(fold).observe(dem, { childList: true });
    new MutationObserver(syncHide).observe(dem, { attributes: true, attributeFilter: ['class'] });
    fold();
  }

  async function init() {
    if (TRY) { try { Try = await import('/lib/alley-try.js'); Try.bind($('proms')); } catch { Try = null; } }
    if (V2) { v2Shape(); getJ('/api/guest/loop').then((g) => { hookOn = !!(g && g.on); if (hookOn) { lastSig = ''; drawProms(); } }); }
    try { targets = (await NH.loadTargets()).targets || []; } catch (e) { targets = []; }
    if (!targets.length) {
      $('areas').innerHTML = '';
      $('proms').innerHTML = '<div class="empty-box"><b>골목 자료를 준비하고 있어요</b>잠시 뒤 새로고침해 주세요</div>';
      return;
    }
    const has = (k) => !!k && targets.some((t) => t.key === k);
    const p = ownerProfile();
    const first = [pathKey, NH.q('area'), p && p.target, mem.get('alley.area', null), 'kondae', targets[0].key].find(has);
    $('by').value = mem.get('alley.by', '') || '';
    NH.config().then((c) => {
      if (!(c && c.demo && c.demo.on)) return;
      const a = String(c.demo.anchor_demo || '');
      $('demoBand').textContent = a ? `시연 · ${md(a.slice(0, 10))} ${clock(a.slice(11, 16))}부터 흐르는 시계` : '시연 중이에요 · 시각과 불빛은 시연용이에요';
      if (V2) $('demoBand').textContent = `시연 중이에요${a ? `. 시계를 ${md(a.slice(0, 10))} ${clock(a.slice(11, 16))}에 맞췄어요` : ''}`;
      $('demoBand').classList.remove('hidden');
    }).catch(() => { /* 띠 없이 */ });
    setArea(first, false);
    timer = setInterval(() => { if (!document.hidden && !busy) load(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  }
  init();
})();
