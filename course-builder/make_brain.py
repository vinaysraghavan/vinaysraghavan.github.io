"""Pack FreeSurfer's fsaverage5 and fsaverage6 surfaces and atlases into compact binary files for the 3D brain viewer (docs/brain.html).

Reads (from a FreeSurfer install): {lh,rh}.pial, .inflated, .sulc, and the aparc (Desikan-Killiany) and Yeo2011_7Networks annotations.
Writes docs/brain/fsaverage5.bin, docs/brain/fsaverage6.bin, and docs/brain/labels.json.

Binary layout (little-endian): b"BRN1", uint32 hemispheres (2), then for each hemisphere (left, right):
  uint32 nv, uint32 nf, float32 pial offset x, float32 inflated offset x,
  int16 pial[nv*3] and int16 inflated[nv*3] in units of 0.01 mm, uint16 faces[nf*3],
  int8 sulc[nv] (sulcal depth in 0.1 mm, clipped), uint8 dk[nv], uint8 yeo[nv], uint8 padding to a multiple of 4.
Usage: python3 course-builder/make_brain.py [/Applications/freesurfer/8.1.0/subjects]
"""
import array, json, os, struct, sys

SUBJECTS = sys.argv[1] if len(sys.argv) > 1 else '/Applications/freesurfer/8.1.0/subjects'
OUT = os.path.join(os.path.dirname(__file__), '..', 'docs', 'brain')


def read_surf(path):
    with open(path, 'rb') as f:
        data = f.read()
    assert data[:3] == b'\xff\xff\xfe', path
    p = data.index(b'\n\n', 3) + 2
    nv, nf = struct.unpack('>ii', data[p:p + 8]); p += 8
    xyz = array.array('f', data[p:p + nv * 12]); xyz.byteswap(); p += nv * 12
    faces = array.array('i', data[p:p + nf * 12]); faces.byteswap()
    return list(xyz), list(faces), nv, nf


def read_curv(path):
    with open(path, 'rb') as f:
        data = f.read()
    assert data[:3] == b'\xff\xff\xff', path
    nv, nf, vpv = struct.unpack('>iii', data[3:15])
    v = array.array('f', data[15:15 + nv * 4]); v.byteswap()
    return list(v)


def read_annot(path):
    """Returns per-vertex structure index (0 = unknown) and the color table [(name, (r, g, b))]."""
    with open(path, 'rb') as f:
        data = f.read()
    p = 0
    def i32():
        nonlocal p
        v = struct.unpack('>i', data[p:p + 4])[0]; p += 4; return v
    nv = i32()
    pairs = array.array('i', data[p:p + nv * 8]); pairs.byteswap(); p += nv * 8
    labels = [0] * nv
    for k in range(nv):
        labels[pairs[2 * k]] = pairs[2 * k + 1]
    assert i32() == 1, 'no color table'
    n = i32()
    table = []
    if n > 0:  # old format
        ln = i32(); p += ln
        for _ in range(n):
            ln = i32(); name = data[p:p + ln].rstrip(b'\0').decode(); p += ln
            r, g, b, t = i32(), i32(), i32(), i32(); table.append((len(table), name, (r, g, b)))
    else:
        maxs = i32(); ln = i32(); p += ln; n = i32()
        for _ in range(n):
            s = i32(); ln = i32(); name = data[p:p + ln].rstrip(b'\0').decode(); p += ln
            r, g, b, t = i32(), i32(), i32(), i32(); table.append((s, name, (r, g, b)))
    code = {r + g * 256 + b * 65536: name for _, name, (r, g, b) in table}
    return [code.get(v) for v in labels], {name: rgb for _, name, rgb in table}


DK_ORDER = ['superiorfrontal', 'rostralmiddlefrontal', 'caudalmiddlefrontal', 'parsopercularis', 'parstriangularis', 'parsorbitalis',
            'lateralorbitofrontal', 'medialorbitofrontal', 'precentral', 'paracentral', 'frontalpole',
            'postcentral', 'superiorparietal', 'inferiorparietal', 'supramarginal', 'precuneus',
            'superiortemporal', 'middletemporal', 'inferiortemporal', 'bankssts', 'transversetemporal', 'fusiform', 'entorhinal', 'parahippocampal', 'temporalpole',
            'lateraloccipital', 'lingual', 'cuneus', 'pericalcarine',
            'rostralanteriorcingulate', 'caudalanteriorcingulate', 'posteriorcingulate', 'isthmuscingulate', 'insula']
YEO_ORDER = ['7Networks_%d' % i for i in range(1, 8)]


def pack(sub):
    out = bytearray(b'BRN1') + struct.pack('<I', 2)
    colors = {}
    for hemi in ('lh', 'rh'):
        d = os.path.join(SUBJECTS, sub)
        pial, faces, nv, nf = read_surf(f'{d}/surf/{hemi}.pial')
        infl, faces2, _, _ = read_surf(f'{d}/surf/{hemi}.inflated')
        assert faces == faces2 and nv < 65536
        sulc = read_curv(f'{d}/surf/{hemi}.sulc')
        dk, dkc = read_annot(f'{d}/label/{hemi}.aparc.annot')
        yeo, yc = read_annot(f'{d}/label/{hemi}.Yeo2011_7Networks_N1000.annot')
        colors['dk'] = {k: dkc[k] for k in DK_ORDER}; colors['yeo'] = {k: yc[k] for k in YEO_ORDER}
        # Pull the inflated hemispheres apart so they don't overlap at the midline (8 mm gap), as viewers usually do.
        ix = infl[0::3]
        shift = -(max(ix) + 8) if hemi == 'lh' else -(min(ix) - 8)
        infl = [v + shift if k % 3 == 0 else v for k, v in enumerate(infl)]
        out += struct.pack('<IIff', nv, nf, 0.0, shift)
        out += array.array('h', [max(-32767, min(32767, round(v * 100))) for v in pial]).tobytes()
        out += array.array('h', [max(-32767, min(32767, round(v * 100))) for v in infl]).tobytes()
        out += array.array('H', faces).tobytes()
        out += array.array('b', [max(-127, min(127, round(v * 10))) for v in sulc]).tobytes()
        out += bytes([DK_ORDER.index(n) + 1 if n in DK_ORDER else 0 for n in dk])
        out += bytes([YEO_ORDER.index(n) + 1 if n in YEO_ORDER else 0 for n in yeo])
        out += b'\0' * (-len(out) % 4)
    return bytes(out), colors


os.makedirs(OUT, exist_ok=True)
for sub in ('fsaverage5', 'fsaverage6'):
    data, colors = pack(sub)
    with open(os.path.join(OUT, sub + '.bin'), 'wb') as f:
        f.write(data)
    print(sub, len(data), 'bytes')
with open(os.path.join(OUT, 'colors.json'), 'w') as f:
    json.dump({'dk': [colors['dk'][k] for k in DK_ORDER], 'yeo': [colors['yeo'][k] for k in YEO_ORDER], 'dkNames': DK_ORDER}, f)
print('colors written')


# ---------------- Subcortical structures: meshes from fsaverage's aseg segmentation ----------------
# Surface nets on each structure's voxel mask (2 mm grid for the large cerebellum and brainstem), then Taubin smoothing.
# Output docs/brain/subcortical.bin: b"SUB1", uint32 count, then per mesh: uint8 structure index (order of SUB below), uint8 side (0 left, 1 right, 2 midline),
# uint16 0, uint32 nv, uint32 nf, int16 xyz[nv*3] (0.01 mm, FreeSurfer surface coordinates), uint16 faces[nf*3], padding to a multiple of 4.
import gzip

SUB = [  # key, [left labels], [right labels], [midline labels], grid step (mm)
    ('thalamus', [10], [49], [], 1), ('caudate', [11], [50], [], 1), ('putamen', [12], [51], [], 1), ('pallidum', [13], [52], [], 1),
    ('accumbens', [26], [58], [], 1), ('hippocampus', [17], [53], [], 1), ('amygdala', [18], [54], [], 1), ('ventraldc', [28], [60], [], 1),
    ('ventricles', [4, 5], [43, 44], [14, 15], 1), ('cerebellum', [7, 8], [46, 47], [], 2), ('brainstem', [], [], [16], 2),
    ('callosum', [], [], [251, 252, 253, 254, 255], 1),
]


def read_aseg(path):
    d = gzip.open(path).read()
    w, h, dd, fr, typ = struct.unpack('>iiiii', d[4:24])
    assert (w, h, dd, typ) == (256, 256, 256, 3), 'expected a conformed 256³ float volume'
    vol = array.array('f', d[284:284 + w * h * dd * 4]); vol.byteswap()
    return [int(v) for v in vol]


def surface_nets(vol, labels, step):
    labels = set(labels)
    vox = [i for i, v in enumerate(vol) if v in labels]
    if not vox: return None
    cs = [i % 256 for i in vox]; rs = [(i // 256) % 256 for i in vox]; ss = [i // 65536 for i in vox]
    lo = [min(cs) // step - 1, min(rs) // step - 1, min(ss) // step - 1]
    n = [max(cs) // step - lo[0] + 2, max(rs) // step - lo[1] + 2, max(ss) // step - lo[2] + 2]
    # Downsampled mask: a coarse voxel is inside if at least half its fine voxels are.
    cnt = collections.Counter(((c // step - lo[0]) + n[0] * ((r // step - lo[1]) + n[1] * (s // step - lo[2]))) for c, r, s in zip(cs, rs, ss))
    need = step ** 3 / 2
    m = bytearray(n[0] * n[1] * n[2])
    for k, v in cnt.items():
        if v >= need: m[k] = 1
    X, Y = n[0], n[0] * n[1]
    def inside(i, j, k): return 0 <= i < n[0] and 0 <= j < n[1] and 0 <= k < n[2] and m[i + X * j + Y * k]
    verts, vid = [], {}
    corners = [(a, b, c) for c in (0, 1) for b in (0, 1) for a in (0, 1)]
    edges = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]
    for k in range(-1, n[2]):
        for j in range(-1, n[1]):
            for i in range(-1, n[0]):
                ins = [inside(i + a, j + b, k + c) for a, b, c in corners]
                s_ = sum(ins)
                if s_ == 0 or s_ == 8: continue
                px = py = pz = 0.0; ne = 0
                for a, b in edges:
                    if ins[a] != ins[b]:
                        ca, cb = corners[a], corners[b]
                        px += (ca[0] + cb[0]) / 2; py += (ca[1] + cb[1]) / 2; pz += (ca[2] + cb[2]) / 2; ne += 1
                vid[(i, j, k)] = len(verts); verts.append([i + px / ne, j + py / ne, k + pz / ne])
    faces = []
    for k in range(0, n[2]):
        for j in range(0, n[1]):
            for i in range(0, n[0]):
                a = inside(i, j, k)
                for ax, (di, dj, dk) in enumerate(((1, 0, 0), (0, 1, 0), (0, 0, 1))):
                    b = inside(i + di, j + dj, k + dk)
                    if a == b: continue
                    # The four cells around this edge.
                    if ax == 0: q = [(i, j - 1, k - 1), (i, j, k - 1), (i, j, k), (i, j - 1, k)]
                    elif ax == 1: q = [(i - 1, j, k - 1), (i - 1, j, k), (i, j, k), (i, j, k - 1)]
                    else: q = [(i - 1, j - 1, k), (i, j - 1, k), (i, j, k), (i - 1, j, k)]
                    q = [vid[c] for c in q]
                    if b: q.reverse()
                    faces += [q[0], q[1], q[2], q[0], q[2], q[3]]
    # Taubin smoothing (shrink-free): alternate λ and μ Laplacian steps.
    nb = [set() for _ in verts]
    for f in range(0, len(faces), 3):
        a, b, c = faces[f:f + 3]; nb[a] |= {b, c}; nb[b] |= {a, c}; nb[c] |= {a, b}
    nb = [list(s_) for s_ in nb]
    for it in range(30):
        lam = 0.5 if it % 2 == 0 else -0.53
        avg = [[sum(verts[u][d] for u in nbs) / len(nbs) for d in range(3)] for nbs in nb]
        verts = [[p[d] + lam * (q[d] - p[d]) for d in range(3)] for p, q in zip(verts, avg)]
    # Grid index -> voxel (column, row, slice) -> FreeSurfer surface (tkr) coordinates for a conformed LIA volume.
    out = []
    for x, y, z in verts:
        c, r, s_ = (x + lo[0]) * step + (step - 1) / 2, (y + lo[1]) * step + (step - 1) / 2, (z + lo[2]) * step + (step - 1) / 2
        out.append((128 - c, s_ - 128, 128 - r))
    return out, faces


def pack_subcortical():
    vol = read_aseg(os.path.join(SUBJECTS, 'fsaverage', 'mri', 'aseg.mgz'))
    meshes = []
    for idx, (key, L, R, M, step) in enumerate(SUB):
        for side, labels in enumerate((L, R, M)):
            if not labels: continue
            res = surface_nets(vol, labels, step)
            if not res: continue
            v, f = res
            assert len(v) < 65536
            meshes.append((idx, side, v, f)); print(' ', key, ['left', 'right', 'mid'][side], len(v), 'vertices')
    out = bytearray(b'SUB1') + struct.pack('<I', len(meshes))
    for idx, side, v, f in meshes:
        out += struct.pack('<BBHII', idx, side, 0, len(v), len(f) // 3)
        out += array.array('h', [round(c * 100) for p in v for c in p]).tobytes()
        out += array.array('H', f).tobytes()
        out += b'\0' * (-len(out) % 4)
    with open(os.path.join(OUT, 'subcortical.bin'), 'wb') as fh:
        fh.write(out)
    print('subcortical', len(out), 'bytes')


import collections
pack_subcortical()
