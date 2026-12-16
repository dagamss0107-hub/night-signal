import sys, csv, io, collections, glob, os, json
base = sys.argv[1]
FOOD = ['한식음식점','중식음식점','일식음식점','양식음식점','제과점','패스트푸드점','치킨전문점','분식전문점','호프-간이주점','커피-음료']
def load(p):
    txt = open(p,'rb').read().decode('cp949')
    rd = csv.reader(io.StringIO(txt)); head = next(rd); return head, list(rd)
out = []
P = lambda *a: out.append(' '.join(str(x) for x in a))
files = sorted(glob.glob(os.path.join(base,'selng','*.csv')))
data = {}
for f in files:
    h, rows = load(f)
    y = rows[0][0][:4]; data[y] = rows
    P('파일', os.path.basename(f), '행', len(rows))
TZ = ['00~06','06~11','11~14','14~17','17~21','21~24']
def agg(rows, filt):
    a = [0]*6; c = [0]*6; tot = 0; cnt = 0; dow=[0]*7
    for r in rows:
        if not filt(r): continue
        tot += float(r[7]); cnt += float(r[8])
        for i in range(6):
            a[i] += float(r[18+i]); c[i] += float(r[41+i])
        for i in range(7): dow[i] += float(r[11+i])
    return tot, cnt, a, c, dow
def share(a): s = sum(a); return [round(x/s*100,1) if s else 0 for x in a]
P('\n== A. 서울 전체 외식 10업종 · 연도별 시간대 매출 비중(%) 00~06/06~11/11~14/14~17/17~21/21~24')
for y in sorted(data):
    tot,cnt,a,c,dow = agg(data[y], lambda r: r[6] in FOOD)
    P(y, '매출(조)', round(tot/1e12,2), '건수(억)', round(cnt/1e8,2), '금액비중', share(a), '건수비중', share(c), '밤(21~06) 매출(조)', round((a[5]+a[0])/1e12,3), '21~24(조)', round(a[5]/1e12,3), '00~06(조)', round(a[0]/1e12,3))
P('\n== A2. 분기별 외식 21~24 · 00~06 매출(억) 과 비중')
for y in sorted(data):
    for q in sorted(set(r[0] for r in data[y])):
        tot,cnt,a,c,dow = agg(data[y], lambda r: r[6] in FOOD and r[0]==q)
        P(q, '매출(억)', round(tot/1e8), '21~24(억)', round(a[5]/1e8), round(a[5]/sum(a)*100,1), '00~06(억)', round(a[0]/1e8), round(a[0]/sum(a)*100,1))
P('\n== B. 상권구분별 외식 21~24 / 00~06 비중')
for y in sorted(data):
    for se in ['골목상권','발달상권','전통시장','관광특구']:
        tot,cnt,a,c,dow = agg(data[y], lambda r: r[6] in FOOD and r[2]==se)
        P(y, se, '매출(조)', round(tot/1e12,2), '21~24%', share(a)[5], '00~06%', share(a)[0], '17~21%', share(a)[4])
P('\n== C. 업종별 21~24 / 00~06 비중 2023 vs 2025')
for ind in FOOD:
    line=[ind]
    for y in sorted(data):
        tot,cnt,a,c,dow = agg(data[y], lambda r: r[6]==ind)
        line += [y, '매출(조)', round(tot/1e12,2), '21~24%', share(a)[5], '00~06%', share(a)[0]]
    P(*line)
# 점포
sf = glob.glob(os.path.join(base,'stor','*.csv'))[0]
sh, srows = load(sf)
P('\n점포 열', sh); P(srows[0])
stor = collections.defaultdict(float)
for r in srows:
    stor[(r[0], r[3], r[6])] += float(r[7])
TG = {'3120053':'건대입구역(건대) · 발달','3110142':'화양사거리 · 골목','3120069':'상봉역 · 발달','3130153':'창동역상점가 · 전통시장','3130274':'사당1동먹자골목 · 전통시장','3120163':'사당역 11번(사당역먹자골목) · 발달','3120160':'사당역(사당) · 발달','3110902':'사당역 4번 · 골목','3120186':'가로수길 · 발달','3110131':'성수동카페거리 · 골목','3120052':'성수역 · 발달'}
P('\n== D. 달빛야장 · 성수 상권 2025년 외식 10업종')
for cd, nm in TG.items():
    for y in ['2023','2025']:
        tot,cnt,a,c,dow = agg(data[y], lambda r: r[6] in FOOD and r[3]==cd)
        if not tot: P(nm, y, '없음'); continue
        qs = sorted(set(r[0] for r in data[y] if r[3]==cd))
        st = sum(stor[(q,cd,i)] for q in qs for i in FOOD)/len(qs) if y=='2025' else 0
        P(nm, y, '연 매출(억)', round(tot/1e8,1), '21~24(억)', round(a[5]/1e8,1), str(share(a)[5])+'%', '00~06(억)', round(a[0]/1e8,1), str(share(a)[0])+'%', '17~21%', share(a)[4], '금토 비중%', round((dow[4]+dow[5])/sum(dow)*100,1), '평균 점포수', round(st,1), '점포당 하루 21~24(만원)', round(a[5]/st/365/1e4,1) if st else '-', '점포당 하루 17~21(만원)', round(a[4]/st/365/1e4,1) if st else '-')
P('\n== E. 업종별(2025) 달빛야장 주요 상권 한식 · 호프 점포당 하루 21~24')
for cd in ['3120053','3130274','3130153','3120069','3120186','3120163']:
    for ind in ['한식음식점','호프-간이주점','일식음식점','치킨전문점','커피-음료']:
        tot,cnt,a,c,dow = agg(data['2025'], lambda r: r[6]==ind and r[3]==cd)
        qs = sorted(set(r[0] for r in data['2025'] if r[3]==cd and r[6]==ind))
        if not qs: continue
        st = sum(stor[(q,cd,ind)] for q in qs)/len(qs)
        P(TG[cd], ind, '점포', round(st,1), '연매출(억)', round(tot/1e8,1), '21~24%', share(a)[5], '점포당 하루 21~24(만원)', round(a[5]/st/365/1e4,1) if st else '-', '건당(원)', round(tot/cnt) if cnt else '-', '점포당 하루 21~24 건수', round(c[5]/st/365,1) if st else '-')
P('\n== F. 서울 전체 외식 상권 중 21~24 비중 분포(2025 · 상권별)')
by = collections.defaultdict(lambda:[0]*6)
for r in data['2025']:
    if r[6] in FOOD:
        for i in range(6): by[(r[3],r[4],r[2])][i] += float(r[18+i])
vals = sorted(((v[5]/sum(v)*100, k) for k,v in by.items() if sum(v)>5e9), reverse=True)
P('상권 수(외식 연 50억 이상)', len(vals), '중앙값', round(vals[len(vals)//2][0],1))
P('상위 12', [(round(v,1), k[1], k[2]) for v,k in vals[:12]])
P('하위 5', [(round(v,1), k[1], k[2]) for v,k in vals[-5:]])
open(sys.argv[2],'w',encoding='utf-8').write('\n'.join(out))
