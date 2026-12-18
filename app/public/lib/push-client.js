// 밤장사 신호등 · 이 기기 알림 켜기(A03 · 12/15) — common.js 다음에 <script src="/lib/push-client.js"></script>
// 약속(이름 고정): NH.pushOn(role) → Promise<{ok, reason, message, ...}>
//   ok:true  → {ok, id, device, push_host}
//   ok:false → reason = 'inapp'(카톡 등 앱 안 브라우저 · openUrl 있으면 그 주소로 크롬 · 바깥 브라우저 열기)
//              · 'ios_home'(아이폰 일반 사파리 — 공유 → 홈 화면에 추가 뒤 홈 화면 아이콘으로)
//              · 'insecure'(http 공개 주소) · 'unsupported' · 'no_key'(서버 VAPID 없음) · 'dismissed'(허락 창을 그냥 닫음 · 다시 누르면 또 뜸) · 'denied'(알림 거절) · 'error'
// 위치 · 주소록은 보내지 않음 — 서버로 가는 것은 기기 열쇠 · 역할 · 알림 구독(브라우저가 만든 주소 · 열쇠)뿐
(function () {
  const NH = window.NH || (window.NH = {});

  function b64ToBytes(s) {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  function sameBytes(a, b) {
    if (!a || !b) return false;
    const x = new Uint8Array(a); const y = new Uint8Array(b);
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }
  const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = () => /Android/i.test(navigator.userAgent);
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

  // 앱 안 브라우저에서 바깥(크롬)으로 여는 주소 — 기기 열쇠를 ?k= 로 이어 줌
  function openOutsideUrl(inapp) {
    const u = new URL(location.href);
    try { u.searchParams.set('k', NH.device()); } catch { /* 열쇠 없이 */ }
    if (inapp === 'kakaotalk') return `kakaotalk://web/openExternal?url=${encodeURIComponent(u.href)}`;
    if (isAndroid()) return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(':', '')};package=com.android.chrome;end`;
    return null; // 아이폰 다른 앱 = 오른쪽 위 메뉴 → 사파리로 열기
  }

  async function pushOn(role) {
    const r = role === 'guest' ? 'guest' : 'owner';
    try {
      const ia = NH.inapp ? NH.inapp() : null;
      if (ia) {
        return { ok: false, reason: 'inapp', inapp: ia, openUrl: openOutsideUrl(ia),
          message: isIos() ? '사파리로 열어 홈 화면에 추가한 뒤 알림을 켤 수 있어요' : '크롬으로 열어야 알림을 켤 수 있어요' };
      }
      if (!window.isSecureContext) return { ok: false, reason: 'insecure', message: 'https 주소에서만 알림을 켤 수 있어요' };
      if (isIos() && !standalone()) {
        return { ok: false, reason: 'ios_home', message: '아래 공유 단추 › 홈 화면에 추가 › 홈 화면 아이콘으로 열면 알림을 켤 수 있어요' };
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return { ok: false, reason: 'unsupported', message: '이 브라우저는 알림을 받지 못해요 · 크롬으로 열어 주세요' };
      }
      const cfg = await NH.config();
      if (!cfg || !cfg.vapidPublicKey) return { ok: false, reason: 'no_key', message: '서버 알림 키가 아직 없어요' };

      let perm = Notification.permission;
      if (perm === 'default') perm = await Notification.requestPermission();
      if (perm === 'default') {
        // 허락 창을 그냥 닫은 경우(거절 아님) — 다시 누르면 창이 또 떠요(12/15 B 부탁)
        return { ok: false, reason: 'dismissed', message: '알림 허락 창이 닫혔어요 · 한 번 더 눌러 [허용]을 골라 주세요' };
      }
      if (perm !== 'granted') {
        return { ok: false, reason: 'denied', message: '알림이 막혀 있어요 · 주소창 왼쪽 자물쇠 › 알림 허용 뒤 다시 눌러 주세요' };
      }

      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const key = b64ToBytes(cfg.vapidPublicKey);
      let sub = await reg.pushManager.getSubscription();
      // 서버 키가 바뀌었으면 옛 구독을 풀고 새로
      if (sub && sub.options && sub.options.applicationServerKey && !sameBytes(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe();
        sub = null;
      }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const device = NH.device();
      const res = await NH.post('/api/push/subscribe', { device, role: r, subscription: sub.toJSON() });
      let host = '';
      try { host = new URL(sub.endpoint).host; } catch { /* 모름 */ }
      return { ok: true, id: res && res.id, device, push_host: host };
    } catch (e) {
      return { ok: false, reason: 'error', message: `알림을 켜지 못했어요 · ${(e && e.message) || e}` };
    }
  }

  NH.pushOn = pushOn;
})();
