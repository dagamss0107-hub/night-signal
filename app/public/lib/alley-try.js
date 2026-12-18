// 상인회 '켜는 느낌' 후보 셋(12/18 23:0x · 다감님 "좀 더 직관적으로 불 켤 수 있을것만 같은 느낌") — /alley?skin=v2&try=a|b|c 일 때만 alley.js 가 불러옴
//   a = 꺼진 큰 간판 + 벽 스위치 · b = 세로 간판 + 당김줄(당기거나 누름) · c = 사진 골목 속 우리 간판을 눌러서 켜기(불이 번지며 사람이 생김)
//   d · e · f = 성수 팝업 감성(12/18 23:1x · 다감님 "성수동임 · 성수 감성 담아야해 · 팝업의 성지다")
//   d = 벽돌 벽의 꺼진 네온 OPEN 이 지지직 켜지며 벽이 드러남 · e = 오늘 밤 골목 팝업 포스터(우리 가게 이름이 찍히며 포스터 전체에 불) · f = 창고 셔터를 올리면 안에 불
//   그림은 모두 코드로 그림(AI 그림 · 사진 없음) · 영문 글꼴 Bebas Neue(OFL)
//   기능은 지금과 같음: 켜기 = 숨은 [data-join] 을 누름 · 끄기 = [data-leave] · 이름을 모르는 기기는 불부터 켜고 간판에 이름을 적으면 그때 참여가 올라감(그 전에는 세지 않음)
const asking = new Set();              // 불은 켰지만 이름을 아직 안 적은 약속(다시 그려도 그대로)
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const CSS = `
@property --spread { syntax: '<percentage>'; inherits: false; initial-value: 0%; }
html[data-skin="v2"] .asw { margin-top: var(--sp-4); }
.asw [hidden], .asw .gone { display: none !important; }
.asw button { font: inherit; color: inherit; border: 0; background: none; padding: 0; cursor: pointer; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
.asw .near { list-style: none; margin: 0; padding: 0; }
.asw .near b { display: block; line-height: 1.3; font-size: var(--fs-lead); font-weight: var(--fw-heavy); letter-spacing: var(--ls-h3); color: var(--lamp-hot); word-break: keep-all; overflow-wrap: anywhere; }
.asw .near li:nth-child(3n + 1) b { font-size: var(--fs-h3); }
.asw .near .off b { color: var(--mute); }
/* 간판 = 꺼진 판 위에 켜진 판이 겹쳐 있고, 켜진 판의 진하기만 바뀜 */
.asw .board { position: relative; display: grid; place-items: center; width: 100%; overflow: visible; border-radius: 6px; background: #191C22; box-shadow: inset 0 0 0 2px #2B2F38; color: #7A808B; font-weight: 900; letter-spacing: -.03em; }
.asw .board > span { grid-area: 1 / 1; padding: 0 var(--sp-3); text-align: center; line-height: 1.12; word-break: keep-all; overflow-wrap: anywhere; }
.asw .board .on { position: absolute; inset: 0; display: grid; place-items: center; border-radius: inherit; background: radial-gradient(120% 140% at 50% 45%, #FFD584 0%, #FFB224 62%, #F09A0C 100%); color: #1C1300; opacity: 0; box-shadow: 0 0 0 1px #FFC95E, 0 0 44px rgba(255, 178, 36, .42), 0 0 120px rgba(255, 178, 36, .22); }
.asw.is-on .board .on { opacity: 1; }
.asw.go .board .on { animation: sw-flick .62s linear both; }
@keyframes sw-flick { 0% { opacity: 0; } 6% { opacity: .9; } 13% { opacity: .08; } 30% { opacity: .08; } 36% { opacity: 1; } 44% { opacity: .25; } 56% { opacity: .25; } 62%, 100% { opacity: 1; } }
/* 켜진 빛이 길 위로 번짐 */
.asw .pool { position: absolute; pointer-events: none; background: radial-gradient(closest-side, rgba(255, 178, 36, .34), rgba(255, 178, 36, .10) 55%, transparent); opacity: 0; }
.asw.is-on .pool { opacity: 1; }
.asw.go .pool { animation: sw-pool .75s .38s cubic-bezier(.2, .7, .2, 1) both; }
@keyframes sw-pool { 0% { opacity: 0; transform: scale(.35); } 100% { opacity: 1; transform: scale(1); } }
.asw.go .near li:not(.off) b { animation: sw-near .6s both; animation-delay: calc(.5s + var(--d, 0) * 70ms); }
@keyframes sw-near { 0%, 100% { color: var(--lamp-hot); } 40% { color: var(--lamp); } }
/* 이름 걸기 */
.asw .nm { display: grid; grid-template-columns: minmax(0, 1fr) 96px; gap: var(--sp-2); margin-top: var(--sp-4); }
.asw .nm input { min-width: 0; min-height: var(--btn); padding: 0 var(--sp-4); border: 0; border-radius: var(--r-btn); background: var(--night4); color: var(--text); font: inherit; font-size: var(--fs-lead); font-weight: var(--fw-heavy); }
.asw .nm input::placeholder { color: var(--mute); opacity: 1; }
.asw .nm button { min-height: var(--btn); border-radius: var(--r-btn); background: var(--lamp); color: #1C1300; font-size: var(--fs-lead); font-weight: var(--fw-heavy); }
html[data-skin="v2"] .asw .hook { margin: var(--sp-4) 0 0; }
.asw .done { color: var(--lamp); }
.asw .msg { display: block; text-align: center; } .asw .msg:empty { display: none; }

/* ── a · 큰 간판 + 벽 스위치 ── */
.asw-a .scene { position: relative; }
.asw-a .near { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 44px minmax(0, 1fr); gap: 2px var(--sp-3); padding: var(--sp-1) 0 var(--sp-5); }
.asw-a .near::before { content: ''; position: absolute; inset: 0 auto 0 50%; width: 44px; transform: translateX(-50%); background: var(--bg2); border: solid var(--line); border-width: 0 1px; }
.asw-a .near::after { content: ''; position: absolute; inset: 8px auto 8px 50%; width: 2px; transform: translateX(-50%); background: repeating-linear-gradient(to bottom, var(--lamp) 0 12px, transparent 12px 24px); opacity: .6; }
.asw-a .near li { grid-column: 3; padding-top: var(--sp-3); } .asw-a .near li:nth-child(odd) { grid-column: 1; text-align: right; padding-top: 0; }
.asw-a .board { height: 92px; font-size: clamp(26px, calc(300px / var(--n)), 44px); }
.asw-a .wire { position: absolute; bottom: 100%; width: 2px; height: 26px; background: #3A3F49; } .asw-a .wire.l { left: 14%; } .asw-a .wire.r { right: 14%; }
.asw-a .pool { left: -24px; right: -24px; top: -110px; height: 320px; }
.asw-a .wall { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--sp-4); width: 100%; margin-top: var(--sp-4); text-align: left; }
.asw-a .wall strong { display: block; font-size: var(--fs-h3); font-weight: var(--fw-heavy); letter-spacing: var(--ls-h3); color: var(--text); } .asw-a .wall small { display: block; margin-top: 2px; font-size: var(--fs-body); color: var(--sub); }
.asw-a .plate { display: grid; place-items: center; width: 112px; height: 92px; border-radius: 12px; background: #F6F1E7; perspective: 260px; }
.asw-a .rock { position: relative; width: 80px; height: 68px; border-radius: 7px; background: linear-gradient(#E9E1CF 0 49%, #CFC5AF 50% 100%); box-shadow: inset 0 0 0 1px #BEB39A, 0 5px 0 #A99E85; transform: rotateX(16deg); transform-origin: 50% 50%; transition: transform .11s ease-out, box-shadow .11s ease-out; }
.asw-a .rock::before { content: ''; position: absolute; left: 50%; top: 13px; width: 3px; height: 13px; margin-left: -1.5px; border-radius: 1px; background: #191612; } .asw-a .rock::after { content: ''; position: absolute; left: 50%; bottom: 11px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; box-shadow: inset 0 0 0 3px #8B8068; box-sizing: border-box; }
.asw-a.is-on .rock { transform: rotateX(-16deg); background: linear-gradient(#CFC5AF 0 50%, #F1EADB 51% 100%); box-shadow: inset 0 0 0 1px #BEB39A, 0 -4px 0 #A99E85; } .asw-a.is-on .rock::before { background: #E08A00; }
.asw-a .wall:active .rock { transform: rotateX(0deg); }

/* ── b · 세로 간판 + 당김줄 ── */
.asw-b .scene { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 96px minmax(0, 1fr); gap: 0 var(--sp-4); min-height: 292px; }
.asw-b .near { display: contents; }
.asw-b .col { display: grid; align-content: start; gap: var(--sp-5); padding-top: var(--sp-3); } .asw-b .col.l { text-align: right; } .asw-b .col.r { padding-top: 44px; }
.asw-b .mid { position: relative; display: grid; justify-items: center; align-content: start; }
.asw-b .mid::before { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 64px; transform: translateX(-50%); background: var(--bg2); border: solid var(--line); border-width: 0 1px; }
.asw-b .board { width: 96px; height: 196px; overflow: hidden; font-size: clamp(13px, calc(164px / var(--n)), 36px); }
.asw-b.is-on .board { overflow: visible; }
.asw-b .board span { writing-mode: vertical-lr; text-orientation: upright; padding: 0; letter-spacing: 0; line-height: 1.15; word-spacing: -.6em; white-space: nowrap; }   /* 한 줄로 세움 — 두 줄로 갈라지면 가로로 읽혀 이름이 섞임 */
.asw-b .board .on { opacity: calc(var(--pull, 0) / 48 * .4); } .asw-b.is-on .board .on { opacity: 1; }
.asw-b .pool { left: -110px; right: -110px; top: -40px; height: 360px; }
.asw-b .cord { position: relative; display: grid; justify-items: center; width: 96px; padding-bottom: var(--sp-2); touch-action: none; cursor: grab; }
.asw-b .cord i { width: 3px; height: calc(34px + var(--pull, 0) * 1px); background: #D9D2C2; }
.asw-b .cord em { width: 22px; height: 44px; border-radius: 4px 4px 9px 9px; background: #F6F1E7; box-shadow: inset 0 -10px 0 #D8CDB6, inset 0 0 0 1px #C8BDA5; }
.asw-b.idle .cord { animation: sw-hang 2.4s ease-in-out infinite; transform-origin: 50% 0; }
@keyframes sw-hang { 0%, 60%, 100% { transform: translateY(0); } 72% { transform: translateY(9px); } 82% { transform: translateY(-2px); } 90% { transform: translateY(0); } }
.asw-b .snap i { transition: height .16s cubic-bezier(.2, 1.6, .4, 1); }
.asw-b .tip { position: absolute; left: calc(50% + 40px); bottom: 20px; width: max-content; font-size: var(--fs-lead); font-weight: var(--fw-heavy); color: var(--text); text-align: left; }
.asw-b .tip small { display: block; font-size: var(--fs-cap); font-weight: var(--fw-body); color: var(--sub); }

/* ── c · 사진 골목 속 우리 간판 ── */
.asw-c .scene { position: relative; margin: 0 calc(-1 * var(--pad)); height: 322px; overflow: hidden; }
.asw-c .scene > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 40%; }
.asw-c .all { --spread: 0%; -webkit-mask-image: radial-gradient(circle at 24% 46%, #000 calc(var(--spread) - 26%), transparent var(--spread)); mask-image: radial-gradient(circle at 24% 46%, #000 calc(var(--spread) - 26%), transparent var(--spread)); }
.asw-c.is-on .all { --spread: 190%; -webkit-mask-image: none; mask-image: none; } .asw-c.go .all { --spread: 0%; -webkit-mask-image: radial-gradient(circle at 24% 46%, #000 calc(var(--spread) - 26%), transparent var(--spread)); mask-image: radial-gradient(circle at 24% 46%, #000 calc(var(--spread) - 26%), transparent var(--spread)); animation: sw-spread 1.15s .34s cubic-bezier(.3, .1, .3, 1) both; }
@keyframes sw-spread { from { --spread: 0%; } to { --spread: 190%; } }
.asw-c .scene::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(var(--bg), transparent 16% 82%, var(--bg)); }
.asw-c .hang { position: absolute; z-index: 1; left: var(--pad); top: 104px; width: 176px; }
.asw-c .hang::before { content: ''; position: absolute; left: 0; bottom: 100%; width: 100%; height: 14px; border: solid #3A3F49; border-width: 0 2px; box-sizing: border-box; transform: scaleX(.72); }
.asw-c .board { height: 84px; font-size: clamp(22px, calc(170px / var(--n)), 34px); background: #20242C; color: #9BA1AC; }
.asw-c .tap { display: block; margin-top: var(--sp-2); text-align: center; font-size: var(--fs-lead); font-weight: var(--fw-heavy); color: #fff; text-shadow: 0 1px 6px rgba(0, 0, 0, .8); }
.asw-c.idle .board .on { animation: sw-breathe 2.6s ease-in-out infinite; }
/* 숨 쉬는 동안엔 빛만 · 글자는 꺼진 글자 하나만 보이게 */
.asw-c.idle .board .on span { color: transparent; }
.asw-c .board > .off { position: relative; z-index: 1; color: #C9CED8; } .asw-c.is-on .board > .off { opacity: 0; }
@keyframes sw-breathe { 0%, 100% { opacity: 0; } 50% { opacity: .5; } }
.asw-c .hang:active .board { transform: scale(.97); }
.asw-c .near { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 var(--sp-4); margin-top: var(--sp-2); } .asw-c .near b, .asw-c .near li:nth-child(3n + 1) b { font-size: var(--fs-body); }
.asw-c .ai { position: absolute; z-index: 1; right: var(--pad); bottom: var(--sp-3); font-size: var(--fs-cap); color: rgba(255, 255, 255, .72); text-shadow: 0 1px 4px #000; }
@media (min-width: 900px) { .asw-c .scene { margin: 0; height: 420px; } .asw-c .hang { top: 150px; } }
/* ══ 성수 팝업 셋 — 공통 ══ */
@font-face { font-family: 'NH Pop'; src: url('/fonts/BebasNeue.sub.woff2') format('woff2'); font-weight: 400 900; font-display: swap; }
.asw .en { font-family: 'NH Pop', 'Pretendard', sans-serif; font-weight: 400; letter-spacing: .02em; line-height: .9; }
.asw .big[data-sw] { display: flex; align-items: center; justify-content: center; width: 100%; min-height: var(--btn); margin-top: var(--sp-3); border-radius: var(--r-btn); background: var(--lamp); color: #1C1300; font-size: var(--fs-lead); font-weight: var(--fw-heavy); letter-spacing: -.02em; }
.asw.is-on .big[data-sw] { background: none; color: var(--lamp); box-shadow: none; }
.asw .full { position: relative; display: block; margin: 0 calc(-1 * var(--pad)); overflow: hidden; width: auto; }
.asw .who { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 var(--sp-4); margin: var(--sp-3) 0 0; padding: 0; list-style: none; } .asw .who b { font-size: var(--fs-body); font-weight: var(--fw-heavy); color: var(--lamp-hot); } .asw .who .off b { color: var(--mute); }

/* ── d · 네온 OPEN ── */
.asw-d .full svg { display: block; width: 100%; height: 242px; }
html[data-skin="v2"] .asw-d, html[data-skin="v2"] .asw-f { margin-top: var(--sp-2); } html[data-skin="v2"] :is(.asw-d, .asw-f) .hook { margin-top: var(--sp-3); } :is(.asw-d, .asw-f) .who { margin-top: var(--sp-2); }
.asw-d .brick0 { opacity: .16; } .asw-d .brick1 { opacity: 0; }
.asw-d.is-on .brick1 { opacity: 1; } .asw-d.go .brick1 { animation: pop-wall 1.5s linear both; }
@keyframes pop-wall { 0%, 9% { opacity: 0; } 10% { opacity: .35; } 14% { opacity: .05; } 28% { opacity: .05; } 30% { opacity: .5; } 35% { opacity: .15; } 50% { opacity: .7; } 55% { opacity: .35; } 70%, 100% { opacity: 1; } }
.asw-d .tube { fill: none; stroke: #343841; stroke-width: 8; stroke-linecap: round; stroke-linejoin: round; } .asw-d .shine { fill: none; stroke: #5B606B; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.asw-d .lt2 { opacity: 0; } .asw-d.is-on .lt2 { opacity: 1; }
.asw-d .g1 { fill: none; stroke: #FFB224; stroke-width: 20; stroke-linecap: round; stroke-linejoin: round; filter: blur(11px); opacity: .85; } .asw-d .g2 { fill: none; stroke: #FFB224; stroke-width: 8.5; stroke-linecap: round; stroke-linejoin: round; } .asw-d .g3 { fill: none; stroke: #FFF3D4; stroke-width: 3.4; stroke-linecap: round; stroke-linejoin: round; }
.asw-d.go .lt2 { animation: pop-zap .5s linear both; animation-delay: calc(.12s + var(--i) * .2s); } .asw-d.go .lt2.bad { animation: pop-zap2 1.1s linear both; animation-delay: .3s; }
@keyframes pop-zap { 0% { opacity: 0; } 10% { opacity: 1; } 18% { opacity: .05; } 46% { opacity: .05; } 54% { opacity: .9; } 64% { opacity: .2; } 76%, 100% { opacity: 1; } }
@keyframes pop-zap2 { 0% { opacity: 0; } 8% { opacity: .9; } 12% { opacity: 0; } 30% { opacity: 0; } 33% { opacity: 1; } 38% { opacity: .1; } 52% { opacity: .1; } 56% { opacity: .8; } 62% { opacity: .15; } 78%, 100% { opacity: 1; } }
.asw-d.idle .lt2.bad { animation: pop-die 4.2s linear infinite; } @keyframes pop-die { 0%, 70%, 74%, 79%, 100% { opacity: 0; } 72%, 77% { opacity: .3; } }
.asw-d .nmz { font: 900 32px Pretendard, sans-serif; letter-spacing: -.04em; fill: #7C828D; } .asw-d.is-on .nmz { fill: #F3E3BD; } .asw-d.go .nmz { transition: fill .3s .95s; }
.asw-d .dt { font: 400 19px 'NH Pop', sans-serif; letter-spacing: .12em; fill: #7C828D; } .asw-d.is-on .dt { fill: #FFB224; }

/* ── e · 팝업 포스터 — 화면 폭을 다 씀 · 같은 판 두 장(꺼진 판 / 불빛색 판)을 겹쳐 두고 불빛색 판이 우리 가게 자리부터 번짐 ── */
html[data-skin="v2"] .asw-e { margin-top: 0; }
.asw-e .poster { position: relative; margin: 0 calc(-1 * var(--pad)); height: 426px; overflow: hidden; }
.asw-e .pg { position: absolute; inset: 0; padding: 4px var(--pad) 0; background: var(--bg); color: #fff; text-align: left; }
.asw-e .pg.lite { background: #FFB224; color: #120D02; clip-path: circle(0% at 34% 80%); } .asw-e.is-on .pg.lite { clip-path: circle(150% at 34% 80%); }
.asw-e.go .pg.lite { animation: pop-flood .8s .3s cubic-bezier(.5, 0, .15, 1) both; } @keyframes pop-flood { from { clip-path: circle(0% at 34% 80%); } to { clip-path: circle(150% at 34% 80%); } }
.asw-e .tp { display: flex; justify-content: space-between; font-size: 30px; padding-top: 8px; }
.asw-e .hd { margin: 8px 0 0; font-size: 39px; line-height: 1.08; font-weight: 900; letter-spacing: -.07em; white-space: nowrap; }
.asw-e .huge { margin: 12px 0 0 -5px; font-size: min(203px, 52vw); line-height: .74; letter-spacing: -.012em !important; white-space: nowrap; color: transparent; -webkit-text-stroke: 2px #6B717C; } .asw-e .huge.op { font-size: 236px; line-height: .72; }
.asw-e .lite .huge { color: #120D02; -webkit-text-stroke: 0; }
.asw-e .tape { position: absolute; left: -20px; right: -20px; top: 270px; height: 38px; display: flex; align-items: center; overflow: hidden; transform: rotate(-3.5deg); background: #FFB224; color: #120D02; font-size: 19px; font-weight: 900; letter-spacing: -.04em; white-space: nowrap; } .asw-e .lite .tape { background: #120D02; color: #FFB224; }
.asw-e .tape span { flex: none; padding-right: 18px; animation: pop-run 16s linear infinite; } .asw-e .tape i { font-style: normal; margin: 0 9px; opacity: .55; } @keyframes pop-run { to { transform: translateX(-100%); } }
.asw-e .slot { position: absolute; left: 22px; top: 322px; max-width: calc(100% - 44px); min-height: 66px; display: flex; align-items: center; padding: 4px 18px 6px; transform: rotate(-4deg); border: 2.5px dashed #8F949D; font-size: clamp(22px, calc(250px / var(--n)), 48px); line-height: 1.05; font-weight: 900; letter-spacing: -.06em; white-space: nowrap; color: #B9BCC2; }
.asw-e.idle .slot { animation: pop-slot 1.9s ease-in-out infinite; } @keyframes pop-slot { 0%, 100% { border-color: #5F656F; color: #7D838D; } 50% { border-color: #F6F1E7; color: #F6F1E7; } }
.asw-e .stick { position: absolute; z-index: 2; left: 22px; top: 322px; max-width: calc(100% - 44px); min-height: 66px; display: flex; align-items: center; padding: 4px 20px 6px; transform: rotate(-4deg); background: #F6F1E7; color: #120D02; box-shadow: 7px 7px 0 #120D02; font-size: clamp(22px, calc(250px / var(--n)), 48px); line-height: 1.05; font-weight: 900; letter-spacing: -.06em; white-space: nowrap; visibility: hidden; } .asw-e.is-on .stick { visibility: visible; }
.asw-e.go .stick { animation: pop-slap .34s .04s cubic-bezier(.3, 1.5, .5, 1) both; } @keyframes pop-slap { 0% { transform: rotate(9deg) scale(2.1) translate(16%, -38%); opacity: 0; } 45% { opacity: 1; } 100% { transform: rotate(-4deg) scale(1); opacity: 1; } }
.asw-e.go .poster { animation: pop-hit .26s .3s linear; } @keyframes pop-hit { 0%, 100% { transform: none; } 25% { transform: translate(3px, 4px); } 60% { transform: translate(-2px, -2px); } }
.asw-e .bt { position: absolute; left: var(--pad); right: var(--pad); bottom: 4px; display: flex; justify-content: space-between; font-size: 16px; font-weight: 800; letter-spacing: -.03em; } html[data-skin="v2"] .asw-e .bt .cnt { margin: 0; font-size: 16px; font-weight: 800; color: inherit; } .asw-e .bt .dim { display: none; }
html[data-skin="v2"] .asw-e .hook { margin-top: var(--sp-3); }

/* ── f · 창고 셔터 ── */
.asw-f .full { height: 250px; background: #0B0C0F; }
.asw-f .wallb { position: absolute; inset: 0; width: 100%; height: 100%; opacity: .34; } .asw-f .wallw { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; } .asw-f.is-on .wallw { opacity: 1; } .asw-f.go .wallw { animation: pop-in .6s .55s both; } @keyframes pop-in { from { opacity: 0; } to { opacity: 1; } }
.asw-f .door { position: absolute; left: 50%; top: 20px; width: 282px; height: 196px; transform: translateX(-50%); overflow: hidden; background: #FFB224; box-shadow: 0 0 0 7px #24272E; }
.asw-f .room { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 16px; text-align: left; color: #120D02; background: linear-gradient(#FFC456, #FFB224 45%, #F5A413); }
.asw-f .room b { font-size: clamp(22px, calc(246px / var(--n)), 38px); font-weight: 900; line-height: 1.1; letter-spacing: -.06em; white-space: nowrap; } .asw-f .room .en { font-size: 141px; line-height: .77; margin: 7px 0 0 -3px; letter-spacing: 0; } .asw-f .room small.en { display: flex; justify-content: space-between; margin-top: 4px; font-size: 26px; line-height: 1; }
.asw-f .shut { position: absolute; inset: 0 0 9px; display: grid; place-items: center; background: repeating-linear-gradient(#3A3E47 0 2px, #2B2E36 2px 11px, #1B1D22 11px 14px); transform: translateY(calc(var(--lift, 0) * -100%)); border-bottom: 8px solid #454A54; }
.asw-f .shut b { padding: 0 8px 18px; transform: rotate(-4deg); font-size: clamp(22px, calc(290px / var(--n)), 62px); font-weight: 900; letter-spacing: -.05em; color: #A6ABB5; white-space: nowrap; mix-blend-mode: screen; } .asw-f .shut i { position: absolute; left: 50%; bottom: 10px; width: 62px; height: 9px; margin-left: -31px; border-radius: 2px; background: #8B909B; }
.asw-f .shut u { position: absolute; right: 14px; top: 12px; padding: 5px 9px 3px; transform: rotate(5deg); background: #F6F1E7; color: #120D02; font-size: 24px; text-decoration: none; }
.asw-f.idle .shut { animation: pop-nudge 2.8s ease-in-out infinite; } @keyframes pop-nudge { 0%, 55%, 100% { transform: translateY(0); } 70% { transform: translateY(-14px); } 82% { transform: translateY(0); } 88% { transform: translateY(-4px); } }
.asw-f.is-on .shut { transform: translateY(-104%); } .asw-f.go .shut { animation: pop-up .85s cubic-bezier(.55, 0, .25, 1) both; } @keyframes pop-up { 0% { transform: translateY(calc(var(--lift, 0) * -100%)); } 18% { transform: translateY(-9%); } 26% { transform: translateY(-7%); } 100% { transform: translateY(-104%); } }
.asw-f .floor { position: absolute; left: 50%; top: 216px; width: 282px; height: 34px; transform: translateX(-50%); background: linear-gradient(rgba(255, 178, 36, .62), rgba(255, 178, 36, 0)); clip-path: polygon(0 0, 100% 0, 118% 100%, -18% 100%); opacity: .12; } .asw-f.is-on .floor { opacity: 1; } .asw-f.go .floor { animation: pop-floor .85s .1s both; } @keyframes pop-floor { from { opacity: .12; } to { opacity: 1; } }
.asw-f .lintel { position: absolute; left: 50%; top: 0; width: 310px; height: 20px; transform: translateX(-50%); background: #1A1C21; border-bottom: 3px solid #353942; }
.asw-f .grab { display: block; width: 100%; height: 100%; position: absolute; inset: 0; touch-action: none; cursor: grab; }
@media (min-width: 600px) { .asw-d, .asw-e, .asw-f { max-width: 440px; } .asw .full, .asw-e .poster { margin: 0; width: 100%; } .asw-e .pg { --pad: 24px; } .asw-e .huge { font-size: 224px; } .asw-e .poster { height: 440px; } .asw-e .tape { top: 284px; } .asw-e .slot, .asw-e .stick { top: 336px; } }
@media (prefers-reduced-motion: reduce) { .asw *, .asw *::before { animation: none !important; transition: none !important; } .asw-c.idle .board .on { opacity: .25; } }
`;

// 후킹 = 사실에 맞게(약속에 참여할 때가 아니라 불을 켤 때 · 알림을 켜 둔 손님에게 감) — 오늘 약속에만 알림 얘기를 씀
const H1 = '불을 켜면 알림 켠 손님에게 바로 <b>알려요</b>';
const HOOK = { a: H1, b: H1, c: '불을 켜면 기다리던 손님에게 <b>알림</b>이 가요', d: H1, e: H1, f: H1 };
const T1 = { a: ['우리 가게 불 켜기', '우리 가게 불 켜짐'], b: ['줄을 당겨 켜기', '켜졌어요'], c: ['눌러서 켜기', ''], d: ['우리 가게도 켜기', '우리 가게도 켜기로 했어요'], e: ['우리 가게도 켜기', '우리 가게도 켜기로 했어요'], f: ['셔터 올리고 불 켜기', '우리 가게도 켜기로 했어요'] };
const T2 = { a: ['스위치를 눌러 보세요', '누르면 꺼져요'], b: ['눌러도 켜져요', '다시 당기면 꺼져요'] };
// 네온 OPEN 글자 획(직접 그린 선) · 벽돌 무늬
const NEON = ['M83 78a26 26 0 0 1 52 0v36a26 26 0 0 1 -52 0Z', 'M157 140V52h24a25 25 0 0 1 0 50h-22', 'M268 52h-40v88h40M228 95h33', 'M290 140V52l47 88V52'];
const brick = (id, a, m) => `<defs><pattern id="${id}" width="76" height="44" patternUnits="userSpaceOnUse"><rect width="76" height="44" fill="${m}"/><rect x="1.5" y="1.5" width="73" height="19" fill="${a[0]}"/><rect x="-36.5" y="23.5" width="73" height="19" fill="${a[1]}"/><rect x="39.5" y="23.5" width="73" height="19" fill="${a[2]}"/></pattern></defs>`;
const enDate = (d) => { const t = new Date(`${d}T00:00:00Z`); return Number.isNaN(+t) ? '' : `${t.getUTCMonth() + 1}.${t.getUTCDate()} ${['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][t.getUTCDay()]}`; };
const enTill = (t) => { const h = Number(String(t).replace(/\D/g, '')); if (!h) return 'TONIGHT'; const k = h === 12 ? 24 : h >= 6 && h < 12 ? h + 12 : h; return `~${String(k).padStart(2, '0')}:00`; };
const HOOK_LATER = '같이 켜면 골목이 더 <b>밝아져요</b>';

// x = { esc, id, shop, mine, named, head, cnt, when, hook(알림이 켜진 서버인지), hookOff, neighbors:[{nm, off}] }
export function html(kind, x) {
  const { esc } = x;
  const on = x.mine || x.named || asking.has(x.id); const ask = asking.has(x.id) && !x.mine;
  const name = x.shop || '우리 가게'; const n = Math.max(4, [...name].length);
  const board = `<span class="off">${esc(name)}</span><span class="on" aria-hidden="true"><span data-face>${esc(name)}</span></span>`;
  const li = (j, i) => `<li class="${j.off ? 'off' : ''}" style="--d:${i}"><b>${esc(j.nm)}</b></li>`;
  const ctl = x.named && !x.mine ? 'disabled' : '';
  const sw = `type="button" role="switch" data-sw aria-checked="${on}" aria-label="우리 가게 불 켜기" ${ctl}`;
  let scene = '';
  if (kind === 'a') scene = `<div class="scene"><ul class="near" aria-label="켜기로 한 가게">${x.neighbors.slice().map((j, i, a) => li(j, a.length - i)).join('')}</ul>
      <div style="position:relative"><i class="pool"></i><i class="wire l"></i><i class="wire r"></i><div class="board" style="--n:${n}">${board}</div></div></div>
      <button class="wall" ${sw}><span><strong data-t1>${on ? '우리 가게 불 켜짐' : '우리 가게 불 켜기'}</strong><small data-t2>${on ? '누르면 꺼져요' : '스위치를 눌러 보세요'}</small></span><span class="plate"><span class="rock"></span></span></button>`;
  if (kind === 'b') { const L = x.neighbors.filter((_, i) => i % 2 === 0), Rr = x.neighbors.filter((_, i) => i % 2 === 1);
    scene = `<div class="scene"><ul class="near col l" style="display:grid" aria-label="켜기로 한 가게">${L.map(li).join('')}</ul>
      <div class="mid"><i class="pool"></i><div class="board" style="--n:${n}">${board}</div><button class="cord" ${sw}><i></i><em></em></button></div>
      <ul class="near col r" style="display:grid">${Rr.map(li).join('')}</ul><div class="tip" aria-hidden="true"><span data-t1>${on ? '켜졌어요' : '줄을 당겨 켜기'}</span><small data-t2>${on ? '다시 당기면 꺼져요' : '눌러도 켜져요'}</small></div></div>`; }
  if (kind === 'c') scene = `<div class="scene"><img src="/media/alley-try/few.webp" alt=""><img class="all" src="/media/alley-try/all.webp" alt=""><button class="hang" ${sw}><span class="board" style="--n:${n}">${board}</span><span class="tap" data-t1>${on ? '' : '눌러서 켜기'}</span></button><span class="ai">AI로 만든 그림 · Meta AI</span></div>
      <ul class="near" aria-label="켜기로 한 가게">${x.neighbors.map(li).join('')}</ul>`;
  const dt = enDate(x.date), tl = enTill(x.till); const bigSw = `<button class="big" ${sw}><span data-t1>${T1[kind][on ? 1 : 0]}</span></button>`;
  const who = `<ul class="who" aria-label="켜기로 한 가게">${x.neighbors.map(li).join('')}</ul>`;
  if (kind === 'd') scene = `<button class="full" type="button" tabindex="-1" aria-hidden="true" data-sw2><svg viewBox="62 30 296 184" preserveAspectRatio="xMidYMid slice">${brick('bk0', ['#8A8F9A', '#7B808B', '#848994'], '#1B1D22')}${brick('bk1', ['#8E4B1C', '#7B3E15', '#9A5420'], '#2A1507')}
      <defs><radialGradient id="rl" cx="50%" cy="34%" r="62%"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#999"/><stop offset="1" stop-color="#000"/></radialGradient><mask id="ml"><rect width="420" height="300" fill="url(#rl)"/></mask><linearGradient id="fd" gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="214"><stop offset="0" stop-color="#0D0F13"/><stop offset=".12" stop-color="#0D0F13" stop-opacity="0"/><stop offset=".84" stop-color="#0D0F13" stop-opacity="0"/><stop offset="1" stop-color="#0D0F13"/></linearGradient></defs>
      <rect class="brick0" width="420" height="300" fill="url(#bk0)"/><g class="brick1" mask="url(#ml)"><rect width="420" height="300" fill="url(#bk1)"/></g><rect width="420" height="300" fill="url(#fd)"/>
      ${NEON.map((q) => `<path class="tube" d="${q}"/><path class="shine" d="${q}"/>`).join('')}${NEON.map((q, i) => `<g class="lt2${i === 2 ? ' bad' : ''}" style="--i:${i}"><path class="g1" d="${q}"/><path class="g2" d="${q}"/><path class="g3" d="${q}"/></g>`).join('')}
      <text class="nmz" x="210" y="178" text-anchor="middle"${n > 8 ? ' textLength="248" lengthAdjust="spacingAndGlyphs"' : ''} data-face>${esc(name)}</text><text class="dt" x="210" y="202" text-anchor="middle">${dt}  ${tl}</text></svg></button>${who}`;
  if (kind === 'e') { const ln = x.neighbors.filter((j) => !j.off).map((j) => `${esc(j.nm)}<i>/</i>`).join('') || `${esc(x.area)}<i>/</i>`; const run = `<span>${ln}${ln}</span>`; const hm = tl === 'TONIGHT' ? 'OPEN' : tl.slice(1);
    const body = `<div class="tp en"><span>${dt}</span><span>${x.today ? 'TONIGHT' : 'SAVE THE DATE'}</span></div><p class="hd">${x.head}</p><div class="huge en${hm === 'OPEN' ? ' op' : ''}" aria-hidden="true">${hm}</div><div class="tape">${run}${run}</div>`;
    scene = `<div class="poster" style="--n:${n}"><div class="pg">${body}<div class="slot"><span data-face>${esc(name)}</span></div><div class="bt"><span>${esc(x.area)}</span><div class="cnt" aria-live="polite">${x.cnt}</div></div></div><div class="pg lite" aria-hidden="true">${body}<div class="bt"><span>${esc(x.area)}</span><span class="cnt2">${x.cnt}</span></div></div><div class="stick" aria-hidden="true"><span data-face>${esc(name)}</span></div></div>`; }
  if (kind === 'f') scene = `<div class="full" style="--n:${n}"><svg class="wallb" preserveAspectRatio="xMidYMid slice" viewBox="0 0 390 250">${brick('bk2', ['#6E737E', '#5F646F', '#686D78'], '#16181C')}<rect width="390" height="316" fill="url(#bk2)"/></svg>
      <svg class="wallw" preserveAspectRatio="xMidYMid slice" viewBox="0 0 390 250">${brick('bk3', ['#7A3F17', '#683410', '#85471A'], '#241206')}<defs><linearGradient id="sl" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#000"/><stop offset=".16" stop-color="#bbb"/><stop offset=".84" stop-color="#bbb"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="ms"><rect width="390" height="316" fill="url(#sl)"/></mask></defs><rect width="390" height="316" fill="url(#bk3)" mask="url(#ms)"/></svg>
      <i class="floor"></i><i class="lintel"></i><div class="door"><div class="room" aria-hidden="true"><b data-face>${esc(name)}</b><span class="en">OPEN</span><small class="en"><span>${dt}</span><span>${tl}</span></small></div><div class="shut"><b data-face>${esc(name)}</b><u class="en">${dt}</u><i></i></div></div><button class="grab" type="button" tabindex="-1" aria-hidden="true" data-sw2 data-lift></button></div>${who}`;
  const pop = 'def'.includes(kind);
  const hook = ask ? '간판에 가게 이름을 적으면 골목에 걸려요' : on && !pop ? '<span class="done">우리 가게도 켜기로 했어요</span>' : x.hook && x.today ? HOOK[kind] : HOOK_LATER;
  return `${kind === 'e' ? `<h3 class="hid2" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">${x.head}</h3>` : `<h3>${x.head}</h3><div class="cnt" aria-live="polite">${x.cnt}</div>`}
    <div class="asw asw-${kind}${on ? ' is-on' : ' idle'}" data-kind="${kind}" data-id="${esc(x.id)}" data-shop="${esc(x.shop)}" data-mine="${x.mine ? 1 : ''}" data-hk="${esc(x.hook && x.today ? HOOK[kind] : HOOK_LATER)}">${scene}
      <div class="nm${ask ? '' : ' gone'}"><input data-shopin="${esc(x.id)}" maxlength="40" placeholder="가게 이름" aria-label="참여할 가게 이름" enterkeyhint="done"><button type="button" data-hang>걸기</button></div>
      <p class="hook" data-hook>${hook}</p>${pop ? bigSw : ''}<span class="msg" data-msg role="status"></span>
      <button type="button" hidden data-join="${esc(x.id)}">켜기</button>
      <p class="under">${x.mine ? `<button type="button" data-leave="${esc(x.id)}">참여 취소하기</button><a class="v2-go" href="/owner">불 켜러 가기 ›</a>` : '<a href="/owner">오늘 밤 신호 먼저 보기</a>'}</p>
    </div>${x.when}`;
}

export function bind(root) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const words = (s, on) => { const k = s.dataset.kind; const t1 = s.querySelector('[data-t1]'), t2 = s.querySelector('[data-t2]');
    if (t1) t1.textContent = T1[k][on ? 1 : 0];
    if (t2) t2.textContent = T2[k][on ? 1 : 0]; };
  const set = (s, on) => { s.classList.toggle('is-on', on); s.classList.toggle('idle', !on); s.querySelector('[data-sw]').setAttribute('aria-checked', on); words(s, on); };
  const join = (s) => { s.querySelector('[data-join]').click(); setTimeout(() => { const m = s.querySelector('[data-msg]'); if (document.contains(s) && m && m.classList.contains('bad') && m.textContent) { asking.delete(s.dataset.id); s.classList.remove('go'); set(s, false); } }, 2500); };
  function flip(s) {
    if (s.dataset.lock) return;
    if (s.dataset.mine) { s.dataset.lock = 1; s.classList.remove('go'); set(s, false); s.querySelector('[data-leave]').click(); return; }
    if (s.classList.contains('is-on')) { asking.delete(s.dataset.id); s.classList.remove('go'); set(s, false); s.querySelector('.nm').classList.add('gone'); s.querySelector('[data-hook]').innerHTML = s.dataset.hk; const bg = s.querySelector('.big[data-sw]'); if (bg) bg.classList.remove('gone'); return; }   // 이름을 안 적고 다시 끔
    s.dataset.lock = 1; set(s, true); s.classList.add('go');
    if (navigator.vibrate) { try { navigator.vibrate(18); } catch { /* 진동 없이 */ } }
    setTimeout(() => { delete s.dataset.lock;
      if (s.dataset.shop) return join(s);
      const bg = s.querySelector('.big[data-sw]'); if (bg) bg.classList.add('gone');
      asking.add(s.dataset.id); s.querySelector('.nm').classList.remove('gone'); s.querySelector('[data-hook]').textContent = '간판에 가게 이름을 적으면 골목에 걸려요'; s.querySelector('.nm input').focus({ preventScroll: true });
    }, still() ? 0 : { c: 1500, d: 1550, e: 1200, f: 1150 }[s.dataset.kind] || 1000);
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sw]'); if (b && b.dataset.kindDrag !== '1') { const s = b.closest('.asw'); if (s.dataset.kind === 'b' && !still()) pullOnce(s); else flip(s); return; }
    const b2 = e.target.closest('[data-sw2]'); if (b2) { if (b2.dataset.kindDrag !== '1') { const s = b2.closest('.asw'); if (!s.dataset.mine && !s.classList.contains('is-on')) flip(s); } return; }   // 그림을 눌러도 켜짐(끄기는 아래 글 단추로만)
    const h = e.target.closest('[data-hang]'); if (h) hang(h.closest('.asw'));
  });
  const hang = (s) => { const v = s.querySelector('.nm input').value.trim(); if (!v) { s.querySelector('.nm input').focus(); return; } asking.delete(s.dataset.id); join(s); };
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.nm input')) { e.preventDefault(); e.stopImmediatePropagation(); hang(e.target.closest('.asw')); } }, true);
  root.addEventListener('input', (e) => { if (!e.target.matches('.nm input')) return; const s = e.target.closest('.asw'); const v = e.target.value.trim() || '우리 가게'; s.querySelectorAll('.board .off, [data-face]').forEach((x) => { x.textContent = v; }); s.querySelectorAll('[style*="--n"]').forEach((x) => x.style.setProperty('--n', Math.max(4, [...v].length))); });
  // b · 줄 당기기 — 끄는 만큼 간판이 먼저 어슴푸레 밝아지고, 놓으면(또는 끝까지 당기면) 탁 켜짐
  let d = null;
  const pull = (s, v) => s.style.setProperty('--pull', v);
  function pullOnce(s) { if (s.dataset.lock) return; s.classList.remove('idle'); const c = s.querySelector('.cord'); c.classList.add('snap'); pull(s, 44); setTimeout(() => { pull(s, 0); flip(s); setTimeout(() => c.classList.remove('snap'), 200); }, 170); }
  root.addEventListener('pointerdown', (e) => { const c = e.target.closest('.cord'); if (!c || c.disabled) return; const s = c.closest('.asw'); d = { s, c, y: e.clientY, v: 0 }; s.classList.remove('idle'); c.classList.remove('snap'); try { c.setPointerCapture(e.pointerId); } catch { /* 잡기 없이 */ } });
  root.addEventListener('pointermove', (e) => { if (!d) return; d.v = Math.max(0, Math.min(60, e.clientY - d.y)); pull(d.s, d.v); });
  const up = () => { if (!d) return; const { s, c, v } = d; d = null; c.classList.add('snap'); pull(s, 0); if (v > 8) { c.dataset.kindDrag = '1'; setTimeout(() => { delete c.dataset.kindDrag; }, 60); if (v >= 24) flip(s); else if (!s.classList.contains('is-on')) s.classList.add('idle'); } };
  // f · 셔터 — 위로 끌면 따라 올라가고, 조금만 올려도 끝까지 올라감
  let g = null;
  root.addEventListener('pointerdown', (e) => { const c = e.target.closest('[data-lift]'); if (!c) return; const s = c.closest('.asw'); if (s.classList.contains('is-on') || s.dataset.lock) return; g = { s, c, y: e.clientY, v: 0 }; try { c.setPointerCapture(e.pointerId); } catch { /* 잡기 없이 */ } });
  root.addEventListener('pointermove', (e) => { if (!g) return; g.v = Math.max(0, Math.min(1, (g.y - e.clientY) / 220)); if (g.v > .02) { g.s.classList.remove('idle'); g.s.style.setProperty('--lift', g.v); } });
  const drop = () => { if (!g) return; const { s, c, v } = g; g = null; if (v > .02) { c.dataset.kindDrag = '1'; setTimeout(() => { delete c.dataset.kindDrag; }, 60); if (v > .15) flip(s); else { s.style.setProperty('--lift', 0); s.classList.add('idle'); } } };
  root.addEventListener('pointerup', drop); root.addEventListener('pointercancel', drop);
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
}
