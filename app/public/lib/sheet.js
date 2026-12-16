// 밤장사 신호등 · 아래에서 올라오는 판(시트) 여닫기 — ui.css 의 .sheet / .sheet.show 를 씀 · 의존성 0
// openSheet(el, {bg, onClose}) · closeSheet(el) · Esc 로 닫힘 · 손잡이(.grab)를 아래로 60px 넘게 끌면 닫힘
const state = new WeakMap();

export function openSheet(el, opts = {}) {
  if (!el) return;
  const st = { bg: opts.bg || null, onClose: opts.onClose || null };
  state.set(el, st);
  el.classList.add('show');
  el.setAttribute('aria-hidden', 'false');
  el.scrollTop = 0;
  if (st.bg) { st.bg.classList.add('show'); st.bg.onclick = () => closeSheet(el); }
}

export function closeSheet(el, silent) {
  if (!el || !el.classList.contains('show')) return;
  const st = state.get(el) || {};
  el.classList.remove('show');
  el.setAttribute('aria-hidden', 'true');
  if (st.bg) st.bg.classList.remove('show');
  if (!silent && st.onClose) st.onClose();
}

export const isOpen = (el) => !!el && el.classList.contains('show');

// Esc = 맨 위에 열린 판 하나 닫기
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.sheet.show')];
    if (open.length) closeSheet(open[open.length - 1]);
  });
  // 손잡이를 아래로 끌어 닫기(터치)
  let y0 = null, target = null;
  document.addEventListener('touchstart', (e) => {
    const g = e.target.closest && e.target.closest('.sheet.show .grab');
    if (!g) return;
    target = g.closest('.sheet'); y0 = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (y0 == null || !target) return;
    const dy = e.changedTouches[0].clientY - y0;
    if (dy > 60) closeSheet(target);
    y0 = null; target = null;
  }, { passive: true });
}
