// 상인회 화면 — 같이 열기 좋은 날 3개 · 약속 만들기 · 참여 · 참여 수(5초마다 다시 불러옴)
(function () {
  const $ = (id) => document.getElementById(id);
  const { esc, md, mem, hhmm } = NH;
  const lastCount = new Map(); // 약속 id → 직전 참여 수(늘면 숫자를 튕김)
  let timer = null;

  async function init() {
    let d;
    try { d = await NH.loadTargets(); } catch (e) { return NH.notReady($('ready'), '서버에 닿지 않아요: ' + e.message); }
    if (!d.targets.length) {
      NH.notReady($('ready'));
      $('good').innerHTML = ''; $('promises').innerHTML = '';
      return;
    }
    NH.fillTargets($('target'), d.targets, mem.get('target'));
    $('shop').value = mem.get('shop', '');
    $('by').value = mem.get('by', '');
    $('pdate').value = NH.kstToday();
    $('pdate').min = NH.kstToday();
    $('target').addEventListener('change', () => { mem.set('target', $('target').value); lastCount.clear(); loadGood(); loadPromises(); });
    $('shop').addEventListener('change', () => mem.set('shop', $('shop').value.trim()));
    $('form').addEventListener('submit', makePromise);
    $('good').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-date]');
      if (!b) return;
      $('pdate').value = b.dataset.date;
      $('title').value = `${md(b.dataset.date)} 23시까지 같이 열어요`;
      $('make').scrollIntoView({ behavior: 'smooth' });
    });
    $('promises').addEventListener('click', join);
    loadGood();
    loadPromises();
    timer = setInterval(loadPromises, 5000);
  }

  async function loadGood() {
    const el = $('good');
    el.innerHTML = '<p class="muted">고르는 중…</p>';
    try {
      const d = await NH.get('/api/good-days?target=' + encodeURIComponent($('target').value));
      $('goodRule').textContent = d.rule + (d.events.ok
        ? ` · 문화행사 ${d.events.from === 'live' ? '방금 받음' : '오늘 받아 둔 것'}(${hhmm(d.events.fetched_at)}) · 가까운 행사 ${d.events.near_n}건`
        : ` · 문화행사를 못 받았어요(${d.events.error || ''})`);
      const warn = d.baseline_ok ? '' : '<div class="banner">요일 매출 기준선 준비 중 — 지금은 행사만으로 골랐어요.</div>';
      el.innerHTML = warn + d.picks.map((p, i) => `
        <div class="item day-card">
          <div class="row"><span class="date">${i + 1}. ${md(p.date)}</span><span class="score">점수 ${p.score}</span></div>
          <div class="small">${esc(p.reason)}</div>
          ${p.events.length ? `<div class="chips">${p.events.map((e) => `<span class="chip">${esc(e.title)}${e.dist_km != null ? ` · ${e.dist_km}km` : ''}</span>`).join('')}</div>` : ''}
          <div style="margin-top:8px">${p.has_promise ? '<span class="badge live">이미 약속 있음</span>' : `<button class="btn small" type="button" data-date="${esc(p.date)}">이 날로 약속 만들기</button>`}</div>
        </div>`).join('');
    } catch (e) {
      el.innerHTML = `<div class="banner">좋은 날을 고르지 못했어요: ${esc(e.message)}</div>`;
    }
  }

  async function loadPromises() {
    const el = $('promises');
    try {
      const d = await NH.get('/api/promises?target=' + encodeURIComponent($('target').value));
      $('tick').textContent = `· ${hhmm(d.now).slice(6)} 갱신(5초마다)`;
      if (!d.promises.length) { el.innerHTML = '<p class="muted">아직 약속이 없어요. 위에서 좋은 날을 골라 첫 약속을 올려 보세요.</p>'; return; }
      const shop = $('shop').value.trim();
      el.innerHTML = d.promises.map((p) => {
        const mine = shop && p.joins.some((j) => j.shop === shop);
        const bump = lastCount.has(p.id) && lastCount.get(p.id) < p.count ? ' bump' : '';
        lastCount.set(p.id, p.count);
        return `
          <div class="item${p.date === d.today ? ' on' : ''}">
            <div class="row">
              <div><h3>${esc(p.title)}</h3><div class="small muted">${md(p.date)}${p.date === d.today ? ' · 오늘 밤' : ''}${p.past ? ' · 지난 약속' : ''} · 제안 ${esc(p.by)}</div></div>
              <div style="text-align:right"><div class="count${bump}">${p.count}</div><div class="small muted">곳 참여</div></div>
            </div>
            ${p.joins.length ? `<div class="chips">${p.joins.map((j) => `<span class="chip">${esc(j.shop)}</span>`).join('')}</div>` : ''}
            ${p.past ? '' : `<div style="margin-top:8px">${mine ? '<span class="badge live">우리 가게 참여함</span>' : `<button class="btn small" type="button" data-join="${esc(p.id)}">우리 가게도 참여</button>`}</div>`}
          </div>`;
      }).join('');
    } catch (e) {
      el.innerHTML = `<div class="banner">약속을 불러오지 못했어요: ${esc(e.message)}</div>`;
    }
  }

  async function makePromise(e) {
    e.preventDefault();
    const msg = $('makeMsg');
    mem.set('by', $('by').value.trim());
    try {
      await NH.post('/api/promises', { target: $('target').value, date: $('pdate').value, title: $('title').value.trim(), by: $('by').value.trim() });
      msg.innerHTML = '약속을 올렸어요. 아래 목록에서 참여 수가 바로 보여요.';
      $('title').value = '';
      loadPromises(); loadGood();
    } catch (err) {
      msg.innerHTML = `<span style="color:var(--red)">못 올렸어요: ${esc(err.message)}</span>`;
    }
  }

  async function join(e) {
    const b = e.target.closest('button[data-join]');
    if (!b) return;
    const shop = $('shop').value.trim();
    if (!shop) { $('shop').focus(); $('shop').placeholder = '가게 이름을 먼저 적어 주세요'; return; }
    mem.set('shop', shop);
    b.disabled = true;
    try { await NH.post(`/api/promises/${encodeURIComponent(b.dataset.join)}/join`, { shop }); }
    catch (err) { alert('참여하지 못했어요: ' + err.message); }
    loadPromises();
  }

  init();
})();
