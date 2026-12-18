// 동시 요청 시험(R3 · 12/16 본선 공식 안내 반영) — 1차 투표(08:00~09:50) 때 심사위원 · 참가자가 한꺼번에 여는 것에 대비
// 쓰는 법: node tools/load-test.mjs [주소] [동시 수들]
//   예) node tools/load-test.mjs http://localhost:8765 50,100
//       node tools/load-test.mjs https://desktop-ns2ti4d.taile869cc.ts.net 50,100   (공개 주소는 다감님이 켠 창 안에서만)
// 하는 일: 길(첫 화면 · 손님 지도 · 사장님 · 골목 약속 · 불빛 · 가게 목록 · 신호)마다 N건을 한꺼번에 GET → 응답 시간 가운데 값 · 느린 5% · 가장 느린 것 · 오류 수 · 크기
// 지킴: GET 만(서버 자료를 바꾸지 않음) · 자동 재시도 없음 · 한 건 20초 넘으면 오류로 셈
import dns from 'node:dns';
const base = (process.argv[2] || 'http://localhost:8765').replace(/\/$/, '');
const levels = (process.argv[3] || '50,100').split(',').map(Number).filter((n) => n > 0);
// 바깥 길: 이 PC · 메인은 Tailscale 안이라 *.ts.net 이 내부 번호(100.x)로 풀려 공개 길(funnel 중계)을 안 거친다 → 공개 DNS 로 푼 번호로 붙여 심사위원 휴대폰과 같은 길로 잰다
const host = new URL(base).hostname;
if (host.endsWith('.ts.net')) {
  const r = new dns.promises.Resolver(); r.setServers(['8.8.8.8', '1.1.1.1']);
  const ips = await r.resolve4(host); const orig = dns.lookup; let k = 0;
  dns.lookup = (h, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } if (h !== host) return orig(h, o, cb); const ip = ips[k++ % ips.length]; process.nextTick(() => (o?.all ? cb(null, [{ address: ip, family: 4 }]) : cb(null, ip, 4))); };
  console.log(`바깥 길로 잼 · ${ips.join(' · ')}`);
}
const PATHS = ['/', '/near', '/owner', '/alley', '/stage', '/how', '/ui.css', '/api/lights', '/api/stores-all', '/api/alley/kondae', '/api/good-days?target=kondae', '/api/signal?area=kondae', '/api/legend'];

const pct = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.floor((arr.length - 1) * p))] : null;

async function one(url) {
  const t0 = performance.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'accept-encoding': 'gzip, br' } });
    const buf = await r.arrayBuffer();
    return { ok: r.ok, status: r.status, ms: performance.now() - t0, bytes: buf.byteLength, enc: r.headers.get('content-encoding') || '-' };
  } catch (e) {
    return { ok: false, status: 0, ms: performance.now() - t0, bytes: 0, enc: '-', err: e.name };
  }
}

const rows = [];
console.log(`동시 요청 시험 · ${base} · ${new Date().toLocaleString('ko-KR')}`);
for (const n of levels) {
  console.log(`\n── 길마다 ${n}건 한꺼번에 ──`);
  console.log('길'.padEnd(34) + '가운데ms  느린5%ms  최대ms  오류  크기KB  압축');
  for (const p of PATHS) {
    const res = await Promise.all(Array.from({ length: n }, () => one(base + p)));
    const ok = res.filter((r) => r.ok); const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
    const bad = res.length - ok.length;
    const row = { n, path: p, p50: pct(ms, 0.5), p95: pct(ms, 0.95), max: ms.at(-1) ?? null, bad, kb: ok[0] ? ok[0].bytes / 1024 : 0, enc: ok[0]?.enc ?? '-', codes: [...new Set(res.filter((r) => !r.ok).map((r) => r.status || r.err))] };
    rows.push(row);
    const f = (v) => (v == null ? '-' : String(Math.round(v))).padStart(8);
    console.log(p.padEnd(34) + f(row.p50) + f(row.p95) + '  ' + f(row.max) + String(bad).padStart(6) + String(Math.round(row.kb)).padStart(8) + '  ' + row.enc + (bad ? '  ← ' + row.codes.join(',') : ''));
  }
  // 섞어서: 실제처럼 N명이 3초에 걸쳐 들어와 한 사람이 길 전부를 한꺼번에 받음
  //   (같은 1/1000초에 새 연결 수백 개를 여는 것은 윈도우 대기 줄 한도(약 200)에 걸려 '연결 거절'이 나므로 재지 않음 — 사람은 그렇게 안 들어옴)
  const t0 = performance.now();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const mix = (await Promise.all(Array.from({ length: n }, async (_, i) => { await wait((i / n) * 3000); return Promise.all(PATHS.map((p) => one(base + p))); }))).flat();
  const okm = mix.filter((r) => r.ok).map((r) => r.ms).sort((a, b) => a - b);
  const why = {}; for (const r of mix) if (!r.ok) { const k = r.status || r.err; why[k] = (why[k] || 0) + 1; }
  const mbad = mix.length - okm.length;
  rows.push({ n, path: '섞어서', p95: pct(okm, 0.95), bad: mbad });
  console.log(`섞어서 ${n}명(3초에 걸쳐) × ${PATHS.length}길 = ${mix.length}건 · 가운데 ${Math.round(pct(okm, 0.5) ?? 0)}ms · 느린 5% ${Math.round(pct(okm, 0.95) ?? 0)}ms · 오류 ${mbad}${mbad ? ' ' + JSON.stringify(why) : ''} · 전체 ${Math.round(performance.now() - t0)}ms`);
}
const worst = rows.filter((r) => r.bad || (r.p95 ?? 0) > 3000);
console.log(worst.length ? `\n❌ 기준(오류 0 · 느린 5% 3초 안)을 넘은 길: ${worst.map((r) => `${r.path}(${r.n}건 · 오류 ${r.bad} · ${Math.round(r.p95 ?? 0)}ms)`).join(' · ')}` : '\n✅ 모든 길이 기준(오류 0 · 느린 5% 3초 안) 안');
