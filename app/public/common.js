// 밤장사 신호등 — 화면 공통 도우미(API 부르기 · 숫자 꼴 · 골목 고르기 · 입력 기억)
(function () {
  const DOWS = ['월', '화', '수', '목', '금', '토', '일'];

  async function get(url) {
    let r;
    try { r = await fetch(url, { cache: 'no-store' }); } catch { throw Object.assign(new Error('서버에 닿지 않아요'), { offline: true }); }   // 끊겼을 때 영어 오류 글(Failed to fetch)이 화면에 나오지 않게
    let j = null;
    try { j = await r.json(); } catch { /* JSON 아님 */ }
    if (!r.ok) throw Object.assign(new Error((j && j.error) || `서버가 잠시 답하지 않아요(${r.status})`), { status: r.status, body: j });
    return j;
  }
  async function post(url, body) {
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); } catch { throw Object.assign(new Error('서버에 닿지 않아요'), { offline: true }); }
    let j = null;
    try { j = await r.json(); } catch { /* JSON 아님 */ }
    if (!r.ok) throw Object.assign(new Error((j && j.error) || `서버가 잠시 답하지 않아요(${r.status})`), { status: r.status, body: j });
    return j;
  }
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = (n) => (n == null ? '-' : `${n < 0 ? '−' : ''}${Math.abs(Math.round(n / 1000) * 1000).toLocaleString('ko-KR')}원`);
  const wonExact = (n) => (n == null ? '-' : `${Math.round(n).toLocaleString('ko-KR')}원`);
  const ppl = (n) => (n == null ? '-' : `${Math.round(n).toLocaleString('ko-KR')}명`);
  function kstToday() {
    const k = new Date(Date.now() + 9 * 3600 * 1000);
    return k.toISOString().slice(0, 10);
  }
  function dowOf(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return DOWS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
  }
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${dowOf(d)})`;
  const hhmm = (iso) => (iso ? String(iso).replace('T', ' ').slice(5, 16) : '');
  const fromBadge = (from) => {
    const label = { live: '실시간', cache: '모아 둔 값', offline: '자료 없음' }[from] || '자료 없음';
    return `<span class="badge ${esc(from || 'offline')}">${label}</span>`;
  };
  const lvlRank = { '여유': 1, '보통': 2, '약간 붐빔': 3, '붐빔': 4 };
  const lvlBadge = (lvl) => (lvl ? `<span class="badge lv${lvlRank[lvl] || 2}">${esc(lvl)}</span>` : '<span class="badge">혼잡도 모름</span>');

  // 입력 기억(이 기기에만)
  const mem = {
    get(k, d) { try { const v = localStorage.getItem(`nh.${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`nh.${k}`, JSON.stringify(v)); } catch { /* 저장 못 해도 됨 */ } },
  };

  // ─── 12/15 A02 더함(약속 · 이름 고정): q · device · config · now · inapp ───
  // 주소 ?이름= 값. target 과 area 는 같은 뜻이라 서로 대신함
  function q(name) {
    const sp = new URLSearchParams(location.search);
    const v = sp.get(name);
    if (v != null && v !== '') return v;
    if (name === 'target') return sp.get('area');
    if (name === 'area') return sp.get('target');
    return v;
  }

  // 기기 열쇠 = 이 브라우저가 만든 무작위 22자(localStorage nh.device) · 주소에 ?k=열쇠 가 있으면 그것을 이어 씀(인앱 → 크롬)
  const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
  let deviceMem = null;
  function randomKey() {
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const out = [];
    const buf = new Uint8Array(1);
    while (out.length < 22) {
      crypto.getRandomValues(buf);
      if (buf[0] < 248) out.push(abc[buf[0] % 62]); // 248 = 62 × 4 · 치우침 없게 넘는 값은 버림
    }
    return out.join('');
  }
  function device() {
    if (deviceMem) return deviceMem;
    let saved = null;
    try { saved = (localStorage.getItem('nh.device') || '').replace(/"/g, ''); } catch { /* 저장소 못 씀 */ }
    const fromUrl = q('k');
    let key = fromUrl && DEVICE_RE.test(fromUrl) ? fromUrl : (DEVICE_RE.test(saved || '') ? saved : null);
    if (!key) key = randomKey();
    if (key !== saved) { try { localStorage.setItem('nh.device', key); } catch { /* 이 창에서만 씀 */ } }
    deviceMem = key;
    return key;
  }

  // 서버 설정(/api/config) 한 번 받아 둠 · 받은 순간 서버 '지금'과 이 기기 시계의 차이를 기억(시연 시계)
  let configPromise = null;
  let clockOffset = 0;
  function config(refresh) {
    if (!configPromise || refresh) {
      configPromise = get('/api/config').then((c) => {
        const t = Date.parse(c && c.now);
        if (Number.isFinite(t)) clockOffset = t - Date.now();
        return c;
      }).catch((e) => { configPromise = null; throw e; });
    }
    return configPromise;
  }
  // 시연 시계의 지금(ms 숫자 · Date.now() 대신 씀 · 글로 보일 땐 new Date(NH.now())) — config() 받기 전엔 이 기기 시각
  const now = () => Date.now() + clockOffset;

  // 인앱 브라우저면 이름('kakaotalk' · 'naver' · 'instagram' · 'facebook' · 'line' · 'daum'), 아니면 null
  function inapp() {
    const ua = navigator.userAgent || '';
    if (/KAKAOTALK/i.test(ua)) return 'kakaotalk';
    if (/NAVER\(inapp/.test(ua)) return 'naver';
    if (/Instagram/i.test(ua)) return 'instagram';
    if (/FBAN|FBAV|FB_IAB/.test(ua)) return 'facebook';
    if (/\bLine\//i.test(ua)) return 'line';
    if (/DaumApps/i.test(ua)) return 'daum';
    return null;
  }

  let targetsCache = null;
  async function loadTargets() {
    if (!targetsCache) targetsCache = await get('/api/targets');
    return targetsCache;
  }
  function fillTargets(sel, targets, saved) {
    sel.innerHTML = targets.map((t) => `<option value="${esc(t.key)}">${esc(t.label)} · ${esc(t.gu)} ${esc(t.dong)}${t.dalbit ? ' · 달빛야장' : ''}</option>`).join('');
    const fromUrl = q('target');
    const want = fromUrl || saved;
    if (want && targets.some((t) => t.key === want)) sel.value = want;
  }
  // 데이터가 아직 없을 때 화면이 비지 않게
  function notReady(el, msg) {
    el.innerHTML = `<div class="banner">${esc(msg || '자료를 준비하고 있어요 · 잠시 뒤 새로고침해 주세요')}</div>`;
  }
  function markNav() {
    const p = location.pathname.replace(/\.html$/, '').replace(/^\//, '') || 'index';
    document.querySelectorAll('.nav a').forEach((a) => {
      const h = a.getAttribute('href').replace(/\.html$/, '').replace(/^\//, '') || 'index';
      if (h === p) a.classList.add('on');
    });
  }
  document.addEventListener('DOMContentLoaded', markNav);

  window.NH = { DOWS, get, post, esc, won, wonExact, ppl, kstToday, dowOf, md, hhmm, fromBadge, lvlBadge, lvlRank, mem, loadTargets, fillTargets, notReady, q, device, config, now, inapp };
})();
