// 카카오맵 장소 번호 받아 두기(J20 · 12/18) — 가게 카드의 [카카오맵에서 보기]가 좌표 한 점이 아니라 그 가게의 카카오맵 장소 페이지로 가게
// 쓰는 법(프로젝트 루트에서): node data/scripts/fetch_kakao_places.mjs [--limit N] [--area kondae,sadang1] [--redo] [--recheck] [--no-stations]
//   --recheck = 이미 받은 것 가운데 느슨하게 맞은 것(C 등급 · 좌표 차이 30m 넘는 것)만 지금 규칙으로 다시 봄
//   → data/sub/kakao-places.json (git 밖 · 공개용 사본에 안 들어감 · 저장하는 것 = 카카오 장소 번호 · 좌표 · 맞춤 등급 · 좌표 차이뿐 — 카카오 이름 · 주소 · 전화는 저장하지 않음)
//   서버(app/lib/lights.mjs buildStoreIndex)가 이 파일을 읽어 /api/stores-all 가게 줄에 kakao 칸으로 실음 · 파일이 없으면 화면은 이름표 + 좌표 지도 핀으로 넘어감
// 자료: 카카오 로컬 API(키워드로 장소 검색 · 카테고리로 장소 검색) · 열쇠 = .env 의 KAKAO_REST_KEY(이 스크립트 안에서만 읽고 찍지 않음 · 브라우저로 안 나감)
// 지키는 것: 한 줄로 요청 · 요청 사이 650ms(초당 1.6건 아래) · 429 나 오류가 나오면 그 자리에서 저장하고 멈춤(다시 하지 않음 · 다시 돌리면 받은 다음부터 이어감)
// 순서: 막차 역 10곳 → 시연 불 30 → 체험 후보 → 공개 영업시간을 받아 둔 가게 → 나머지(빼기 ex 가게는 건너뜀)
// 맞추기 규칙(이름은 끝의 지점 낱말(○○점)을 떼고 빈칸 · 기호 · 괄호를 덜어 견줌 · lcs = 가장 긴 같은 글자 줄):
//   A  이름이 거의 같음(lcs ÷ 긴 쪽 ≥ 0.8) + (주소가 같음 또는 50m 안) — 150m 로 두었더니 같은 상표의 옆 지점이 잡혀 좁힘(12/18)
//   B  한쪽 이름이 다른 쪽에 통째로 들어 있음(lcs ÷ 짧은 쪽 ≥ 0.8 · 2자 이상) + (주소가 같음 또는 짧은 쪽 3자 이상이면 50m · 2자면 30m 안)
//   C  이름 앞머리가 같음(같은 앞 글자 3자 이상 · 짧은 쪽의 절반 이상) + (주소가 같음 또는 10m 안) — 2자('전주' · '엄마')만 같은 옆 가게가 잡혀 3자로 올림(12/18)
//   겹침 정리: 한 장소 번호가 여러 가게에 붙으면 가장 잘 맞은 가게(등급 → 좌표 차이)와, 그 가게와 등급 · 이름(지점 낱말 뗀 것)이 같은 줄(상가정보에 두 번 오른 같은 가게)만 남기고 나머지는 kid null
//   그 밖 = 못 맞춤(kid null → 화면은 지도 핀) — '건대점' 같은 지점 낱말 · '치킨' 같은 흔한 끝말만 같은 옆 가게는 안 맞춤
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : null; };
const LIMIT = Number(opt('limit')) || Infinity;
const AREAS = opt('area') ? opt('area').split(',') : null;
const REDO = args.includes('--redo');
const RECHECK = args.includes('--recheck');
const OUT = path.join('data', 'sub', 'kakao-places.json');
const GAP_MS = 650;

const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z_0-9]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const KEY = env.KAKAO_REST_KEY; if (!KEY) { console.log('KAKAO_REST_KEY 없음'); process.exit(1); }
const scrub = (s) => String(s).split(KEY).join('***');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));

let calls = 0;
class Stop extends Error {}
async function kget(p, params) {
  const u = new URL('https://dapi.kakao.com' + p);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, String(v));
  let r;
  try { r = await fetch(u, { headers: { Authorization: 'KakaoAK ' + KEY }, signal: AbortSignal.timeout(12000) }); } catch (e) { throw new Stop('요청 실패 — ' + scrub(e.message)); }
  calls += 1;
  await sleep(GAP_MS);
  if (r.status === 429) throw new Stop('429(요청이 많다는 답) — 멈춤');
  if (!r.ok) throw new Stop(`카카오 ${r.status} — ${scrub((await r.text()).slice(0, 160))}`);
  return r.json();
}

// ── 이름 · 주소 견주기 ──
const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^0-9a-z가-힣]/g, '');
const tail = (a) => String(a || '').replace(/^서울(특별시)?\s*/, '').replace(/\s*\(.*?\)\s*$/, '').replace(/\s+/g, ' ').trim();
const lcsLen = (a, b) => { let best = 0; let prev = new Array(b.length + 1).fill(0); for (let i = 1; i <= a.length; i += 1) { const cur = new Array(b.length + 1).fill(0); for (let j = 1; j <= b.length; j += 1) if (a[i - 1] === b[j - 1]) { cur[j] = prev[j - 1] + 1; if (cur[j] > best) best = cur[j]; } prev = cur; } return best; };
const prefLen = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i += 1; return i; };
function core(name) {   // 낱말이 둘 이상일 때 끝의 '○○점'(건대점 · 본점 · 직영점 · 전문점)을 뗌
  const t = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  while (t.length > 1 && /점$/.test(t[t.length - 1])) t.pop();
  return norm(t.join(''));
}
function metres(lat1, lng1, lat2, lng2) {
  const R = 6371000, r = Math.PI / 180; const dLa = (lat2 - lat1) * r, dLo = (lng2 - lng1) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLo / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
function judge(st, d) {
  const x = core(st.nm) || norm(st.nm); const y = core(d.place_name);
  if (!x || !y) return null;
  const l = lcsLen(x, y); const short = Math.min(x.length, y.length);
  const sMin = l / short, sMax = l / Math.max(x.length, y.length); const p = prefLen(x, y);
  const dist = metres(st.lat, st.lng, Number(d.y), Number(d.x));
  const sameAddr = (!!d.road_address_name && tail(d.road_address_name) === tail(st.addr)) || (!!d.address_name && tail(d.address_name) === tail(st.addr_jibun));
  let lv = null;
  if (sMax >= 0.8 && (sameAddr || dist <= 50)) lv = 'A';
  else if (sMin >= 0.8 && l >= 2 && (sameAddr || dist <= (short >= 3 ? 50 : 30))) lv = 'B';
  else if (p >= 3 && p / short >= 0.5 && (sameAddr || dist <= 10)) lv = 'C';
  return { lv, sMax, dist };
}
// 가게 한 곳: 이름으로 좌표 둘레 200m 검색 → 안 되면 좌표 둘레 40m 음식점 · 카페를 훑어 이름으로 고름
async function matchStore(st) {
  const seen = new Map();
  const consider = (docs) => { for (const d of docs || []) if (!seen.has(d.id)) { const j = judge(st, d); if (j) seen.set(d.id, { d, ...j }); } };
  const bestOf = () => [...seen.values()].filter((c) => c.lv).sort((a, b) => a.lv.localeCompare(b.lv) || b.sMax - a.sMax || a.dist - b.dist)[0] || null;
  const full = [st.nm, st.br].filter(Boolean).join(' ');
  const qs = [...new Set([full, st.nm, String(st.nm || '').replace(/\(.*?\)/g, '').trim()].filter(Boolean))];
  for (const q of qs) {
    consider((await kget('/v2/local/search/keyword.json', { query: q, x: st.lng, y: st.lat, radius: 200, sort: 'distance', size: 15 })).documents);
    const b = bestOf(); if (b && (b.lv === 'A' || b.lv === 'B')) return b;
  }
  for (const code of ['FD6', 'CE7']) {
    consider((await kget('/v2/local/search/category.json', { category_group_code: code, x: st.lng, y: st.lat, radius: 40, sort: 'distance', size: 15 })).documents);
    const b = bestOf(); if (b) return b;
  }
  return bestOf();
}
// 역 한 곳: '○○역 N호선'을 지하철역(SW8)에서 찾음
async function matchStation(s) {
  const no = String(Number(String(s.line).replace(/\D/g, '')) || '');
  const r = await kget('/v2/local/search/keyword.json', { query: `${s.name}역 ${no}호선`, category_group_code: 'SW8', x: s.lng, y: s.lat, radius: 600, sort: 'distance', size: 15 });
  const docs = (r.documents || []).filter((d) => norm(d.place_name).startsWith(norm(s.name + '역')));
  const d = docs.find((x) => x.place_name.includes(`${no}호선`)) || docs[0] || null;
  return d ? { kid: String(d.id), y: Number(d.y), x: Number(d.x), d: metres(s.lat, s.lng, Number(d.y), Number(d.x)) } : { kid: null };
}

// ── 자료 ──
const s8 = readJson(path.join('data', 'build', 'stores-8.json')).stores;
const targets = readJson(path.join('data', 'build', 'targets.json'));
const areaOf = new Map(targets.map((t) => [String(t.trdar_cd), t.key]));
const seedIds = new Set(readJson(path.join('data', 'build', 'seed-lights.json')).seeds.map((x) => String(x.id)));
let poolIds = new Set(); try { poolIds = new Set(readJson(path.join('data', 'build', 'trial-pool.json')).pool.map((x) => String(x.id))); } catch { /* 없으면 건너뜀 */ }
let nvIds = new Set(); try { nvIds = new Set(Object.keys(readJson(path.join('data', 'sub', 'naver-places.json')).stores || {})); } catch { /* 없으면 건너뜀 */ }
const rank = (s) => (seedIds.has(s.id) ? 0 : poolIds.has(s.id) ? 1 : nvIds.has(s.id) ? 2 : 3);
const todo = s8.filter((s) => !s.ex && areaOf.has(String(s.cd)) && s.lat != null && s.lng != null && (!AREAS || AREAS.includes(areaOf.get(String(s.cd)))))
  .map((s) => ({ ...s, id: String(s.id) })).sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));

let out = { meta: {}, stations: {}, stores: {} };
if (fs.existsSync(OUT)) { try { out = { meta: {}, stations: {}, stores: {}, ...readJson(OUT) }; } catch { console.log('앞 파일을 못 읽어 새로 시작'); } }
const startedAt = out.meta.fetched_from || new Date().toISOString();
function save(done) {
  const by = {}; const lv = { A: 0, B: 0, C: 0, none: 0 };
  for (const s of s8) { const r = out.stores[String(s.id)]; if (!r) continue; const a = areaOf.get(String(s.cd)); by[a] = by[a] || { got: 0, matched: 0 }; by[a].got += 1; if (r.kid) { by[a].matched += 1; lv[r.lv] += 1; } else lv.none += 1; }
  out.meta = {
    source: '카카오맵 · 카카오 로컬 API(키워드로 장소 검색 · 카테고리로 장소 검색)',
    kept: '카카오 장소 번호(kid) · 좌표(y 위도 · x 경도) · 맞춤 등급(lv A|B|C) · 상가정보 좌표와의 차이(d m)만 저장',
    base: 'data/build/stores-8.json(소상공인 상가정보) 의 이름 · 좌표 · 주소로 찾음',
    rule: 'A 이름 거의 같음 + 주소 같음 또는 50m 안 / B 이름이 통째로 들어 있음 + 주소 같음 또는 50m(2자 이름 30m) 안 / C 이름 앞머리 3자 이상 같음 + 주소 같음 또는 10m 안 / 그 밖 kid null / 한 장소 번호가 여러 가게에 붙으면 가장 잘 맞은 가게(와 이름이 같은 줄)만',
    fetched_from: startedAt, fetched_to: new Date().toISOString(), done: !!done,
    counts: { todo: todo.length, got: Object.keys(out.stores).length, matched: lv.A + lv.B + lv.C, ...lv, by_area: by, stations: Object.values(out.stations).filter((x) => x.kid).length },
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT + '.tmp', JSON.stringify(out));
  fs.renameSync(OUT + '.tmp', OUT);
}

// 겹침 정리: 한 장소 번호 → 여러 가게일 때 가장 잘 맞은 가게와, 그 가게와 등급 · 이름이 같은 줄만 남김
function dedupe() {
  const nmOf = new Map(s8.map((s) => [String(s.id), s.nm])); const groups = new Map(); let cut = 0;
  for (const [id, v] of Object.entries(out.stores)) if (v.kid) { if (!groups.has(v.kid)) groups.set(v.kid, []); groups.get(v.kid).push(id); }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    ids.sort((a, b) => out.stores[a].lv.localeCompare(out.stores[b].lv) || out.stores[a].d - out.stores[b].d || a.localeCompare(b));
    const best = ids[0]; const bn = core(nmOf.get(best)) || norm(nmOf.get(best));
    for (const id of ids.slice(1)) {
      const same = out.stores[id].lv === out.stores[best].lv && (core(nmOf.get(id)) || norm(nmOf.get(id))) === bn;
      if (!same) { out.stores[id] = { kid: null, why: 'dup' }; cut += 1; }
    }
  }
  return cut;
}

let n = 0, ok = 0;
try {
  if (RECHECK) { let r = 0; for (const [id, v] of Object.entries(out.stores)) if (v.kid && (v.lv === 'C' || v.d > 30)) { delete out.stores[id]; r += 1; } console.log('다시 볼 가게', r); }
  if (!args.includes('--no-stations')) {
    const st = readJson(path.join('data', 'build', 'lasttrain-8.json')).stations;
    for (const s of Array.isArray(st) ? st : Object.values(st)) {
      const k = `${s.name}|${s.line}`;
      if (out.stations[k] && !REDO) continue;
      out.stations[k] = await matchStation(s);
    }
    save(false);
    console.log('역', Object.values(out.stations).filter((x) => x.kid).length, '/', Object.keys(out.stations).length);
  }
  for (const s of todo) {
    if (n >= LIMIT) break;
    if (out.stores[s.id] && !REDO) continue;
    const m = await matchStore(s);
    out.stores[s.id] = m ? { kid: String(m.d.id), lv: m.lv, d: m.dist, y: Number(m.d.y), x: Number(m.d.x) } : { kid: null };
    n += 1; if (m) ok += 1;
    if (n % 20 === 0) save(false);
    if (n % 100 === 0) console.log(new Date().toTimeString().slice(0, 8), `이번에 ${n}곳 · 맞춤 ${ok} · 요청 ${calls}`);
  }
  const left = todo.filter((s) => !out.stores[s.id]).length;
  const cut = dedupe();
  if (cut) console.log('겹침 정리로 뺀 줄', cut);
  save(left === 0);
  console.log(`끝 · 이번에 ${n}곳(맞춤 ${ok}) · 요청 ${calls} · 모두 ${out.meta.counts.got}/${todo.length} · 맞춤 ${out.meta.counts.matched} · 남은 ${left}`);
} catch (e) {
  save(false);
  console.log(`멈춤(받은 데까지 저장) · 이번에 ${n}곳 · 요청 ${calls} — ${e instanceof Stop ? e.message : scrub(e.stack || e.message)}`);
  process.exit(e instanceof Stop ? 2 : 1);
}
