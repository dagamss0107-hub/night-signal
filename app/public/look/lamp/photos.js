// 첫 화면 시안에 쓰는 사진과 가로등 자리(사진 폭 · 높이에 대한 %) — lamp-hero.html?p=<이름>
// lamps: x · y = 등 자리, r = 빛이 퍼지는 가로 반지름(%), k = 세로로 더 길게(기본 1.25) · 켜지는 순서대로 적음
// fx · fy = 화면이 사진보다 좁거나 낮을 때 사진의 어느 쪽을 보일지(0 = 왼쪽 · 위, 1 = 오른쪽 · 아래)
// layout: 'sky' = 좁은 화면에서 글을 위(하늘)로, 문은 아래로
var AI = '사진 · AI 로 만든 그림(RealVisXL V5.0 Lightning) · 실제 장소가 아니에요';
var PHOTOS = {
  // ★ 장면 겹치기 · 뮤즈로 만든 골목 영상에서 같은 자리의 다섯 순간을 뽑아 차례로 겹침(가로등 → 간판 → 가게 → 골목 · 2.6초)
  'f1': {
    credit: 'Meta AI(Muse)로 만든 영상에서',
    portrait: { w: 720, h: 1280, fx: .5, fy: .5, side: true,
      frames: [{ src: '/look/lamp/img/f1.webp' }, { src: '/look/lamp/img/f2.webp', at: .35 }, { src: '/look/lamp/img/f3.webp', at: 1.0 }, { src: '/look/lamp/img/f4.webp', at: 1.6 }, { src: '/look/lamp/img/f5.webp', at: 2.5 }],
      cues: { on: .5, doors: [.5, 1.1, 1.7, 2.3] } }
  },
  // ① AI · 골목 길(해 질 녘 언덕 골목 · 가로등 둘)
  'a1': {
    credit: AI,
    portrait: { src: '/look/lamp/img/a1p.webp', w: 832, h: 1216, fx: .5, fy: .42,
      lamps: [{ x: 26.2, y: 45.5, r: 40, k: 1.5 }, { x: 62.3, y: 45.1, r: 40, k: 1.5 }, { x: 37.4, y: 54.5, r: 17, k: 1.1 }, { x: 45.4, y: 44.6, r: 12, k: 1 }] },
    landscape: { src: '/look/lamp/img/a1l.webp', w: 1216, h: 832, fx: .5, fy: .4,
      lamps: [{ x: 22, y: 37.3, r: 24, k: 1.5 }, { x: 70.6, y: 38.5, r: 24, k: 1.5 }, { x: 41.3, y: 48.3, r: 16, k: 1.4 }, { x: 49, y: 56, r: 12, k: 1.2 }] }
  },
  // ② AI · 가로등과 하늘(등 하나가 켜지는 순간 · 글은 하늘에)
  'a3': {
    credit: AI, layout: 'sky',
    portrait: { src: '/look/lamp/img/a3p.webp', w: 832, h: 1216, fx: .5, fy: .5,
      lamps: [{ x: 48.3, y: 51.6, r: 44, k: 1.1, cap: 0 }, { x: 80, y: 66, r: 30, k: 1.7, cap: 0 }, { x: 31, y: 91, r: 16, k: 1, cap: 0 }, { x: 46, y: 98, r: 12, k: 1, cap: 0 }] },
    landscape: { src: '/look/lamp/img/a3l.webp', w: 1216, h: 832, fx: .6, fy: .5,
      lamps: [{ x: 57.3, y: 18.3, r: 22, k: 1.4, cap: 0 }, { x: 54.4, y: 49.3, r: 22, k: 1.4, cap: 0 }, { x: 29.4, y: 58.2, r: 16, k: 1.4, cap: 0 }, { x: 80.6, y: 74.5, r: 30, k: 1.5, cap: 0 }, { x: 43, y: 88, r: 22, k: .8, cap: 0 }] }
  },
  // ③ 실제 사진 · 서울 겨울밤 골목(Unsplash)
  'r01': {
    credit: '사진 · Hoyoun Lee / Unsplash',
    portrait: { src: '/look/lamp/img/r01p.webp', w: 1080, h: 1619, fx: .45, fy: .4,
      lamps: [{ x: 44.3, y: 41.1, r: 34, k: 1.3 }, { x: 47.9, y: 47.5, r: 22, k: 1.2 }, { x: 32.4, y: 49.2, r: 20, k: .8 }, { x: 50, y: 70, r: 62, k: .9, cap: 0 }] }
  }
};
