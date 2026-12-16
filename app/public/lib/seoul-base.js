// 서울 밤 지도 밑그림 — 땅(서울 둘레) · 구 경계 · 한강 · 강 안의 섬(오프닝 intro.js · 무대 stage.js 가 같이 씀)
// 자료 = /stage-data/seoul-base.json([경도, 위도] · 만드는 법 data/scripts/build_seoul_base.mjs)
// 출처 = 구 경계: 서울 열린데이터광장 시군구 정보(OA-11677) · 한강: © OpenStreetMap contributors(ODbL)
let memo = null;
export function loadSeoulBase() {
  memo ||= fetch('/stage-data/seoul-base.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);   // 못 받으면 밑그림 없이 불빛만
  return memo;
}

/** g = 2d 그리기판 · at(경도, 위도) → [x, y] · opt {alpha, unit(선 굵기 비례), label(글자 px · 0 이면 없음), gu(구 이름 글자 px · 0 이면 없음)} */
export function drawSeoulBase(g, base, at, opt = {}) {
  if (!base) return;
  const { alpha = 1, unit = 1, label = 0, gu = 0 } = opt;
  if (alpha <= 0.003) return;
  const path = (ring) => { ring.forEach(([lng, lat], i) => { const [x, y] = at(lng, lat); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); };
  const all = (rings) => { g.beginPath(); rings.forEach(path); };
  g.save();
  g.globalCompositeOperation = 'source-over'; g.lineJoin = 'round';
  // 땅: 우주 바탕보다 조금 밝은 남색 + 둘레 번짐
  all([base.outline]);
  g.globalAlpha = 0.10 * alpha; g.strokeStyle = '#6f9bff'; g.lineWidth = 16 * unit; g.stroke();
  g.globalAlpha = 0.16 * alpha; g.lineWidth = 7 * unit; g.stroke();
  g.globalAlpha = alpha; g.fillStyle = '#131d3d'; g.fill();
  // 구 경계
  g.globalAlpha = 0.34 * alpha; g.strokeStyle = '#7f9bdd'; g.lineWidth = Math.max(0.7, 0.9 * unit);
  for (const d of base.gu) { all(d.rings); g.stroke(); }
  // 한강(서울 밖으로 흘러 나가는 곳은 흐리게) → 강 안의 섬
  all(base.river); g.globalAlpha = 0.45 * alpha; g.fillStyle = '#123a78'; g.fill();
  g.save(); all([base.outline]); g.clip();
  all(base.river); g.globalAlpha = alpha; g.fillStyle = '#1a4f9f'; g.fill();
  g.globalAlpha = 0.7 * alpha; g.strokeStyle = '#6fb0ff'; g.lineWidth = Math.max(0.8, 1.1 * unit); g.stroke();
  g.restore();
  all(base.isle); g.globalAlpha = alpha; g.fillStyle = '#131d3d'; g.fill();
  // 둘레 선
  all([base.outline]); g.globalAlpha = 0.85 * alpha; g.strokeStyle = '#a9c6ff'; g.lineWidth = Math.max(1.2, 1.7 * unit); g.stroke();
  g.restore();
  if (label || gu) drawSeoulNames(g, base, at, opt);
}

/** 글자는 불빛 위에 얹도록 따로 부를 수 있음 */
export function drawSeoulNames(g, base, at, { alpha = 1, label = 0, gu = 0, river = 2 } = {}) {   // river = '한강' 글자 수(1 = 서쪽만)
  if (!base || alpha <= 0.003) return;
  g.save();
  g.globalCompositeOperation = 'source-over'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const put = (tx, x, y, px, col, a, w = 700) => { g.font = `${w} ${px}px Pretendard, 'Malgun Gothic', sans-serif`; g.globalAlpha = a * alpha; g.lineWidth = px * 0.28; g.strokeStyle = 'rgba(6,10,24,.85)'; g.strokeText(tx, x, y); g.fillStyle = col; g.fillText(tx, x, y); };
  if (gu) for (const d of base.gu) { const r = d.rings[0]; let X = 0, Y = 0, A = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const c = r[j][0] * r[i][1] - r[i][0] * r[j][1]; A += c; X += (r[j][0] + r[i][0]) * c; Y += (r[j][1] + r[i][1]) * c; } const [x, y] = at(X / (3 * A), Y / (3 * A)); put(d.nm, x, y, gu, '#dbe5ff', 0.86, 700); }
  if (label) for (const [lng, lat, rot] of [[126.8875, 37.5545, 0.62], [127.058, 37.5265, 0]].slice(0, river)) { const [x, y] = at(lng, lat); g.save(); g.translate(x, y); g.rotate(rot); put('한강', 0, 0, label, '#a8d0ff', 0.95, 750); g.restore(); }
  g.restore();
}
