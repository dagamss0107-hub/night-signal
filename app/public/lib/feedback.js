// 밤장사 신호등 · 한마디 남기기(12/18 J28 · 다감님 "멘토님들이 QR 로 써 보시고 마지막에 코멘트 넣어 주실 수 있게")
//   POST /api/feedback {text(1~300자 · Array.from 으로 셈), who(골랐을 때만 · mentor|judge|owner|guest), page(location.pathname · 40자)} → {ok:true} · 오류는 {error} 글 그대로(400 · 403 · 415 · 429 · 503)
//   API 가 없으면(404 '없는 API') 칸을 아예 안 그림 · 팝업 끄는 열쇠(nh.guide.seen = 'all' · ?noguide=1)일 때도 안 그림(촬영 · 자동 시연 · 점검 도구)
//   본문은 이 휴대폰에 남기지 않음(보내면 칸을 비우고 없앰) · 한 번 보내면 그 화면에서는 '보내 주셔서 고맙습니다'
//   쓰는 법: NHFeedback.mount(요소, {page}) → Promise<boolean>(그렸는지) · NHFeedback.check() → Promise<boolean>(받을 수 있는지)
(function () {
  'use strict';
  if (window.NHFeedback) return;
  const Q = new URLSearchParams(location.search);
  const off = () => { if (Q.has('noguide')) return true; try { return localStorage.getItem('nh.guide.seen') === 'all'; } catch { return false; } };
  const WHO = [['mentor', '멘토님'], ['judge', '심사위원님'], ['owner', '사장님'], ['guest', '손님']];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let checked = null;   // 한 번만 물음
  function check() {
    if (off()) return Promise.resolve(false);
    if (checked) return checked;
    checked = (async () => {
      try {
        const g = await fetch('/api/feedback', { cache: 'no-store' });
        if (g.ok) return true;
        const j = await g.json().catch(() => ({}));
        if (g.status !== 404 || j.error !== '없는 API') return g.status !== 404;
        // GET 이 없고 POST 만 있는 서버면: 빈 글로 한 번 물어 400 · 429 면 받는 곳이 있음(빈 글은 저장되지 않음)
        const p = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        return p.status === 400 || p.status === 429 || p.ok;
      } catch { return false; }
    })();
    return checked;
  }
  const CSS = `
.nh-fb{margin-top:16px;padding:14px;border-radius:16px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.1);text-align:left;word-break:keep-all}
.nh-fb h3{margin:0 0 8px;font-size:16px;font-weight:800;color:var(--text,#f3f5fb)}
.nh-fb .fw{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px;padding:0;border:0}
.nh-fb .fw legend{font-size:14px;color:var(--sub,#a3abc0);margin-bottom:6px;padding:0}
.nh-fb .fw button{min-height:44px;padding:0 14px;border-radius:99px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:var(--text,#f3f5fb);font:inherit;font-size:15px;font-weight:700;cursor:pointer}
.nh-fb .fw button[aria-pressed="true"]{background:var(--lamp,#ffb547);color:#1b1203;border-color:var(--lamp,#ffb547)}
.nh-fb textarea{display:block;width:100%;min-height:88px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.25);color:var(--text,#f3f5fb);font:inherit;font-size:16px;line-height:1.5;resize:vertical}
.nh-fb textarea:focus-visible,.nh-fb button:focus-visible{outline:3px solid var(--lamp,#ffb547);outline-offset:2px}
.nh-fb .fr{display:flex;align-items:center;gap:10px;margin-top:8px}
.nh-fb .fr small{flex:1;font-size:14px;color:var(--sub,#a3abc0)}
.nh-fb .fs{min-height:44px;padding:0 18px;border-radius:14px;border:0;background:var(--lamp,#ffb547);color:#1b1203;font:inherit;font-size:16px;font-weight:850;cursor:pointer;white-space:nowrap}
.nh-fb .fs[disabled]{opacity:.6;cursor:default}
.nh-fb .fm{margin:8px 0 0;font-size:15px;color:var(--text,#f3f5fb)}
.nh-fb .fm.bad{color:#ffb4bc}
.nh-fb.done{text-align:center;font-size:16px;font-weight:750}`;
  let styled = false; let seq = 0;
  async function mount(el, opts = {}) {
    if (!el) return false;
    if (!(await check())) { el.innerHTML = ''; return false; }
    if (!styled) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); styled = true; }
    const id = `nhfb${++seq}`;
    if (window.__nhFbSent) { el.innerHTML = '<div class="nh-fb done" role="status">보내 주셔서 고마워요</div>'; return true; }
    el.innerHTML = `<section class="nh-fb" aria-labelledby="${id}t">
      <h3 id="${id}t">써 보신 느낌을 한마디 남겨 주세요</h3>
      <fieldset class="fw"><legend>어느 쪽이세요? (안 골라도 돼요)</legend>${WHO.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="false">${esc(l)}</button>`).join('')}</fieldset>
      <textarea id="${id}x" maxlength="600" rows="3" aria-labelledby="${id}t" aria-describedby="${id}c" placeholder="좋았던 점 · 아쉬운 점 · 이렇게 쓰면 좋겠다는 것"></textarea>
      <div class="fr"><small id="${id}c">0/300자 · 연락처는 적지 말아 주세요</small><button class="fs" type="button">보내기</button></div>
      <p class="fm" role="status" aria-live="polite"></p>
    </section>`;
    const box = el.querySelector('.nh-fb'); const ta = box.querySelector('textarea'); const cnt = box.querySelector(`#${id}c`); const msg = box.querySelector('.fm'); const send = box.querySelector('.fs');
    let who = null;
    box.querySelectorAll('.fw button').forEach((b) => b.addEventListener('click', () => {
      who = who === b.dataset.k ? null : b.dataset.k;
      box.querySelectorAll('.fw button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.k === who)));
    }));
    // 글자 수 = Array.from(글).length(그림 문자 1자 · 서버와 같음) · 300자를 넘으면 잘라 둠
    const len = (t) => Array.from(t).length;
    ta.addEventListener('input', () => { if (len(ta.value) > 300) ta.value = Array.from(ta.value).slice(0, 300).join(''); cnt.textContent = `${len(ta.value)}/300자 · 연락처는 적지 말아 주세요`; });
    send.addEventListener('click', async () => {
      const text = ta.value.trim();
      if (!text) { msg.textContent = '한마디를 적어 주세요'; msg.className = 'fm bad'; ta.focus(); return; }
      send.disabled = true; send.textContent = '보내는 중…'; msg.textContent = ''; msg.className = 'fm';
      try {
        const r = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ text: Array.from(text).slice(0, 300).join(''), page: String(opts.page || location.pathname).slice(0, 40) }, who ? { who } : {})) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok !== false) {
          ta.value = ''; window.__nhFbSent = true;   // 본문은 남기지 않음
          el.innerHTML = '<div class="nh-fb done" role="status" tabindex="-1">고마워요 · 잘 읽을게요</div>';
          const d = el.querySelector('.nh-fb.done'); if (d) d.focus({ preventScroll: true });
          return;
        }
        msg.textContent = j.error || (r.status === 429 ? '오늘은 의견을 충분히 받았어요 · 고마워요' : '보내지 못했어요 · 잠시 뒤 다시 해 주세요');   // 서버 글 그대로
        msg.className = 'fm bad';
      } catch { msg.textContent = '보내지 못했어요 · 연결을 확인하고 다시 해 주세요'; msg.className = 'fm bad'; }
      send.disabled = false; send.textContent = '보내기';
    });
    return true;
  }
  window.NHFeedback = { mount, check };
})();
