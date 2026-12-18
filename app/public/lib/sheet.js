// 밤장사 신호등 · 아래에서 올라오는 판(시트) 여닫기 — ui.css 의 .sheet / .sheet.show 를 씀 · 의존성 0
// openSheet(el, {bg, onClose, history}) · closeSheet(el) · Esc 로 닫힘 · 손잡이(.grab)를 아래로 60px 넘게 끌면 닫힘
// history:true = 열 때 브라우저 기록에 한 칸을 넣어, 휴대폰 [뒤로]가 화면을 떠나지 않고 이 판만 닫게 함(J9 · 12/18)
//   · X · 끌기 · Esc · 바탕 누름으로 닫으면 그 칸을 저절로 지움(두 번 닫힘 · 남는 칸 막기)
//   · 판을 닫자마자 다른 판을 열면(카드 → 다른 카드 · 골목 판 → 카드) 칸을 지우지 않고 넘겨 씀
//   · 같은 문서 안 기록이라 화면 전환 효과(@view-transition · 문서가 바뀔 때만 돎)와 부딪히지 않음
//   · 무대 휴대폰 틀(/near?auto=1)은 4초마다 카드를 저절로 여니 history 를 주지 않음(기록이 쌓임)
const state = new WeakMap();
const hist = [];        // 기록 칸을 가진 열린 판(맨 뒤 = 맨 위)
let backN = 0, backT = null, skipPop = 0;

function flushBack() {
  backT = null;
  const n = backN; backN = 0;
  if (n > 0) { skipPop++; history.go(-n); }
}
function wantBack() {
  backN++;
  if (!backT) backT = setTimeout(flushBack, 0);
}

export function openSheet(el, opts = {}) {
  if (!el) return;
  const st = { bg: opts.bg || null, onClose: opts.onClose || null };
  state.set(el, st);
  if (opts.history && typeof history !== 'undefined' && !hist.includes(el)) {
    // 방금 닫은 판의 칸이 아직 안 지워졌으면 그 칸을 넘겨 씀
    if (backN > 0) backN--;
    else { try { history.pushState({ nhSheet: hist.length + 1 }, ''); } catch { /* 기록을 못 넣으면 뒤로 = 옛 동작 */ } }
    hist.push(el);
  }
  el.classList.add('show');
  el.setAttribute('aria-hidden', 'false');
  el.scrollTop = 0;
  if (st.bg) { st.bg.classList.add('show'); st.bg.onclick = () => closeSheet(el); }
}

function doClose(el, silent, fromPop) {
  if (!el || !el.classList.contains('show')) return;
  const st = state.get(el) || {};
  el.classList.remove('show');
  el.setAttribute('aria-hidden', 'true');
  if (st.bg) st.bg.classList.remove('show');
  const i = hist.indexOf(el);
  if (i >= 0) { hist.splice(i, 1); if (!fromPop) wantBack(); }
  if (!silent && st.onClose) st.onClose();
}

export function closeSheet(el, silent) { doClose(el, silent, false); }

export const isOpen = (el) => !!el && el.classList.contains('show');

if (typeof document !== 'undefined') {
  // [뒤로] = 기록 칸을 가진 맨 위 판 하나 닫기(우리가 지운 칸이면 넘어감)
  addEventListener('popstate', () => {
    if (skipPop > 0) { skipPop--; return; }
    for (let i = hist.length - 1; i >= 0; i--) {
      if (isOpen(hist[i])) { doClose(hist[i], false, true); return; }
      hist.splice(i, 1);
    }
  });
  // Esc = 맨 위에 열린 판 하나 닫기
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.sheet.show')];
    if (open.length) closeSheet(open[open.length - 1]);
  });
  // 손잡이를 아래로 끌어 닫기(터치)
  let y0 = null, target = null;
  document.addEventListener('touchstart', (e) => {
    if (window.NHSheetDrag) return;   // 새 판은 lib/sheet-drag.js 가 맡음(손을 따라오고 반 넘게 내리면 닫힘)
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
