import numpy as np, glb
def pose_worlds(J, BIN, clip, frame=0):
    """World matrices of all nodes with each animated channel at key `frame`."""
    an = [a for a in J['animations'] if a['name'] == clip][0]
    over = {}
    for ch in an['channels']:
        smp = an['samplers'][ch['sampler']]
        out = glb.acc(J, BIN, smp['output'])
        over.setdefault(ch['target']['node'], {})[ch['target']['path']] = out[frame].tolist()
    nodes = [dict(n, **over.get(i, {})) for i, n in enumerate(J['nodes'])]
    for i, n in enumerate(nodes):
        if 'matrix' in n and i in over: n.pop('matrix')
    return glb.worlds({'nodes': nodes})[0]
def skin_positions(J, BIN, Wd, mesh_node):
    n = J['nodes'][mesh_node]; sk = J['skins'][n['skin']]
    IBM = glb.acc(J, BIN, sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    Ms = np.array([Wd[j] @ IBM[k] for k, j in enumerate(sk['joints'])])
    res = []
    for p in J['meshes'][n['mesh']]['primitives']:
        X = glb.acc(J, BIN, p['attributes']['POSITION']).astype(float)
        jj = glb.acc(J, BIN, p['attributes']['JOINTS_0']).astype(int)
        ww = glb.acc(J, BIN, p['attributes']['WEIGHTS_0']).astype(float)
        if ww.dtype != float or ww.max() > 1.5: ww = ww / 255.
        Xh = np.c_[X, np.ones(len(X))]
        out = np.zeros((len(X), 3))
        for c in range(4):
            out += ww[:, c:c+1] * np.einsum('nij,nj->ni', Ms[jj[:, c]][:, :3, :], Xh)
        res.append(out)
    return res
