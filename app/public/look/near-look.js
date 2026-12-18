// 손님 지도(/near) 디자인 후보(J33 · 12/18 멘토님 "지도는 가독성이 떨어져 보임" · 다감님 "디자인이 제일 중요")
// /near?look=a|b|c 일 때만 near.js 가 이 파일과 near-look.css 를 붙임(스위치가 없으면 아무것도 안 함 · 8765 기본 화면 그대로)
//   A 지도 앱형: 위 [불 켜진 가게] [내 근처] [막차 알약] [더 보기 ▾] · 지도 크게 · 아래 끌어올리는 목록(카드 한 줄)
//   B 지도 60% + 아래 큰 가로 카드(이름 · 닫는 시각 · 거리 크게)
//   C 지금 판 손질만
//   셋 다: 첫 카드 = 가장 가까운 불 켜진 가게 · 설명 셋(골목 빛 · 같이 여는 날 · 달빛 · 덜 붐비는 골목)은 머리 한 줄(누르면 펼침) · 겹친 불은 숫자 묶음
// 기능은 원래 단추를 누르는 대리 단추로만(원래 단추 · 판 · 숫자 · 출처는 그대로) · 지어낸 값 0
(() => {
  const L = document.documentElement.dataset.look;
  if (!/^[abc]$/.test(L || '')) return;
  const $ = (id) => document.getElementById(id);
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const until = (f) => new Promise((r) => { const t = setInterval(() => { if (f()) { clearInterval(t); r(); } }, 80); });
  const on = (el, f, opts = { subtree: true, childList: true, characterData: true, attributes: true }) => { if (el) new MutationObserver(f).observe(el, opts); };

  until(() => window.__nearReady && $('row1') && $('cards')).then(() => {
    document.body.classList.add('lk', 'lk-' + L);

    // ── 막차 알약(A · B): 긴 막차 줄 대신 '막차 0:19' 하나 · 누르면 원래 막차 판 ──
    const pill = mk('button', 'mchip lk-train');
    pill.type = 'button';
    const updPill = () => {
      const m = /막차\s*(\d{1,2}:\d{2})/.exec(($('tb1') && $('tb1').textContent) || '');
      pill.textContent = m ? `막차 ${m[1]}` : '막차';
      pill.hidden = !m;
    };
    if (L !== 'c') { updPill(); on($('tband'), updPill); pill.addEventListener('click', () => $('tband').click()); }

    // 원래 단추를 누르는 대리 칩(켜짐 상태도 따라감)
    const proxy = (orig, label) => {
      const b = mk('button', 'mchip lk-proxy');
      b.type = 'button';
      const sync = () => { b.classList.toggle('on', orig.classList.contains('on')); b.innerHTML = ''; if (typeof label === 'function') b.append(...label()); else b.textContent = label || orig.textContent; };
      sync(); on(orig, sync);
      b.addEventListener('click', () => orig.click());
      return b;
    };
    const allChip = document.querySelector('#row2 [data-f="all"]');
    const allLabel = () => [mk('span', null, '불 켜진 가게 '), mk('b', 'cnt', $('cnt').textContent)];

    if (L === 'a') {
      const row = mk('div', 'rowx lk-row');
      const more = mk('button', 'mchip lk-more', '더 보기');
      more.type = 'button'; more.setAttribute('aria-expanded', 'false');
      const panel = mk('div', 'lk-panel hidden');
      panel.append(proxy($('areaBtn'), () => [mk('span', null, '골목 · '), mk('b', null, $('areaName').textContent)]), ...['food', 'bar', 'onnuri'].map((f) => proxy(document.querySelector(`#row2 [data-f="${f}"]`))), proxy($('legendBtn')));
      const guideBtn = document.querySelector('#row1 [data-guide]');
      if (guideBtn) panel.append(proxy(guideBtn));
      more.addEventListener('click', () => { const open = panel.classList.toggle('hidden') === false; more.setAttribute('aria-expanded', String(open)); });
      row.append(proxy(allChip, allLabel), proxy($('meBtn')), pill, more);
      $('row1').before(row);
      row.after(panel);
    } else if (L === 'b') {
      const row = mk('div', 'rowx lk-row');
      row.append(proxy($('areaBtn'), () => [mk('b', null, $('areaName').textContent), mk('span', 'lk-caret', ' ▾')]), proxy(allChip, allLabel), proxy($('meBtn')), pill, ...['food', 'bar', 'onnuri'].map((f) => proxy(document.querySelector(`#row2 [data-f="${f}"]`))), proxy($('legendBtn')));
      $('row1').before(row);
    }

    const strip = $('strip');
    // ── 목록 머리(A · B): '건대 맛의거리 불 켜진 가게 2곳 · 친구에게 보내기' ──
    let anchor = strip.querySelector('h2');
    if (L !== 'c') {
      const head = mk('div', 'lk-head');
      const share = mk('button', 'lk-share', '친구에게 보내기 ›');
      share.type = 'button'; share.addEventListener('click', () => $('shareArea').click());
      const sync = () => { head.innerHTML = ''; head.append(mk('b', null, $('areaName').textContent), mk('span', null, $('litTx').textContent)); if (!$('shareArea').classList.contains('hidden')) head.append(share); };
      sync(); on($('litTx'), sync); on($('areaName'), sync);
      strip.prepend(head);
      if (L === 'a') strip.prepend(mk('div', 'lk-grab'));
      anchor = head;
    }

    // ── 설명 셋 → 머리 아래 한 줄 요약(누르면 펼침): '골목 빛 2단계 · 같이 여는 날 · 지금 보통 · 달빛야장 ›' ──
    const sum = mk('button', 'lk-sum');
    sum.type = 'button'; sum.setAttribute('aria-expanded', 'false');
    const detail = mk('div', 'lk-detail hidden');
    const shown = (id) => { const e = $(id); return e && !e.classList.contains('hidden'); };
    const buildSum = () => {
      const bits = [];
      if (shown('glowTx')) bits.push($('glowTx').textContent.split(' · ')[0]);
      if (shown('prom')) bits.push('같이 여는 날');
      const now = $('calmBtn') && $('calmBtn').querySelector('.now');
      if (shown('calmBtn') && now) bits.push(now.textContent.replace(/\s+/g, ' ').trim());
      if (shown('dal')) bits.push('달빛야장');
      sum.textContent = bits.join(' · ');
      sum.hidden = !bits.length;
      // 펼친 판 = 원래 글 그대로 + 덜 붐비는 골목 단추(원래 단추를 누름)
      detail.innerHTML = '';
      for (const [id, tx] of [['glowTx', 'glowTx'], ['prom', 'promTx'], ['dal', 'dalTx']]) if (shown(id)) detail.append(mk('p', 'lk-l', $(tx).textContent));
      if (shown('calmBtn')) {
        const parts = [...$('calmBtn').children].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
        const b = mk('button', 'lk-calm', parts.join(' · '));
        b.type = 'button'; b.addEventListener('click', () => $('calmBtn').click());
        detail.append(b);
      }
    };
    sum.addEventListener('click', () => { const open = detail.classList.toggle('hidden') === false; sum.setAttribute('aria-expanded', String(open)); });
    buildSum();
    for (const id of ['glowTx', 'prom', 'dal', 'calmBtn']) on($(id), buildSum);
    anchor.after(sum);
    sum.after(detail);

    // ── 지도 이름은 큰 것만(길 이름 3 · 장소 2) · 겹친 불은 숫자 묶음(24px 안 2곳 이상 → 가운데에 n) ──
    const trim = () => {
      document.querySelectorAll('#map .st-n').forEach((t, i) => { t.style.display = i < 3 ? '' : 'none'; });
      document.querySelectorAll('#map .nm-poi').forEach((t, i) => { t.style.display = i < 2 ? '' : 'none'; });
    };
    let cluT = 0;
    const cluster = () => {
      const root = $('map'); if (!root) return;
      root.querySelectorAll('.lk-clu').forEach((n) => n.remove());
      const R0 = root.getBoundingClientRect();
      const pts = [...root.querySelectorAll('.nm-lights .lt:not(.lt-tip)')].map((g) => { const b = (g.querySelector('.lt-body') || g).getBoundingClientRect(); return { x: b.left + b.width / 2 - R0.left, y: b.top + b.height / 2 - R0.top }; }).filter((p) => p.x > 0 && p.y > 0);
      const used = new Set();
      for (let i = 0; i < pts.length; i++) {
        if (used.has(i)) continue;
        const grp = [i];
        for (let j = i + 1; j < pts.length; j++) if (!used.has(j) && Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 24) grp.push(j);
        if (grp.length < 2) continue;
        grp.forEach((k) => used.add(k));
        const d = mk('div', 'lk-clu', String(grp.length));
        d.style.left = (grp.reduce((s, k) => s + pts[k].x, 0) / grp.length) + 'px';
        d.style.top = (grp.reduce((s, k) => s + pts[k].y, 0) / grp.length) + 'px';
        d.setAttribute('aria-label', `불 켜진 가게 ${grp.length}곳이 모여 있어요`);
        root.append(d);
      }
    };
    const later = () => { trim(); clearTimeout(cluT); cluT = setTimeout(cluster, 250); };
    later();
    // 숫자 묶음을 붙이고 떼는 것 자체는 다시 세지 않음(끝없이 도는 것 막기)
    const mine = (n) => n.nodeType === 1 && n.classList.contains('lk-clu');
    new MutationObserver((recs) => { if (recs.every((r) => [...r.addedNodes, ...r.removedNodes].every(mine))) return; later(); }).observe($('map'), { childList: true, subtree: true });
    addEventListener('resize', later);
  });
})();
