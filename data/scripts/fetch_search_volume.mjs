// 골목별 한 달 검색량 받기(12/17) — 네이버 검색광고 공식 API(keywordstool · 다감님 개인 계정) → app/public/stage-data/search-8.json
// 쓰는 법: node data/scripts/fetch_search_volume.mjs "<열쇠가 든 .env 경로>"   ← 열쇠는 그 파일에서 읽기만 하고 이 폴더에 옮기거나 찍지 않는다
// 값 = 최근 한 달(약 30일) PC + 모바일 검색 수 · '< 10' 은 null 로 두고 합계에 안 넣음 · 한 번에 5개 · 사이 1초 · 429 면 멈춤(다시 안 함)
import fs from 'node:fs'; import crypto from 'node:crypto';
const env = Object.fromEntries(fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter((l) => /^[A-Za-z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
const PLACES = { 건대: ['건대', '건대입구'], 상봉: ['상봉', '상봉역'], 창동: ['창동', '창동역'], 사당: ['사당', '사당역'], '신사 · 가로수길': ['가로수길', '신사역'], 성수: ['성수', '성수역'] };
// 골목 → 검색 묶음(사당 2곳 · 성수 2곳은 같은 묶음을 같이 씀 — 화면에 묶음 이름을 적는다)
const OF = { kondae: '건대', sangbong: '상봉', changdong: '창동', sadang1: '사당', sadang_ogak: '사당', sinsa: '신사 · 가로수길', seongsu_cafe: '성수', seongsu_stn: '성수' };
const WORDS = ['맛집', '술집', '야장', '포차', '회식', '이자카야'];
const all = Object.values(PLACES).flat().flatMap((p) => WORDS.map((w) => p + w));
const got = {}; const num = (v) => (typeof v === 'number' ? v : /^\d+$/.test(String(v)) ? Number(v) : null);
for (let i = 0; i < all.length; i += 5) {
  const hint = all.slice(i, i + 5); const ts = String(Date.now());
  const sig = crypto.createHmac('sha256', env.NAVER_API_SECRET_KEY).update(`${ts}.GET./keywordstool`).digest('base64');
  const r = await fetch(`https://api.searchad.naver.com/keywordstool?showDetail=1&hintKeywords=${encodeURIComponent(hint.join(','))}`, { headers: { 'X-Timestamp': ts, 'X-API-KEY': env.NAVER_API_ACCESS_LICENSE, 'X-Customer': env.NAVER_API_CUSTOMER_ID, 'X-Signature': sig }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) { console.log(`멈춤: ${r.status} · ${hint.join(' ')}`); process.exit(1); }
  const j = await r.json();
  for (const k of j.keywordList || []) if (hint.includes(k.relKeyword)) got[k.relKeyword] = { pc: num(k.monthlyPcQcCnt), mobile: num(k.monthlyMobileQcCnt) };
  await new Promise((s) => setTimeout(s, 1000));
}
const areas = {};
for (const [key, ps] of Object.entries(PLACES)) {
  const words = ps.flatMap((p) => WORDS.map((w) => p + w)).map((w) => ({ word: w, n: got[w] ? (got[w].pc || 0) + (got[w].mobile || 0) : null })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  areas[key] = { total: words.reduce((s, x) => s + x.n, 0), top: words.slice(0, 5), words: words.length };
}
fs.writeFileSync('app/public/stage-data/search-8.json', JSON.stringify({ meta: { source: '네이버 검색광고 API keywordstool(공식)', what: '최근 한 달 PC + 모바일 검색 수', fetched: new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), words: WORDS, places: PLACES, of: OF, note: '장소 이름 + 낱말 조합의 합 · 오늘 밤 신호 계산에는 쓰지 않음' }, areas }, null, 1));
for (const [k, v] of Object.entries(areas)) console.log(k, v.total.toLocaleString(), v.top.map((x) => `${x.word} ${x.n.toLocaleString()}`).join(' · '));
console.log(`받은 낱말 ${Object.keys(got).length}/${all.length}`);
