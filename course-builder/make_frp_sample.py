"""Build a small FRP sample from OpenNeuro ds007338 (EEGEyeNet, one subject, dots task; CC0).
Pure Python (no numpy). Usage: python3 -I make_sample.py <dataset_dir> <out_dir>
Steps: read EDF -> average reference over all channels -> pick 33 channels nearest 10-10 positions (CapTrak coords)
-> zero-phase 0.1 Hz high-pass -> 40 Hz windowed-sinc low-pass + decimate 500 -> 100 Hz -> 16-bit EDF.
Events: dot onsets (from events.tsv), and fixation, saccade and blink onsets (EyeLink parser, physioevents.tsv), with saccade amplitude."""
import sys, os, csv, math, array, bisect, json

src, out = sys.argv[1], sys.argv[2]
F = lambda s: os.path.join(src, [f for f in os.listdir(src) if f.endswith(s)][0])

# ---------- EDF in ----------
raw = open(F('_eeg.edf'), 'rb').read()
t = lambda o, l: raw[o:o + l].decode('latin1').strip()
hdr, nrec, rdur, ns = int(t(184, 8)), int(t(236, 8)), float(t(244, 8)), int(t(252, 4))
o = 256
def fld(w):
    global o
    v = [t(o + i * w, w) for i in range(ns)]; o += w * ns; return v
lab = fld(16); fld(80); dim = fld(8); pmin = list(map(float, fld(8))); pmax = list(map(float, fld(8)))
dmin = list(map(float, fld(8))); dmax = list(map(float, fld(8))); fld(80); nsr = list(map(int, fld(8)))
chans = [c for c in range(ns) if lab[c] != 'EDF Annotations']
assert len({nsr[c] for c in chans}) == 1, 'mixed rates'
spr = nsr[chans[0]]; fs = spr / rdur; n = nrec * spr
recsz = sum(nsr); coff = [sum(nsr[:c]) for c in range(ns)]
unit = {'uV': 1, 'µV': 1, 'mV': 1e3, 'V': 1e6}
print(f'{ns} channels, fs={fs}, n={n}, units={set(dim)}', flush=True)
a = array.array('h'); a.frombytes(raw[hdr:hdr + nrec * recsz * 2])
if sys.byteorder != 'little': a.byteswap()
lab = [lab[c] for c in chans]
data = [array.array('d', bytes(8 * n)) for _ in chans]
for j, c in enumerate(chans):
    g = (pmax[c] - pmin[c]) / (dmax[c] - dmin[c]) * unit.get(dim[c], 1); of = pmin[c] * unit.get(dim[c], 1) - dmin[c] * g
    d = data[j]
    for r in range(nrec):
        b = r * recsz + coff[c]
        for k in range(spr): d[r * spr + k] = a[b + k] * g + of
ns = len(chans)
del a, raw
print('read', flush=True)

# ---------- average reference over all channels ----------
for i in range(n):
    s = 0.0
    for c in range(ns): s += data[c][i]
    s /= ns
    for c in range(ns): data[c][i] -= s
print('rereferenced', flush=True)

# ---------- channel picking: nearest 10-10 direction ----------
pos = {r['name']: tuple(map(float, (r['x'], r['y'], r['z']))) for r in csv.DictReader(open(F('_electrodes.tsv')), delimiter='\t')}
# least-squares sphere fit: x^2+y^2+z^2 = 2ax + 2by + 2cz + d
P = list(pos.values())
M = [[0.0] * 4 for _ in range(4)]; v = [0.0] * 4
for x, y, z in P:
    row = [2 * x, 2 * y, 2 * z, 1.0]; rhs = x * x + y * y + z * z
    for i in range(4):
        v[i] += row[i] * rhs
        for j in range(4): M[i][j] += row[i] * row[j]
for i in range(4):  # Gaussian elimination
    p = max(range(i, 4), key=lambda r: abs(M[r][i])); M[i], M[p] = M[p], M[i]; v[i], v[p] = v[p], v[i]
    for r in range(4):
        if r != i:
            f = M[r][i] / M[i][i]
            for j in range(4): M[r][j] -= f * M[i][j]
            v[r] -= f * v[i]
cx, cy, cz = (v[i] / M[i][i] for i in range(3))
unitv = lambda p: (lambda d: tuple(q / d for q in p))(math.sqrt(sum(q * q for q in p)))
dirs = {k: unitv((x - cx, y - cy, z - cz)) for k, (x, y, z) in pos.items()}

ROWS = {'FP': (92, 72, 1), 'AF': (69, 54, 4), 'F': (46, 36, 4), 'FC': (23, 18, 4), 'C': (0, 0, 4), 'T': (0, 0, 4),
        'CP': (-23, -18, 4), 'P': (-46, -36, 4), 'PO': (-69, -54, 4), 'O': (-92, -72, 1)}
rad = math.radians
sph = lambda pol, az: (math.sin(rad(pol)) * math.cos(rad(az)), math.sin(rad(pol)) * math.sin(rad(az)), math.cos(rad(pol)))
def std_dir(name):  # same construction as electrodePos() in frp-core.js
    import re
    m = re.match(r'^(FP|AF|FC|CP|PO|F|C|T|P|O)(Z|\d+)$', name.upper())
    mid, ring_az, steps = ROWS[m.group(1)]; col = 0 if m.group(2) == 'Z' else int(m.group(2))
    u = sph(abs(mid), 90 if mid >= 0 else -90)
    if not col: return u
    side = -1 if col % 2 else 1; f = math.ceil(col / 2) / steps; ring = sph(92, ring_az if side > 0 else 180 - ring_az)
    om = math.acos(max(-1, min(1, sum(p * q for p, q in zip(u, ring)))))
    if om < 1e-9: return ring
    A, B = math.sin((1 - f) * om) / math.sin(om), math.sin(f * om) / math.sin(om)
    return unitv(tuple(A * p + B * q for p, q in zip(u, ring)))
WANT = ['Fp1', 'Fp2', 'F7', 'F3', 'Fz', 'F4', 'F8', 'FC5', 'FC1', 'FC2', 'FC6', 'T7', 'C3', 'Cz', 'C4', 'T8', 'CP5', 'CP1', 'CP2', 'CP6',
        'P7', 'P3', 'Pz', 'P4', 'P8', 'PO7', 'PO3', 'POz', 'PO4', 'PO8', 'O1', 'Oz', 'O2']
pick, used = [], set()
for w in WANT:
    d = std_dir(w)
    best = min((k for k in dirs if k not in used), key=lambda k: -sum(p * q for p, q in zip(d, dirs[k])))
    ang = math.degrees(math.acos(max(-1, min(1, sum(p * q for p, q in zip(d, dirs[best]))))))
    used.add(best); pick.append((w, best, ang))
print('picked:', ', '.join(f'{w}={e}({a:.0f}°)' for w, e, a in pick), flush=True)
idx = {l: i for i, l in enumerate(lab)}

# ---------- filters ----------
def hp_zero_phase(x, fc):  # 1st-order high-pass, forward and backward
    al = 1 / (1 + 2 * math.pi * fc / fs)
    def run(seq):
        y = array.array('d', bytes(8 * len(seq))); px = seq[0]; py = 0.0
        for i, xi in enumerate(seq): py = al * (py + xi - px); px = xi; y[i] = py
        return y
    y = run(x); y.reverse(); y = run(y); y.reverse(); return y
q, taps, fc = 5, 101, 40.0
h = []
for k in range(taps):
    m = k - (taps - 1) / 2
    s = 2 * fc / fs if m == 0 else math.sin(2 * math.pi * fc / fs * m) / (math.pi * m)
    h.append(s * (0.42 - 0.5 * math.cos(2 * math.pi * k / (taps - 1)) + 0.08 * math.cos(4 * math.pi * k / (taps - 1))))
sh = sum(h); h = [v / sh for v in h]; half = (taps - 1) // 2
m_out = n // q
outd = []
for w, e, _ in pick:
    x = hp_zero_phase(data[idx[e]], 0.1)
    y = array.array('d', bytes(8 * m_out))
    for j in range(m_out):
        c0 = j * q; acc = 0.0
        for k in range(taps):
            ii = c0 + k - half
            if ii < 0: ii = -ii
            elif ii >= n: ii = 2 * n - 2 - ii
            acc += h[k] * x[ii]
        y[j] = acc
    outd.append(y)
    print('filtered', w, flush=True)
fs_out = fs / q

# ---------- EDF out (16-bit, 1-s records) ----------
spr_o = int(fs_out); nrec_o = m_out // spr_o; N = len(pick)
pad = lambda s, wdt: str(s)[:wdt].ljust(wdt)
rng = [math.ceil(max(abs(v) for v in y[:nrec_o * spr_o]) * 1.05 + 1) for y in outd]
H = pad('0', 8) + pad('X X X EEGEyeNet_sub-EP10', 80) + pad('Startdate X X X X OpenNeuro_ds007338_dots', 80) + pad('01.01.21', 8) + pad('00.00.00', 8)
H += pad(256 + 256 * N, 8) + pad('', 44) + pad(nrec_o, 8) + pad(1, 8) + pad(N, 4)
for vals, wdt in [([w for w, _, _ in pick], 16), (['AgCl EGI HydroCel ' + e for _, e, _ in pick], 80), (['uV'] * N, 8),
                  ([-r for r in rng], 8), (rng, 8), ([-32768] * N, 8), ([32767] * N, 8), (['HP:0.1Hz LP:40Hz avg ref'] * N, 80), ([spr_o] * N, 8), ([''] * N, 32)]:
    H += ''.join(pad(v, wdt) for v in vals)
body = array.array('h')
for r in range(nrec_o):
    for c in range(N):
        g = 65535 / (2 * rng[c])
        for k in range(spr_o):
            body.append(max(-32768, min(32767, round((outd[c][r * spr_o + k] + rng[c]) * g - 32768))))
if sys.byteorder != 'little': body.byteswap()
os.makedirs(out, exist_ok=True)
open(os.path.join(out, 'eegeyenet-dots.edf'), 'wb').write(H.encode('latin1') + body.tobytes())

# ---------- events ----------
ev = list(csv.DictReader(open(F('_events.tsv')), delimiter='\t'))
dots = [float(e['onset']) for e in ev if e['trial_type'].isdigit()]
pe = list(csv.reader(open(F('physioevents.tsv')), delimiter='\t'))
gx, gy = [], []
for r in csv.reader(open(F('_physio.tsv')), delimiter='\t'):
    gx.append(float(r[1])); gy.append(float(r[2]))
desc = json.load(open(F('_events.json')))['StimulusPresentation']
mm_per_px = desc['ScreenSize'][0] / desc['ScreenResolution'][0]; dist = desc['ScreenDistance']
deg = lambda px: math.degrees(math.atan(px * mm_per_px / dist))
rows, dur_s, skipped, post_blink, last_sacc = [], nrec_o, 0, 0, None
blinks = [(float(r[0]), float(r[0]) + float(r[1])) for r in pe if r[2] == 'blink']
for r in pe:
    on, du, ty = float(r[0]), float(r[1]), r[2]
    if on >= dur_s: continue
    if ty == 'fixation':
        # Keep only fixations that end a real saccade; the others start right after a blink.
        if last_sacc is not None and 0 < on - last_sacc < 0.15: rows.append((on, 'fixation', ''))
        else: post_blink += 1
    if ty == 'saccade':
        # EyeLink reports a "saccade" around every blink; leave those out, they are blinks, not eye movements.
        i0, i1 = round(on * fs), min(len(gx) - 1, round((on + du) * fs))
        if any(b0 < on + du and b1 > on for b0, b1 in blinks) or not (gx[i0] > 0 and gx[i1] > 0): skipped += 1; continue
        rows.append((on, 'saccade', f'{deg(math.hypot(gx[i1] - gx[i0], gy[i1] - gy[i0])):.2f}')); last_sacc = on
rows += [(d, 'dot', '') for d in dots if d < dur_s]
rows += [(b0, 'blink', '') for b0, _ in blinks if b0 < dur_s]
rows.sort()
with open(os.path.join(out, 'eegeyenet-dots_events.tsv'), 'w') as f:
    f.write('onset\ttype\tsaccade_amp_deg\n')
    for on, ty, amp in rows: f.write(f'{on:.3f}\t{ty}\t{amp or "n/a"}\n')
from collections import Counter
print('wrote', Counter(r[1] for r in rows), f'({skipped} blink-related saccades and {post_blink} post-blink fixations left out)', flush=True)
print('EDF bytes', os.path.getsize(os.path.join(out, 'eegeyenet-dots.edf')))
