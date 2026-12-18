// 없는 주소(404) 화면(12/18 J31 · 영상, 조작감 창 제안) — 휴대폰에서도 글이 작지 않게(viewport) · 가운데 맞춤 · 누르는 칸 48px
//   단추 [처음으로](/?nointro=1 · 오프닝 건너뜀) · [1분 체험](/try) · 글꼴은 사이트 글꼴(없으면 기본 글꼴) · API 길의 404(JSON)는 server.mjs 가 따로
//   12/18 밤: 글을 낱말 약속에 맞춤(문구 점검 48 · 53번 — '처음으로' · 탓하는 말 뺌) · 색 · 글꼴 값을 아래 NOT_FOUND_LOOK 한 곳에 모음
//   12/19: 새 판 값으로 바꿈(디자인 창이 준 값 · 먹색 #0D0F13 · 등불 #FFB224 · 모서리 16) — 모양을 또 바꿀 때도 아래 값만
export const NOT_FOUND_LOOK = {
  bg: '#0D0F13',          // 바탕
  text: '#FFFFFF',        // 글
  sub: '#B9BCC2',         // 둘째 줄 글
  main: '#FFB224',        // 큰 단추 바탕
  mainText: '#1C1300',    // 큰 단추 글
  line: 'rgba(255,255,255,.16)',        // 둘째 단추 테두리
  focus: '#8fb4ff',       // 키보드로 고른 단추 테두리
  radius: 16,             // 단추 모서리(px)
  font: 'Pretendard', fontUrl: '/fonts/PretendardVariable.woff2',
  titleFontUrl: null,     // 제목만 다른 글꼴을 쓸 때 그 파일 주소(없으면 본문 글꼴)
};
export const NOT_FOUND_TEXT = { title: '찾는 화면이 없어요', line: '주소가 바뀌었거나 없어진 화면이에요.', home: '처음으로', tryIt: '1분 체험' };

export function notFoundHtml(L = NOT_FOUND_LOOK, T = NOT_FOUND_TEXT) {
  return '<!doctype html><html lang="ko"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">'
    + `<title>${T.title} · 밤장사 신호등</title><style>`
    + `@font-face{font-family:${L.font};src:url(${L.fontUrl}) format('woff2');font-display:swap}`
    + (L.titleFontUrl ? `@font-face{font-family:NFTitle;src:url(${L.titleFontUrl}) format('woff2');font-display:swap}h1{font-family:NFTitle,${L.font},sans-serif}` : '')
    + 'html,body{height:100%;margin:0}'
    + `body{background:${L.bg};color:${L.text};font-family:${L.font},-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;`
    + 'display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box;word-break:keep-all}'
    + 'main{width:100%;max-width:420px}h1{font-size:clamp(24px,6vw,32px);line-height:1.3;margin:0 0 10px}'
    + `p{font-size:17px;line-height:1.6;color:${L.sub};margin:0 0 28px}nav{display:flex;flex-direction:column;gap:12px}`
    + 'a{display:flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:' + L.radius + 'px;font-size:17px;font-weight:700;text-decoration:none}'
    + `.p{background:${L.main};color:${L.mainText}}.s{border:1px solid ${L.line};color:${L.text}}a:focus-visible{outline:3px solid ${L.focus};outline-offset:3px}`
    + `</style></head><body><main><h1>${T.title}</h1><p>${T.line}</p>`
    + `<nav><a class="p" href="/?nointro=1">${T.home}</a><a class="s" href="/try">${T.tryIt}</a></nav></main></body></html>`;
}
export const NOT_FOUND_HTML = notFoundHtml();
