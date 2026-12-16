import sys, csv, io, collections, glob, os
base = sys.argv[1]
FOOD = ['한식음식점','중식음식점','일식음식점','양식음식점','제과점','패스트푸드점','치킨전문점','분식전문점','호프-간이주점','커피-음료']
def load(p):
    txt = open(p,'rb').read().decode('cp949'); rd = csv.reader(io.StringIO(txt)); h = next(rd); return h, list(rd)
out=[]; P=lambda *a: out.append(' '.join(str(x) for x in a))
data={}
for f in glob.glob(os.path.join(base,'selng','*.csv')):
    h, rows = load(f); data[rows[0][0][:4]] = rows
def tot(y, f):
    t=0; n=[0]*6; d=[0]*7
    for r in data[y]:
        if f(r):
            t+=float(r[7])
            for i in range(6): n[i]+=float(r[18+i])
            for i in range(7): d[i]+=float(r[11+i])
    return t,n,d
P('총 행', sum(len(v) for v in data.values()), {y:len(v) for y,v in data.items()})
P('상권 수', {y: len(set(r[3] for r in v)) for y,v in data.items()})
t23,n23,_ = tot('2023', lambda r: r[6] in FOOD); t25,n25,_ = tot('2025', lambda r: r[6] in FOOD)
P('외식 전체', t23, t25, '변화%', round((t25/t23-1)*100,2))
P('21~24', n23[5], n25[5], '변화%', round((n25[5]/n23[5]-1)*100,2), '감소액(억)', round((n23[5]-n25[5])/1e8))
P('00~06', n23[0], n25[0], '변화%', round((n25[0]/n23[0]-1)*100,2))
P('21~06', n23[5]+n23[0], n25[5]+n25[0], '변화%', round(((n25[5]+n25[0])/(n23[5]+n23[0])-1)*100,2))
P('17~21', n23[4], n25[4], '변화%', round((n25[4]/n23[4]-1)*100,2))
P('11~14', n23[2], n25[2], '변화%', round((n25[2]/n23[2]-1)*100,2))
P('골목상권만 21~24', [round((tot('2025', lambda r: r[6] in FOOD and r[2]==s)[1][5]/tot('2023', lambda r: r[6] in FOOD and r[2]==s)[1][5]-1)*100,1) for s in ['골목상권','발달상권','전통시장','관광특구']])
sh, srows = load(glob.glob(os.path.join(base,'stor','*.csv'))[0])
stor = collections.defaultdict(float)
for r in srows: stor[(r[0], r[3], r[6])] += float(r[7])
q4 = sum(v for (q,cd,i),v in stor.items() if q=='20254' and i in FOOD)
P('2025 4분기 외식 10업종 점포 수(상권 내)', q4, '호프', sum(v for (q,cd,i),v in stor.items() if q=='20254' and i=='호프-간이주점'), '한식', sum(v for (q,cd,i),v in stor.items() if q=='20254' and i=='한식음식점'))
TG = {'3120053':'건대입구역(건대)','3130153':'창동역상점가','3130274':'사당1동먹자골목','3120186':'가로수길','3120069':'상봉역','3110262':'상봉역 3번','3120160':'사당역(사당)','3110902':'사당역 4번','3110131':'성수동카페거리','3120052':'성수역'}
for cd,nm in TG.items():
    a,n,d = tot('2023', lambda r: r[6] in FOOD and r[3]==cd); b,m,e = tot('2025', lambda r: r[6] in FOOD and r[3]==cd)
    if not a or not b: P(nm,'없음'); continue
    st = sum(stor[(q,cd,i)] for q in ['20251','20252','20253','20254'] for i in FOOD)/4
    P(nm, '외식 23→25(억)', round(a/1e8,1), round(b/1e8,1), round((b/a-1)*100,1), '| 21~24', round(n[5]/1e8,1), round(m[5]/1e8,1), round((m[5]/n[5]-1)*100,1), '| 25년 21~24 비중', round(m[5]/sum(m)*100,1), '점포', round(st,1))
P('\n요일별(2025) 한식 · 호프 금요일 하루 평균과 21~24 시간당')
for cd in ['3130274','3130153','3120053']:
    for ind in ['한식음식점','호프-간이주점']:
        t,n,d = tot('2025', lambda r: r[3]==cd and r[6]==ind)
        st = sum(stor[(q,cd,ind)] for q in ['20251','20252','20253','20254'])/4
        if not st: continue
        wk = 52.14
        day = [x/wk/st/1e4 for x in d]   # 요일별 점포당 하루 평균 매출(만원)
        sh21 = n[5]/sum(n); sh17 = n[4]/sum(n)
        P(TG[cd], ind, '점포', round(st,1), '점포당 하루 평균(만원) 월~일', [round(x,1) for x in day], '21~24 비중', round(sh21*100,1), '금요일 21~24(만원)', round(day[4]*sh21,1), '→ 시간당', round(day[4]*sh21/3,1), '| 전 요일 평균 21~24 시간당', round(sum(day)/7*sh21/3,1))
open(sys.argv[2],'w',encoding='utf-8').write('\n'.join(out))
