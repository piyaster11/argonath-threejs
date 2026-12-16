
# Argonath statue + pedestal: SDF sculpt -> marching cubes -> decimate -> per-vertex SDF normal / AO / curvature -> compact binary
import numpy as np, numba as nb, math, sys, json, os, time
from skimage.measure import marching_cubes
import pyfqmr
OUT = '/workspace/threejs-argonath/site/assets/mesh'; os.makedirs(OUT, exist_ok=True)

@nb.njit(cache=True, fastmath=True, inline='always')
def hsh(i, j, k, s):
    h = (i * 374761393 + j * 668265263 + k * 1274126177 + s * 1442695041) & 0xffffffff
    h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
    return ((h ^ (h >> 16)) & 0xffffff) / 16777215.0

@nb.njit(cache=True, fastmath=True)
def vn3(x, y, z, s):
    ix = math.floor(x); iy = math.floor(y); iz = math.floor(z)
    fx = x - ix; fy = y - iy; fz = z - iz
    ux = fx * fx * (3 - 2 * fx); uy = fy * fy * (3 - 2 * fy); uz = fz * fz * (3 - 2 * fz)
    ix = int(ix); iy = int(iy); iz = int(iz)
    a = hsh(ix, iy, iz, s); b = hsh(ix + 1, iy, iz, s); c = hsh(ix, iy + 1, iz, s); d = hsh(ix + 1, iy + 1, iz, s)
    e = hsh(ix, iy, iz + 1, s); f = hsh(ix + 1, iy, iz + 1, s); g = hsh(ix, iy + 1, iz + 1, s); h = hsh(ix + 1, iy + 1, iz + 1, s)
    l1 = (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy
    l2 = (e + (f - e) * ux) + ((g + (h - g) * ux) - (e + (f - e) * ux)) * uy
    return l1 + (l2 - l1) * uz

@nb.njit(cache=True, fastmath=True)
def fbm3(x, y, z, s, o):
    t = 0.0; a = 0.5
    for i in range(o):
        t += a * vn3(x, y, z, s + i); x = x * 2.03 + 17.1; y = y * 2.03 + 3.7; z = z * 2.03 + 9.3; a *= 0.5
    return t

@nb.njit(cache=True, fastmath=True, inline='always')
def clamp(x, a, b): return min(max(x, a), b)
@nb.njit(cache=True, fastmath=True, inline='always')
def smin(a, b, k):
    h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return b + (a - b) * h - k * h * (1 - h)
@nb.njit(cache=True, fastmath=True, inline='always')
def smax(a, b, k): return -smin(-a, -b, k)
@nb.njit(cache=True, fastmath=True, inline='always')
def cap(px, py, pz, ax, ay, az, bx, by, bz, r1, r2):
    pax = px - ax; pay = py - ay; paz = pz - az; bax = bx - ax; bay = by - ay; baz = bz - az
    h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0.0, 1.0)
    dx = pax - bax * h; dy = pay - bay * h; dz = paz - baz * h
    return math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * h)
@nb.njit(cache=True, fastmath=True, inline='always')
def ell(px, py, pz, cx, cy, cz, rx, ry, rz):
    x = (px - cx) / rx; y = (py - cy) / ry; z = (pz - cz) / rz
    k0 = math.sqrt(x * x + y * y + z * z); k1 = math.sqrt(x * x / (rx * rx) + y * y / (ry * ry) + z * z / (rz * rz)) + 1e-9
    return k0 * (k0 - 1.0) / k1
@nb.njit(cache=True, fastmath=True, inline='always')
def rbox(px, py, pz, cx, cy, cz, hx, hy, hz, r):
    qx = abs(px - cx) - hx + r; qy = abs(py - cy) - hy + r; qz = abs(pz - cz) - hz + r
    o = math.sqrt(max(qx, 0) ** 2 + max(qy, 0) ** 2 + max(qz, 0) ** 2)
    return o + min(max(qx, max(qy, qz)), 0.0) - r
@nb.njit(cache=True, fastmath=True, inline='always')
def sph(px, py, pz, cx, cy, cz, r): return math.sqrt((px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2) - r

@nb.njit(cache=True, fastmath=True)
def prof(y, ys, vs):
    if y <= ys[0]: return vs[0]
    for i in range(len(ys) - 1):
        if y <= ys[i + 1]:
            t = (y - ys[i]) / (ys[i + 1] - ys[i]); t = t * t * (3 - 2 * t); return vs[i] + (vs[i + 1] - vs[i]) * t
    return vs[-1]

PY_ = np.array([0.0, 1.5, 3.0, 4.2, 5.2, 6.0, 6.55, 6.8])
PRX = np.array([1.62, 1.36, 1.14, 0.98, 1.10, 1.26, 1.24, 0.9])
PRZ = np.array([1.12, 0.92, 0.78, 0.66, 0.74, 0.68, 0.58, 0.4])

@nb.njit(cache=True, fastmath=True)
def statue(x, y, z):
    # ---- robe / cloak body (elliptic lathe with drapery folds)
    rx = prof(y, PY_, PRX); rz = prof(y, PY_, PRZ)
    t = clamp(y / 6.6, 0.0, 1.0)
    if z < 0: rz *= 1.0 + 0.28 * (1.0 - t) ** 1.3          # cape flares out behind
    cz = 0.05 * math.exp(-((y - 5.3) / 0.6) ** 2)
    ang = math.atan2(z - cz, x)
    rn = math.sqrt((x / rx) ** 2 + ((z - cz) / rz) ** 2)
    d = (rn - 1.0) * min(rx, rz)
    famp = 0.17 * (1.0 - t) ** 1.4 + 0.022
    wa = ang + 0.55 * (fbm3(math.cos(ang) * 1.5, y * 0.22, math.sin(ang) * 1.5, 5, 2) - 0.5)
    s1 = math.sin(wa * 6.0 + 0.5 * math.sin(y * 0.35 + ang * 1.5) + 0.3)
    s2 = math.sin(wa * 11.0 + 1.7 + 0.25 * y)
    fa = 0.55 + 0.9 * fbm3(math.cos(ang) * 2.0 + 9.0, y * 0.3, math.sin(ang) * 2.0, 6, 2)
    pinch = 1.0 - 0.75 * math.exp(-((y - 4.3) / 0.5) ** 2)
    fold = 0.7 * (math.sqrt(abs(s1)) - 0.6) + 0.3 * (math.sqrt(abs(s2)) - 0.6)
    d -= famp * fold * fa * pinch
    # front opening seam below the belt and hem lip
    if z > 0 and y < 4.2: d += 0.035 * math.exp(-(x / 0.06) ** 2) * (1.0 - y / 4.2)
    d -= 0.03 * math.exp(-((y - 0.12) / 0.08) ** 2)
    # belt with buckle
    d -= 0.055 * clamp(1.0 - abs(y - 4.3) / 0.13, 0.0, 1.0) ** 0.5
    d = max(d, -y); d = smax(d, y - 6.8, 0.15)
    d = smin(d, rbox(x, y, z, 0.0, 4.3, 0.68, 0.14, 0.12, 0.06, 0.03), 0.03)
    # toes
    d = smin(d, ell(x, y, z, 0.38, 0.1, 1.06, 0.2, 0.14, 0.32), 0.06)
    d = smin(d, ell(x, y, z, -0.38, 0.1, 1.04, 0.2, 0.14, 0.32), 0.06)
    # ---- mantle + pauldrons + neck
    d = smin(d, ell(x, y, z, 0.0, 6.33, 0.0, 1.62, 0.5, 0.84), 0.25)
    d = smin(d, ell(x, y, z, 1.28, 6.42, 0.0, 0.5, 0.44, 0.56), 0.12)
    d = smin(d, ell(x, y, z, -1.28, 6.42, 0.0, 0.5, 0.44, 0.56), 0.12)
    d = smin(d, cap(x, y, z, 0.0, 6.6, 0.0, 0.0, 7.1, 0.05, 0.27, 0.25), 0.1)
    # ---- head + face
    hd = ell(x, y, z, 0.0, 7.45, 0.03, 0.40, 0.52, 0.46)
    hd = smin(hd, ell(x, y, z, 0.0, 7.16, 0.14, 0.31, 0.25, 0.33), 0.08)
    hd = smin(hd, cap(x, y, z, 0.0, 7.53, 0.43, 0.0, 7.30, 0.535, 0.05, 0.085), 0.05)        # nose
    hd = smin(hd, cap(x, y, z, -0.24, 7.585, 0.41, 0.0, 7.545, 0.46, 0.07, 0.06), 0.06)
    hd = smin(hd, cap(x, y, z, 0.24, 7.585, 0.41, 0.0, 7.545, 0.46, 0.07, 0.06), 0.06)   # brow
    hd = smin(hd, sph(x, y, z, 0.2, 7.33, 0.36, 0.12), 0.06)
    hd = smin(hd, sph(x, y, z, -0.2, 7.33, 0.36, 0.12), 0.06)
    hd = smax(hd, -sph(x, y, z, 0.145, 7.47, 0.49, 0.085), 0.03)                          # eye sockets
    hd = smax(hd, -sph(x, y, z, -0.145, 7.47, 0.49, 0.085), 0.03)
    hd = smin(hd, ell(x, y, z, 0.145, 7.458, 0.415, 0.058, 0.03, 0.036), 0.015)
    hd = smin(hd, cap(x, y, z, 0.07, 7.5, 0.47, 0.22, 7.49, 0.435, 0.024, 0.02), 0.02)                              # eyes
    hd = smin(hd, ell(x, y, z, -0.145, 7.458, 0.415, 0.058, 0.03, 0.036), 0.015)
    hd = smin(hd, cap(x, y, z, -0.07, 7.5, 0.47, -0.22, 7.49, 0.435, 0.024, 0.02), 0.02)
    hd = smin(hd, cap(x, y, z, 0.0, 7.275, 0.525, 0.21, 7.17, 0.44, 0.045, 0.035), 0.03)      # moustache
    hd = smin(hd, cap(x, y, z, 0.0, 7.275, 0.525, -0.21, 7.17, 0.44, 0.045, 0.035), 0.03)
    d = smin(d, hd, 0.08)
    # beard: flattened round cone, wavy strands, blends into chest
    bx = x * 0.82
    bd = cap(bx, y, z, 0.0, 7.02, 0.40, 0.0, 5.65, 0.68, 0.24, 0.07) / 1.18
    bd -= 0.03 * (math.sqrt(abs(math.sin(x * 26.0 + 2.2 * math.sin(y * 3.1)))) - 0.5) * clamp((7.2 - y) * 2.0, 0.0, 1.0)
    bd = smin(bd, cap(x, y, z, 0.33, 7.24, 0.26, 0.18, 6.92, 0.42, 0.09, 0.08), 0.06)
    bd = smin(bd, cap(x, y, z, -0.33, 7.24, 0.26, -0.18, 6.92, 0.42, 0.09, 0.08), 0.06)
    d = smin(d, bd, 0.07)
    d = smax(d, -cap(x, y, z, -0.09, 7.215, 0.52, 0.09, 7.215, 0.52, 0.016, 0.016), 0.01)    # mouth
    # ---- helmet / crown of Gondor: shell open at the face, cheek guards, crest band, central spike, sea-bird wings
    hm = ell(x, y, z, 0.0, 7.62, -0.03, 0.53, 0.74, 0.57)
    hm = smax(hm, -rbox(x, y, z, 0.0, 7.2, 0.56, 0.25, 0.33, 0.32, 0.08), 0.04)     # face opening
    hm = smax(hm, 6.98 - y + 0.5 * max(0.0, z) * 0.0, 0.04)
    hm = smax(hm, -(z + 0.62) - 0.0, 0.02)
    # nasal brow band / circlet with raised gem
    q2 = math.sqrt(x * x + (z + 0.03) ** 2)
    band = max(abs(q2 - 0.555) - 0.04, abs(y - 7.66) - 0.07)
    hm = smin(hm, band, 0.03)
    hm = smin(hm, ell(x, y, z, 0.0, 7.68, 0.58, 0.08, 0.1, 0.05), 0.02)
    # crest ridge front-to-back over the top and a raised finial
    cr = max(abs(x) - 0.06 + 0.02 * (y - 8.0), ell(x * 0.0, y, z, 0.0, 7.75, -0.05, 1.0, 0.86, 0.66))
    cr = max(cr, -(y - 7.9))
    hm = smin(hm, cr, 0.04)
    hm = smin(hm, cap(x, y, z, 0.0, 8.3, 0.08, 0.0, 8.72, 0.02, 0.09, 0.03), 0.06)
    # sea-bird wings, feathered, swept up and back
    for sgn in (-1.0, 1.0):
        wx = x * sgn
        for j in range(5):
            a0x = 0.5; a0y = 7.72 - j * 0.05; a0z = 0.05 - j * 0.08
            b0x = 0.66 + j * 0.03; b0y = 8.5 - j * 0.12; b0z = -0.18 - j * 0.12
            fe = cap(wx, y, z, a0x, a0y, a0z, b0x, b0y, b0z, 0.075, 0.025)
            hm = smin(hm, max(fe, abs(wx - (a0x + 0.08)) - 0.05), 0.02)
    d = smin(d, hm, 0.025)
    # ---- raised LEFT arm (+x): palm out, fingers up, hanging sleeve and cloak drape
    d = smin(d, cap(x, y, z, 1.28, 6.35, 0.0, 1.76, 7.45, 0.30, 0.33, 0.28), 0.12)
    d = smin(d, cap(x, y, z, 1.76, 7.45, 0.30, 1.83, 8.85, 0.42, 0.27, 0.17), 0.08)
    sl = cap(x, y, z, 1.8, 8.5, 0.4, 1.72, 7.55, 0.3, 0.25, 0.36)
    sl -= 0.03 * (math.sqrt(abs(math.sin(math.atan2(z - 0.3, x - 1.7) * 6.0 + y * 0.8))) - 0.6)
    d = smin(d, sl, 0.1)
    dr = ell(x, y, z, 1.35, 5.6, 0.0, 0.25, 0.9, 0.5)
    dr -= 0.04 * (math.sqrt(abs(math.sin(z * 14.0 + y * 0.5))) - 0.6)
    d = smin(d, dr, 0.2)
    d = smin(d, rbox(x, y, z, 1.865, 9.1, 0.45, 0.17, 0.22, 0.065, 0.05), 0.07)                 # palm
    fx = (1.758, 1.832, 1.905, 1.978); fl = (0.31, 0.34, 0.31, 0.25)
    for i in range(4):
        x0 = fx[i]; spr = (i - 1.5) * 0.025
        d = smin(d, cap(x, y, z, x0, 9.27, 0.455, x0 + spr, 9.27 + fl[i], 0.47, 0.046, 0.04), 0.02)
    d = smin(d, cap(x, y, z, 1.72, 8.98, 0.47, 1.6, 9.2, 0.52, 0.055, 0.045), 0.04)            # thumb
    d = smin(d, cap(x, y, z, 1.8, 8.8, 0.41, 1.84, 8.95, 0.43, 0.2, 0.19), 0.03)               # bracer
    # ---- right arm (-x): holds the axe
    d = smin(d, cap(x, y, z, -1.28, 6.35, 0.0, -1.5, 5.1, 0.12, 0.33, 0.28), 0.12)
    d = smin(d, cap(x, y, z, -1.5, 5.1, 0.12, -0.98, 4.62, 0.62, 0.26, 0.18), 0.08)
    sl2 = cap(x, y, z, -1.45, 5.05, 0.18, -1.4, 4.1, 0.14, 0.36, 0.45)
    sl2 -= 0.035 * (math.sqrt(abs(math.sin(math.atan2(z - 0.15, x + 1.33) * 6.0 + y * 0.6))) - 0.6)
    d = smin(d, sl2, 0.12)
    d = smin(d, ell(x, y, z, -0.9, 4.62, 0.72, 0.17, 0.2, 0.19), 0.04)                          # fist
    ax = cap(x, y, z, -1.0, 0.9, 0.98, -0.82, 7.25, 0.5, 0.068, 0.062)                           # haft
    blade = ell(x, y, z, -1.16, 6.85, 0.555, 0.34, 0.5, 0.05)
    blade = smax(blade, x + 0.86, 0.02)
    blade = smax(blade, -ell(x, y, z, -1.58, 6.85, 0.555, 0.2, 0.32, 0.2), 0.05)              # bearded crescent
    blade = smin(blade, cap(x, y, z, -0.84, 6.85, 0.53, -0.6, 6.95, 0.52, 0.06, 0.02), 0.02)   # back spike
    ax = smin(ax, blade, 0.03)
    ax = smin(ax, sph(x, y, z, -0.81, 7.3, 0.495, 0.09), 0.02)
    d = min(d, ax)
    return d

@nb.njit(cache=True, fastmath=True)
def statue_w(x, y, z):
    d = statue(x, y, z)
    if d > 0.25: return d
    # weathering: pitting, eroded bites (more near the base), softened edges
    er = 1.0 + 1.5 * clamp(1.0 - y / 3.0, 0.0, 1.0)
    d += 0.010 * (fbm3(x * 7.0, y * 7.0, z * 7.0, 11, 3) - 0.5)
    b = fbm3(x * 2.2, y * 2.2, z * 2.2, 31, 3)
    d += 0.03 * er * max(0.0, b - 0.62) / 0.38
    return d

@nb.njit(cache=True, fastmath=True)
def pedestal(x, y, z, seed):
    # rock outcrop (metres) with strata that overhang, carved plinth on top
    lt = 2.9
    yy = y + 3.0 * (fbm3(x * 0.03, 0.0, z * 0.03, seed, 2) - 0.5) + 0.8 * (fbm3(x * 0.12, 0.0, z * 0.12, seed + 1, 2) - 0.5)
    li = math.floor(yy / lt); f = yy / lt - li
    li = int(li)
    ang = math.atan2(z, x)
    R = 19.5 - 0.12 * y
    R += 9.0 * (fbm3(math.cos(ang) * 1.1 + 5.0, y * 0.035, math.sin(ang) * 1.1, seed + 7, 3) - 0.5)
    R += 1.6 * (hsh(li, 0, 0, seed) - 0.5)
    sec = ang * 1.7 + 0.9 * (fbm3(math.cos(ang) * 2.0, y * 0.03, math.sin(ang) * 2.0, seed + 29, 2) - 0.5)
    si = int(math.floor(sec))
    sf = sec - si
    R += 3.2 * (hsh(si, li // 4, 7, seed) - 0.5)
    R -= 0.8 * math.exp(-((sf - 0.0) / 0.035) ** 2) + 0.8 * math.exp(-((sf - 1.0) / 0.035) ** 2)   # vertical joints
    t = min(max((f - 0.55) / 0.45, 0.0), 1.0)
    R += (0.3 + 1.3 * hsh(li, 3, 1, seed) * hsh(li, si, 2, seed)) * t * t * (3 - 2 * t) - 0.35                                                       # rounded jutting lip at each bed top
    R += 2.2 * (fbm3(x * 0.18, y * 0.1, z * 0.18, seed + 3, 4) - 0.5)
    r = math.sqrt(x * x + z * z)
    d = (r - R) * 0.8
    top = 11.5 + 1.2 * (fbm3(x * 0.08, 0.0, z * 0.08, seed + 9, 3) - 0.5)
    d = smax(d, y - top, 1.0)
    # vertical joints / cracks
    # plinth: two tiers of dressed stone, chipped
    pl = rbox(x, y, z, 0.0, top + 1.6, 0.0, 12.8, 2.0, 9.6, 0.25)
    pl = min(pl, rbox(x, y, z, 0.0, top + 4.2, 0.0, 11.6, 0.8, 8.6, 0.15))
    pl += 0.35 * max(0.0, fbm3(x * 0.35, y * 0.35, z * 0.35, seed + 17, 3) - 0.58) / 0.42
    pl += 0.03 * (fbm3(x * 2.0, y * 2.0, z * 2.0, seed + 19, 2) - 0.5)
    d = smin(d, pl, 0.4)
    d += 0.06 * (fbm3(x * 1.5, y * 1.5, z * 1.5, seed + 23, 3) - 0.5)
    return d

@nb.njit(parallel=True, cache=True, fastmath=True)
def grid(kind, seed, x0, y0, z0, h, nx, ny, nz):
    out = np.empty((nx, ny, nz), np.float32)
    for i in nb.prange(nx):
        x = x0 + i * h
        for j in range(ny):
            y = y0 + j * h
            for k in range(nz):
                z = z0 + k * h
                out[i, j, k] = statue_w(x, y, z) if kind == 0 else pedestal(x, y, z, seed)
    return out

@nb.njit(parallel=True, cache=True, fastmath=True)
def attribs(kind, seed, V, eps, aoStep):
    n = V.shape[0]; N = np.empty((n, 3), np.float32); A = np.empty((n, 2), np.float32)
    for i in nb.prange(n):
        x = V[i, 0]; y = V[i, 1]; z = V[i, 2]
        def f(a, b, c):
            return statue_w(a, b, c) if kind == 0 else pedestal(a, b, c, seed)
        gx = f(x + eps, y, z) - f(x - eps, y, z); gy = f(x, y + eps, z) - f(x, y - eps, z); gz = f(x, y, z + eps) - f(x, y, z - eps)
        l = math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-12
        nx = gx / l; ny = gy / l; nz = gz / l
        N[i, 0] = nx; N[i, 1] = ny; N[i, 2] = nz
        occ = 0.0; w = 1.0
        for k in range(1, 6):
            hh = aoStep * k * k * 0.5
            occ += w * max(0.0, hh - f(x + nx * hh, y + ny * hh, z + nz * hh)) / hh; w *= 0.7
        A[i, 0] = max(0.0, 1.0 - occ * 0.55)
        e2 = eps * 3.0; c0 = f(x, y, z)
        lap = (f(x + e2, y, z) + f(x - e2, y, z) + f(x, y + e2, z) + f(x, y - e2, z) + f(x, y, z + e2) + f(x, y, z - e2) - 6.0 * c0) / (e2 * e2)
        A[i, 1] = lap
    return N, A

def build(name, kind, seed, lo, hi, h, targets, eps, aoStep, curvScale):
    t0 = time.time()
    nx, ny, nz = [int(math.ceil((hi[i] - lo[i]) / h)) + 1 for i in range(3)]
    G = grid(kind, seed, lo[0], lo[1], lo[2], h, nx, ny, nz)
    print(name, 'grid', (nx, ny, nz), '%.1fs' % (time.time() - t0)); sys.stdout.flush()
    v, f, _, _ = marching_cubes(G, 0.0, spacing=(h, h, h)); del G
    v = v + np.array(lo, np.float32)
    print(name, 'mc', len(v), len(f), '%.1fs' % (time.time() - t0)); sys.stdout.flush()
    meta = {}
    for tag, tgt in targets:
        s = pyfqmr.Simplify(); s.setMesh(v.astype(np.float64), f.astype(np.int32))
        s.simplify_mesh(target_count=tgt, aggressiveness=5, preserve_border=True, verbose=0)
        V, F, _ = s.getMesh(); V = V.astype(np.float32); F = F.astype(np.uint32)
        pass
        N, A = attribs(kind, seed, V, eps, aoStep)
        bmin = V.min(0); bmax = V.max(0); sc = (bmax - bmin)
        Q = np.round((V - bmin) / sc * 65535).astype(np.uint16)
        Nq = np.round(N * 127).astype(np.int8)
        ao = np.clip(A[:, 0], 0, 1); cv = np.clip(0.5 + A[:, 1] * curvScale, 0, 1)
        Aq = np.stack([np.round(ao * 255), np.round(cv * 255)], 1).astype(np.uint8)
        fn = '%s_%s.bin' % (name, tag)
        with open(OUT + '/' + fn, 'wb') as fh:
            fh.write(Q.tobytes()); fh.write(Nq.tobytes()); fh.write(Aq.tobytes()); fh.write(F.tobytes())
        meta[tag] = dict(file=fn, nv=int(len(V)), nf=int(len(F)), bmin=bmin.tolist(), bmax=bmax.tolist())
        print(name, tag, len(V), len(F), 'ao mean %.2f curv mean %.2f' % (ao.mean(), cv.mean()), os.path.getsize(OUT + '/' + fn) // 1024, 'KB', '%.1fs' % (time.time() - t0)); sys.stdout.flush()
    return meta

if __name__ == '__main__':
    which = sys.argv[1] if len(sys.argv) > 1 else 'all'
    H = float(sys.argv[2]) if len(sys.argv) > 2 else 0.022
    M = {}
    mp = OUT + '/meshes.json'
    if os.path.exists(mp): M = json.load(open(mp))
    if which in ('all', 'statue'):
        M['statue'] = build('statue', 0, 0, (-1.95, -0.06, -1.62), (2.3, 9.05 + 0.15 + 1.3, 1.42), H, [('hi', 420000), ('lo', 90000)], 0.006, 0.05, 0.004)
    if which in ('all', 'ped'):
        M['pedA'] = build('pedA', 1, 101, (-28.0, -14.0, -26.0), (28.0, 18.5, 26.0), 0.3, [('hi', 160000), ('lo', 40000)], 0.08, 1.2, 0.08)
        M['pedB'] = build('pedB', 1, 202, (-28.0, -14.0, -26.0), (28.0, 18.5, 26.0), 0.3, [('hi', 160000), ('lo', 40000)], 0.08, 1.2, 0.08)
    json.dump(M, open(mp, 'w'), indent=1)
