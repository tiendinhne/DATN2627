# T11 — Tổng hợp dữ liệu thô thành bảng (mean ± SD mẫu giữa các lượt) và biểu đồ SVG.
# Chạy từ gốc repo:  python tests/load/t11-summarize.py
# Đọc docs/testing/T11/local/backend-*/ và docs/testing/T11/sfu/*/r*/
# Ghi docs/testing/T11/summary.md, summary.json, charts/*.svg. Chỉ dùng thư viện chuẩn.
import csv, json, re, statistics as st
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path('docs/testing/T11')
CHARTS = ROOT / 'charts'
CHARTS.mkdir(parents=True, exist_ok=True)


def jsonl(path):
    if not path.exists():
        return []
    return [json.loads(l) for l in path.read_text(encoding='utf-8-sig').splitlines() if l.strip().startswith('{')]


def ms(values):
    """mean ± SD mẫu (n−1); 1 lượt thì SD = None."""
    values = [v for v in values if v is not None]
    if not values:
        return None
    return {'mean': st.mean(values), 'sd': st.stdev(values) if len(values) > 1 else None, 'n': len(values)}


def fmt(m, digits=1):
    if m is None:
        return 'chưa đo'
    sd = '' if m['sd'] is None else f" ± {m['sd']:.{digits}f}"
    return f"{m['mean']:.{digits}f}{sd}"


def ts(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00'))


summary, md = {}, ['# T11 — Bảng tổng hợp (sinh tự động bởi tests/load/t11-summarize.py)', '',
                   'Giá trị: trung bình ± độ lệch chuẩn mẫu giữa các lượt (n lượt). p95 là p95 của từng lượt rồi lấy trung bình, không phải p95 gộp.', '']

# ---------- A. REST ----------
stats_cache = {}


def backend_cpu(rep, start, end):
    """CPU% trung bình (tổng các container backend) trong khoảng [start, end] từ docker-stats.csv."""
    if rep not in stats_cache:
        rows = []
        f = ROOT / f'local/backend-{rep}/docker-stats.csv'
        if f.exists():
            for r in csv.DictReader(f.open(encoding='utf-8-sig')):
                try:
                    rows.append((ts(r['time']), r['name'], float(r['cpu'].rstrip('%'))))
                except (ValueError, KeyError):
                    pass
        stats_cache[rep] = rows
    by_time = {}
    for t, name, cpu in stats_cache[rep]:
        if start <= t <= end:
            key = 'backend' if '-backend-' in name else name.split('-')[-2]
            by_time.setdefault(t, {}).setdefault(key, 0)
            by_time[t][key] += cpu
    out = {}
    for sample in by_time.values():
        for k, v in sample.items():
            out.setdefault(k, []).append(v)
    return {k: st.mean(v) for k, v in out.items()}


rest_rows = []
md += ['## A. REST GET /rooms qua Nginx (stack cục bộ)', '',
       'RPS = số HTTP 200 chia cho thời gian thực đến khi hoàn tất lượt, kể cả chờ phản hồi cuối. Đếm upstream gồm cả bước tạo dữ liệu và warm-up.', '',
       '| Phiên | Replica | Concurrency | rps | p50 (ms) | p95 (ms) | Tỷ lệ lỗi | CPU backend (%) | CPU mongo (%) | Phân phối upstream |',
       '|---|---:|---:|---:|---:|---:|---:|---:|---:|---|']
# Phiên 1 (.first): 1 replica 05:33, 2 replica 06:22 UTC. Phiên 2: đối chứng chạy liền nhau 06:47–06:53 UTC
for session, suffix in (('1', '.first'), ('2', '')):
  for rep in (1, 2):
    for c in (10, 50):
        runs = jsonl(ROOT / f'local/backend-{rep}/rest-c{c}{suffix}.jsonl')
        if not runs:
            continue
        cpu = [backend_cpu(rep, ts(r['startedAt']), ts(r['endedAt'])) for r in runs]
        up = (ROOT / f'local/backend-{rep}/upstream-rest-c{c}{suffix}.txt')
        upstream = ' / '.join(l.split()[0] for l in up.read_text().splitlines()) if up.exists() else 'chưa đo'
        # JSONL cũ dùng thời lượng phát yêu cầu danh nghĩa. Tái tính bằng mốc thời gian đã lưu.
        elapsed = [r.get('elapsedS', (ts(r['endedAt']) - ts(r['startedAt'])).total_seconds()) for r in runs]
        row = {'session': session, 'replicas': rep, 'concurrency': c,
               'rps': ms([r['ok'] / seconds for r, seconds in zip(runs, elapsed)]),
               'ok': sum(r['ok'] for r in runs), 'requests': sum(r['total'] for r in runs),
               'p50': ms([r['p50_ms'] for r in runs]), 'p95': ms([r['p95_ms'] for r in runs]),
               'errorRate': ms([r['errorRate'] for r in runs]),
               'cpuBackend': ms([x.get('backend') for x in cpu]), 'cpuMongo': ms([x.get('mongo') for x in cpu]),
               'upstream': upstream}
        rest_rows.append(row)
        md.append(f"| {session} | {rep} | {c} | {fmt(row['rps'])} | {fmt(row['p50'])} | {fmt(row['p95'])} | {fmt(row['errorRate'], 4)} | "
                  f"{fmt(row['cpuBackend'])} | {fmt(row['cpuMongo'])} | {upstream} |")
summary['rest'] = rest_rows
md.append('')

# ---------- B. Bảng vẽ: 1 người vẽ ----------
wb_rows = []
md += ['## B. Bảng vẽ — 1 người vẽ, N−1 người nhận (wb-latency.mjs)', '',
       '| Replica | N | Kiểu | p50 (ms) | p95 (ms) | max (ms) | Nhận/kỳ vọng | Payload cuối (B) | B/s mỗi người nhận |',
       '|---:|---:|---|---:|---:|---:|---:|---:|---:|']
for rep in (1, 2):
    runs = jsonl(ROOT / f'local/backend-{rep}/wb-latency.jsonl')
    for n in sorted({r['N'] for r in runs}):
        for sc in ('rectangle', 'freedraw'):
            g = [r for r in runs if r['N'] == n and r['scenario'] == sc]
            if not g:
                continue
            row = {'replicas': rep, 'N': n, 'scenario': sc, 'p50': ms([r['p50_ms'] for r in g]),
                   'p95': ms([r['p95_ms'] for r in g]), 'peakP95': max(r['p95_ms'] for r in g),
                   'max': ms([r['max_ms'] for r in g]),
                   'delivery': ms([r['samples'] / r['expected'] for r in g]),
                   'payload': ms([r['lastPayloadBytes'] for r in g]), 'bps': ms([r['bytesPerSecPerReceiver'] for r in g])}
            wb_rows.append(row)
            md.append(f"| {rep} | {n} | {sc} | {fmt(row['p50'])} | {fmt(row['p95'])} | {fmt(row['max'])} | {fmt(row['delivery'], 4)} | "
                      f"{fmt(row['payload'], 0)} | {fmt(row['bps'], 0)} |")
summary['wbLatency'] = wb_rows
if wb_rows:
    md += ['', f"P95 cao nhất của một lượt riêng lẻ là {max(r['peakP95'] for r in wb_rows)} ms.", '']

# ---------- B5/B6. Nhiều người cùng vẽ + ngắt 10 s ----------
wbc_rows = []
md += ['## B5/B6. Nhiều người cùng vẽ 3 phút, 1 client ngắt 10 s (wb-concurrent.mjs)', '',
       '| Replica | N | op gửi | Tỷ lệ nhận | p50 (ms) | p95 (ms) | p99 (ms) | Nối lại → snapshot (ms) | Thiếu element | Snapshot cũ (version) | Nhận sau nối lại | Lỗi socket |',
       '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for rep in (1, 2):
    runs = jsonl(ROOT / f'local/backend-{rep}/wb-concurrent.jsonl')
    for n in sorted({r['N'] for r in runs}):
        g = [r for r in runs if r['N'] == n]
        row = {'replicas': rep, 'N': n, 'sent': ms([r['sent'] for r in g]),
               'delivery': ms([r['received'] / r['expected'] for r in g]),
               'peakP95': max(r['p95_ms'] for r in g),
               'p50': ms([r['p50_ms'] for r in g]), 'p95': ms([r['p95_ms'] for r in g]), 'p99': ms([r['p99_ms'] for r in g]),
               'reconnect': ms([r['reconnect_ms'] for r in g]), 'missing': sum(r['snapshotMissing'] for r in g),
               'stale': max(r['snapshotStaleMaxVersions'] for r in g), 'after': ms([r['afterReconnectRate'] for r in g]),
               'socketErrors': sum(sum(r['socketErrors'].values()) if isinstance(r['socketErrors'], dict) else r['socketErrors'] for r in g)}
        wbc_rows.append(row)
        md.append(f"| {rep} | {n} | {fmt(row['sent'], 0)} | {fmt(row['delivery'], 4)} | {fmt(row['p50'])} | {fmt(row['p95'])} | "
                  f"{fmt(row['p99'])} | {fmt(row['reconnect'], 0)} | {row['missing']} | {row['stale']} | {fmt(row['after'], 4)} | {row['socketErrors']} |")
summary['wbConcurrent'] = wbc_rows
if wbc_rows:
    md += ['', f"P95 cao nhất của một lượt riêng lẻ là {max(r['peakP95'] for r in wbc_rows)} ms.", '']

# ---------- C. SFU ----------
UNIT = {'bps': 1e-6, 'kbps': 1e-3, 'mbps': 1}


def parse_lk(full, args, expected_churn):
    # Dòng [churnK] là output của người vào/ra ở B4 — tách riêng khỏi output chính
    churn = [l for l in full.splitlines() if l.startswith('[churn')]
    text = '\n'.join(l for l in full.splitlines() if not l.startswith('[churn'))
    churn_fail = len(set(re.findall(r'\[(churn\d+)\] could not connect (\w+ \d+):', '\n'.join(churn))))
    churn_tracks = re.findall(r'\[churn(\d+)\] │ Total\s*│\s*(\d+)/(\d+)\s*│[^│]+│\s*(\d+|-) [^│]*│\s*(\d+)', '\n'.join(churn))
    total = re.search(r'Total\s*│\s*(\d+)/(\d+)\s*│\s*([\d.]+)(bps|kbps|mbps) \(([\d.]+)(bps|kbps|mbps) avg\)\s*│\s*(\d+) \(([\d.]+)%\)\s*│\s*(\d+)', text)
    nums = {k: int(v) for k, v in re.findall(r'--(video-publishers|audio-publishers|subscribers) (\d+)', args)}
    testers = max(nums.get('video-publishers', 0), nums.get('audio-publishers', 0)) + nums.get('subscribers', 0)
    fails = len(set(re.findall(r'could not connect (\w+ \d+):', text)))  # tester lỗi, không đếm trùng
    extra = {'churnFail': churn_fail, 'churnSets': len(churn_tracks),
             'churnTracks': sum(int(a) for _, a, _, _, _ in churn_tracks),
             'churnExpected': sum(int(b) for _, _, b, _, _ in churn_tracks)} if churn or expected_churn else {}
    churn_ok = (not churn_fail and sorted(int(x[0]) for x in churn_tracks) == list(range(1, expected_churn + 1))
                and all(int(a) >= int(b) > 0 and lost.isdigit() and int(errors) == 0
                        for _, a, b, lost, errors in churn_tracks))
    if not total:
        return {'testers': testers, 'connectFail': fails, 'ok': False, **extra}
    # Với churn, lk còn đếm các track phát sinh ngoài nhóm nền. Mẫu số của CLI không đổi.
    expected = int(total[2])
    # B3 chỉ nhận tối đa 25 nguồn audio mỗi subscriber với layout 5x5.
    if nums.get('audio-publishers') and not nums.get('video-publishers') and '--layout 5x5' in args:
        expected = min(expected, 25 * nums['subscribers'])
    ok = churn_ok and not fails and int(total[9]) == 0 and int(total[1]) >= expected > 0
    return {**extra, 'testers': testers, 'connectFail': fails, 'ok': ok, 'tracks': int(total[1]), 'expected': expected,
            'lostPackets': int(total[7]) + sum(int(x[3]) for x in churn_tracks if x[3].isdigit()),
            'totalMbps': float(total[3]) * UNIT[total[4]], 'avgMbps': float(total[5]) * UNIT[total[6]],
            'lossPct': float(total[8]), 'errors': int(total[9])}


def window(csv_path, start, end):
    rows = []
    previous = None
    for r in csv.DictReader(csv_path.open(encoding='utf-8')):
        t = ts(r['time'])
        if start <= t <= end:
            # Hai cột *_mbps của bộ lấy mẫu gốc thực ra lưu số Mbit tăng thêm mỗi vòng.
            row = {k: float(v) for k, v in r.items() if k != 'time'}
            row['seconds'] = (t - previous).total_seconds() if previous else None
            rows.append(row)
        previous = t
    return rows


def mbps(rows, column):
    measured = [r for r in rows if r['seconds'] is not None]
    seconds = sum(r['seconds'] for r in measured)
    return sum(r[column] for r in measured) / seconds if seconds > 0 else None


sfu_rows = []
def label_key(d):  # B1-n2 < B1-n10: sắp theo kịch bản rồi theo N
    m = re.match(r'(B\d)-n(\d+)', d.name)
    return (m[1], int(m[2])) if m else (d.name, 0)


for d in sorted((ROOT / 'sfu').glob('*/'), key=label_key):
    label = d.name
    if label == 'smoke':
        continue
    runs = []
    for r in sorted(d.glob('r*/')):
        text = (r / 'lk.txt').read_text(encoding='utf-8', errors='replace')
        meta = (r / 'meta.txt').read_text(encoding='utf-8')
        args = re.search(r'lk_args=(.*)', meta)[1]
        dur = int(re.search(r'duration=(\d+)s', meta)[1])
        end = re.search(r'end (\S+) lk_exit=(\d+)', text)
        churn = re.search(r'churn=(\d+) \d+', meta)
        info = parse_lk(text, args, (dur - 1) // int(churn[1]) if churn else 0)
        if not end:
            raise ValueError(f"Thiếu kết quả cuối của lk tại {r}")
        info['lkExit'] = int(end[2])
        if end:
            # Cửa sổ ổn định: dur giây cuối trước khi lk dừng, bỏ 5 s đầu và 2 s cuối
            e = ts(end[1])
            s = e - timedelta(seconds=dur - 5)
            sfu = window(r / 'sfu.csv', s, e - timedelta(seconds=2))
            app = window(r / 'app.csv', s, e - timedelta(seconds=2))
            if sfu:
                info.update(sfuCpu=st.mean(x['cpu_pct'] for x in sfu), sfuCpuMax=max(x['cpu_pct'] for x in sfu),
                            sfuSteal=max(x['steal_pct'] for x in sfu), sfuMemMin=min(x['mem_avail_mb'] for x in sfu),
                            sfuRss=max(x['proc_rss_mb'] for x in sfu),
                            sfuRx=mbps(sfu, 'rx_mbps'), sfuTx=mbps(sfu, 'tx_mbps'))
            if app:
                info.update(appCpu=st.mean(x['cpu_pct'] for x in app), appCpuMax=max(x['cpu_pct'] for x in app),
                            appMemMin=min(x['mem_avail_mb'] for x in app))
        runs.append(info)
    if not runs:
        continue
    # Tài nguyên/chất lượng chỉ tính trên lượt đạt, kể cả kiểm tra mã thoát CLI.
    ok_runs = [x for x in runs if x['ok'] and x['lkExit'] == 0]
    get = lambda k: ms([x.get(k) for x in ok_runs])
    row = {'label': label, 'runs': len(runs), 'testers': runs[0]['testers'],
           'joinSuccess': ms([1 - x['connectFail'] / x['testers'] for x in runs]),
           'failedRuns': len(runs) - len(ok_runs),
           'lostPackets': sum(x['lostPackets'] for x in ok_runs) if ok_runs else None,
           'trackRatio': ms([x['tracks'] / x['expected'] for x in ok_runs if 'churnSets' not in x]),
           **{k: get(k) for k in ('lossPct', 'totalMbps', 'avgMbps', 'sfuCpu', 'sfuCpuMax', 'sfuSteal', 'sfuMemMin',
                                  'sfuRss', 'sfuRx', 'sfuTx', 'appCpu', 'appCpuMax', 'appMemMin')},
           'lkExit': [x['lkExit'] for x in runs],
           'churn': [{k: x[k] for k in ('churnFail', 'churnSets', 'churnTracks', 'churnExpected')} for x in runs if 'churnSets' in x]}
    sfu_rows.append(row)
summary['sfu'] = sfu_rows
md += ['## C. LiveKit SFU self-host (t3.micro), máy sinh tải t3.small', '',
       'Join OK là tỷ lệ tester nhóm chính không báo lỗi kết nối trên mọi lượt. Lượt đạt cần lk thoát thành công, có kết quả, nhận ít nhất số track kỳ vọng và không báo lỗi kết nối hoặc lỗi subscriber ở nhóm chính và các đợt vào/ra. Các cột chất lượng và tài nguyên chỉ dùng lượt đạt.', '',
       'Gói mất là tổng các lượt đạt theo bộ đếm lk, gồm cả nhóm vào/ra. Phần trăm do CLI hiển thị đã làm tròn. B4 có thêm track từ nhóm khác nên không dùng mẫu số cố định của CLI để tính tỷ lệ. CPU tính trên 2 vCPU, không tính steal. Mạng tính bằng tổng Mbit chia cho thời gian lấy mẫu thực tế. Các cột max và min lấy trung bình cực trị từng lượt.', '',
       '| Kịch bản | Lượt | Lượt lỗi | Tester nền | Join OK | Track nhận/kỳ vọng | Gói mất | Bitrate nhận tổng (Mbps) | CPU SFU TB (%) | CPU SFU max (%) | Steal max (%) | RAM khả dụng min (MiB) | RSS LiveKit (MiB) | SFU vào (Mbps) | SFU ra (Mbps) | CPU máy tải TB (%) |',
       '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for r in sfu_rows:
    tracks = '—' if r['churn'] else fmt(r['trackRatio'], 3)
    lost = r['lostPackets'] if r['lostPackets'] is not None else '—'
    md.append(f"| {r['label']} | {r['runs']} | {r['failedRuns']} | {r['testers']} | {fmt(r['joinSuccess'], 3)} | {tracks} | {lost} | "
              f"{fmt(r['totalMbps'], 2)} | {fmt(r['sfuCpu'])} | {fmt(r['sfuCpuMax'])} | {fmt(r['sfuSteal'])} | {fmt(r['sfuMemMin'], 0)} | "
              f"{fmt(r['sfuRss'], 0)} | {fmt(r['sfuRx'], 2)} | {fmt(r['sfuTx'], 2)} | {fmt(r['appCpu'])} |")
md.append('')
for r in sfu_rows:
    if r['churn']:
        for i, c in enumerate(r['churn'], 1):
            md.append(f"- {r['label']} lượt {i} có {c['churnSets']} đợt vào/ra, {c['churnFail']} tester lỗi kết nối, "
                      f"nhận {c['churnTracks']} track (mốc nội bộ của CLI là {c['churnExpected']}).")
        md.append('')

(ROOT / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding='utf-8')
(ROOT / 'summary.md').write_text('\n'.join(md) + '\n', encoding='utf-8')

# ---------- Biểu đồ SVG tĩnh (palette mặc định đã kiểm định: slot 1 xanh, 2 cam, 3 xanh ngọc) ----------
COLORS = ['#257de0', '#f47230', '#00b894']
TEXT, TEXT2, GRID = '#191919', '#666666', '#e5e5e5'
W, H, L, R, T, B = 640, 360, 64, 120, 48, 56


def svg_wrap(title, body, ylabel, xlabel):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" font-family="Segoe UI, Arial, sans-serif">'
            f'<rect width="{W}" height="{H}" fill="#ffffff"/>'
            f'<text x="{L}" y="24" font-size="15" font-weight="600" fill="{TEXT}">{title}</text>'
            f'<text x="16" y="{T + (H - T - B) / 2}" font-size="12" fill="{TEXT2}" transform="rotate(-90 16 {T + (H - T - B) / 2})" text-anchor="middle">{ylabel}</text>'
            f'<text x="{L + (W - L - R) / 2}" y="{H - 12}" font-size="12" fill="{TEXT2}" text-anchor="middle">{xlabel}</text>'
            f'{body}</svg>')


def y_axis(ymax):
    step = 10 ** len(str(int(ymax))) / 10 if ymax >= 1 else 0.1
    while ymax / step > 6:
        step *= 2
    ticks, v = [], 0
    while v <= ymax * 1.05 + 1e-9:
        ticks.append(v)
        v += step
    if ticks[-1] < ymax:
        ticks.append(ticks[-1] + step)
    top = ticks[-1]
    sy = lambda val: T + (H - T - B) * (1 - val / top)
    g = ''.join(f'<line x1="{L}" x2="{W - R}" y1="{sy(t):.1f}" y2="{sy(t):.1f}" stroke="{GRID}"/>'
                f'<text x="{L - 8}" y="{sy(t) + 4:.1f}" font-size="11" fill="{TEXT2}" text-anchor="end">{t:g}</text>' for t in ticks)
    return sy, g


def line_chart(name, title, xlabel, ylabel, series):
    """series: [(tên, [(x, mean, sd)])] — đường 2px, marker 8px, thanh lỗi ±SD, nhãn trực tiếp cuối đường."""
    pts = [p for _, s in series for p in s]
    if not pts:
        return
    xs = sorted({p[0] for p in pts})
    ymax = max(p[1] + (p[2] or 0) for p in pts) or 1
    sy, body = y_axis(ymax)
    x0, x1 = min(xs), max(xs)
    sx = lambda x: L + 20 + (W - L - R - 40) * ((x - x0) / max(1, x1 - x0))
    body += ''.join(f'<text x="{sx(x):.1f}" y="{H - B + 18}" font-size="11" fill="{TEXT2}" text-anchor="middle">{x}</text>' for x in xs)
    ends = []
    for i, (label, s) in enumerate(series):
        c = COLORS[i]
        s = sorted(s)
        body += f'<polyline fill="none" stroke="{c}" stroke-width="2" points="{" ".join(f"{sx(x):.1f},{sy(y):.1f}" for x, y, _ in s)}"/>'
        for x, y, sd in s:
            if sd:
                body += f'<line x1="{sx(x):.1f}" x2="{sx(x):.1f}" y1="{sy(y - sd):.1f}" y2="{sy(y + sd):.1f}" stroke="{c}" stroke-width="1.5"/>'
            body += f'<circle cx="{sx(x):.1f}" cy="{sy(y):.1f}" r="4" fill="{c}" stroke="#ffffff" stroke-width="2"/>'
        x, y, _ = s[-1]
        ends.append((sy(y), sx(x), c, label))
    if len(series) > 1:  # nhãn trực tiếp cuối đường (chữ màu text, chấm màu series)
        last = -1e9
        for ly, lx, c, label in sorted(ends):
            ly = max(ly, last + 14)
            last = ly
            body += f'<circle cx="{lx + 14:.1f}" cy="{ly:.1f}" r="4" fill="{c}"/><text x="{lx + 22:.1f}" y="{ly + 4:.1f}" font-size="12" fill="{TEXT}">{label}</text>'
    (CHARTS / name).write_text(svg_wrap(title, body, ylabel, xlabel), encoding='utf-8')


def bar_chart(name, title, xlabel, ylabel, groups, series_names):
    """groups: [(nhãn nhóm, [(mean, sd) theo series])] — cột có khe 2px, đầu bo 4px, thanh lỗi ±SD, legend."""
    if not groups:
        return
    ymax = max(m + (sd or 0) for _, vals in groups for m, sd in vals if m is not None) or 1
    sy, body = y_axis(ymax)
    gw = (W - L - R) / len(groups)
    bw = min(48, (gw - 32) / len(series_names))
    for gi, (glabel, vals) in enumerate(groups):
        x0 = L + gi * gw + (gw - bw * len(vals) - 2 * (len(vals) - 1)) / 2
        body += f'<text x="{L + gi * gw + gw / 2:.1f}" y="{H - B + 18}" font-size="11" fill="{TEXT2}" text-anchor="middle">{glabel}</text>'
        for si, (m, sd) in enumerate(vals):
            if m is None:
                continue
            x = x0 + si * (bw + 2)
            body += (f'<path d="M{x:.1f},{sy(0):.1f} V{sy(m) + 4:.1f} q0,-4 4,-4 h{bw - 8:.1f} q4,0 4,4 V{sy(0):.1f} Z" fill="{COLORS[si]}"/>'
                     f'<text x="{x + bw / 2:.1f}" y="{sy(m + (sd or 0)) - 6:.1f}" font-size="11" fill="{TEXT}" text-anchor="middle">{m:.0f}</text>')
            if sd:
                body += f'<line x1="{x + bw / 2:.1f}" x2="{x + bw / 2:.1f}" y1="{sy(m - sd):.1f}" y2="{sy(m + sd):.1f}" stroke="{TEXT}" stroke-width="1.5"/>'
    for si, s in enumerate(series_names):
        body += f'<rect x="{W - R + 16}" y="{T + si * 20}" width="12" height="12" rx="2" fill="{COLORS[si]}"/><text x="{W - R + 34}" y="{T + si * 20 + 11}" font-size="12" fill="{TEXT}">{s}</text>'
    (CHARTS / name).write_text(svg_wrap(title, body, ylabel, xlabel), encoding='utf-8')


def pick(rows, **kw):
    return next((r for r in rows if all(r[k] == v for k, v in kw.items())), None)


for metric, title, unit in (('rps', 'REST GET /rooms — thông lượng', 'yêu cầu thành công/giây'),
                            ('p95', 'REST GET /rooms — p95 độ trễ', 'ms')):
    groups = []
    for c in (10, 50):
        vals = []
        for rep in (1, 2):
            r = pick(rest_rows, session='2', replicas=rep, concurrency=c)
            vals.append((r[metric]['mean'], r[metric]['sd']) if r else (None, None))
        groups.append((f'concurrency {c}', vals))
    bar_chart(f'rest-{metric}.svg', title + ' (phiên 2)', 'Số kết nối đồng thời', unit, groups, ['1 replica', '2 replica'])

for sc in ('rectangle', 'freedraw'):
    series = []
    for rep in (1, 2):
        s = [(r['N'], r['p95']['mean'], r['p95']['sd']) for r in wb_rows if r['replicas'] == rep and r['scenario'] == sc]
        if s:
            series.append((f'{rep} replica', s))
    line_chart(f'wb-p95-{sc}.svg', f'Bảng vẽ ({sc}) — p95 độ trễ', 'Số client trong phòng (N)', 'ms', series)

# SFU: mỗi metric một biểu đồ, series = kịch bản, trục x = N
def sfu_series(prefix, key):
    s = []
    for r in sfu_rows:
        m = re.fullmatch(prefix + r'-n(\d+)', r['label'])
        if m and r[key]:
            s.append((int(m[1]), r[key]['mean'], r[key]['sd']))
    return s


for key, title, unit in (('sfuCpu', 'CPU máy SFU (t3.micro) trong cửa sổ ổn định', '% tổng 2 vCPU'),
                         ('sfuTx', 'Băng thông ra của máy SFU', 'Mbps')):
    series = [(name, sfu_series(p, key)) for p, name in (('B1', 'B1 video+audio'), ('B2', 'B2 1 nguồn 720p'), ('B3', 'B3 audio'))]
    line_chart(f'sfu-{key}.svg', title, 'N (publisher ở B1/B3, subscriber ở B2)', unit, [s for s in series if s[1]])

print('OK', ROOT / 'summary.md')
