// 밤장사 신호등 · 걷기 안내(/near 불빛 카드 [길 안내 시작]) — 의존성 = ./shared/walk-judge.mjs · ui.css(.walk-flash · 토큰)
// startWalk({store:{lat,lng}, name, kakaoUrl, onEnd}) → {stop()}
//   · 누른 뒤에만 위치를 물음(geolocation watch) · 위치는 이 휴대폰 안에서 거리 · 방향 셈에만 씀(서버로 보내지 않음 · 이 파일은 서버를 부르지 않음)
//   · 신호 두 번: 가게 쪽으로 걷는 중(1번 깜빡) → 30m 안 도착(3번 깜빡) — 판단은 shared/walk-judge.mjs
//   · 신호 수단: 화면 가장자리 번쩍(늘) + 손전등([손전등으로도 받기]를 누른 사람만 · 안드로이드 크롬) → 손전등이 안 되면 진동 → 둘 다 안 되면 화면 번쩍만
//     무엇으로 알렸는지 화면에 그대로 적음(아이폰은 손전등 · 진동을 웹에서 못 써 화면 번쩍만)
//   · 카메라는 손전등 불빛을 켤 때만 잠깐 열고 바로 끔(사진 · 영상을 찍지도 보내지도 않음) · 끝낼 때 남은 트랙도 끔
//   · 직선 거리 · 방향만 알려 줌(길은 지도 앱) — 기존 [카카오맵으로 걷기] 링크는 그대로 둠
import { createWalkJudge, walkMinutes, metresText, compass8, signalWords, ARRIVE_M } from './shared/walk-judge.mjs';

const CSS = `
.walk { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 0; background: rgba(3, 5, 10, .86); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); }
.walk-panel { width: min(520px, 100%); max-height: 100%; overflow: auto; display: grid; gap: 14px; padding: 32px 30px max(32px, env(safe-area-inset-bottom)); padding-top: max(32px, env(safe-area-inset-top));   /* 가장자리 24px 번쩍 테두리에 글이 가리지 않게 안쪽으로 */ background: #0e1322; border: 1px solid var(--line); border-radius: 26px; box-shadow: var(--shadow); }
@media (max-width: 559px) { .walk { place-items: stretch; } .walk-panel { border-radius: 0; border: 0; align-content: start; min-height: 100%; } }
.walk-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.walk-top .to { font-size: 14px; font-weight: 700; color: var(--sub); }
.walk-top h3 { font-size: 22px; font-weight: 850; letter-spacing: -.035em; line-height: 1.25; word-break: keep-all; overflow-wrap: anywhere; }
.walk-main { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 16px; align-items: center; padding: 16px; border-radius: var(--r); background: var(--card); border: 1px solid var(--line); }
.walk-arrow { width: 96px; height: 96px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle, rgba(255, 181, 71, .16), transparent 70%); border: 1px solid rgba(255, 181, 71, .35); }
.walk-arrow svg { width: 56px; height: 56px; color: var(--lamp); transition: transform .5s; filter: drop-shadow(0 0 8px rgba(255, 181, 71, .6)); }
.walk-arrow.wait svg { opacity: .3; }
.walk-dist { font-size: 44px; font-weight: 880; letter-spacing: -.045em; line-height: 1.05; color: var(--lamp); font-variant-numeric: tabular-nums; }
.walk-dist.done { color: var(--text); font-size: 32px; }
.walk-sub { font-size: 15px; font-weight: 650; color: var(--sub); margin-top: 4px; word-break: keep-all; }
.walk-state { font-size: 17px; font-weight: 800; line-height: 1.4; word-break: keep-all; }
.walk-state small { display: block; font-size: 14px; font-weight: 600; color: var(--sub); margin-top: 2px; }
.walk-steps { display: grid; gap: 8px; list-style: none; }
.walk-steps li { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px; align-items: start; font-size: 15px; line-height: 1.45; color: var(--sub); word-break: keep-all; }
.walk-steps li i { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-style: normal; font-size: 14px; font-weight: 800; background: var(--card2); border: 1px solid var(--line); color: var(--sub); }
.walk-steps li.on { color: var(--text); }
.walk-steps li.on i { background: var(--lamp); border-color: var(--lamp); color: #1b1203; box-shadow: 0 0 10px rgba(255, 181, 71, .6); }
.walk-steps li b { display: block; font-weight: 750; }
.walk-btns { display: grid; gap: 8px; }
.walk-btns .btn { width: 100%; white-space: normal; text-align: center; line-height: 1.25; }
.walk-note { font-size: 14px; color: var(--sub); line-height: 1.55; word-break: keep-all; }
`;
const ARROW = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l7 17.5-7-4-7 4z"/></svg>';
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function injectCss(doc) {
  if (doc.getElementById('walk-css')) return;
  const s = doc.createElement('style'); s.id = 'walk-css'; s.textContent = CSS; doc.head.append(s);
}

let current = null;   // 한 번에 하나만

export function startWalk(opts = {}) {
  if (current) current.stop();
  const doc = document;
  injectCss(doc);
  const store = opts.store || {};
  const name = opts.name || store.nm || '가게';
  const target = { lat: Number(store.lat), lng: Number(store.lng) };
  const judge = createWalkJudge(target);
  let watchId = null, wake = null, stopped = false;
  let torchOk = false;          // 손전등을 쓰기로 골랐고 실제로 켜졌던 기기
  const tracks = new Set();     // 열려 있는 카메라 트랙(끝낼 때 모두 끔)
  const sent = [];              // 낸 신호 [{kind, how}]

  const root = doc.createElement('div');
  root.className = 'walk'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', `${name}까지 걷기 안내`);
  root.innerHTML = `<div class="walk-panel">
    <div class="walk-top"><div><div class="to">걷기 안내</div><h3>${esc(name)}</h3></div><button class="icon-btn" type="button" data-w="stop" aria-label="걷기 안내 그만하기">${X}</button></div>
    <div class="walk-main">
      <div class="walk-arrow wait" data-w="arrowBox" role="img" aria-label="가게 방향">${ARROW}</div>
      <div><div class="walk-dist" data-w="dist">–</div><div class="walk-sub" data-w="sub">위치를 묻는 중이에요</div></div>
    </div>
    <div class="walk-state" data-w="state" role="status" aria-live="polite">위치를 허락하면 가게까지 남은 거리와 방향을 보여 드려요<small>위치는 이 휴대폰 안에서만 써요 · 서버로 보내지 않아요</small></div>
    <ol class="walk-steps">
      <li data-w="s1"><i>1</i><div><b>가게 쪽으로 걷기 시작하면 한 번</b><span data-w="s1t">맞는 방향이면 알려 드려요</span></div></li>
      <li data-w="s2"><i>2</i><div><b>가게 앞 ${ARRIVE_M}m 안에 들어오면 또 한 번</b><span data-w="s2t">도착하면 알려 드려요</span></div></li>
    </ol>
    <div class="walk-btns">
      <button class="btn ghost sm" type="button" data-w="torch">손전등으로도 신호 받기</button>
      ${opts.kakaoUrl ? `<a class="btn ghost sm" href="${esc(opts.kakaoUrl)}" target="_blank" rel="noopener">카카오맵으로 길 보기</a>` : ''}
      <button class="btn lampb sm" type="button" data-w="stop">그만하기</button>
    </div>
    <p class="walk-note" data-w="how">신호는 화면 가장자리가 번쩍이는 것으로 알려요 · 진동이 되는 휴대폰은 진동도 같이 울려요</p>
    <p class="walk-note">직선 거리 · 방향만 알려 드려요(길은 지도 앱에서) · 걸을 때는 화면 말고 앞을 보세요 · 횡단보도에서는 멈춰서 확인하세요</p>
  </div>`;
  const flash = doc.createElement('div');
  flash.className = 'walk-flash'; flash.setAttribute('aria-hidden', 'true');
  doc.body.append(root, flash);
  const $ = (k) => root.querySelector(`[data-w="${k}"]`);

  // ── 신호 ──
  function screenFlash(times) {
    flash.classList.remove('on');
    flash.style.animationIterationCount = String(times);
    void flash.offsetWidth;   // 같은 움직임을 다시 시작
    flash.classList.add('on');
    setTimeout(() => flash.classList.remove('on'), times * 500 + 600);
    return true;
  }
  function vibrate(times) {
    if (typeof navigator.vibrate !== 'function') return false;
    const pat = [];
    for (let i = 0; i < times; i += 1) { pat.push(80); if (i < times - 1) pat.push(420); }
    try { return navigator.vibrate(pat) === true; } catch { return false; }
  }
  // 손전등: 뒤 카메라를 잠깐 열어 불빛만 켰다 끔 → 바로 트랙을 끔(못 켜면 false)
  async function torchBlink(times) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) return false;
      tracks.add(track);
      const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
      if (caps && caps.torch === false) return false;
      for (let i = 0; i < times; i += 1) {
        await track.applyConstraints({ advanced: [{ torch: true }] });
        await wait(200);
        await track.applyConstraints({ advanced: [{ torch: false }] });
        if (i < times - 1) await wait(300);
      }
      const st = typeof track.getSettings === 'function' ? track.getSettings() : {};
      return 'torch' in st || !!(caps && caps.torch);   // 손전등 칸이 없는 기기는 켜진 것으로 치지 않음
    } catch { return false; }
    finally { if (stream) for (const t of stream.getTracks()) { try { t.stop(); } catch { /* 이미 꺼짐 */ } tracks.delete(t); } }
  }
  async function signal(kind) {
    const times = kind === 'arrive' ? 3 : 1;
    const used = { screen: screenFlash(times), torch: false, vibrate: false };
    if (torchOk) used.torch = await torchBlink(times);
    if (!used.torch) used.vibrate = vibrate(times);
    const how = signalWords(used);
    sent.push({ kind, how });
    const li = $(kind === 'arrive' ? 's2' : 's1'), tx = $(kind === 'arrive' ? 's2t' : 's1t');
    li.classList.add('on');
    tx.textContent = `${kind === 'arrive' ? '도착' : '맞는 방향'} 신호를 ${how}으로 알렸어요`;
    root.dataset.signals = String(sent.length);
    root.dataset.last = `${kind}:${how}`;
  }

  // ── 위치 ──
  function onFix(pos) {
    if (stopped) return;
    const c = pos.coords;
    const r = judge.step({ lat: c.latitude, lng: c.longitude, acc: c.accuracy });
    if (r.dist == null) return;
    const box = $('arrowBox');
    box.classList.remove('wait');
    // 걷는 방향을 휴대폰이 알려 주면(heading) 그 기준, 아니면 위가 북쪽
    const moving = Number.isFinite(c.heading) && Number.isFinite(c.speed) && c.speed > 0.4;
    const rot = moving ? r.bearing - c.heading : r.bearing;
    box.querySelector('svg').style.transform = `rotate(${Math.round(rot)}deg)`;
    const dirWords = `${compass8(r.bearing)}쪽`;
    box.setAttribute('aria-label', `가게 방향 ${dirWords}`);
    if (r.arrived) {
      $('dist').textContent = '도착했어요'; $('dist').classList.add('done');
      $('sub').textContent = `가게 앞 직선 ${metresText(r.dist)}`;
    } else {
      $('dist').textContent = metresText(r.dist);
      $('sub').textContent = `직선 거리 · 걸어서 약 ${walkMinutes(r.dist)}분 · ${dirWords}(${moving ? '화살표 = 걷는 방향 기준' : '화살표 = 위가 북쪽'})`;
    }
    const acc = Number.isFinite(c.accuracy) ? ` · 위치 오차 약 ${Math.round(c.accuracy)}m` : '';
    const words = {
      start: ['가게 쪽으로 걸어 보세요', '거리가 줄어들면 맞는 방향이에요'],
      same: ['가게 쪽으로 걸어 보세요', '거리가 줄어들면 맞는 방향이에요'],
      closer: ['가까워지고 있어요 · 맞는 방향이에요', `${ARRIVE_M}m 안에 들어오면 한 번 더 알려 드려요`],
      away: ['멀어지고 있어요 · 방향을 확인해 보세요', '화살표 쪽이 가게예요'],
      arrived: ['가게 앞이에요', '간판을 찾아보세요 · 안내를 끝내려면 [그만하기]'],
    }[r.trend] || ['', ''];
    $('state').innerHTML = `${esc(words[0])}<small>${esc(r.weak ? '위치가 아직 정확하지 않아 신호는 잠시 미뤄요' : words[1])}${esc(acc)}</small>`;
    root.dataset.trend = r.trend;
    if (r.event) signal(r.event);
    if (typeof opts.onFix === 'function') opts.onFix({ lat: c.latitude, lng: c.longitude }, r);
  }
  function onGeoErr(err) {
    if (stopped) return;
    const denied = err && err.code === 1;
    $('arrowBox').classList.add('wait');
    $('sub').textContent = denied ? '위치 허락이 꺼져 있어요' : '위치를 아직 못 받았어요';
    $('state').innerHTML = denied
      ? '위치를 허락하지 않아 거리 안내는 못 해요<small>브라우저 주소창의 자물쇠 › 위치를 허용으로 바꾸거나, 아래 [카카오맵으로 길 보기]를 쓰세요</small>'
      : '위치 신호를 기다리는 중이에요<small>건물 안이면 창가나 밖에서 잘 잡혀요 · 아래 [카카오맵으로 길 보기]도 쓸 수 있어요</small>';
    root.dataset.geo = denied ? 'denied' : 'wait';
    if (denied && watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  }

  // ── 손전등 고르기(누른 뒤에만 카메라를 물음) ──
  async function chooseTorch(btn) {
    btn.disabled = true;
    btn.textContent = '손전등을 확인하는 중…';
    const ok = await torchBlink(1);
    torchOk = ok;
    btn.disabled = false;
    if (ok) {
      btn.textContent = '손전등으로도 신호 받아요 ✓';
      btn.dataset.on = '1';
      $('how').textContent = '신호는 손전등 깜빡 + 화면 번쩍으로 알려요 · 카메라는 불빛을 켤 때만 잠깐 열고 바로 꺼요(사진 · 영상은 찍지 않아요)';
    } else {
      const vib = typeof navigator.vibrate === 'function';
      btn.textContent = '이 휴대폰 브라우저는 손전등을 못 켜요';
      btn.dataset.on = 'no'; btn.setAttribute('aria-disabled', 'true');
      $('how').textContent = vib
        ? '손전등은 안드로이드 크롬에서만 켜져요(카메라 허락도 필요) · 이 휴대폰은 진동 + 화면 번쩍으로 알려요'
        : '손전등 · 진동을 이 브라우저에서 쓸 수 없어요(아이폰은 둘 다 안 돼요) · 화면 번쩍으로만 알려요';
    }
    root.dataset.torch = ok ? 'on' : 'no';
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
    for (const t of tracks) { try { t.stop(); } catch { /* 이미 꺼짐 */ } }
    tracks.clear();
    if (wake) { try { wake.release(); } catch { /* 이미 풀림 */ } wake = null; }
    try { if (typeof navigator.vibrate === 'function') navigator.vibrate(0); } catch { /* 무시 */ }
    doc.removeEventListener('keydown', onKey);
    removeEventListener('pagehide', stop);
    root.remove(); flash.remove();
    if (current === api) current = null;
    if (typeof opts.onEnd === 'function') opts.onEnd({ signals: sent.slice(), arrived: judge.arrived });
  }
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); stop(); } };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    if (b.dataset.w === 'stop') stop();
    else if (b.dataset.w === 'torch' && !b.dataset.on && !b.disabled) chooseTorch(b);
  });
  doc.addEventListener('keydown', onKey, true);
  addEventListener('pagehide', stop);

  // 시작: 위치 보기(이 함수는 [길 안내 시작]을 누른 바로 뒤에 불림)
  if (!Number.isFinite(target.lat) || !Number.isFinite(target.lng)) {
    $('state').innerHTML = '이 가게는 자리 값이 없어 거리 안내를 못 해요<small>아래 [카카오맵으로 길 보기]를 쓰세요</small>';
  } else if (!navigator.geolocation) {
    $('sub').textContent = '이 브라우저는 위치를 못 받아요';
    $('state').innerHTML = '거리 안내는 못 해요<small>아래 [카카오맵으로 길 보기]를 쓰세요</small>';
    root.dataset.geo = 'none';
  } else {
    watchId = navigator.geolocation.watchPosition(onFix, onGeoErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    // 걷는 동안 화면이 꺼지면 위치가 멈춰서, 되는 기기는 화면을 켜 둠(끝내면 풂)
    if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then((w) => { if (stopped) w.release(); else wake = w; }).catch(() => { /* 없어도 됨 */ });
  }

  const api = { stop, get signals() { return sent.slice(); } };
  current = api;
  return api;
}
