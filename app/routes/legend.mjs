// 밤장사 신호등 · 불빛 읽는 법 · 응원 골목(A05 · 12/15) — /how 표 · 범례 시트 · 무대 범례가 여기서 만들어짐
//   GET /api/legend      → {rules(app/config/light-rules.json 그대로), onnuri:{list_date, source, method, counts, sample:{checked, hit, rate}|null},
//                           dalbit:{list_date, source, rule, hours, counts, dong}}
//       · onnuri.sample = docs/notes/onnuri-sample30-1216.csv(다감님이 맞음 Y/N 을 채운 것)가 있으면 읽어서 계산 · 없으면 null
//       · 표시는 둘 다 '주소 · 상호 둘 다 맞음(addr_name)'만 — 화면 문구 '결제 전 가게에 확인'
//   GET /api/help-alleys → help-8.json 그대로 + {off:[응원 표시를 끈 골목 키]}
//   GET /api/features    → app/config/features.json 그대로([{id, name, grade:'live|mock|pilot', where, note}]) · 파일이 아직 없으면 [](A08 · 실제 등급은 현장 O7)
import fs from 'node:fs';
import path from 'node:path';
import { readJsonCached } from '../lib/lights.mjs';

// 아주 작은 CSV 읽기(따옴표 칸 지원)
export function parseCsv(txt) {
  const rows = [];
  let row = []; let cell = ''; let q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) {
      if (ch === '"' && txt[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// 맨 끝 '맞음' 칸의 Y/N 을 셈 → {checked, hit, rate} | null
export function sampleRate(csvText) {
  const rows = parseCsv(String(csvText || '').replace(/^\uFEFF/, '')).filter((r) => r.some((c) => c.trim()));
  if (rows.length < 2) return null;
  let col = rows[0].findIndex((h) => /맞음/.test(h));
  if (col < 0) col = rows[0].length - 1;
  let checked = 0; let hit = 0;
  for (const r of rows.slice(1)) {
    const v = String(r[col] ?? '').trim().toUpperCase();
    if (v === 'Y' || v === 'N') { checked++; if (v === 'Y') hit++; }
  }
  return checked ? { checked, hit, rate: Math.round((hit / checked) * 1000) / 1000 } : null;
}

export default (ctx) => {
  const rulesFile = path.join(ctx.ROOT || '.', 'app', 'config', 'light-rules.json');
  const featuresFile = path.join(ctx.ROOT || '.', 'app', 'config', 'features.json');
  const sampleFile = path.join(ctx.ROOT || '.', 'docs', 'notes', 'onnuri-sample30-1216.csv');

  async function legend(req, res) {
    const rules = readJsonCached(rulesFile, ctx.log);
    const on = ctx.buildFile('onnuri-8.json')?.meta || null;
    const dal = ctx.buildFile('dalbit-8.json')?.meta || null;
    let sample = null;
    try { sample = sampleRate(fs.readFileSync(sampleFile, 'utf8')); } catch { sample = null; }
    ctx.sendJson(res, 200, {
      rules,
      onnuri: on ? { list_date: on.list_date ?? null, source: on.source ?? null, method: on.method ?? null, counts: on.counts ?? null, sample } : null,
      dalbit: dal ? { list_date: dal.list_date ?? null, source: dal.source ?? null, rule: dal.rule ?? null, hours: dal.hours ?? null, counts: dal.counts ? { addr_name: dal.counts.addr_name, addr_only: dal.counts.addr_only, name_only: dal.counts.name_only } : null, dong: dal.dong ?? null } : null,
      shown: '주소 · 상호 둘 다 맞은 가게만 표시해요 · 결제 전 가게에 확인하세요',
    });
  }

  async function helpAlleys(req, res) {
    const h = ctx.buildFile('help-8.json');
    if (!h) return ctx.sendJson(res, 503, { error: '데이터 준비 중 — help-8.json 이 아직 없음' });
    let off = [];
    try { off = ctx.db ? ctx.db.prepare('SELECT area FROM alley_settings WHERE help_off = 1').all().map((r) => r.area) : []; } catch { off = []; }
    ctx.sendJson(res, 200, { ...h, off });
  }

  async function features(req, res) {
    const f = readJsonCached(featuresFile, ctx.log);
    ctx.sendJson(res, 200, Array.isArray(f) ? f : []);
  }

  return [
    ['GET', /^\/api\/features$/, features],
    ['GET', /^\/api\/legend$/, legend],
    ['GET', /^\/api\/help-alleys$/, helpAlleys],
  ];
};
