// 첫 화면(/) — 오늘 밤 불 켠 가게 수 · 골목 카드(/api/lights 의 areas · 실패하면 /api/targets) · 20초마다 새로 받음
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = NH.esc;

  function areaCard(a) {
    const n = Number(a.lights) || 0;
    const tags = [];
    if (a.dalbit) tags.push('<span class="pill dalbit">달빛야장</span>');
    const k0 = a.area || a.key;
    if (k0 === 'seongsu_stn' || k0 === 'seongsu_cafe') tags.push('<span class="pill trial-t">현장 체험</span>');   // 손님 지도는 성수 두 곳을 한 묶음(체험 딱지)으로 보여 줌 — 같은 곳임을 알게 같은 딱지(12/18 J19)
    if (a.congest && a.congest.lvl) tags.push(`<span class="pill">지금 ${esc(a.congest.lvl)}</span>`);
    if (a.promise_today) tags.push('<span class="pill lamp">같이 여는 날</span>');
    const key = a.area || a.key;
    return `<a class="alley-c${n ? ' lit' : ''}" href="/near?area=${encodeURIComponent(key)}">
      <b>${esc(a.label)}</b>
      <span class="where">${esc([a.gu, a.dong].filter(Boolean).join(' '))}</span>
      ${tags.length ? `<span class="tags">${tags.join('')}</span>` : ''}
      ${a.lights == null ? '' : `<span class="n"><b class="num">${n}</b>불 켠 가게</span>`}
    </a>`;
  }

  function draw(areas, counts) {
    const lit = counts ? counts.all : areas.reduce((s, a) => s + (Number(a.lights) || 0), 0);
    const known = !!counts || areas.some((a) => a.lights != null);   // 불 기록을 못 받았으면 0곳으로 보이지 않게 앞 글을 그대로 둠(12/18 수 기준)
    if (known) { $('nLit').textContent = String(lit ?? 0); $('nAlley').textContent = String(areas.filter((a) => Number(a.lights) > 0).length); }
    // 불 켜진 골목 가운데 덜 붐비는 골목부터(인파 나누기) · 같으면 불 많은 골목부터
    const sorted = areas.slice().sort((a, b) => ((b.lights > 0) - (a.lights > 0)) || ((a.congest?.rank || 9) - (b.congest?.rank || 9)) || ((b.lights || 0) - (a.lights || 0)));
    $('agrid').innerHTML = sorted.map(areaCard).join('') || '<p class="tiny">골목 자료를 준비하고 있어요.</p>';
  }

  async function load() {
    try {
      const d = await NH.get('/api/lights');
      draw(d.areas || [], d.counts);
      $('demoBand').classList.toggle('hidden', !d.demo);
      if (d.date) $('today').textContent = `오늘 밤 · ${NH.md(d.date)}`;
    } catch (e) {
      // 불 기록을 못 받으면 골목 목록만이라도
      try {
        const t = await NH.loadTargets();
        draw((t.targets || []).map((x) => ({ ...x, lights: null })), null);
      } catch {
        $('agrid').innerHTML = '<p class="tiny">서버에 닿지 않아요 · 잠시 뒤 새로고침해 주세요</p>';
      }
    }
  }

  load();
  setInterval(() => { if (!document.hidden) load(); }, 20000);
})();
