import sys, csv, io, glob, os
base = sys.argv[1]
FOOD = ['한식음식점','중식음식점','일식음식점','양식음식점','제과점','패스트푸드점','치킨전문점','분식전문점','호프-간이주점','커피-음료']
def load(p):
    txt = open(p,'rb').read().decode('cp949'); rd = csv.reader(io.StringIO(txt)); next(rd); return list(rd)
data={}
for f in glob.glob(os.path.join(base,'selng','*.csv')):
    rows = load(f); data[rows[0][0][:4]] = rows
out=[]
for se in ['골목상권','발달상권','전통시장','관광특구']:
    a = sum(float(r[23]) for r in data['2023'] if r[6] in FOOD and r[2]==se)
    b = sum(float(r[23]) for r in data['2025'] if r[6] in FOOD and r[2]==se)
    out.append(f'{se} 21~24: 2023 {a/1e8:.0f}억 2025 {b/1e8:.0f}억 {((b/a)-1)*100:.2f}%')
for y in ['2023','2025']:
    for i,nm in [(20,'11~14'),(22,'17~21'),(23,'21~24'),(18,'00~06')]:
        out.append(f'{y} {nm} {sum(float(r[i]) for r in data[y] if r[6] in FOOD)/1e12:.3f}조')
    out.append(f'{y} 전체 {sum(float(r[7]) for r in data[y] if r[6] in FOOD)/1e12:.3f}조')
open(sys.argv[2],'w',encoding='utf-8').write('\n'.join(out))
