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
