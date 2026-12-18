// 불빛 읽는 법 한곳(12/19) — 손님 지도(lib/night-canvas.js)가 그리는 불 그대로. 규칙은 하나: "밝고 클수록 늦게까지 열어요"
//   읽는 법 판(lib/tabbar.js) · 손님 지도의 같은 판(lib/near-skin.js) · 계산 방법 화면(how.js)이 모두 이 파일을 씀 → 글이나 꼴은 여기만 고침
import { flare, LEVEL } from '/lib/night-canvas.js';
export const KINDS = [
  ['late', '크고 환한 불', '밤 12시까지, 또는 더 늦게까지 열려 있어요'],
  ['open', '노란 불', '지금 열려 있어요. 처음 켠 가게는 조금 더 밝아요'],
  ['soon', '작고 흐린 불', '곧 닫아요. 닫혀 있었다고 손님이 알려 준 가게도 흐려져요'],
  ['tip', '하얀 점', '열려 있다고 손님이 알려 준 가게예요. 아직 확인 전이에요'],
  ['mark', '이름 옆 보라 점', '보여 드리려고 켜 둔 예시예요. 실제로 여는지는 가게에 확인해 주세요'],
];
function pic(k) {
  const S = 56, d = Math.min(3, window.devicePixelRatio || 1), c = document.createElement('canvas'); c.width = c.height = S * d; c.setAttribute('aria-hidden', 'true'); const g = c.getContext('2d'); g.scale(d, d);
  g.fillStyle = '#0B0F18'; g.fillRect(0, 0, S, S); const m = S / 2; const dot = (x, y, r, f) => { g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  if (k === 'tip') dot(m, m, 4, '#fff'); else if (k === 'mark') dot(m, m, 5, '#B9A7FF');
  else { g.globalCompositeOperation = 'lighter'; flare(g, m, m, 52 * LEVEL[k].r, LEVEL[k].a * 1.2); }
  return c;
}
let styled = false;
export function renderKinds(el, extra = []) {
  if (!styled) { styled = true; const s = document.createElement('style'); s.textContent = '.v2kinds{display:grid}.v2kinds>div{display:grid;grid-template-columns:56px minmax(0,1fr);gap:16px;align-items:center;padding:8px 0;border-top:1px solid var(--line,#DDD3C0)}.v2kinds :is(canvas,svg){display:block;width:56px;height:56px;border-radius:8px;background:#0B0F18}.v2kinds b{display:block;font-size:16px;font-weight:800;letter-spacing:-.03em;line-height:1.4}.v2kinds span{display:block;font-size:14px;line-height:1.5;color:var(--sub,#6B6254)}'; document.head.append(s); }
  const w = document.createElement('div'); w.className = 'v2kinds';
  for (const [p, b, t] of [...KINDS.map(([k, b, t]) => [pic(k), b, t]), ...extra]) { const r = document.createElement('div'), x = document.createElement('div'), n = document.createElement('b'), s = document.createElement('span'); n.textContent = b; s.textContent = t; x.append(n, s); r.append(p, x); w.append(r); }
  el.append(w); return w;
}
