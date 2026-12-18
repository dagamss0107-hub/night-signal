// 사람이 적어 넣어 여러 사람 화면(손님 지도 · 무대 띠 · 상인회 화면)에 뜨는 글 지킴(12/18 보안 점검 7번 · 조종석 "욕설 · 광고가 걸러지는지 · 금칙어 · 길이 · 글자 종류")
//   nameProblem(text) → null(괜찮음) | 'chars'(쓸 수 없는 글자) | 'word'(욕설 · 광고 · 주소 · 전화번호 꼴)
//   · 글자 종류: 글자(한글 · 영문 등) · 숫자 · 띄어쓰기 · 가게 이름 · 제목에 흔한 문장부호(· . , & ( ) [ ] - ' ’ " ! ? + # / ~ % : …)만 — 그림 글자 · 꾸밈 기호 · 보이지 않는 글자는 안 받음
//   · 금칙어: 띄어쓰기 · 문장부호를 빼고 견줌("씨 발" · "ㅅ.ㅂ"도 걸림) · 목록은 짧게(확실한 욕설 · 성인 · 도박 · 대출 광고 · 주소 · 전화번호 · 오픈채팅 유도)
//     '꺼져' · '새끼' · '토토'처럼 가게 이름 · 약속 글에 멀쩡히 나오는 말(불이 꺼져 가는 골목 · 새끼보쌈 · 토토로)은 일부러 뺌
//   · 길이는 부르는 쪽이 먼저 자름(가게 이름 40자 · 약속 제목 60자 · 제안자 30자)
//   완벽한 걸러내기가 아님 — 장난 글이 보이면 운영 명령(ops promise-del · light-del)으로 지움
export const NAME_NOTE = '쓸 수 없는 말이나 글자가 들어 있어요 · 한글 · 영문 · 숫자로 적어 주세요';

const OK_CHARS = /^[\p{L}\p{N} ·.,&()\[\]\-'’"!?+#/~%:…]+$/u;
const WORDS = [
  '씨발', '시발', 'ㅅㅂ', '씨바', '병신', 'ㅂㅅ', '좆', '지랄', '개새끼', '닥쳐', '미친놈', '미친년',
  '섹스', '야동', '포르노', '성인용품', '도박', '카지노', '토토사이트', '스포츠토토', '바카라', '대출', '오픈채팅', '텔레그램',
  'fuck', 'shit', 'bitch', 'sex', 'porn', 'casino',
  'http', 'www.', '.com', '.net', '.kr', 't.me',
];
const PHONE = /0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}/;

export function nameProblem(text) {
  const s = String(text ?? '');
  if (!s) return null;
  if (!OK_CHARS.test(s)) return 'chars';
  if (PHONE.test(s)) return 'word';
  const low = s.toLowerCase();
  const tight = low.replace(/[ ·.,&()\[\]\-'’"!?+#/~%:…]/g, '');
  for (const w of WORDS) {
    if (low.includes(w)) return 'word';
    const t = w.replace(/[.]/g, '');
    if (t.length >= 2 && !w.includes('.') && tight.includes(t)) return 'word';
  }
  return null;
}

// 바깥에서 받은 공연(KOPIS) · 문화행사(OA-15486) 제목 지킴(12/18 밤 · 상인회 '좋은 날' 근거 줄에 자살을 떠올리게 하는 공연 제목이 그대로 나옴)
//   제목만 봄 · 걸린 행사는 목록 · 근거 줄에서 통째로 뺌(제목을 바꿔 쓰지 않음) · 원래 자료 파일은 그대로
//   ① 자살 · 자해 · 살인을 떠올리게 하는 말 ② 성인 · 비속한 말 — 멀쩡한 행사(고추 축제 · 누드 크로키 전시 · 크리스마스)는 안 걸리게 짧게
const EVENT_BLOCK = [
  /자살|자해|투신|죽고\s*싶|죽으려|죽어\s*버|죽여|목숨을\s*(끊|버)|유서|살인|살해|시체/,
  /섹스|섹시|19\s*금|성인\s*전용|에로틱|야한|고추\s*본|씨발|시발|병신|지랄/,
];
export const eventTitleOk = (title) => { const t = String(title ?? ''); return !EVENT_BLOCK.some((re) => re.test(t)); };
export const safeEvents = (list) => (Array.isArray(list) ? list.filter((e) => e && eventTitleOk(e.title)) : []);
