# data/raw 아래 zip 을 같은 자리에 푼다 — 열린데이터 zip 속 한글 파일 이름은 영문으로 바꿔 푼다(2026-12-14)
# 추정매출 → selng_{연도}.csv · 점포 → stor_{연도}.csv · 그 밖은 영문 · 숫자만 남긴 이름
# 쓰는 법: py -3.12 -I -X utf8 tools\unzip_raw.py data\raw
import sys, os, re, zipfile, glob

def 영문이름(name):
    base = os.path.basename(name)
    y = re.search(r'20\d\d', base)
    y = y.group(0) if y else 'x'
    ext = os.path.splitext(base)[1].lower() or '.bin'
    if '점포' in base:
        return f'stor_{y}{ext}'
    if '추정매출' in base:
        return f'selng_{y}{ext}'
    safe = re.sub(r'[^0-9A-Za-z._-]+', '_', base).strip('_')
    return safe or f'file_{y}{ext}'

base = sys.argv[1]
for z in sorted(glob.glob(os.path.join(base, '**', '*.zip'), recursive=True)):
    dest = os.path.dirname(z)
    with zipfile.ZipFile(z) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            name = info.filename
            if not (info.flag_bits & 0x800):  # UTF-8 표시가 없으면 cp949 로 다시 읽음
                try:
                    name = name.encode('cp437').decode('cp949')
                except Exception:
                    pass
            out = os.path.join(dest, 영문이름(name))
            if os.path.exists(out) and os.path.getsize(out) == info.file_size:
                print('있음', out)
                continue
            with zf.open(info) as src, open(out, 'wb') as dst:
                while True:
                    buf = src.read(1 << 20)
                    if not buf:
                        break
                    dst.write(buf)
            print('풂', out, info.file_size)
