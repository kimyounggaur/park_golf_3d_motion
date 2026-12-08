"""Usage: python3 -I make_all.py <ara3d-data/assets> <original GLB dir> <out GLB dir>"""
import sys, json
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import numpy as np, glb, pose
import build
D = sys.argv[2].rstrip('/') + '/'   # original GLB folder (see README)
OUT = sys.argv[3]
COACH = {'age': 0.62, 'race': {'asian': 1.0}, 'polo': [38, 112, 78], 'pants': [34, 46, 74], 'hand_cut': 0.85}
PARTNER = {'age': 0.8, 'race': {'asian': 1.0}, 'muscle': 0.5, 'weight': 0.6, 'gloves': False,
           'polo': [188, 84, 62], 'pants': [176, 158, 122], 'hair': 'hair_short04', 'hair_tint': [0.62, 0.6, 0.58],
           'skin': 'skin_old_asian_male.jpg', 'shoes': 'shoes_shoes05', 'brows': 'eyebrows_eyebrow004'}
NOTE = 'Golfers built from MakeHuman CC0 assets (makehumancommunity.org): body, skin, eyes, hair and clothes, bound to the original rig.'
def node(J, name): return [i for i, n in enumerate(J['nodes']) if n.get('name') == name][0]
def skinned_node(J, si): return [i for i, n in enumerate(J['nodes']) if n.get('skin') == si][0]

# 1) animated coach
DJ, DB = glb.read(D + 'Motion/pg_coach_demo.glb')
coach_prims, coach_imgs, coach_mats = build.character(DJ, DB, 0, COACH)
dn = skinned_node(DJ, 0)
build.write(DJ, DB, OUT + '/Motion/pg_coach_demo.glb', {DJ['nodes'][dn]['mesh']: (coach_prims, coach_imgs, coach_mats, 'Coach_Golfer')}, NOTE)

# address snapshot of the coach = swing_basic frame 0, fitted onto the old static body
Wd = pose.pose_worlds(DJ, DB, 'swing_basic', 0)
old_demo = np.vstack(pose.skin_positions(DJ, DB, Wd, dn))
def kabsch(X, Y):
    mx, my = X.mean(0), Y.mean(0); U, S, Vt = np.linalg.svd((X - mx).T @ (Y - my))
    d = np.sign(np.linalg.det(Vt.T @ U.T)); R = Vt.T @ np.diag([1, 1, d]) @ U.T
    T = np.eye(4); T[:3, :3] = R; T[:3, 3] = my - R @ mx
    return T
def old_weights():
    m = DJ['meshes'][DJ['nodes'][dn]['mesh']]; out = []
    for p in m['primitives']:
        jj = glb.acc(DJ, DB, p['attributes']['JOINTS_0']).astype(int); ww = glb.acc(DJ, DB, p['attributes']['WEIGHTS_0']).astype(float)
        if ww.max() > 1.5: ww = ww / 255.
        W = np.zeros((len(jj), len(DJ['skins'][0]['joints'])))
        for c in range(4): np.add.at(W, (np.arange(len(jj)), jj[:, c]), ww[:, c])
        out.append(W)
    return np.vstack(out)
old_w = old_weights()
def address_replacement(J, B, imgs=None):
    bi = node(J, 'Coach_Address_PositedBody'); W2, _ = glb.worlds(J)
    Y = np.vstack([glb.acc(J, B, p['attributes']['POSITION']) for p in J['meshes'][J['nodes'][bi]['mesh']]['primitives']])
    Y = (W2[bi] @ np.c_[Y, np.ones(len(Y))].T).T[:, :3]
    T = np.linalg.inv(W2[bi]) @ kabsch(old_demo, Y)
    # per-bone corrections: the static snapshot differs slightly from frame 0 (mostly wrists)
    C = []
    for k in range(len(DJ['skins'][0]['joints'])):
        sel = old_w[:, k] > .6
        C.append(np.linalg.inv(W2[bi]) @ kabsch(old_demo[sel], Y[sel]) if sel.sum() >= 12 else T)
    return J['nodes'][bi]['mesh'], (build.posed(coach_prims, DJ, DB, 0, Wd, T, C), imgs or coach_imgs, coach_mats, 'Coach_Golfer_Address')

J, B = glb.read(D + 'Characters/PG_Coach_Address.glb')
mi, rep = address_replacement(J, B)
build.write(J, B, OUT + '/Characters/PG_Coach_Address.glb', {mi: rep}, NOTE)

# 2) first tee: coach snapshot + skinned partner
J, B = glb.read(D + 'Scene/pg_first_tee.glb')
small_imgs = build.character(DJ, DB, 0, dict(COACH, tex=512))[1]
mi, rep = address_replacement(J, B, small_imgs)
pn = skinned_node(J, 0)
pp, pi, pm = build.character(J, B, 0, dict(PARTNER, tex=512))
build.write(J, B, OUT + '/Scene/pg_first_tee.glb', {mi: rep, J['nodes'][pn]['mesh']: (pp, pi, pm, 'Partner_Golfer')}, NOTE)

# 3) standalone rigged characters
for f, opts, nm in (('Characters/PG_Coach_RH.glb', COACH, 'Coach_Golfer'), ('Characters/PG_Partner.glb', PARTNER, 'Partner_Golfer')):
    J, B = glb.read(D + f)
    p, i, m = build.character(J, B, 0, dict(opts, tex=512))
    build.write(J, B, OUT + '/' + f, {J['nodes'][skinned_node(J, 0)]['mesh']: (p, i, m, nm)}, NOTE)
