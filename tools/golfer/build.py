"""Build a MakeHuman (CC0) golfer and bind it to an existing rig.

character() makes the body, clothes, hair and eyes, warps them from the MakeHuman rest pose onto
the rig's rest pose (joint to joint) and skins them to the rig's own joints, so the rig and its
animations stay untouched. write() swaps meshes in a GLB and repacks it. Used by make_all.py.
"""
import sys, json, io, struct
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import numpy as np
from PIL import Image
import pack, glb


ASSETS = sys.argv[1]   # ara3d-data/assets (MakeHuman CC0 data)
PX = ASSETS + '/proxies/'
TX = ASSETS + '/textures/'
def character(J, BIN, skin_index, OPTS):
    # ------------------------------------------------------------------ MakeHuman body
    meta, A = pack.load(ASSETS + '/base.pack')
    bones = meta['bones'] if not isinstance(meta['bones'], str) else json.loads(meta['bones'])
    P = A['positions'].reshape(-1, 3).astype(np.float64).copy()
    tm, TA = pack.load(ASSETS + '/targets.pack')

    def target(name, w):
        if w == 0: return
        s, c, sc = tm['targets'][name]
        if c == 0: return
        idx = TA['idx'][s:s + c].astype(np.int64)
        d = np.stack([(TA[k + 'lo'][s:s + c].astype(np.uint16) | (TA[k + 'hi'][s:s + c].astype(np.uint16) << 8)).view(np.int16) for k in 'xyz'], 1) * sc
        P[idx] += w * d

    age = OPTS.get('age', 0.62)          # 0.5 = 25y, 1.0 = 90y
    old = (age - .5) / .5; young = 1 - old
    for race, rw in OPTS.get('race', {'asian': 1.0}).items():
        target(f'macrodetails/{race}-male-young', rw * young)
        target(f'macrodetails/{race}-male-old', rw * old)
    mus = OPTS.get('muscle', 0.6)
    if mus > .5:
        for a_, aw in (('young', young), ('old', old)):
            target(f'macrodetails/universal-male-{a_}-maxmuscle-averageweight', (mus - .5) * 2 * aw)
    wt = OPTS.get('weight', 0.55)
    if wt > .5:
        for a_, aw in (('young', young), ('old', old)):
            target(f'macrodetails/universal-male-{a_}-averagemuscle-maxweight', (wt - .5) * 2 * aw)
    for a_, aw in (('young', young), ('old', old)):
        target(f'macrodetails/proportions/male-{a_}-averagemuscle-averageweight-idealproportions', .5 * aw)

    def joint(name):
        return P[meta['joints'][name]].mean(0)
    def head(b): return joint(b + '____head')
    def tail(b): return joint(b + '____tail')

    # base skin weights (vertex -> MakeHuman bone)
    wOff, wBone, wVal = A['wOff'], A['wBone'], A['wVal']
    bone_names = [b['name'] for b in bones]

    # ------------------------------------------------------------------ coach rig
    W, PAR = glb.worlds(J)
    skin = J['skins'][skin_index]
    joints = [J['nodes'][i]['name'] for i in skin['joints']]
    IBM = glb.acc(J, BIN, skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    CJ = {n: np.linalg.inv(IBM[k])[:3, 3] for k, n in enumerate(joints)}
    CI = {n: k for k, n in enumerate(joints)}

    def coach_bone(mh):
        """Coach joint that a MakeHuman bone's weights go to."""
        side = mh[-2:] if mh[-2:] in ('.L', '.R') else ''
        b = mh[:-2] if side else mh
        if b in ('root', 'spine05') or b == 'pelvis': return 'hips'
        if b in ('spine04', 'spine03'): return 'spine'
        if b in ('spine02', 'spine01', 'breast'): return 'chest'
        if b.startswith('neck'): return 'neck'
        if b in ('clavicle', 'shoulder01'): return 'clavicle' + side
        if b.startswith('upperarm'): return 'upper_arm' + side
        if b.startswith('lowerarm'): return 'forearm' + side
        if b == 'wrist' or b.startswith('metacarpal'): return 'hand' + side
        if b.startswith('finger'):
            f, seg = b[6], b[8]
            return {'1': 'thumb', '2': 'index', '3': 'middle', '4': 'ring', '5': 'pinky'}[f] + '.0' + seg + side
        if b.startswith('upperleg'): return 'thigh' + side
        if b.startswith('lowerleg'): return 'shin' + side
        if b == 'foot' or b.startswith('toe'): return 'foot' + side
        return 'head'   # face, eyes, jaw, tongue

    MAP = np.array([CI[coach_bone(n)] for n in bone_names])
    NB = len(joints)
    WB = np.zeros((len(P), NB))
    for v in range(len(P)):
        for k in range(wOff[v], wOff[v + 1]):
            WB[v, MAP[wBone[k]]] += wVal[k]
    WB /= np.maximum(WB.sum(1, keepdims=True), 1e-9)

    # ------------------------------------------------------------------ warp MH rest -> coach rest
    # MakeHuman: +Y up, faces +Z, character left = +X (decimetres).
    # Coach: +Y up, faces +X, character left = -Z (metres).
    R0 = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]], float)
    def g(p): return R0 @ p

    mh_pts = {
        'hips': (head('upperleg01.L') + head('upperleg01.R')) / 2,
        'neck': head('neck01'), 'head': head('head'), 'head_top': tail('head'),
    }
    for s in '.L', '.R':
        mh_pts.update({
            'clavicle' + s: head('clavicle' + s), 'upper_arm' + s: head('upperarm01' + s),
            'forearm' + s: head('lowerarm01' + s), 'hand' + s: head('wrist' + s),
            'thigh' + s: head('upperleg01' + s), 'shin' + s: head('lowerleg01' + s),
            'foot' + s: head('foot' + s), 'toe' + s: (head('toe3-1' + s)),
        })
        for f, n in (('1', 'thumb'), ('2', 'index'), ('3', 'middle'), ('4', 'ring'), ('5', 'pinky')):
            for seg in '123':
                mh_pts[f'{n}.0{seg}{s}'] = head(f'finger{f}-{seg}{s}')
            mh_pts[f'{n}.tip{s}'] = tail(f'finger{f}-3{s}')
    # spine/chest: same fraction of the hips->neck span as the coach
    def spine_point(frac):
        chain = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01']
        pts = [head(c) for c in chain] + [head('neck01')]
        L = np.cumsum([0] + [np.linalg.norm(pts[i + 1] - pts[i]) for i in range(len(pts) - 1)])
        t = frac * L[-1]
        i = min(np.searchsorted(L, t) - 1, len(pts) - 2); i = max(i, 0)
        u = (t - L[i]) / (L[i + 1] - L[i])
        return pts[i] * (1 - u) + pts[i + 1] * u
    span = CJ['neck'][1] - CJ['hips'][1]
    mh_pts['spine'] = spine_point((CJ['spine'][1] - CJ['hips'][1]) / span)
    mh_pts['chest'] = spine_point((CJ['chest'][1] - CJ['hips'][1]) / span)

    # global scale from hip height & stature
    mh_hip_h = mh_pts['hips'][1] - (head('foot.L')[1] + head('foot.R')[1]) / 2
    co_hip_h = CJ['hips'][1] - (CJ['foot.L'][1] + CJ['foot.R'][1]) / 2
    S = co_hip_h / mh_hip_h
    print('global scale (m per dm)', S, 'MH stature m', (P[:, 1].max() - P[:, 1].min()) * S)

    CHILD = {'hips': 'spine', 'spine': 'chest', 'chest': 'neck', 'neck': 'head'}
    for s in '.L', '.R':
        CHILD.update({'clavicle' + s: 'upper_arm' + s, 'upper_arm' + s: 'forearm' + s, 'forearm' + s: 'hand' + s,
                      'hand' + s: 'middle.01' + s, 'thigh' + s: 'shin' + s, 'shin' + s: 'foot' + s})
        for n in ('thumb', 'index', 'middle', 'ring', 'pinky'):
            CHILD[f'{n}.01{s}'] = f'{n}.02{s}'; CHILD[f'{n}.02{s}'] = f'{n}.03{s}'

    def rot_between(a, b):
        a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
        v = np.cross(a, b); c = np.dot(a, b)
        if np.linalg.norm(v) < 1e-9: return np.eye(3)
        vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
        return np.eye(3) + vx + vx @ vx * (1 / (1 + c))

    THICK = OPTS.get('thick', 1.0)
    AFF = np.zeros((NB, 3, 4))
    for name in joints:
        k = CI[name]
        if name.startswith('grip_socket'):
            AFF[k][:, :3] = S * R0; AFF[k][:, 3] = 0; continue
        src_h = g(mh_pts[name]) * S
        dst_h = CJ[name]
        ch = CHILD.get(name)
        M = S * R0
        if ch:
            src_d = g(mh_pts[ch]) * S - src_h
            dst_d = CJ[ch] - dst_h
            R = rot_between(src_d, dst_d)
            ratio = np.linalg.norm(dst_d) / np.linalg.norm(src_d)
            u = dst_d / np.linalg.norm(dst_d)
            # stretch along the bone by `ratio`, keep girth at THICK
            Sc = THICK * np.eye(3) + (ratio - THICK) * np.outer(u, u)
            M = Sc @ R @ (S * R0)
        elif name == 'head':
            M = THICK * S * R0
        elif name.startswith('foot'):
            s_ = name[-2:]
            src_d = g(mh_pts['toe' + s_] - mh_pts[name]); src_d[1] = 0
            R = np.eye(3)
            M = R @ (S * R0) * THICK
        else:  # finger tips (.03): follow parent rotation
            par = joints[[i for i, j_ in enumerate(skin['joints']) if j_ == PAR[skin['joints'][k]]][0]]
            M = AFF[CI[par]][:, :3]
        AFF[k][:, :3] = M
        AFF[k][:, 3] = dst_h - M @ (mh_pts[name])
    # finger .03 processed after parents? joints order is parent-first in this rig
    def warp(X, Wt):
        Xh = np.c_[X, np.ones(len(X))]
        out = np.zeros_like(X)
        for k in range(NB):
            w = Wt[:, k]
            nz = w > 0
            if nz.any(): out[nz] += w[nz, None] * (Xh[nz] @ AFF[k].T)
        return out

    # ------------------------------------------------------------------ geometry assembly
    F_base = A['faceVerts'].reshape(-1, 4).astype(np.int64)
    FUV_base = A['faceUVs'].reshape(-1, 4).astype(np.int64)
    UV_base = A['uvs'].reshape(-1, 2)

    parts = []   # (name, positions(n,3) MH space, weights(n,NB), faces(list of polys), faceUVs, uvs, material)

    def proxy(fname):
        m, a = pack.load(PX + fname + '.pack')
        n = m['vertexCount']
        refs = a['refs'].reshape(n, -1).astype(np.int64)
        w = a['weights'].reshape(n, -1)
        off = a['offsets'].reshape(n, 3)
        scl = np.array([abs(P[i][ax] - P[j][ax]) / d for ax, (i, j, d) in enumerate(m['scale'])])
        X = (P[refs] * w[..., None]).sum(1) + off * scl
        Wt = (WB[refs] * w[..., None]).sum(1)
        Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
        sizes = a['faceSizes']; fv = a['faceVerts'].astype(np.int64); fu = a['faceUVs'].astype(np.int64)
        polys, puv = [], []
        o = 0
        for sz in sizes:
            sz = int(sz); polys.append(fv[o:o + sz]); puv.append(fu[o:o + sz]); o += sz
        return m, X, Wt, polys, puv, a['uvs'].reshape(-1, 2), a['deleteVerts']

    outfit = OPTS.get('outfit', 'outfit_male_casualsuit06')
    shoes = OPTS.get('shoes', 'shoes_shoes05')
    hair = OPTS.get('hair', 'hair_short02')
    deleted = set()
    proxies = {}
    for key, f in (('outfit', outfit), ('shoes', shoes), ('hair', hair), ('eyes', 'eyes_high-poly'),
                   ('brows', OPTS.get('brows', 'eyebrows_eyebrow001')), ('lashes', 'eyelashes_eyelashes01')):
        proxies[key] = proxy(f)
        deleted |= set(proxies[key][6].tolist())

    # the rig's leather gloves (already shaped around the grip) stay as the hands
    hand_cols = [CI[n] for n in joints if n.startswith(('hand', 'thumb', 'index', 'middle', 'ring', 'pinky', 'grip'))]
    if OPTS.get('gloves', True):
        deleted |= set(np.nonzero(WB[:, hand_cols].sum(1) > OPTS.get('hand_cut', 0.5))[0].tolist())
    keep = np.array([not any(v in deleted for v in f) for f in F_base])
    parts.append(('body', P, WB, list(F_base[keep]), list(FUV_base[keep]), UV_base, 'Skin'))
    mat_of = {'outfit': 'Polo', 'shoes': 'Shoe', 'hair': 'Hair', 'eyes': 'EyeWhite', 'brows': 'Brow', 'lashes': 'Lash'}
    for key, (m, X, Wt, polys, puv, uvs, _) in proxies.items():
        if key == 'outfit':   # shirt pieces sit in the upper half of the UV sheet, trousers below
            up = [uvs[pu][:, 1].mean() > .5 for pu in puv]
            parts.append(('shirt', X, Wt, [p for p, u in zip(polys, up) if u], [p for p, u in zip(puv, up) if u], uvs, 'Polo'))
            parts.append(('trousers', X, Wt, [p for p, u in zip(polys, up) if not u], [p for p, u in zip(puv, up) if not u], uvs, 'Pants'))
            continue
        parts.append((key, X, Wt, polys, puv, uvs, mat_of[key]))

    # ------------------------------------------------------------------ textures
    def img_bytes(im, fmt, q=88):
        b = io.BytesIO()
        if fmt == 'JPEG': im.convert('RGB').save(b, 'JPEG', quality=q, optimize=True, progressive=False)
        else: im.save(b, 'PNG', optimize=True)
        return b.getvalue()

    def load_img(name, size):
        im = Image.open(TX + name)
        im = im.convert('RGBA') if im.mode in ('P', 'LA', 'RGBA') else im.convert('RGB')
        return im.resize((size, size), Image.LANCZOS) if im.size[0] != size else im

    TEX = OPTS.get('tex', 1024)
    images = {}
    skin_im = load_img(OPTS.get('skin', 'skin_middleage_asian_male.jpg'), TEX * 2 if TEX >= 1024 else TEX)
    images['skin'] = (img_bytes(skin_im, 'JPEG', 86), 'image/jpeg')

    # polo + trousers: shading from the dye map, colours from the coach palette
    dye = np.asarray(load_img(outfit + '_dye.jpg', TEX).convert('L'), float) / 255
    H = dye.shape[0]
    top = np.zeros_like(dye, bool); top[:H // 2] = True          # shirt pieces sit in the upper half
    polo = np.array(OPTS.get('polo', [38, 112, 78]), float)
    pants = np.array(OPTS.get('pants', [34, 46, 74]), float)
    col = np.repeat((0.55 + 0.45 * dye[..., None]), 3, 2)   # neutral cloth shading; colour comes from the material
    col = np.clip(col * 255, 0, 255).astype(np.uint8)
    images['outfit'] = (img_bytes(Image.fromarray(col, 'RGB'), 'JPEG', 88), 'image/jpeg')
    nrm = load_img(outfit + '_normal.jpg', TEX)
    images['outfit_n'] = (img_bytes(nrm, 'JPEG', 90), 'image/jpeg')
    images['shoes'] = (img_bytes(load_img(shoes.replace('shoes_', 'outfit_') + '.jpg', TEX // 2), 'JPEG', 86), 'image/jpeg')
    hair_im = load_img(hair + '.png', TEX)
    hc = np.asarray(hair_im.convert('RGBA'), float)
    tint = np.array(OPTS.get('hair_tint', [0.42, 0.40, 0.40]))   # darker, greying black hair
    hc[..., :3] = np.clip(hc[..., :3] * tint, 0, 255)
    images['hair'] = (img_bytes(Image.fromarray(hc.astype(np.uint8), 'RGBA'), 'PNG'), 'image/png')
    images['eyes'] = (img_bytes(load_img('eyes_darkbrown.png', 256), 'JPEG', 90), 'image/jpeg')
    images['brows'] = (img_bytes(load_img(OPTS.get('brows', 'eyebrows_eyebrow001') + '.png', 256), 'PNG'), 'image/png')
    images['lashes'] = (img_bytes(load_img('eyelashes_eyelashes01.png', 256), 'PNG'), 'image/png')

    MATS = {
        'Skin': dict(tex='skin', rough=.55),
        'Polo': dict(tex='outfit', normal='outfit_n', rough=.85, color=polo),
        'Pants': dict(tex='outfit', normal='outfit_n', rough=.85, color=pants),
        'Shoe': dict(tex='shoes', rough=.5),
        'Hair': dict(tex='hair', rough=.6, mask=True, double=True),
        'EyeWhite': dict(tex='eyes', rough=.1),
        'Brow': dict(tex='brows', rough=.8, mask=True, double=True),
        'Lash': dict(tex='lashes', rough=.8, mask=True, double=True),
    }

    # ------------------------------------------------------------------ build primitives
    def build(part):
        name, X, Wt, polys, puv, uvs, mat = part
        Xw = warp(X, Wt)
        # split vertices by (vertex, uv) pairs, triangulate polygons
        key = {}
        pos, uv, vid, tris = [], [], [], []
        for poly, pu in zip(polys, puv):
            ids = []
            for v, t in zip(poly, pu):
                k = (int(v), int(t))
                if k not in key:
                    key[k] = len(vid); vid.append(int(v)); uv.append(uvs[t])
                ids.append(key[k])
            for i in range(1, len(ids) - 1):
                tris.append((ids[0], ids[i], ids[i + 1]))
        vid = np.array(vid); pos = Xw[vid]; uv = np.array(uv, float); uv[:, 1] = 1 - uv[:, 1]
        tris = np.array(tris, np.int64)
        # smooth normals shared across uv seams
        fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
        vn = np.zeros((len(X), 3))
        for c in range(3): np.add.at(vn, vid[tris[:, c]], fn)
        nrm_ = vn[vid]; nrm_ /= np.maximum(np.linalg.norm(nrm_, axis=1, keepdims=True), 1e-12)
        # 4 strongest influences
        w = Wt[vid]
        top4 = np.argsort(-w, 1)[:, :4]
        ww = np.take_along_axis(w, top4, 1); ww /= np.maximum(ww.sum(1, keepdims=True), 1e-9)
        return dict(name=name, mat=mat, pos=pos.astype(np.float32), nrm=nrm_.astype(np.float32),
                    uv=uv.astype(np.float32), j=top4.astype(np.uint16), w=ww.astype(np.float32), idx=tris.astype(np.uint32))

    prims = [build(p) for p in parts]
    for p in prims: print(p['name'], len(p['pos']), 'verts', len(p['idx']), 'tris')

    return prims, images, MATS

# ------------------------------------------------------------------ posing (static snapshots)
def posed(prims, J, BIN, skin_index, Wd, T, C=None):
    """Skin prims with node worlds Wd, then apply 4x4 T. Returns static copies."""
    sk = J['skins'][skin_index]
    IBM = glb.acc(J, BIN, sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    Ms = np.array([(C[k] if C is not None else T) @ Wd[j] @ IBM[k] for k, j in enumerate(sk['joints'])])
    out = []
    for p in prims:
        M = np.einsum('nc,ncij->nij', p['w'].astype(float), Ms[p['j'].astype(int)])
        X = np.einsum('nij,nj->ni', M[:, :3, :3], p['pos'].astype(float)) + M[:, :3, 3]
        N = np.einsum('nij,nj->ni', M[:, :3, :3], p['nrm'].astype(float))
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
        q = dict(p); q['pos'] = X.astype(np.float32); q['nrm'] = N.astype(np.float32); q.pop('j'); q.pop('w')
        out.append(q)
    return out

# ------------------------------------------------------------------ write GLB (compacting)
def write(J, BIN, DST, replacements, note):
    """replacements: {mesh_index: (prims, images, MATS, mesh_name)}"""
    out = dict(J); out['bufferViews'] = []; out['accessors'] = []
    chunks = []; size = [0]
    def add_view(data, target=None):
        pad = (-size[0]) % 4
        if pad: chunks.append(b'\0' * pad); size[0] += pad
        bv = {'buffer': 0, 'byteOffset': size[0], 'byteLength': len(data)}
        if target: bv['target'] = target
        chunks.append(data); size[0] += len(data)
        out['bufferViews'].append(bv); return len(out['bufferViews']) - 1
    TYPES = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}
    CTYPE = {np.dtype(np.float32): 5126, np.dtype(np.uint16): 5123, np.dtype(np.uint32): 5125, np.dtype(np.uint8): 5121, np.dtype(np.int16): 5122, np.dtype(np.int8): 5120}
    def add_acc(arr, target=None, minmax=False):
        arr = np.ascontiguousarray(arr)
        n = 1 if arr.ndim == 1 else arr.shape[1]
        a = {'bufferView': add_view(arr.tobytes(), target), 'componentType': CTYPE[arr.dtype], 'count': len(arr), 'type': TYPES[n]}
        if minmax:
            a['min'] = arr.reshape(len(arr), -1).min(0).tolist(); a['max'] = arr.reshape(len(arr), -1).max(0).tolist()
        out['accessors'].append(a); return len(out['accessors']) - 1
    old_map = {}
    def keep_acc(i):
        if i in old_map: return old_map[i]
        a = dict(J['accessors'][i]); arr = glb.acc(J, BIN, i)
        if arr.shape[1] == 1: arr = arr[:, 0]
        bv = J['bufferViews'][a['bufferView']]
        new = add_acc(arr, bv.get('target'))
        for k in ('min', 'max', 'normalized'):
            if k in a: out['accessors'][new][k] = a[k]
        old_map[i] = new; return new

    meshes = []
    for mi, m in enumerate(J['meshes']):
        if mi in replacements: meshes.append(None); continue
        m = json.loads(json.dumps(m))
        for p in m['primitives']:
            p['attributes'] = {k: keep_acc(v) for k, v in p['attributes'].items()}
            if 'indices' in p: p['indices'] = keep_acc(p['indices'])
            if 'targets' in p: p['targets'] = [{k: keep_acc(v) for k, v in t.items()} for t in p['targets']]
        meshes.append(m)
    out['skins'] = []
    for s in J.get('skins', []):
        s = dict(s); s['inverseBindMatrices'] = keep_acc(s['inverseBindMatrices']); out['skins'].append(s)
    if not out['skins']: out.pop('skins')
    out['animations'] = []
    for an in J.get('animations', []):
        an = json.loads(json.dumps(an))
        for smp in an['samplers']:
            smp['input'] = keep_acc(smp['input']); smp['output'] = keep_acc(smp['output'])
        out['animations'].append(an)
    if not out['animations']: out.pop('animations')

    imgs = []
    for im in J.get('images', []):
        im = dict(im)
        if 'bufferView' in im:
            bv = J['bufferViews'][im['bufferView']]
            im['bufferView'] = add_view(BIN[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])
        imgs.append(im)
    texs = list(J.get('textures', []))
    samplers = list(J.get('samplers', []))
    samplers.append({'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}); SMP = len(samplers) - 1
    mats = list(J.get('materials', []))
    for mi, (prims, images, MATS, mesh_name) in replacements.items():
        tex_index = {}
        for key, (data, mime) in images.items():
            imgs.append({'bufferView': add_view(data), 'mimeType': mime, 'name': mesh_name + '_' + key})
            texs.append({'source': len(imgs) - 1, 'sampler': SMP}); tex_index[key] = len(texs) - 1
        mat_index = {}
        for name, d in MATS.items():
            m = {'name': name, 'pbrMetallicRoughness': {'baseColorTexture': {'index': tex_index[d['tex']]}, 'metallicFactor': 0, 'roughnessFactor': d['rough']}}
            if 'color' in d:   # sRGB 0-255 -> linear factor
                c = np.asarray(d['color'], float) / 255
                lin = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
                m['pbrMetallicRoughness']['baseColorFactor'] = [round(float(x), 4) for x in lin] + [1.0]
            if 'normal' in d: m['normalTexture'] = {'index': tex_index[d['normal']], 'scale': 1.0}
            if d.get('mask'): m['alphaMode'] = 'MASK'; m['alphaCutoff'] = 0.45
            if d.get('double'): m['doubleSided'] = True
            mats.append(m); mat_index[name] = len(mats) - 1
        new_prims = []
        for p in prims:
            attrs = {'POSITION': add_acc(p['pos'], 34962, minmax=True), 'NORMAL': add_acc(p['nrm'], 34962), 'TEXCOORD_0': add_acc(p['uv'], 34962)}
            if 'j' in p:
                attrs['JOINTS_0'] = add_acc(p['j'], 34962); attrs['WEIGHTS_0'] = add_acc(p['w'], 34962)
            idx = p['idx'].reshape(-1)
            if idx.max() < 65535: idx = idx.astype(np.uint16)
            new_prims.append({'attributes': attrs, 'indices': add_acc(idx, 34963), 'material': mat_index[p['mat']]})
        meshes[mi] = {'name': mesh_name, 'primitives': new_prims}
    out['meshes'] = meshes

    used = sorted({p['material'] for m in meshes for p in m['primitives'] if 'material' in p})
    remap = {o: n for n, o in enumerate(used)}
    out['materials'] = [json.loads(json.dumps(mats[o])) for o in used]
    for m in meshes:
        for p in m['primitives']:
            if 'material' in p: p['material'] = remap[p['material']]
    def tex_refs(m):
        for d in list(m.get('pbrMetallicRoughness', {}).values()) + list(m.values()):
            if isinstance(d, dict) and 'index' in d: yield d
    used_t = sorted({d['index'] for m in out['materials'] for d in tex_refs(m)})
    tmap = {o: n for n, o in enumerate(used_t)}
    for m in out['materials']:
        for d in tex_refs(m): d['index'] = tmap[d['index']]
    out['textures'] = [dict(texs[o]) for o in used_t]
    used_i = sorted({t['source'] for t in out['textures']})
    imap = {o: n for n, o in enumerate(used_i)}
    for t in out['textures']: t['source'] = imap[t['source']]
    out['images'] = [imgs[o] for o in used_i]
    out['samplers'] = samplers
    for k in ('textures', 'images', 'materials'):
        if not out[k]: out.pop(k)
    asset = dict(out.get('asset', {}))
    asset['extras'] = dict(asset.get('extras', {}), people=note)
    out['asset'] = asset
    # unused image views (dropped textures) are left out by re-packing only kept images
    binary = b''.join(chunks)
    keep_views = set()
    # rebuild buffer without views of dropped images
    for a in out['accessors']: keep_views.add(a['bufferView'])
    for im in out['images'] if 'images' in out else []:
        if 'bufferView' in im: keep_views.add(im['bufferView'])
    order = sorted(keep_views)
    vmap = {o: n for n, o in enumerate(order)}
    nb = []; sz = 0; views = []
    for o in order:
        bv = out['bufferViews'][o]; data = binary[bv['byteOffset']:bv['byteOffset'] + bv['byteLength']]
        pad = (-sz) % 4; nb.append(b'\0' * pad); sz += pad
        v = dict(bv, byteOffset=sz); views.append(v); nb.append(data); sz += len(data)
    out['bufferViews'] = views
    for a in out['accessors']: a['bufferView'] = vmap[a['bufferView']]
    for im in out.get('images', []):
        if 'bufferView' in im: im['bufferView'] = vmap[im['bufferView']]
    binary = b''.join(nb); binary += b'\0' * ((-len(binary)) % 4)
    out['buffers'] = [{'byteLength': len(binary)}]
    js = json.dumps(out, separators=(',', ':')).encode(); js += b' ' * ((-len(js)) % 4)
    with open(DST, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(binary), 0x004E4942)); f.write(binary)
    print('wrote', DST, round((28 + len(js) + len(binary)) / 1e6, 2), 'MB')
