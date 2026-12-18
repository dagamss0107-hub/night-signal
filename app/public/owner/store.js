// 가게 설정(/owner/store) — 손님 카드 4칸(메뉴 · 1인 가격 · 인원 · 술 위주) + 온누리 · 달빛 받아요 + 평소 닫는 시각
// 저장: ① 이 휴대폰(localStorage nh.storecard) ② 서버 GET/POST /api/owner/store {device, menus:[{nm, price}], price_band, party, bar_mode, onnuri_claim, dalbit_claim}
//       (저장 전에도 GET 은 빈 card + saved:false · 404 = 서버에 등록 안 된 기기 · 409 = 목록에 없는 가게) ③ 닫는 시각이 바뀌면 nh.owner + POST /api/owner/profile(등록한 사장님만)
// 명단 결과: /api/owner/onnuri-check?store= 의 onnuri · dalbit {status 'match'(명단과 주소 + 상호가 맞음) · 'owner' · 'none', list_date} — 저장 답에도 같은 칸이 옴
// 미리 보기는 손님 화면과 같은 카드(lib/card.js) · 눌리지 않게 막아 둠(신고 · 길찾기 단추가 실제로 나가지 않음)
import { renderLightCard } from '/lib/card.js';

const NH = window.NH;
const $ = (id) => document.getElementById(id);
const esc = NH.esc;
const PRICE = ['1만 원 아래', '1~2만 원', '2~3만 원', '3만 원 넘게'];
const PARTY = ['1명', '2명', '3~4명', '5명 넘게'];
const CLOSE = [[21, '밤 9시'], [22, '밤 10시'], [23, '밤 11시'], [24, '밤 12시'], [25, '새벽 1시']];

const P = NH.mem.get('owner', null);            // 등록한 사장님 값(이 휴대폰)
let row = null;                                 // 가게 줄(/api/stores-all)
let dalbitArea = true;                          // 이 골목이 달빛야장 골목인지
let verified = false;
const hand = !!(P && !P.store && P.shop);       // 목록에 없어 이름을 직접 적은 가게(불은 켜지지만 손님 카드 4칸은 서버가 아직 안 받음 · 409)
let check = null;                               // 명단 대조 답 {onnuri:{status, matched_name, market, list_date}, dalbit:{status, list_date}}
const md = (iso) => { const m = /^\d{4}-(\d\d)-(\d\d)/.exec(iso || ''); return m ? `${Number(m[1])}/${Number(m[2])}판` : null; };
const isMatch = (k) => (check && check[k] ? check[k].status === 'match' : !!row && row[k] === 'match');
const S = Object.assign(
  { menus: [{ nm: '', price: '' }, { nm: '', price: '' }, { nm: '', price: '' }], price_band: null, party: null, bar_mode: null, onnuri_claim: false, dalbit_claim: false, close: (P && Number(P.close)) || 22 },
  (() => { const m = NH.mem.get('storecard', null); return m && (!P || !m.store || m.store === P.store) ? m : {}; })(),
);
while (S.menus.length < 3) S.menus.push({ nm: '', price: '' });

const menusClean = () => S.menus.map((m) => ({ nm: String(m.nm || '').trim().slice(0, 20), price: Number(String(m.price || '').replace(/[^\d]/g, '')) || null })).filter((m) => m.nm);
const filled = () => [menusClean().length > 0, !!S.price_band, !!S.party, S.bar_mode != null].filter(Boolean).length;

// ── 그리기 ──
function chips(el, list, cur, key) {
  el.innerHTML = list.map(([v, label]) => `<button class="chip${v === cur ? ' on' : ''}" type="button" data-k="${key}" data-v="${esc(v)}" aria-pressed="${v === cur}">${esc(label)}</button>`).join('');
}
function drawForm() {
  $('menus').innerHTML = S.menus.slice(0, 3).map((m, i) => `<div class="mrow">
    <input class="inp" data-i="${i}" data-f="nm" maxlength="20" placeholder="${['대표 메뉴', '둘째 메뉴', '셋째 메뉴(선택)'][i]}" aria-label="메뉴 ${i + 1} 이름" value="${esc(m.nm || '')}" autocomplete="off">
    <span class="won"><input class="inp" data-i="${i}" data-f="price" inputmode="numeric" maxlength="7" placeholder="가격" aria-label="메뉴 ${i + 1} 가격(원)" value="${esc(m.price || '')}" autocomplete="off"></span>
  </div>`).join('');
  drawChips();
  $('onnuri').checked = !!S.onnuri_claim;
  $('dalbit').checked = !!S.dalbit_claim;
}
function drawChips() {
  chips($('cPrice'), PRICE.map((v) => [v, v]), S.price_band, 'price_band');
  chips($('cParty'), PARTY.map((v) => [v, v]), S.party, 'party');
  chips($('cBar'), [['no', '아니요'], ['yes', '예 · 술 위주예요']], S.bar_mode == null ? null : S.bar_mode ? 'yes' : 'no', 'bar_mode');
  chips($('cClose'), CLOSE.map(([h, t]) => [String(h), t]), String(S.close), 'close');
}
function giftRes(el, on, hit, okText, noText) {
  if (!on) { el.classList.add('hidden'); return; }
  el.className = 'result gift-res' + (hit ? ' ok' : '');
  el.textContent = hit ? okText : noText;
}
function drawGifts() {
  const hasRow = !!row;
  const on = (check && check.onnuri) || {};
  const onWho = [on.market, on.matched_name].filter(Boolean).join(' · ');
  giftRes($('onnuriRes'), S.onnuri_claim, isMatch('onnuri'),
    `공식 명단과 이름 · 주소가 맞아요(${[onWho, md(on.list_date) || '10/31판'].filter(Boolean).join(' · ')})`,
    hasRow ? '명단에서 못 찾았어요 · 사장님 표시로 보여요' : hand ? '이름을 직접 적은 가게라 명단에서 찾아보지 못했어요' : '등록한 가게가 없어 명단에서 찾아보지 못했어요 · 사장님 표시로 보여요');
  const tg = $('dalbitTg');
  if (!dalbitArea) {
    tg.setAttribute('aria-disabled', 'true'); $('dalbit').disabled = true; $('dalbit').checked = false;
    $('dalbitSub').textContent = '이 골목은 달빛야장 골목 6곳이 아니라서 달빛상품권 표시가 없어요';
    $('dalbitRes').classList.add('hidden');
  } else {
    giftRes($('dalbitRes'), S.dalbit_claim, isMatch('dalbit'),
      `서울사랑상품권 가맹점 명단과 이름 · 주소가 맞아요(${md(check && check.dalbit && check.dalbit.list_date) || '8/10판'}) · 17~24시에만 초승달`,
      hasRow ? '명단에서 못 찾았어요 · 사장님 표시로 보여요' : hand ? '이름을 직접 적은 가게라 명단에서 찾아보지 못했어요' : '등록한 가게가 없어 명단에서 찾아보지 못했어요 · 사장님 표시로 보여요');
  }
}
function drawPreview() {
  const n = filled();
  $('progTx').textContent = n >= 4 ? '4칸을 다 채웠어요' : `4칸 가운데 ${n}칸을 채웠어요`;
  $('progBar').style.width = `${n * 25}%`;
  const base = row || { id: 'preview', nm: (P && P.shop) || '내 가게', sc: (P && P.industry) || null, lat: null, lng: null, kind: 'food' };
  const ms = menusClean();
  const hasCard = ms.length || S.price_band || S.party;
  const store = {
    ...base,
    onnuri: isMatch('onnuri') ? 'match' : S.onnuri_claim ? 'owner' : null,
    dalbit: !dalbitArea ? null : isMatch('dalbit') ? 'match' : S.dalbit_claim ? 'owner' : null,
    card: hasCard ? { src: '사장님', menus: ms, price_band: S.price_band, party: S.party } : null,
    naver: hasCard ? null : base.naver || null,
  };
  // 미리 보기 시각 = 오늘 21:30(달빛 17~24시 칩이 보이는 시각) · 불은 평소 닫는 시각 + 1시간까지
  const k = new Date(NH.now() + 9 * 3600e3);
  const nowDate = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), 21 - 9, 30));
  const until = `${String(Number(S.close) + 1).padStart(2, '0')}:00`;
  const flags = {};
  if (S.bar_mode != null) flags.bar = !!S.bar_mode || base.kind === 'bar';
  renderLightCard($('pv'), { light: { id: 'pv', store: store.id, nm: null, kind: 'real', until, lit_at: null, flags }, store, nowDate, rules: null });
  $('pv').classList.toggle('dim', !verified || hand);
  $('pvNote').textContent = hand ? '목록에 없는 가게라 이 카드는 아직 손님에게 안 보여요. 가게 이름과 불은 손님 지도에 보여요' : verified ? '확인된 가게예요. 저장하면 손님 카드에 바로 보여요' : '확인 전에는 손님 지도에 흐리게 보여요';
}

// ── 입력 ──
$('menus').addEventListener('input', (e) => {
  const t = e.target;
  if (!t.dataset || t.dataset.i == null) return;
  if (t.dataset.f === 'price') t.value = t.value.replace(/[^\d]/g, '');
  S.menus[Number(t.dataset.i)][t.dataset.f] = t.value;
  drawPreview();
});
document.querySelector('.form').addEventListener('click', (e) => {
  const b = e.target.closest('.chip[data-k]');
  if (!b) return;
  const k = b.dataset.k, v = b.dataset.v;
  if (k === 'bar_mode') S.bar_mode = v === 'yes';
  else if (k === 'close') S.close = Number(v);
  else S[k] = S[k] === v ? null : v;
  drawChips(); drawPreview();
});
$('onnuri').addEventListener('change', (e) => { S.onnuri_claim = e.target.checked; drawGifts(); drawPreview(); });
$('dalbit').addEventListener('change', (e) => { S.dalbit_claim = e.target.checked; drawGifts(); drawPreview(); });

// ── 저장 ──
function sayRes(html, ok) {
  const el = $('saveRes');
  el.className = 'result save-res' + (ok ? ' ok' : '');
  el.innerHTML = `<span>${html}</span>`;
}
$('saveBtn').addEventListener('click', async () => {
  const btn = $('saveBtn');
  btn.disabled = true;
  const menus = menusClean();
  NH.mem.set('storecard', { ...S, menus: S.menus, store: (P && P.store) || null, saved_at: new Date().toISOString() });
  let closeNote = '';
  try {
    // 닫는 시각이 바뀌었으면 등록 값도 같이
    if (P && Number(P.close) !== Number(S.close)) {
      P.close = Number(S.close);
      NH.mem.set('owner', P);
      closeNote = '. 닫는 시각도 바꿨어요';
      if (P.serverSaved) {
        try {
          await NH.post('/api/owner/profile', {
            device: NH.device(), store: P.store || null, close: P.close, staff: P.staff, wage: P.wage, util: P.util,
            ingredient: Number(P.ing) / 100, tables: P.tables, per_table: P.per_table,
          });
        } catch { closeNote = '. 닫는 시각은 이 휴대폰에만 바꿨어요'; }
      }
    }
    if (hand) { sayRes(`이 휴대폰에 저장했어요${closeNote}. 목록에 없는 가게라 손님 카드에는 아직 안 올라가요`, true); return; }
    if (!P || !P.store) {
      sayRes(`이 휴대폰에 저장했어요${closeNote}. <a href="/owner/start">1분 등록</a>을 마치면 손님 지도에 보여요`, true);
      return;
    }
    try {
      const r = await NH.post('/api/owner/store', {
        device: NH.device(), menus, price_band: S.price_band, party: S.party,
        bar_mode: S.bar_mode == null ? null : !!S.bar_mode, onnuri_claim: !!S.onnuri_claim, dalbit_claim: dalbitArea && !!S.dalbit_claim,
      });
      verified = !!(r && r.verified);
      if (r && r.onnuri) check = { onnuri: r.onnuri, dalbit: r.dalbit };
      drawGifts();
      sayRes(verified ? `저장했어요${closeNote}. 손님 카드에 10초 안에 보여요` : `저장했어요${closeNote}. 확인 전에는 손님 지도에 흐리게 보여요`, true);
      drawPreview();
    } catch (e) {
      if (e.status === 404) sayRes(`이 휴대폰에만 저장했어요${closeNote} · 서버에 가게 등록이 없어요 · <a href="/owner/start">1분 등록</a>을 다시 마치면 손님 지도에 보여요`, false);
      else if (e.status === 409) sayRes(`이 휴대폰에만 저장했어요${closeNote} · 목록에 없는 가게는 손님 카드를 아직 올릴 수 없어요`, false);
      else sayRes(`서버에 저장하지 못했어요(${esc(e.message || '연결 안 됨')}) · 이 휴대폰에는 남겼어요 · 다시 눌러 주세요`, false);
    }
  } finally {
    btn.disabled = false;
    if (document.documentElement.getAttribute('data-skin') === 'v2') $('saveRes').scrollIntoView({ behavior: 'smooth', block: 'center' });   // 새 판은 [저장]이 늘 아래에 붙어 있어 결과 줄을 보이게
  }
});

// ── 시작 ──
async function start() {
  drawForm(); drawGifts(); drawPreview();
  try { await NH.config(); } catch { /* 이 기기 시각 */ }
  if (hand) {
    $('title').textContent = `${P.shop} 설정`;
    $('needReg').innerHTML = `<span>이름을 직접 적어 등록한 가게예요. 불은 손님 지도에 켜지고, 여기서 채운 카드는 이 휴대폰에만 남아요</span>`;
    $('needReg').classList.remove('hidden');
  } else if (!P || !P.store) {
    $('needReg').innerHTML = `<span>아직 등록한 가게가 없어요. 여기서 채운 값은 이 휴대폰에만 남아요. <a href="/owner/start" style="color:var(--lamp-ink);font-weight:750;text-decoration:underline;text-underline-offset:3px">1분 등록 ›</a></span>`;
    $('needReg').classList.remove('hidden');
  } else {
    $('title').textContent = `${P.shop || '내 가게'} 설정`;
  }
  const [lg, all, own, saved, chk] = await Promise.all([
    NH.get('/api/legend').catch(() => null),
    P && P.store ? NH.get('/api/stores-all').catch(() => null) : null,
    P && P.serverSaved ? NH.get('/api/owner?device=' + encodeURIComponent(NH.device())).catch(() => null) : null,
    P && P.serverSaved ? NH.get('/api/owner/store?device=' + encodeURIComponent(NH.device())).catch(() => null) : null,
    P && P.store ? NH.get('/api/owner/onnuri-check?store=' + encodeURIComponent(P.store)).catch(() => null) : null,
  ]);
  if (saved && saved.onnuri) check = { onnuri: saved.onnuri, dalbit: saved.dalbit };
  else if (chk && chk.onnuri) check = { onnuri: chk.onnuri, dalbit: chk.dalbit };
  if (all && P) row = (all.stores || []).find((s) => s.id === P.store) || null;
  if (own && own.owner) verified = !!own.owner.verified;
  const dong = lg && lg.dalbit && lg.dalbit.dong;
  const areaKey = (row && row.area) || (P && P.target) || null;
  if (dong && areaKey) dalbitArea = Object.prototype.hasOwnProperty.call(dong, areaKey);
  // 서버에 저장된 값이 있으면 그것이 먼저(다른 기기에서 고쳤을 수 있음)
  // 아직 저장한 적이 없으면(saved:false) 빈 card 가 오므로 이 휴대폰 값을 그대로 둠
  const c = saved && saved.ok !== false && saved.saved ? (saved.card || null) : null;
  if (saved && saved.verified != null) verified = !!saved.verified;
  if (c) {
    const ms = (c.menus || []).map((m) => (Array.isArray(m) ? { nm: m[0], price: m[1] } : { nm: m.nm || m.name, price: m.price })).filter((m) => m.nm);
    if (ms.length) S.menus = [...ms.map((m) => ({ nm: m.nm, price: m.price ? String(m.price) : '' })), { nm: '', price: '' }, { nm: '', price: '' }].slice(0, 3);
    if (c.price_band) S.price_band = c.price_band;
    if (c.party) S.party = c.party;
    if (c.bar_mode != null) S.bar_mode = !!c.bar_mode;
    if (c.onnuri_claim != null) S.onnuri_claim = !!c.onnuri_claim;
    if (c.dalbit_claim != null) S.dalbit_claim = !!c.dalbit_claim;
  }
  // 술집 업종이면 처음부터 '예'
  if (S.bar_mode == null && row && row.kind === 'bar') { S.bar_mode = true; $('barHint').textContent = '상가정보 업종이 술집이라 술집으로 보여요 · 청소년에게는 술을 팔지 않아요'; }
  drawForm(); drawGifts(); drawPreview();
  window.__storeReady = true;
}
start();
