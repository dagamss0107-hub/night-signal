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

  // 설치 안내 띠를 띄우지 않음(체험은 설치를 권하지 않음)
  window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());

  // 화면 틀 미리 보기용 견본(?mock=1 일 때만 · 실제 가게 · 실제 값 아님)
  const MOCK = {
    ok: true, shared: false, lit: false, hold_sec: 600, until_default: '23:00', note: '체험은 초록 · 노랑 가게부터 나눠 드려요',
    store: { id: 'MOCK', nm: '견본 가게', br: '', sc: '백반/한정식', ind: '한식음식점', area: 'seongsu_stn', kind: 'food', lat: 37.5451, lng: 127.0565, onnuri: null, help: false },
    signal: {
      signal: 'green', headline: '오늘은 밤 11시까지 여세요', profit: 80000, close_h: 22, date: '2026-12-18', dow: '금',
      target: { key: 'seongsu_stn', label: '성수역' }, B: { label: '골목 평균 기준' }, I: { grey: false },
      lines: ['(견본) 평소 금요일 밤 한 시간 매출 줄', '(견본) 오늘 밤 골목 사람 줄', '(견본) 매출 × (1 − 재료비) − 연장 비용 = 남는 돈 줄'],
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
    if (r.shared) chips.push('<span class="pill">함께 체험</span>');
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
      $('ctaNote').textContent = r.shared ? '이 가게는 다른 분과 함께 켜요 · 누르면 무대에 다시 번져요' : '누르면 무대 지도에 이 가게 불이 켜져요';
    }
  }

  // 켠 뒤: 처음 켠 불 줄 + 무대를 보세요
  function paintDone(res) {
    const r = cur; const s = r.store || {};
    const until = (res && res.light && res.light.until) || untilOf(r);
    const shared = !!((res && res.shared) || r.shared);
    const fn = Number(res && (res.firstN ?? (res.light && res.light.flags && res.light.flags.firstN)));
    const first = fn >= 1 && fn <= 3 ? `처음 켠 불이라 더 밝게 켜졌어요(${fn}/3)` : '';
    const head = shared ? '이 가게는 다른 분과 함께 켜요 · 무대에 다시 번져요' : (first || '불이 켜졌어요');
    $('done').innerHTML = `<b>${esc(head)}</b><span>무대를 보세요 · ${esc([s.nm, s.br].filter(Boolean).join(' '))} 불이 ${esc(hmWords(until))}까지 켜져 있어요</span>`
      + `<div class="linkrow"><a href="/near?at=venue&store=${encodeURIComponent(s.id || '')}">손님 지도에서 내 불 보기 ›</a><a href="/owner?store=${encodeURIComponent(s.id || '')}">사장님 화면 둘러보기 ›</a></div>`;
    $('done').classList.remove('hidden');
    $('openBtn').className = 'btn done-b'; $('openBtn').disabled = false; $('openBtn').setAttribute('aria-disabled', 'true');
    $('openBtn').parentElement.classList.add('one');
    $('openBtn').innerHTML = `켰어요 <small>· ${esc(hmWords(until))}까지</small>`;
    $('swapBtn').classList.add('hidden');
    $('ctaNote').textContent = '체험 불은 보라 점으로 보여요 · 12/19 13:00에 지워요';
    $('done').scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    if (!cur || lit || busy) return;
    if (isMock) { lit = true; paintDone({ firstN: 1, shared: false }); return; }
    busy = true;
    $('openBtn').disabled = true;
    try {
      const res = await NH.post('/api/lights', { device: NH.device(), store: cur.store.id, until: untilOf(cur), kind: 'trial' });
      lit = true;
      try { if (navigator.vibrate) navigator.vibrate(30); } catch { /* 진동 없음 */ }
      paintDone(res);
    } catch (e) {
      $('openBtn').disabled = false;
      $('ctaNote').textContent = e.status === 404 ? '불 켜기 기능이 아직 열리지 않았어요 · 잠시 뒤 다시 눌러 주세요' : `불을 켜지 못했어요 · ${e.message}`;
    } finally { busy = false; }
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (isMock) $('demoBand').textContent = '화면 틀 미리 보기 · 견본 값(실제 가게 아님)';
    $('openBtn').addEventListener('click', openNow);
    $('swapBtn').addEventListener('click', () => { if (!lit) load('/api/try/swap'); });
    NH.config().catch(() => null);
    load('/api/try');
  });
})();
