// 플랫폼 바로가기(/owner/platforms) — 오늘 닫는 시각 복사 · 지도 · 플랫폼에 지금 공개된 닫는 시각(있을 때만) · 인앱 안내
// 닫는 시각: 오늘 [엽니다]로 정한 시각(GET /api/owner tonight.until) → 없으면 평소 닫는 시각 + 1시간(이 휴대폰 nh.owner) → 없으면 23:00
// 공개 영업시간 값: 가게 줄(/api/stores-all)의 naver.hours[오늘 요일] · 없으면 줄을 숨김(지어낸 값 0)
(function () {
  const NH = window.NH;
  const $ = (id) => document.getElementById(id);
  const esc = NH.esc;
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const CHOICES = ['22:00', '23:00', '24:00', '01:00', '02:00'];
  const P = NH.mem.get('owner', null);
  let until = null;

  const pad = (n) => String(n).padStart(2, '0');
  // '24:30' · '23:00' · 23 → 지도 앱에 넣는 꼴(24:00 은 그대로 · 25:00 은 01:00)
  function norm(v) {
    if (v == null) return null;
    const m = String(v).match(/^(\d{1,2})(?::(\d{2}))?$/);
    if (!m) return null;
    let h = Number(m[1]); const mi = Number(m[2] || 0);
    if (h > 24 || (h === 24 && mi > 0)) h -= 24;
    return `${pad(h)}:${pad(mi)}`;
  }
  function words(hm) {
    const [h, m] = hm.split(':').map(Number);
    const mm = m ? ` ${m}분` : '';
    if (h === 24 || h === 0) return m ? `밤 12시${mm}` : '자정';
    if (h < 6) return `새벽 ${h}시${mm}`;
    if (h < 12) return `오전 ${h}시${mm}`;
    if (h < 18) return `오후 ${h === 12 ? 12 : h - 12}시${mm}`;
    return `밤 ${h - 12}시${mm}`;
  }

  function draw(from) {
    $('untilBig').textContent = `${until} · ${words(until)}`;
    if (from) $('untilFrom').textContent = from;
    const list = CHOICES.includes(until) ? CHOICES : [until, ...CHOICES];
    $('untilChips').innerHTML = list.map((t) => `<button class="chip${t === until ? ' on' : ''}" type="button" data-t="${t}" aria-pressed="${t === until}">${t}</button>`).join('');
    $('copied').textContent = '';
  }
  $('untilChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    until = b.dataset.t;
    draw('고른 시각이에요 · 복사해서 지도 앱 영업시간 칸에 붙여 넣으세요');
  });

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* 옛 방법으로 */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-999px;top:0;font-size:16px';
      document.body.append(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
  $('copyBtn').addEventListener('click', async () => {
    const ok = await copy(until);
    $('copied').textContent = ok ? `${until} 복사했어요 · 지도 앱에 붙여 넣으세요` : `복사가 막혀 있어요 · ${until} 을 직접 적어 주세요`;
  });

  // 오늘 요일(운행일 · 새벽 4시 전은 전날)
  function serviceDow() {
    const k = new Date(NH.now() + 9 * 3600e3 - 4 * 3600e3);
    return DOW[k.getUTCDay()];
  }
  function drawNaver(row) {
    const nv = row && row.naver;
    const hr = nv && nv.hours && nv.hours[serviceDow()];
    if (!hr || !hr.end) return;
    const at = nv.at ? `${Number(String(nv.at).slice(5, 7))}/${Number(String(nv.at).slice(8, 10))} 받음` : '받음';
    const same = norm(hr.end) === until;
    $('naverNow').innerHTML = `<span>지금 지도에 공개된 닫는 시각은 <b>${esc(hr.end)}까지</b>예요${same ? ' · 오늘 닫는 시각과 같아요' : ''}</span><span class="src-tag naver">공개 영업시간 · ${esc(at)}</span>`;
    $('naverNow').classList.remove('hidden');
  }

  async function start() {
    try { await NH.config(); } catch { /* 이 기기 시각으로 */ }
    until = norm(P && P.close != null ? Number(P.close) + 1 : 23) || '23:00';
    draw(P ? '평소 닫는 시각에 한 시간 더한 값이에요 · 다르면 아래에서 고르세요' : '예시 시각이에요 · 아래에서 고르세요');

    let row = null;
    if (P && P.serverSaved) {
      try {
        const o = await NH.get('/api/owner?device=' + encodeURIComponent(NH.device()));
        if (o && o.tonight && o.tonight.decided === 'open' && norm(o.tonight.until)) {
          until = norm(o.tonight.until);
          draw('오늘 [엽니다]로 정한 시각이에요');
        }
        if (o && o.store && o.store.naver) row = o.store;
      } catch { /* 등록 전 · 서버 없음 → 이 휴대폰 값 그대로 */ }
    }
    if (!row && P && P.store) {
      try { row = ((await NH.get('/api/stores-all')).stores || []).find((s) => s.id === P.store) || null; } catch { row = null; }
    }
    drawNaver(row);

    const app = NH.inapp();
    if (app) {
      const name = { kakaotalk: '카카오톡', naver: '네이버 앱', instagram: '인스타그램', facebook: '페이스북', line: '라인', daum: '다음 앱' }[app] || '앱';
      $('inapp').textContent = `지금 ${name} 안에서 보고 계세요 · 관리 화면 로그인이 풀려 있을 수 있어요 · 크롬이나 사파리로 열면 편해요`;
      $('inapp').classList.remove('hidden');
    }
  }
  start();
})();
