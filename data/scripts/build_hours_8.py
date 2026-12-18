# 골목 × 업종의 시간대별 매출 몫(12/17) — 서울 열린데이터광장 추정매출-상권(OA-15572 · 2025 네 분기 합) → app/public/stage-data/hours-8.json
# 쓰는 법: py -3.12 -I -X utf8 data\scripts\build_hours_8.py     · 값 = 하루 매출 중 그 시간대의 몫(천분율 · 6칸 합 1000 안팎)
import csv, json, collections
IND = ['한식음식점', '중식음식점', '일식음식점', '양식음식점', '제과점', '패스트푸드점', '치킨전문점', '분식전문점', '호프-간이주점', '커피-음료']
B = ['00~06', '06~11', '11~14', '14~17', '17~21', '21~24']; H = [6, 5, 3, 3, 4, 3]
t = json.load(open('data/build/targets.json', encoding='utf-8')); t = t.get('targets', t) if isinstance(t, dict) else t
key = {str(x['trdar_cd']): x['key'] for x in t}
s = collections.defaultdict(lambda: [0.0] * 6)
with open('data/raw/selng/selng_2025.csv', encoding='cp949') as f:
    r = csv.reader(f); h = next(r); ix = {n: i for i, n in enumerate(h)}
    for x in r:
        k = key.get(x[ix['상권_코드']]); ind = x[ix['서비스_업종_코드_명']]
        if not k or ind not in IND: continue
        for i, b in enumerate(B):
            v = float(x[ix[f'시간대_{b}_매출_금액']] or 0); s[(k, ind)][i] += v; s[(k, '외식 전체')][i] += v
out = {k: {} for k in key.values()}
for (k, ind), v in s.items():
    if sum(v) > 0: out[k][ind] = [round(a / sum(v) * 1000) for a in v]
json.dump({'meta': {'source': '서울시 상권분석서비스(추정매출-상권) OA-15572 · 2025년', 'bands': B, 'hours': H, 'unit': '하루 매출 중 몫(천분율)'}, 'areas': out}, open('app/public/stage-data/hours-8.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
for k in out: print(k, len(out[k]), '한식 밤', out[k].get('한식음식점', [None] * 6)[5], '호프 밤', out[k].get('호프-간이주점', [None] * 6)[5], '커피 밤', out[k].get('커피-음료', [None] * 6)[5], '전체 밤', out[k]['외식 전체'][5])
