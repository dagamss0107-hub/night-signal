// 밤장사 신호등 · 카카오맵 링크(J20 · 12/18) — 가게 카드 [카카오맵에서 보기] · 걷기 안내 판 · 막차 판의 역 링크가 같이 씀
// 왜: 옛 링크 link/to/이름,좌표 는 카카오맵이 '좌표 한 점 + 자동차 길찾기'로 풀어 버려 가게가 아니라 그 점의 주소가 도착지로 떴음
//   kakaoLink({name, lat, lng, placeId}) → 주소
//     · placeId(카카오 장소 번호 · 서버가 받아 둔 것 = /api/stores-all 가게 줄의 kakao 칸)가 있으면 그 가게의 카카오맵 장소 페이지(이름 · 주소 · 영업시간 · [출발][도착])
//         https://map.kakao.com/link/map/<장소 번호>
//     · 없으면 이름표 + 좌표 지도 핀(자동차 길찾기로 몰리지 않음)
//         https://map.kakao.com/link/map/<이름>,<위도>,<경도>
//     · 좌표도 없으면 카카오맵 첫 화면
//   isMaskedName(lightName, store) → 불의 이름표가 가게의 실제 이름과 다른가(시연용으로 가린 이름표)
//     가린 불은 장소 번호를 쓰지 않음 — 영업시간을 확인하지 않은 가게를 실제 이름으로 드러내지 않으려고 가린 것이라 지도 핀만
//   손님 위치는 어느 꼴에도 싣지 않음
const BASE = 'https://map.kakao.com';
const okId = (v) => /^[0-9]{3,15}$/.test(String(v ?? ''));
const okNum = (v) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v));
const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^0-9a-z가-힣]/g, '');

export function kakaoLink({ name, lat, lng, placeId } = {}) {
  if (okId(placeId)) return `${BASE}/link/map/${placeId}`;
  if (okNum(lat) && okNum(lng)) {
    const label = String(name || '가게').replace(/[,/]/g, ' ').replace(/\s+/g, ' ').trim() || '가게';   // 쉼표 · 빗금은 링크의 칸 나눔 글자
    return `${BASE}/link/map/${encodeURIComponent(label)},${Number(lat)},${Number(lng)}`;
  }
  return `${BASE}/`;
}

export function isMaskedName(lightName, store) {
  const a = norm(lightName);
  if (!a || !store) return false;
  const b = norm(store.nm); const c = norm(`${store.nm || ''}${store.br || ''}`);
  if (!b) return false;
  return !(a === b || a === c || a.includes(b) || c.includes(a));
}
