# 把地图几何烘焙成全息页要的两份数据：
#   grains.bin   颗粒（'HHAG' 格式，见 src/black-shores/holo.js 的 loadBaked）
#   occluder_raw.glb  未压缩的遮挡网格，再交给 bake-holo.sh 减面 + Draco 压缩
#
# 输入是 assembled.npz（sv 顶点[N,3] glTF 米，sf 三角[M,3]），即地图导出流程 assemble.py 的产物。
#
# 用法：python -I tools/bake-holo.py <assembled.npz> <输出目录> [--y0 -175] [--count 450000] [--crop 1.0] [--radius 0.62]
import argparse, json, struct, numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--y0', type=float, default=0.0, help='地面高度（米）：这个高度会对齐到海面粒子 y=0')
ap.add_argument('--floor', type=float, default=-20.0, help='对齐后低于这个高度（米）的三角丢掉')
ap.add_argument('--count', type=int, default=450000)
ap.add_argument('--crop', type=float, default=1.0, help='按面积分布裁掉四周稀疏的零散几何：保留 crop%%..(100-crop)%% 的范围')
ap.add_argument('--radius', type=float, default=0.62, help='颗粒淡出半径 = 最长边 x 这个系数')
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--cap', type=float, default=0, help='每个体素（--voxel 米）最多保留的颗粒数 = 全图该分位数（如 97）；0 表示不限。楼里叠满楼板这种地方会挤成一团亮斑')
ap.add_argument('--voxel', type=float, default=30.0)
ap.add_argument('--flat', type=float, default=1.0, help='朝上的平面（地面、屋顶、楼板）的抽样权重，<1 让颗粒更多落在墙面和立面上，轮廓更清楚')
ap.add_argument('--terrain', action='store_true', help='把 assembled.npz 里的地形（tv/tf）也并进来一起采样')
ap.add_argument('--occ-ymax', type=float, help='遮挡网格只保留低于这个高度（米，对齐后）的三角：树冠这类碎叶片减不了面，也不需要遮挡')
ap.add_argument('--drop-flat', type=float, nargs=2, metavar=('Y', 'TOL'), help='去掉高度在 Y±TOL（米，原始坐标）的水平面：比如铺满整张图的海床平面')
ap.add_argument('--pit', type=float, nargs=4, metavar=('Y', 'X', 'Z', 'R'), help='低于 Y（米，原始坐标）的三角只保留圆 (X, Z, R) 以内的：留下岛中间的大坑，去掉岛外的海床')
ap.add_argument('--route', help='路线 json（见 tools/night-city-route.json）：换算到烘焙坐标，输出 route.json')
a = ap.parse_args()
rng = np.random.default_rng(a.seed)

A = np.load(a.src)
v = A['sv'].astype(np.float64); f = A['sf'].astype(np.int64)
if a.terrain and len(A['tv']):
    f = np.concatenate([f, A['tf'].astype(np.int64) + len(v)]); v = np.concatenate([v, A['tv'].astype(np.float64)])
if a.drop_flat:
    Q0, Q1, Q2 = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    nn = np.cross(Q1 - Q0, Q2 - Q0); ny = np.abs(nn[:, 1]) / (np.linalg.norm(nn, axis=1) + 1e-12)
    yy = (Q0[:, 1] + Q1[:, 1] + Q2[:, 1]) / 3
    flat = (ny > 0.9) & (np.abs(yy - a.drop_flat[0]) < a.drop_flat[1])
    print('drop flat', int(flat.sum()), 'tris'); f = f[~flat]; del Q0, Q1, Q2, nn
if a.pit:
    C = (v[f[:, 0]] + v[f[:, 1]] + v[f[:, 2]]) / 3
    out = (C[:, 1] < a.pit[0]) & (np.hypot(C[:, 0] - a.pit[1], C[:, 2] - a.pit[2]) > a.pit[3])
    print('pit: drop', int(out.sum()), 'tris below', a.pit[0], 'outside the pit'); f = f[~out]; del C
v[:, 1] -= a.y0

P0, P1, P2 = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
cen = (P0 + P1 + P2) / 3
nrm = np.cross(P1 - P0, P2 - P0)
area = np.linalg.norm(nrm, axis=1) / 2

# 裁剪：去掉过低的几何和四周的零散物件（按面积加权的分位数）
def wpct(x, w, q):
    o = np.argsort(x); c = np.cumsum(w[o]); return x[o][np.searchsorted(c, c[-1] * q / 100)]
keep = (cen[:, 1] > a.floor) & (area > 0)
if a.crop > 0:
    lo = [wpct(cen[keep, i], area[keep], a.crop) for i in (0, 2)]
    hi = [wpct(cen[keep, i], area[keep], 100 - a.crop) for i in (0, 2)]
    pad = [(hi[k] - lo[k]) * 0.03 for k in range(2)]
    keep &= (cen[:, 0] >= lo[0] - pad[0]) & (cen[:, 0] <= hi[0] + pad[0]) & (cen[:, 2] >= lo[1] - pad[1]) & (cen[:, 2] <= hi[1] + pad[1])
f = f[keep]; area = area[keep]; nrm = nrm[keep]
print('triangles kept', len(f), 'of', len(keep))

# 用到的顶点重新编号，再把 xz 中心移到原点
used, inv = np.unique(f.ravel(), return_inverse=True)
v = v[used]; f = inv.reshape(-1, 3)
c = (v.min(0) + v.max(0)) / 2; v[:, 0] -= c[0]; v[:, 2] -= c[2]
mmin, mmax = v.min(0), v.max(0)
if a.route:
    rt = json.load(open(a.route, encoding='utf-8')); rc = rt['center_ue_m']
    pts_r = [[X - rc[0] - c[0], h - a.y0 + 3.0, Y - rc[1] - c[2]] for X, Y, h, *_ in rt['points']]   # 抬高 3 米，不埋进路面
    json.dump({'points': [[round(t, 2) for t in q] for q in pts_r]}, open(a.out + '/route.json', 'w'))
    print('route.json', len(pts_r), 'points')
print('size m', (mmax - mmin).round(1))

# 按面积在三角上均匀撒点；法线取面法线（朝上的一侧）。限密度时先多撒 30%，削掉过密体素后再抽回 count 颗
M = int(a.count * 1.3) if a.cap else a.count
w = area.copy()
if a.flat != 1.0:
    w *= np.where(np.abs(nrm[:, 1]) / (2 * area + 1e-12) > 0.85, a.flat, 1.0)   # 法线接近竖直的就是平面
tri = rng.choice(len(f), M, p=w / w.sum())
r1 = np.sqrt(rng.random(M)); r2 = rng.random(M)
A0, A1, A2 = v[f[tri, 0]], v[f[tri, 1]], v[f[tri, 2]]
pts = (1 - r1)[:, None] * A0 + (r1 * (1 - r2))[:, None] * A1 + (r1 * r2)[:, None] * A2
if a.cap:
    key = np.floor(pts / a.voxel).astype(np.int64)
    _, inv, cnt = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    inv = inv.ravel(); cap = np.percentile(cnt, a.cap)
    keepp = rng.random(M) < np.minimum(1.0, cap / cnt[inv])     # 每个体素按比例丢到 cap 颗左右
    idx = np.flatnonzero(keepp)
    idx = rng.choice(idx, min(a.count, len(idx)), replace=False)
    print('density cap', round(cap, 1), 'per voxel; kept', len(idx))
    pts = pts[idx]; tri = tri[idx]; a.count = len(idx)
n = nrm[tri] / np.linalg.norm(nrm[tri], axis=1, keepdims=True)
n[n[:, 1] < 0] *= -1

# 量化
qmin, qmax = pts.min(0), pts.max(0)
qp = np.round((pts - qmin) / (qmax - qmin) * 65535).astype(np.uint16)
o = n / np.abs(n).sum(1, keepdims=True)                # 八面体编码，y 为主轴（和 holo.js 的解码对应）
x, y, z = o[:, 0].copy(), o[:, 1], o[:, 2].copy()
neg = y < 0
x0 = x.copy()
x[neg] = (1 - np.abs(z[neg])) * np.sign(x0[neg] + (x0[neg] == 0))
z[neg] = (1 - np.abs(x0[neg])) * np.sign(z[neg] + (z[neg] == 0))
qn = np.stack([np.round((x + 1) / 2 * 255), np.round((z + 1) / 2 * 255)], 1).astype(np.uint8)
qs = rng.integers(0, 256, a.count).astype(np.uint8)

R = max(mmax[0] - mmin[0], mmax[2] - mmin[2]) * a.radius
head = b'HHAG' + struct.pack('<II', 1, a.count) + struct.pack('<15f', *qmin, *qmax, *mmin, *mmax, 0.0, 0.0, R) + b'\0' * 8
assert len(head) == 80
with open(a.out + '/grains.bin', 'wb') as fp:
    fp.write(head); fp.write(qp.tobytes()); fp.write(qn.tobytes()); fp.write(qs.tobytes())
print('grains.bin', a.count, 'R', round(R, 1))

# 未压缩的遮挡网格 glb
fo = f if a.occ_ymax is None else f[v[f, 1].max(1) < a.occ_ymax]
pos = v.astype(np.float32); idx = fo.astype(np.uint32)
bin_ = pos.tobytes() + idx.tobytes()
gl = {
    'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
    'meshes': [{'primitives': [{'attributes': {'POSITION': 0}, 'indices': 1}]}],
    'buffers': [{'byteLength': len(bin_)}],
    'bufferViews': [{'buffer': 0, 'byteOffset': 0, 'byteLength': pos.nbytes, 'target': 34962},
                    {'buffer': 0, 'byteOffset': pos.nbytes, 'byteLength': idx.nbytes, 'target': 34963}],
    'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': len(pos), 'type': 'VEC3', 'min': pos.min(0).tolist(), 'max': pos.max(0).tolist()},
                  {'bufferView': 1, 'componentType': 5125, 'count': idx.size, 'type': 'SCALAR'}],
}
js = json.dumps(gl).encode(); js += b' ' * (-len(js) % 4); bin_ += b'\0' * (-len(bin_) % 4)
with open(a.out + '/occluder_raw.glb', 'wb') as fp:
    fp.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
    fp.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(bin_), b'BIN\0') + bin_)
print('occluder_raw.glb', len(fo), 'tris')
