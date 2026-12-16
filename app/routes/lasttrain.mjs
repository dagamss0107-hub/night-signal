// 밤장사 신호등 · 막차 표 API(A08 · 12/15) — lasttrain-8.json 에서 그 골목 역만 내려 줌
//   GET /api/lasttrain/table?target|area=키
//     → {asof, holidays, service_day, day_type:'weekday|sat|holiday', area:{key, stations:[코드]}, stations:[{code, name, line, lat, lng, branch, hubs, days}],
//        band_default:{station, code, line, hub, t, latest:{dest, t}}|null, missing_lines:[], notes:[], source}
//   · service_day = 시연 시계 · 04:00 경계(12/19 00:30 은 12/18 운행일) · 남은 분 · 가까운 역 · 일어날 시각은 휴대폰이 계산(좌표를 서버로 안 보냄)
//   · 계산 모듈 = app/public/lib/shared/lasttrain.mjs(화면과 같이 씀 · MM7)
import { serviceDay, dayType } from '../public/lib/shared/lasttrain.mjs';

export default (ctx) => {
  async function table(req, res, q) {
    const t = ctx.needTarget(res, ctx.targetKey(q) || 'kondae');
    if (!t) return;
    const lt = ctx.buildFile('lasttrain-8.json');
    if (!lt?.areas) return ctx.sendJson(res, 503, { error: '데이터 준비 중 — lasttrain-8.json 이 아직 없음' });
    const a = lt.areas[t.key] || { stations: [], band_default: null };
    const holidays = lt.meta?.holidays || [];
    const sd = serviceDay(ctx.clock ? ctx.clock.now() : new Date());
    const type = dayType(sd.date, holidays);
    ctx.sendJson(res, 200, {
      asof: lt.meta?.fetched ?? null, holidays, service_day: sd.date, day_type: type,
      area: { key: t.key, label: t.label, stations: a.stations || [], band_station: a.band_station ?? null },
      stations: (a.stations || []).map((code) => (lt.stations?.[code] ? { code, ...lt.stations[code] } : null)).filter(Boolean),
      band_default: a.band_default?.[type] ?? null,
      missing_lines: (lt.meta?.missing_lines || []).filter((m) => m.area === t.key),
      notes: Array.isArray(lt.meta?.notes) ? lt.meta.notes : [],
      source: lt.meta?.source ?? null, now: ctx.nowIso(),
    });
  }
  return [['GET', /^\/api\/lasttrain\/table$/, table]];
};
