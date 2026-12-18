// 식과 출처(/how) — 서버가 쓰는 값 그대로 보여 줌(화면에서 식 · 기준을 따로 적지 않음)
//   신호 식 = GET /api/signal?area=sadang1&industry=한식음식점(사장님 화면 예시와 같은 값) 의 formula(앞쪽 = 식 · '이번 계산:' 줄 = 지금 셈한 예) · assumptions
//   불빛 = GET /api/legend rules → lib/legend.js renderLegend · 상품권 = legend.onnuri · legend.dalbit
//   응원 골목 = GET /api/help-alleys · 막차 = GET /api/lasttrain/table(asof · source) · 기능 지도 = GET /api/features(비면 숨김)
//   못 받은 칸은 숨기거나 '불러오지 못했어요'(지어낸 값 0)
import { renderLegend } from '/lib/legend.js';
import { DEFAULT_RULES, rulesOf } from '/lib/light.js';

const NH = window.NH;
const $ = (id) => document.getElementById(id);
const esc = NH.esc;
const get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const md = (d) => (d ? `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}` : '');

if (/\/owner/.test(document.referrer || '')) { $('back').href = '/owner'; $('back').textContent = '‹ 오늘 밤 신호'; }
else if (/\/near|\/s\//.test(document.referrer || '')) { $('back').href = '/near'; $('back').textContent = '‹ 불 켜진 골목'; }

// 'B(…) = …' 꼴이면 '=' 앞을 굵게
function eqLine(s) {
  const i = s.indexOf(' = ');
  return i > 0 && i < 40 ? `<span><b>${esc(s.slice(0, i))}</b> = ${esc(s.slice(i + 3))}</span>` : `<span>${esc(s)}</span>`;
}

async function drawFormula() {
  const d = await get('/api/signal?area=sadang1&industry=' + encodeURIComponent('한식음식점'));
  const f = (d && d.formula) || [];
  const rule = f.filter((x) => !/^이번 계산/.test(x));
  const ex = f.filter((x) => /^이번 계산/.test(x)).map((x) => x.replace(/^이번 계산:\s*/, ''));
  if (!rule.length) { $('eq').innerHTML = '<li><span>계산식을 불러오지 못했어요 · 잠시 뒤 새로고침해 주세요</span></li>'; $('exBox').classList.add('hidden'); return; }
  $('eq').innerHTML = rule.map((x) => `<li>${eqLine(x)}</li>`).join('');
  if (!ex.length) { $('exBox').classList.add('hidden'); return; }
  $('ex').innerHTML = ex.map((x) => `<li>${esc(x)}</li>`).join('');
  $('assume').innerHTML = ((d && d.assumptions) || []).map((x) => `<li>${esc(x)}</li>`).join('');
}

function drawLegend(lg) {
  if (V2) import('/lib/light-kinds.js').then((m) => m.renderKinds($('legendBox')));   // 새 판 손님 지도가 그리는 불 그대로
  else renderLegend($('legendBox'), rulesOf(lg) || DEFAULT_RULES, {});
  const on = lg && lg.onnuri, dal = lg && lg.dalbit;
  if (on) {
    if (on.list_date) $('onDate').textContent = on.list_date;
    const c = on.counts || {};
    $('onTx').innerHTML = `${esc(on.source ? on.source + ' 온누리상품권 가맹점' : '온누리상품권 가맹점')} · 이름과 주소가 둘 다 맞은 가게만 크림색 고리<span id="onN">${c.addr_name != null ? ` · 지금 ${c.addr_name.toLocaleString('ko-KR')}곳` : ''}</span>${on.sample ? ` · 직접 확인 ${on.sample.checked}곳 중 ${on.sample.hit}곳 맞음` : ''}`;
    if (on.method) $('onMethod').textContent = on.method;
  }
  if (dal) {
    if (dal.list_date) $('dalDate').textContent = dal.list_date;
    const hrs = Array.isArray(dal.hours) ? `${Number(dal.hours[0].slice(0, 2))}~${Number(dal.hours[1].slice(0, 2))}시` : '17~24시';
    $('dalTx').innerHTML = `${esc(dal.source || '서울사랑상품권 가맹점')} · 달빛야장 골목 6곳 행정동 · ${hrs}에만 초승달<span id="dalN"></span>`;
  }
}

function drawHelp(h) {
  if (!h || !h.meta) { $('helpRule').textContent = '기준을 불러오지 못했어요'; return; }
  const m = h.meta;
  $('helpRule').textContent = `도움이 필요한 골목의 불빛을 조금 더 밝게 그려요 · 고르는 규칙 = ${m.rule}`;
  $('helpAbc').innerHTML = ['A', 'B', 'C'].filter((k) => m[k]).map((k) => `<li><b>${k}</b><small>${esc(m[k])}</small></li>`).join('');
  const off = new Set(h.off || []);
  $('alleys').innerHTML = Object.entries(h.areas || {}).map(([key, a]) => {
    const on = a.help && !off.has(key);
    const abc = ['A', 'B', 'C'].filter((k) => a[k]).join(' · ') || '해당 없음';
    return `<div class="al${on ? ' on' : ''}"><b>${esc(a.label)}</b>${on ? '<span class="pill help-t">응원 골목</span>' : off.has(key) && a.help ? '<span class="pill grey-t">상인회가 끔</span>' : ''}
      <small>${esc(a.se || '')} · 밤 9~12시 매출 2023 → 2025 ${a.night_change_pct > 0 ? '+' : '−'}${Math.abs(a.night_change_pct)}% · 가게 한 곳이 하룻밤에 ${Math.round(a.night_per_store_day_won).toLocaleString('ko-KR')}원 · 맞은 조건 ${abc}</small></div>`;
  }).join('');
  $('helpSrc').textContent = m.source || '';
}

function drawFeatures(list) {
  const arr = Array.isArray(list) ? list : (list && list.features) || [];
  if (!arr.length) return;
  $('featBox').innerHTML = arr.map((x) => {
    const st = { live: '돼요', mock: '시연 값', pilot: '다음 단계' }[x.grade] || x.status || '-';
    const nm = esc(x.name || x.id || '');
    return `<div><span class="pill${x.grade === 'live' ? ' lamp' : ' grey-t'}">${esc(st)}</span><span><b>${x.grade === 'live' && x.where ? `<a class="inl" href="${esc(x.where)}">${nm}</a>` : nm}</b>${x.note ? ` · ${esc(x.note)}` : ''}</span></div>`;
  }).join('');
  $('features').classList.remove('hidden');
}

// 새 판(?skin=v2): 신호 식만 펼쳐 두고 나머지 구역은 제목 줄로 접음 — 넓은 화면과 #help 처럼 짚어 들어온 구역은 펼친 채 · 글 · 숫자 · 출처는 그대로
const V2 = document.documentElement.getAttribute('data-skin') === 'v2';
const openHash = () => { const t = location.hash && document.getElementById(location.hash.slice(1)); if (!t) return; const d = t.querySelector('details.v2-sec'); if (d) d.open = true; t.scrollIntoView(); };
function v2Fold() {
  const wide = matchMedia('(min-width: 900px)').matches;
  document.querySelectorAll('main .card[id]').forEach((sec) => {
    const h = sec.querySelector(':scope > .h2');
    if (!h || sec.id === 'formula') return;
    const d = document.createElement('details'); d.className = 'v2-sec'; d.open = wide;
    const sm = document.createElement('summary'); d.append(sm);
    [...sec.childNodes].forEach((n) => { if (n !== h) d.append(n); });
    sm.append(h); sec.append(d);
    if (sec.id === 'sources') { const q = document.createElement('p'); q.className = 'v2-sub'; q.textContent = [...sec.querySelectorAll('.srcg:not(.v2-only) > b')].map((b) => b.firstChild.textContent.trim()).join(', '); sec.append(q); const sync = () => q.classList.toggle('hidden', d.open); d.addEventListener('toggle', sync); sync(); }   // 접혀 있어도 출처 이름은 보이게
  });
  addEventListener('hashchange', openHash);
}

async function start() {
  if (V2) v2Fold();
  const [lg, help, feats, train] = await Promise.all([get('/api/legend'), get('/api/help-alleys'), get('/api/features'), get('/api/lasttrain/table?area=kondae')]);
  drawLegend(lg);
  drawHelp(help);
  drawFeatures(feats);
  if (train) {
    $('trainSrc').textContent = `${train.source || '서울 열린데이터광장 지하철 시간표'}${train.asof ? ` · ${train.asof} 받음` : ''} · 예정 시각이에요`;
    if (train.asof) $('srcTrain').textContent = `${train.asof} 받음 · 예정 시각`;
  }
  drawFormula();
  // 가게 자료 기준일 · 공개 정보 받은 기간(큰 응답이라 맨 나중에)
  const all = await get('/api/stores-all');
  if (all) {
    // 상품권 곳 수 = 지도에 실제로 표시되는 가게 수(/api/stores-all marks · 명단 대조 수와 다를 수 있음)
    const mk = all.marks || {};
    const nTx = (m) => (m && m.stores != null ? ` · 지금 지도에 표시되는 가게 ${Number(m.stores).toLocaleString('ko-KR')}곳` : null);
    if ($('onN') && nTx(mk.onnuri)) $('onN').textContent = nTx(mk.onnuri);
    if ($('dalN') && nTx(mk.dalbit)) $('dalN').textContent = nTx(mk.dalbit);
    $('srcStores').textContent = `가게 이름 · 업종 · 자리${all.as_of ? ` · ${all.as_of}` : ''}${all.count ? ` · ${all.count.toLocaleString('ko-KR')}곳` : ''}`;
    if (all.naver) {
      const from = md(all.naver.collected_from);
      const at = md(all.naver.collected_to);
      if (at) $('srcNaverTag').textContent = `${from && from !== at ? `${from}~${at}` : at} 받음`;
      $('srcNaver').textContent = `${all.naver.stores ? `가게 ${all.naver.stores.toLocaleString('ko-KR')}곳 · ` : ''}카드에 딱지를 붙여 보여요 · 사장님이 넣은 값이 먼저예요`;
    }
  }
  if (V2) openHash();
  else if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
  window.__howReady = true;
}
start();
