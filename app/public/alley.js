// 상인회 골목 약속(/alley · /alley/{골목키}) — 같이 여는 날 제안 → 가게 참여 → 참여 수가 바로 오름
//   골목 한 판 = GET /api/alley/{key}?device= → area · promises[{id, date, title, by, joins[{shop, at, mine}], count, past, mine}] · members · members_total(골목 가게 수) · help · dalbit_line · date
//   좋은 날    = GET /api/good-days?target=  → picks[{date, dow, score, reason, events[], has_promise}] · rule · events(받은 때) — 못 받으면 그 칸을 숨김(숫자를 지어내지 않음)
//   제안 넣기  = POST /api/promises {target, date, title, by, device}  (서버가 상인회 코드를 받지 않음 · 12/16 확인)
//   참여       = POST /api/promises/{id}/join {shop, device}           → {promise, already, why} · 같은 휴대폰 · 같은 가게 이름은 한 번만
//   참여 거두기 = POST /api/promises/{id}/leave {shop, device}          → {promise, left} · 참여한 그 휴대폰에서만(mine 인 약속에만 단추)
//   12초마다 다시 받고, 참여 수가 오른 약속은 숫자를 튕기고 테두리를 한 번 밝힘
(function () {
  const $ = (id) => document.getElementById(id);
  const { esc, md, mem } = NH;
  const POLL_MS = 12000;
  const pathKey = (location.pathname.match(/^\/alley\/([a-z0-9_]+)$/) || [])[1] || null;

  let targets = [];
  let key = null;
  let data = null;               // 마지막 /api/alley 답
  let lastSig = '';              // 그린 것의 지문(같으면 다시 안 그림 · 움직임이 끊기지 않게)
  const lastCount = new Map();   // 약속 id → 직전 참여 수
  const lastNames = new Map();   // 약속 id → 직전 참여 가게 이름들
  let firstDraw = true;
  let timer = null;
  let busy = false;

  // ── 내 가게(사장님 화면에서 등록한 가게 → 없으면 여기서 적은 이름) ──
  function ownerProfile() {
    const p = mem.get('owner', null);
    return p && p.shop ? p : null;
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
    data = null; lastSig = ''; lastCount.clear(); lastNames.clear(); firstDraw = true;
    $('proms').innerHTML = '<span class="skel" style="height:96px;border-radius:22px"></span>';
    $('areaLine').textContent = '';
    $('makeMsg').textContent = '';
    drawAreas(); drawMyShop();
    load(); loadGood();
  }

  // ── 골목 한 줄 ──
  function drawAreaLine() {
    const a = data.area;
    const lit = (data.members || []).filter((m) => m.lit).length;
    const parts = [`<b>${esc(a.label)}</b>`, `<span>${esc([a.gu, a.dong].filter(Boolean).join(' '))}</span>`];
    if (a.dalbit) parts.push('<span class="pill dalbit" title="달빛상품권은 17~24시에만 · 결제 전 가게에 확인">달빛야장</span>');
    if (data.help && data.help.on) parts.push('<a class="pill help-t" href="/how#help" title="서울시 데이터로 고른 응원 골목 · 기준 보기" style="min-height:44px">응원 골목 · 기준 보기 ›</a>');
    if ((data.members || []).length) parts.push(`<span>등록한 가게 ${data.members.length}곳${lit ? ` · 지금 불 켠 가게 ${lit}곳` : ''}</span>`);
    const t = String(data.now || '').slice(11, 16);
    parts.push(`<span class="tick">${t ? esc(t) + ' 기준 · ' : ''}${POLL_MS / 1000}초마다 새로 받아요</span>`);
    $('areaLine').innerHTML = parts.join('');
  }

  // ── 제안된 날 ──
  function drawProms() {
    if (!data) return;
    const shop = myShop();
    const list = (data.promises || []).slice().sort((a, b) => (a.past - b.past) || a.date.localeCompare(b.date) || String(b.created).localeCompare(String(a.created)));
    const sig = JSON.stringify([shop, data.date, data.members_total, list.map((p) => [p.id, p.date, p.title, p.by, p.past, !!p.mine, p.joins.map((j) => j.shop)])]);
    if (sig === lastSig) return;
    lastSig = sig;
    const el = $('proms');
    if (!list.length) {
      el.innerHTML = `<div class="empty-box"><b>아직 제안된 날이 없어요</b>${$('goodCard').classList.contains('hidden') ? '\'상인회 제안 넣기\'에서 첫 날을 올려 보세요.' : '데이터가 고른 좋은 날에서 [이 날로 제안하기]를 눌러 첫 날을 올려 보세요.'}</div>`;
      firstDraw = false;
      return;
    }
    const total = Number(data.members_total) > 0 ? Number(data.members_total) : null;
    el.innerHTML = list.map((p) => {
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
      else if (mine) act = `<span class="joined">우리 가게 참여했어요</span><button class="btn ghost sm" type="button" data-leave="${esc(p.id)}">참여 거두기</button>`;
      else if (named) act = '<span class="joined">우리 가게 참여했어요</span>';
      else act = `<button class="btn lampb sm" type="button" data-join="${esc(p.id)}">우리 가게도 참여</button>`;
      return `<article class="prom${today ? ' today' : ''}${p.past ? ' past' : ''}${up || fresh ? ' flash' : ''}" data-id="${esc(p.id)}">
        <div class="head">
          <div><h3>${esc(p.title)}${p.demo ? ' <span class="pill trial-t demo-t">시연</span>' : ''}</h3><div class="when">${esc(md(p.date))}${today ? ' · 오늘 밤' : ''} · 제안 ${esc(p.by || '상인회')}</div></div>
          <div class="cnt" aria-live="polite"><b class="num${n ? '' : ' zero'}${up ? ' bump' : ''}">${n}</b>${total ? `곳 참여 · 골목 가게 ${total}곳` : '곳 참여'}</div>
        </div>
        ${names ? `<div class="names" aria-label="참여 가게">${names}</div>` : '<div class="msg">아직 참여한 가게가 없어요 · 첫 가게가 되어 주세요</div>'}
        <div class="act">${act}<span class="msg" data-msg role="status"></span></div>
      </article>`;
    }).join('');
    for (const p of list) { lastCount.set(p.id, p.joins.length); lastNames.set(p.id, new Set(p.joins.map((j) => j.shop))); }
    firstDraw = false;
  }

  $('proms').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-join], button[data-leave]');
    if (!b || busy) return;
    const box = b.closest('.prom');
    const say = (t, bad) => { const m = box.querySelector('[data-msg]'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } };
    const shop = myShop();
    if (b.dataset.leave) {
      busy = true; b.disabled = true;
      try {
        const r = await NH.post(`/api/promises/${encodeURIComponent(b.dataset.leave)}/leave`, { shop, device: NH.device() });
        await load();
        if (r && !r.left) { b.disabled = false; say('거둘 참여가 없어요', true); }
      } catch (err) {
        b.disabled = false;
        say(`거두지 못했어요 · ${err.message}`, true);   // 서버 답 그대로
      }
      busy = false;
      return;
    }
    if (!shop) {
      say('가게 이름을 먼저 적어 주세요', true);
      const inp = $('shop');
      if (inp) { inp.focus(); $('myShop').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      return;
    }
    busy = true; b.disabled = true;
    try {
      const r = await NH.post(`/api/promises/${encodeURIComponent(b.dataset.join)}/join`, { shop, device: NH.device() });
      await load();
      if (r && r.already && document.contains(b)) { b.disabled = false; say(r.why === 'device' ? '이 휴대폰은 이미 참여했어요' : '같은 이름의 가게가 이미 참여했어요', true); }
    } catch (err) {
      b.disabled = false;
      say(`참여하지 못했어요 · ${err.message}`, true);   // 서버 답 그대로
    }
    busy = false;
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

  // 같이 열기 좋은 날 — 서버가 준 추천만(못 받으면 칸을 숨김)
  async function loadGood() {
    const k = key;
    let d = null;
    try { d = await NH.get('/api/good-days?target=' + encodeURIComponent(k)); } catch { d = null; }
    if (k !== key) return;
    const picks = (d && d.picks) || [];
    $('goodCard').classList.toggle('hidden', !picks.length);
    if (!picks.length) { lastSig = ''; drawProms(); return; }
    $('good').innerHTML = picks.map((p, i) => {
      const evs = (p.events || []).map((e) => `<span class="pill">${esc(e.title)}${e.dist_km != null ? ` · ${esc(e.dist_km)}km` : ''}</span>`).join('');
      return `<div class="day">
        <div class="top"><b>${i + 1}. ${esc(md(p.date))}</b><span>점수 ${esc(p.score)}</span></div>
        <p>${esc(p.reason)}</p>
        ${evs ? `<div class="evs">${evs}</div>` : ''}
        ${p.has_promise ? '<span class="pill lamp" style="justify-self:start"><span class="dot"></span>이미 제안된 날</span>' : `<button class="btn ghost sm" type="button" data-date="${esc(p.date)}">이 날로 제안하기</button>`}
      </div>`;
    }).join('');
    const ev = d.events || {};
    const got = ev.ok ? `문화행사 ${ev.from === 'live' ? '방금 받음' : '받아 둔 것'}${ev.fetched_at ? `(${esc(NH.hhmm(ev.fetched_at))})` : ''} · 가까운 행사 ${esc(ev.near_n)}건` : '문화행사는 못 받았어요';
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
  async function init() {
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
      $('demoBand').textContent = a ? `시연 · ${md(a.slice(0, 10))} ${a.slice(11, 16)}부터 흐르는 시계` : '시연 중이에요 · 시각과 불빛은 시연용이에요';
      $('demoBand').classList.remove('hidden');
    }).catch(() => { /* 띠 없이 */ });
    setArea(first, false);
    timer = setInterval(() => { if (!document.hidden && !busy) load(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  }
  init();
})();
