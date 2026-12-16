// The Argonath (Pillars of the Kings) — a sail-through, fully procedural three.js fan tribute.
// Fan-made tribute, not affiliated with the Tolkien Estate, Middle-earth Enterprises or Warner Bros.
// All geometry is procedural (this repo, MIT): statues + pedestals are SDF sculpts meshed offline (work/sculpt.py). Sky + textures are CC0 (Poly Haven, ambientCG) — see CREDITS.md.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const Q = new URLSearchParams(location.search);
const CAPTURE = Q.has('capture');
const CLEAN = CAPTURE || Q.has('clean');
const TOUCH = matchMedia('(pointer:coarse)').matches;
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
let rng = mulberry32(3019); // Third Age 3019: the Fellowship passes the Gates of Argonath
const rr = (a, b) => a + (b - a) * rng();
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const loadEl = document.getElementById('loading');
const status = (s) => { if (loadEl) loadEl.textContent = s; console.log('[stage] ' + s + ' ' + performance.now().toFixed(0)); if (Q.has('dbg')) { try { const x = new XMLHttpRequest(); x.open('GET', '/__log?' + encodeURIComponent(s + ' ' + performance.now().toFixed(0)), false); x.send(); } catch (e) {} } };

// ---------------------------------------------------------------- quality tiers
const TIERS = {
  low:   { sm: 2048, msaa: 0, ao: 0,  vol: 8,  rays: 0,  refl: 0,    sky: 'sky4k', sh: 260, statue: 'lo', ped: 'lo', ds: 3.2, nv: 110, flora: 0.3, mist: 0.45, birds: 10 },
  med:   { sm: 4096, msaa: 4, ao: 8,  vol: 16, rays: 32, refl: 0.5,  sky: 'sky8k', sh: 320, statue: 'hi', ped: 'hi', ds: 2.0, nv: 150, flora: 0.6, mist: 0.75, birds: 16 },
  high:  { sm: 4096, msaa: 4, ao: 12, vol: 24, rays: 48, refl: 0.75, sky: 'sky8k', sh: 360, statue: 'hi', ped: 'hi', ds: 1.5, nv: 190, flora: 0.85, mist: 1, birds: 22 },
  ultra: { sm: 8192, msaa: 8, ao: 16, vol: 36, rays: 80, refl: 1,    sky: 'sky8k', sh: 420, statue: 'hi', ped: 'hi', ds: 1.1, nv: 240, flora: 1, mist: 1, birds: 28 },
};
const QNAME = Q.get('q');
const TIER = TIERS[QNAME] ? QNAME : (CAPTURE ? 'ultra' : (TOUCH ? 'low' : 'med'));
const QT = TIERS[TIER];

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
renderer.setClearColor(0x000000, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = Number(Q.get('exp') ?? 0.72);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 30000);

// Sky: Poly Haven "kloofendal_48d_partly_cloudy_puresky" (CC0). Its sun (u = 0.5952) is clamped out of the JPG and re-drawn
// analytically, so the light can sit where the reference has it: behind the boat's right shoulder, lighting the kings' faces.
const SUN_EL = THREE.MathUtils.degToRad(Number(Q.get('el') ?? 38));
const SUN_AZ = Math.atan2(0.62, 0.66) + Number(Q.get('az') ?? 0);
const sunDir = new THREE.Vector3(Math.cos(SUN_EL) * Math.cos(SUN_AZ), Math.sin(SUN_EL), Math.cos(SUN_EL) * Math.sin(SUN_AZ)).normalize();
const SUN_COL = new THREE.Color(1.0, 0.88, 0.72); // warm-but-daylight, mid-afternoon

// ---------------------------------------------------------------- assets
const texLoader = new THREE.TextureLoader();
const MAXANI = renderer.capabilities.getMaxAnisotropy();
function loadTex(url, { srgb = true, repeat = true, aniso = 8 } = {}) {
  return texLoader.loadAsync(url).then(t => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(aniso, MAXANI);
    return t;
  });
}
status('THE RIVER CARRIES YOU SOUTH TOWARD THE GATES…');
const TEXN = ['cliff', 'statue', 'mossrock', 'moss', 'grass'];
const texList = await Promise.all([
  loadTex('assets/sky/' + QT.sky + '.jpg', { srgb: false, repeat: false, aniso: 4 }),
  ...TEXN.flatMap(n => [loadTex('assets/tex/' + n + '_c.jpg'), loadTex('assets/tex/' + n + '_n.jpg', { srgb: false })]),
]);
const skyTex = texList[0];
const TX = {}; TEXN.forEach((n, i) => { TX[n] = texList[1 + i * 2]; TX[n + 'N'] = texList[2 + i * 2]; });
skyTex.wrapS = THREE.RepeatWrapping; skyTex.wrapT = THREE.ClampToEdgeWrapping;
skyTex.minFilter = THREE.LinearMipmapLinearFilter; skyTex.generateMipmaps = true;

// Sky stored as Reinhard-encoded JPG (e = x / (1 + x), linear HDR x): small, keeps highlights.
const SKY_GLSL = `
uniform sampler2D uSky; uniform float uSkyRot, uSkyGain; uniform vec3 uSunDirW;
vec3 skyDecode(vec3 e){ e = min(e, vec3(0.985)); return e / (1.0 - e); }
vec2 skyUV(vec3 d){
  float u = atan(d.z, d.x) * 0.15915494 + 0.5 + uSkyRot;
  float el = asin(clamp(d.y, -1.0, 1.0)) * 57.29578;
  return vec2(u, clamp((el + 4.0) / 94.0, 0.003, 0.997));
}
vec3 skyWarm(vec3 c, vec3 d){ float mu = max(dot(d, uSunDirW), 0.0); return c * mix(vec3(1.0), vec3(1.12, 1.03, 0.9), pow(mu, 4.0) * 0.5) * uSkyGain; }
vec3 skyAt(vec3 d){
  d = normalize(d); vec2 uv = skyUV(d);
  vec2 uvb = vec2(fract(uv.x + 0.5) - 0.5, uv.y);
  vec2 dx = dFdx(uv), dy = dFdy(uv), dxb = dFdx(uvb), dyb = dFdy(uvb);
  if (dot(dxb, dxb) + dot(dyb, dyb) < dot(dx, dx) + dot(dy, dy)) { dx = dxb; dy = dyb; }
  return skyWarm(skyDecode(textureGrad(uSky, uv, dx, dy).rgb), d);
}
vec3 skyAtLod(vec3 d, float lod){ d = normalize(d); return skyWarm(skyDecode(textureLod(uSky, skyUV(d), lod).rgb), d); }
`;
const skyU = {
  uSky: { value: skyTex }, uSkyGain: { value: Number(Q.get('sky') ?? 1.0) }, uSunDirW: { value: sunDir },
  uSkyRot: { value: 0.5952 - (Math.atan2(sunDir.z, sunDir.x) / (2 * Math.PI) + 0.5) },
  uSunCol: { value: new THREE.Vector3(SUN_COL.r, SUN_COL.g, SUN_COL.b) },
};
function skyMaterial(disc) {
  return new THREE.ShaderMaterial({
    uniforms: { ...skyU, uSunDisc: { value: disc } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: SKY_GLSL + `
      uniform float uSunDisc; uniform vec3 uSunCol; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); vec3 c = skyAt(d);
        float mu = dot(d, uSunDirW);
        c += uSunCol * (smoothstep(0.99996, 0.999985, mu) * 600.0 + pow(max(mu, 0.0), 1800.0) * 14.0 + pow(max(mu, 0.0), 120.0) * 0.6) * uSunDisc;
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
}
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 96, 48), skyMaterial(1));
skyMesh.renderOrder = -1000; skyMesh.frustumCulled = false;
scene.add(skyMesh);

const pmrem = new THREE.PMREMGenerator(renderer);
{
  const envScene = new THREE.Scene();
  const s2 = new THREE.Mesh(new THREE.SphereGeometry(500, 64, 32), skyMaterial(0)); s2.renderOrder = -1;
  envScene.add(s2);
  // lower hemisphere: dark warm forest/rock bounce so the IBL doesn't light things from below with sky blue
  const g = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16, 0, Math.PI * 2, Math.PI / 2 + 0.01, Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.11, 0.10), side: THREE.BackSide }));
  envScene.add(g);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = Number(Q.get('env') ?? 0.85);
}

const sun = new THREE.DirectionalLight(SUN_COL, Number(Q.get('sun') ?? 4.6));
sun.castShadow = true;
const SMS = Math.min(Number(Q.get('sm') ?? QT.sm), renderer.capabilities.maxTextureSize); sun.shadow.mapSize.set(SMS, SMS);
const SH = Number(Q.get('shd') ?? QT.sh);
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 3000 });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.12;
scene.add(sun, sun.target);

const U = {
  uTime: { value: 0 },
  uWindDir: { value: new THREE.Vector2(0.3, 0.95).normalize() },
  uWind: { value: 1.0 },
  uSunView: { value: new THREE.Vector3() },
  uSunCol: { value: new THREE.Vector3(SUN_COL.r, SUN_COL.g, SUN_COL.b) },
  uTerrSh: { value: null },          // horizon map: height below which a point is in terrain (cliff) shadow
  uTB: { value: new THREE.Vector4() },
};

// ---------------------------------------------------------------- shared shader hooks
const GLSL_NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;
const TERR_SUN_GLSL = `
float terrSun(vec3 p){ return 1.0; }
`;
const TRI_GLSL = `
vec3 triW(vec3 n, float k){ vec3 w = pow(abs(n), vec3(k)); return w / (w.x + w.y + w.z); }
vec4 triTex(sampler2D t, vec3 p, vec3 w, float s){ return texture2D(t, p.zy * s) * w.x + texture2D(t, p.xz * s) * w.y + texture2D(t, p.xy * s) * w.z; }
vec3 triNrm(sampler2D t, vec3 p, vec3 n, vec3 w, float s, float k){
  vec3 tx = texture2D(t, p.zy * s).xyz * 2.0 - 1.0, ty = texture2D(t, p.xz * s).xyz * 2.0 - 1.0, tz = texture2D(t, p.xy * s).xyz * 2.0 - 1.0;
  tx.xy *= k; ty.xy *= k; tz.xy *= k;
  vec3 sg = sign(n); tx.x *= sg.x; ty.x *= sg.y; tz.x *= -sg.z;
  tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x); ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y); tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
  return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
}
`;
const RD = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
function litChunk(extra) {
  const L0 = THREE.ShaderChunk.lights_fragment_begin;
  const i = L0.indexOf('NUM_DIR_LIGHTS > 0'); const j = L0.indexOf(RD, i);
  return L0.slice(0, j) + 'directLight.color *= terrSun(vWPos);\n' + (extra || '') + L0.slice(j);
}
// Leaf transmission: inside the light loop, so it only appears where the sun really reaches (shadow map + cliff shadows).
const LEAF_LIGHT = `
 { float bk = max(-dot(geometryNormal, directLight.direction), 0.0); float fw = pow(max(dot(-geometryViewDir, directLight.direction), 0.0), 5.0);
   reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3(1.1, 0.95, 0.55) * uTransl * (0.45 * bk + 1.6 * fw + 0.25 * fw * bk); }
`;
// M(): every lit material goes through this — world position varying, cliff-shadow term, optional triplanar / leaf / extra code.
function M(mat, o = {}) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    sh.uniforms.uTime = U.uTime;
    let vs = sh.vertexShader, fs = sh.fragmentShader;
    vs = vs.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;\n' + (o.vsHead || ''))
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      { vec4 wq = vec4(transformed, 1.0); vec3 wn = objectNormal;
      #ifdef USE_INSTANCING
        wq = instanceMatrix * wq; wn = mat3(instanceMatrix) * wn;
      #endif
        vWPos = (modelMatrix * wq).xyz; vWNrm = normalize(mat3(modelMatrix) * wn); }
      ` + (o.vsTail || ''));
    fs = fs.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform float uTime;\n' + GLSL_NOISE + TERR_SUN_GLSL + TRI_GLSL + (o.leaf ? 'uniform float uTransl;\n' : '') + (o.fsHead || ''))
      .replace('#include <lights_fragment_begin>', litChunk(o.leaf ? LEAF_LIGHT : ''));
    if (o.leaf) {
      sh.uniforms.uTransl = { value: o.leaf };
      fs = fs.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'));
    }
    if (o.map) fs = fs.replace('#include <map_fragment>', o.map);
    if (o.normal) fs = fs.replace('#include <normal_fragment_maps>', o.normal);
    if (o.rough) fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + o.rough);
    if (o.metal) fs = fs.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + o.metal);
    if (o.post) fs = fs.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + o.post);
    if (o.uniforms) Object.assign(sh.uniforms, o.uniforms);
    sh.vertexShader = vs; sh.fragmentShader = fs;
    if (prev) prev(sh, r);
  };
  const key = o.key || ('m' + Math.random().toString(36).slice(2, 8));
  mat.customProgramCacheKey = () => key;
  return mat;
}
// Per-mip alpha rescale + derivative-sharpened alpha: foliage keeps its coverage at every LOD and doesn't shimmer.
const ALPHA_KEEP = `
#ifdef USE_MAP
 { vec2 tsz = vec2(textureSize(map, 0)); vec2 ddx = dFdx(vMapUv * tsz), ddy = dFdy(vMapUv * tsz);
   float ml = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy))));
   diffuseColor.a *= 1.0 + ml * 0.28;
   #ifdef ALPHA_TO_COVERAGE
   diffuseColor.a = clamp((diffuseColor.a - 0.5) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
   #endif
 }
#endif
`;
function canvasTex(w, h, draw, { srgb = true, repeat = false, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(aniso, MAXANI);
  return t;
}

// ---------------------------------------------------------------- JS noise
function h2(i, j) { let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = h2(ix, iy), b = h2(ix + 1, iy), c = h2(ix, iy + 1), d = h2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm2(x, y, o = 4) { let s = 0, a = 0.5, n = 0; for (let i = 0; i < o; i++) { s += a * vn2(x, y); n += a; x = x * 2.03 + 17.1; y = y * 2.03 + 5.3; a *= 0.5; } return s / n; }

// ---------------------------------------------------------------- world layout: the Anduin gorge at the Gates of Argonath
// River runs along -z (the boat drifts south with the current). The gates stand at z = 0, the gorge narrows behind them and
// ends in a basin under the falls at z ~ -600..-712.
const WATER_Y = 0;
const STATUE_X = 64, STATUE_S = 8.0, PED_S = 1.25, Z_END = -600, WB = 112, Z_UP = 1900;
function riverX(z) { return 30 * ss(140, 900, z) - 16 * ss(-150, -560, z); }
function halfW(z) { return z >= 0 ? lerp(80, 140, ss(80, 700, z)) + 90 * ss(1000, 1800, z) : lerp(80, 64, ss(-20, -260, z)) + 48 * ss(-360, -600, z); }
function wallH(z) { return z >= 0 ? lerp(46, 32, ss(150, 900, z)) - 12 * ss(1000, 1700, z) : lerp(50, 112, ss(-40, -380, z)) + 30 * ss(-560, -700, z); }

// one continuous U-shaped bank: left bank downstream, around the basin, right bank back upstream
const PATH = [];
{
  const ds = QT.ds;
  for (let z = Z_UP; z > Z_END; z -= (z > 950 ? ds * 3 : ds)) PATH.push({ x: riverX(z) - halfW(z), z, zr: z });
  const xc = riverX(Z_END), na = Math.ceil(Math.PI * WB / ds);
  for (let i = 0; i <= na; i++) { const th = Math.PI + Math.PI * i / na; PATH.push({ x: xc + WB * Math.cos(th), z: Z_END + WB * Math.sin(th), zr: Z_END + WB * Math.sin(th) }); }
  for (let z = Z_END + ds; z <= Z_UP; z += (z > 950 ? ds * 3 : ds)) PATH.push({ x: riverX(z) + halfW(z), z, zr: z });
  let s = 0;
  for (let i = 0; i < PATH.length; i++) {
    const a = PATH[Math.max(0, i - 1)], b = PATH[Math.min(PATH.length - 1, i + 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    PATH[i].nx = tz; PATH[i].nz = -tx;
    if (i) s += Math.hypot(PATH[i].x - PATH[i - 1].x, PATH[i].z - PATH[i - 1].z);
    PATH[i].s = s; PATH[i].h = wallH(PATH[i].zr);
  }
}
// horizontal offset of the cliff face (away from the river) at arc length s, height y: leaning, buttressed, jointed,
// bedded strata whose tops jut out -> real overhangs and grassy ledges.
function wallOff(s, y, H) {
  const yy = y + 5 * (fbm2(s * 0.004, 1.3, 2) - 0.5) + 1.6 * (fbm2(s * 0.02, 7.7, 2) - 0.5) + s * 0.004;
  const yb = yy + 1.3 * Math.sin(yy * 0.37 + s * 0.002) + 0.9 * Math.sin(yy * 0.93 + 1.7);   // beds of uneven thickness
  const lt = 3.3, li = Math.floor(yb / lt), f = yb / lt - li;
  let o = 0.08 * Math.max(y, 0) + 0.0009 * Math.max(y, 0) ** 2;
  o += 18 * (fbm2(s * 0.0055, y * 0.005 + 3.1, 3) - 0.5);
  o += 5.5 * (fbm2(s * 0.028, y * 0.018 + 9.2, 3) - 0.5);
  const sec = s / 21 + 0.9 * fbm2(s * 0.01, y * 0.01, 2), si = Math.floor(sec), sf = sec - si;
  o += 5.0 * (h2(si, li >> 2) - 0.5) + 2.5 * (h2(si, li >> 1) - 0.5);
  o += 0.9 * (Math.exp(-((sf / 0.035) ** 2)) + Math.exp(-(((sf - 1) / 0.035) ** 2)));
  const t = ss(0.45, 1.0, f), jut = 0.3 + 3.2 * h2(li, 11) * h2(si, li + 5);
  o -= jut * t;
  o += 1.8 * h2(li, 23) * h2(li, 29);                                   // soft beds weather back
  o += 14 * Math.pow(Math.max(0, fbm2(s * 0.009, 2.2, 3) - 0.55) / 0.45, 1.4) * ss(-10, 30, y); // gullies
  o += 9 * (fbm2(s * 0.016, y * 0.0035 + 6.0, 2) - 0.5);                // buttresses
  o += 2.4 * (fbm2(s * 0.11, y * 0.085, 3) - 0.5) + 0.8 * (fbm2(s * 0.4, y * 0.3, 2) - 0.5);
  const r = H - y; if (r < 7) o += (7 - r) ** 2 * 0.13;
  return o;
}
function hillsAt(x, z, d) {
  return 2.5 * (fbm2(x * 0.02, z * 0.02, 3) - 0.5) + 6 * (fbm2(x * 0.004 + 2, z * 0.004, 3) - 0.5) + 0.03 * d
    + ss(15, 160, d) * 34 * (fbm2(x * 0.006 + 7, z * 0.006, 3) - 0.35)
    + ss(260, 1500, d) * (60 + 520 * Math.pow(fbm2(x * 0.0013 + 3, z * 0.0013 + 1, 5), 1.6));
}
const RIM_D = [1.2, 3, 6, 10, 16, 25, 38, 55, 80, 115, 165, 240, 350, 520, 760, 1100, 1600, 2300, 3300];
let wallGeo, wallMesh;
const shoreLine = [];
{
  const NV = QT.nv, NR = RIM_D.length, rows = NV + NR, cols = PATH.length;
  const pos = new Float32Array(rows * cols * 3), aW = new Float32Array(rows * cols);
  for (let c = 0; c < cols; c++) {
    const P = PATH[c], H = P.h + 6 * (fbm2(P.s * 0.01, 4.4, 2) - 0.5);
    let oTop = 0;
    for (let j = 0; j < NV; j++) {
      const v = j / (NV - 1);
      const yy = -16 + (H + 16) * v;
      const o = wallOff(P.s, yy, H);
      if (j === NV - 1) oTop = o;
      const k = (j * cols + c) * 3;
      pos[k] = P.x + P.nx * o; pos[k + 1] = yy; pos[k + 2] = P.z + P.nz * o;
      aW[j * cols + c] = 0;
    }
    { const o0 = wallOff(P.s, 0.3, H); shoreLine.push([P.x + P.nx * o0, P.z + P.nz * o0]); }
    for (let r = 0; r < NR; r++) {
      const d = RIM_D[r], x = P.x + P.nx * (oTop + d), z = P.z + P.nz * (oTop + d);
      const k = ((NV + r) * cols + c) * 3;
      pos[k] = x; pos[k + 1] = H + 0.6 * Math.min(d, 8) ** 0.5 + hillsAt(x, z, d); pos[k + 2] = z;
      aW[(NV + r) * cols + c] = 1;
    }
  }
  const idx = new Uint32Array((rows - 1) * (cols - 1) * 6); let q = 0;
  for (let j = 0; j < rows - 1; j++) for (let c = 0; c < cols - 1; c++) {
    const a = j * cols + c, b = a + 1, d = a + cols, e = d + 1;
    idx[q++] = a; idx[q++] = b; idx[q++] = d; idx[q++] = b; idx[q++] = e; idx[q++] = d;
  }
  wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  wallGeo.setAttribute('aTop', new THREE.BufferAttribute(aW, 1));
  wallGeo.setIndex(new THREE.BufferAttribute(idx, 1));
  wallGeo.computeVertexNormals();
  wallGeo.computeBoundingSphere();
}

// ---------------------------------------------------------------- weathered stone material (cliffs, pedestals, statues)
// triplanar CC0 PBR rock + macro variation + baked SDF AO / curvature (statues) + moss, lichen, water stains, wet waterline
const STONE_FS = `
uniform sampler2D tA, tAN, tMoss, tMossN, tGrass, tGrassN, tMR; uniform float uSA, uSB, uKind; varying vec2 vAoc; varying float vTop;
vec3 gN; float gAO, gWet, gRough;
`;
const STONE_MAP = `
  {
    vec3 P = vWPos; vec3 n = normalize(vWNrm); vec3 w = triW(n, 5.0);
    float macro = fbm(P.xz * 0.004 + P.y * 0.003) ;
    float bandN = vnoise(vec2((P.y + 7.0 * fbm(P.xz * 0.004)) * 0.31, 0.5 + floor((P.x + P.z) * 0.004)));
    float m2 = fbm(P.xy * 0.03 + P.zx * 0.021 + 3.0);
    vec3 cA = triTex(tA, P, w, uSA).rgb, cB = triTex(tA, P + 31.7, w, uSB).rgb;
    vec3 col = mix(cA, cB, 0.42);
    float ao = 1.0, cv = 0.5;
    if (uKind > 1.5) { ao = vAoc.x; cv = vAoc.y; }
    // tint: statues pale weathered granite, cliffs grey-brown sandstone-ish strata
    vec3 tint = uKind > 1.5 ? vec3(1.02, 0.99, 0.93) : vec3(1.0, 0.95, 0.86);
    col *= tint * (0.82 + 0.36 * macro) * (0.9 + 0.2 * m2);
    col = mix(col, col * vec3(1.06, 0.98, 0.86), smoothstep(0.55, 0.8, m2) * 0.6);
    if (uKind < 1.5) { col *= mix(vec3(1.0), vec3(0.78, 0.72, 0.64), smoothstep(0.35, 0.8, bandN)); col = mix(col, triTex(tMR, P, w, 0.09).rgb * vec3(0.8, 0.82, 0.78), smoothstep(0.6, 0.8, fbm(P.xz * 0.02 + P.y * 0.03 + 9.0)) * 0.5 * (1.0 - abs(n.y))); }
    // undersides of jutting beds see little sky; bed tops catch light
    if (uKind < 1.5) { col *= mix(1.0, 0.42, smoothstep(0.0, -0.55, n.y)); col *= 1.0 + 0.12 * smoothstep(0.3, 0.7, n.y); }
    // grime in concavities, worn bright edges, chipped highlights
    col *= mix(0.62, 1.0, smoothstep(0.32, 0.52, cv));
    col *= 1.0 + 0.22 * smoothstep(0.56, 0.8, cv);
    // vertical water stains / runoff streaks (stronger under overhangs and near ledges)
    float st = fbm(vec2(P.x * 0.55 + P.z * 0.55, P.y * 0.035));
    float st2 = vnoise(vec2(P.x * 2.3 + P.z * 2.3, P.y * 0.12));
    float streak = smoothstep(0.52, 0.72, st) * (0.55 + 0.45 * st2) * (1.0 - abs(n.y));
    col = mix(col, col * vec3(0.52, 0.5, 0.44), streak * 0.65);
    // lichen: pale crusts + ochre blotches
    float lp = fbm(P.xy * 0.45 + P.zz * 0.37 + 11.0);
    col = mix(col, col * vec3(1.25, 1.24, 1.12), smoothstep(0.64, 0.7, lp) * 0.5);
    col = mix(col, vec3(0.55, 0.47, 0.25), smoothstep(0.7, 0.74, fbm(P.zy * 0.8 + P.xx * 0.6 + 4.0)) * 0.5);
    // moss in crevices and on upward faces
    float mn = fbm(P.xz * 0.25 + P.y * 0.2);
    float moss = smoothstep(0.45, 0.85, n.y * 0.9 + (0.5 - cv) * 1.6 + (mn - 0.5) * 1.2 + (uKind > 1.5 ? -0.45 : 0.05));
    vec3 mc = triTex(tMoss, P, w, 0.35).rgb * vec3(0.8, 0.95, 0.65);
    col = mix(col, mc, moss * 0.85);
    // grass on cliff tops and broad ledges
    float grass = 0.0;
    if (uKind < 0.5) {
      grass = smoothstep(0.7, 0.88, n.y + (mn - 0.5) * 0.35) * smoothstep(1.0, 4.0, P.y);
      grass = max(grass, vTop * smoothstep(0.35, 0.6, n.y + (mn - 0.5) * 0.3));
      vec3 gc = triTex(tGrass, P, w, 0.12).rgb * mix(vec3(0.62, 0.7, 0.42), vec3(0.78, 0.72, 0.45), smoothstep(0.35, 0.7, macro));
      gc = mix(gc, gc * vec3(0.8, 0.72, 0.55), smoothstep(0.5, 0.8, fbm(P.xz * 0.012 + 4.0)) * 0.7);
      grass *= 1.0 - smoothstep(180.0, 420.0, P.y + 120.0 * (fbm(P.xz * 0.003) - 0.5)) * 0.85;
      col = mix(col, gc, grass);
    }
    // wet, algae-dark waterline
    float wl = 1.6 + 1.4 * fbm(P.xz * 0.09);
    gWet = 1.0 - smoothstep(wl - 0.8, wl + 0.6, P.y);
    col = mix(col, col * vec3(0.32, 0.36, 0.3), gWet * 0.85);
    col = mix(col, col * vec3(0.55, 0.58, 0.5), (1.0 - smoothstep(wl, wl + 6.0, P.y)) * 0.35);
    diffuseColor.rgb = col;
    gAO = ao;
    gRough = mix(0.88, 0.97, moss + grass) - gWet * 0.5;
    vec3 nA = triNrm(tAN, P, n, w, uSA, 1.0), nB = triNrm(tAN, P + 31.7, n, w, uSB, 1.2);
    gN = normalize(mix(nA, nB, 0.5));
    gN = normalize(mix(gN, triNrm(tMossN, P, n, w, 0.35, 1.0), moss * 0.7));
    if (uKind < 0.5) gN = normalize(mix(gN, triNrm(tGrassN, P, n, w, 0.12, 0.8), grass));
  }
`;
function stoneMat(kind, sA, sB) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, envMapIntensity: 1.0 });
  const isStatue = kind > 1.5;
  return M(m, {
    key: 'stone' + kind,
    vsHead: 'attribute vec2 aoc; attribute float aTop; varying vec2 vAoc; varying float vTop;\n',
    vsTail: (isStatue ? 'vAoc = aoc;' : 'vAoc = vec2(1.0, 0.5);') + (kind < 0.5 ? 'vTop = aTop;' : 'vTop = 0.0;'),
    fsHead: STONE_FS,
    uniforms: {
      tA: { value: isStatue ? TX.statue : TX.cliff }, tAN: { value: isStatue ? TX.statueN : TX.cliffN },
      tMoss: { value: TX.moss }, tMossN: { value: TX.mossN }, tGrass: { value: TX.grass }, tGrassN: { value: TX.grassN }, tMR: { value: TX.mossrock },
      uSA: { value: sA }, uSB: { value: sB }, uKind: { value: kind },
    },
    map: STONE_MAP,
    normal: 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);',
    rough: 'roughnessFactor = gRough;',
    post: 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO * gAO; reflectedLight.directDiffuse *= mix(1.0, gAO, 0.35);',
  });
}
const cliffMat = stoneMat(0, 1 / 9, 1 / 2.6);
const pedMat = stoneMat(1, 1 / 8, 1 / 2.2);
const statueMat = stoneMat(2, 1 / 6, 1 / 1.6);
wallMesh = new THREE.Mesh(wallGeo, cliffMat); wallMesh.castShadow = true; wallMesh.receiveShadow = true; scene.add(wallMesh);

// ---------------------------------------------------------------- the kings + their rock pedestals (SDF sculpts, see work/sculpt.py)
status('RAISING THE PILLARS OF THE KINGS…');
const MESHES = await (await fetch('assets/mesh/meshes.json')).json();
async function loadSculpt(m) {
  const buf = await (await fetch('assets/mesh/' + m.file)).arrayBuffer(); let o = 0;
  const q = new Uint16Array(buf, o, m.nv * 3); o += m.nv * 6;
  const n = new Int8Array(buf, o, m.nv * 3); o += m.nv * 3;
  const a = new Uint8Array(buf, o, m.nv * 2); o += m.nv * 2;
  const idx = new Uint32Array(buf.slice(o));
  const pos = new Float32Array(m.nv * 3);
  for (let i = 0; i < m.nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = m.bmin[k] + q[i * 3 + k] / 65535 * (m.bmax[k] - m.bmin[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(n), 3, true));
  g.setAttribute('aoc', new THREE.BufferAttribute(new Uint8Array(a), 2, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
const [statueGeo, pedAGeo, pedBGeo] = await Promise.all([loadSculpt(MESHES.statue[QT.statue]), loadSculpt(MESHES.pedA[QT.ped]), loadSculpt(MESHES.pedB[QT.ped])]);
function plinthTop(g) { const p = g.getAttribute('position'); let m = 0; for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 6 && Math.abs(p.getZ(i)) < 5) m = Math.max(m, p.getY(i)); return m; }
const KINGS = [];
const pedFoot = [];
for (const [side, g, rot] of [[-1, pedAGeo, 0.0], [1, pedBGeo, 0.35]]) {
  const px = riverX(0) + side * STATUE_X;
  const ped = new THREE.Mesh(g, pedMat); ped.position.set(px, 0, 0); ped.rotation.y = rot; ped.scale.setScalar(PED_S); ped.castShadow = ped.receiveShadow = true; scene.add(ped);
  ped.updateMatrixWorld();
  const top = plinthTop(g) * PED_S;
  // waterline footprint of the pedestal (for shore foam + boat collision)
  const p = g.getAttribute('position'), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 2) { const y = p.getY(i); if (y > -0.8 && y < 1.2) { v.fromBufferAttribute(p, i).applyMatrix4(ped.matrixWorld); pedFoot.push([v.x, v.z]); } }
  const st = new THREE.Mesh(statueGeo, statueMat);
  st.scale.setScalar(STATUE_S); st.position.set(px, top - 0.25, 0); st.rotation.y = -side * 0.06;
  st.castShadow = st.receiveShadow = true; scene.add(st); st.updateMatrixWorld();
  const hand = new THREE.Vector3(1.87, 9.6, 0.46).applyMatrix4(st.matrixWorld), face = new THREE.Vector3(0, 7.4, 0.5).applyMatrix4(st.matrixWorld);
  KINGS.push({ side, ped, st, top, hand, face, x: px });
}

// ---------------------------------------------------------------- shore distance field (foam lines, wet sand-bars, boat collision)
const SD = { x0: -330, z0: -760, w: 660, d: 2660, nx: 330, nz: 1330 };
const shoreDist = new Float32Array(SD.nx * SD.nz).fill(1e9);
{
  const cx = SD.w / SD.nx, cz = SD.d / SD.nz;
  const mark = (x, z) => { const i = Math.floor((x - SD.x0) / cx), j = Math.floor((z - SD.z0) / cz); if (i >= 0 && j >= 0 && i < SD.nx && j < SD.nz) shoreDist[j * SD.nx + i] = 0; };
  for (let i = 1; i < shoreLine.length; i++) {
    const [ax, az] = shoreLine[i - 1], [bx, bz] = shoreLine[i]; const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5) + 1;
    for (let k = 0; k <= n; k++) mark(lerp(ax, bx, k / n), lerp(az, bz, k / n));
  }
  for (const [x, z] of pedFoot) mark(x, z);
  // 2-pass chamfer distance (metres)
  const D = shoreDist, W = SD.nx, Hh = SD.nz, a = cx, b = cz, dg = Math.hypot(cx, cz);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) { const k = j * W + i; let v = D[k];
    if (i > 0) v = Math.min(v, D[k - 1] + a); if (j > 0) { v = Math.min(v, D[k - W] + b); if (i > 0) v = Math.min(v, D[k - W - 1] + dg); if (i < W - 1) v = Math.min(v, D[k - W + 1] + dg); } D[k] = v; }
  for (let j = Hh - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const k = j * W + i; let v = D[k];
    if (i < W - 1) v = Math.min(v, D[k + 1] + a); if (j < Hh - 1) { v = Math.min(v, D[k + W] + b); if (i < W - 1) v = Math.min(v, D[k + W + 1] + dg); if (i > 0) v = Math.min(v, D[k + W - 1] + dg); } D[k] = v; }
}
const shoreTexData = new Uint8Array(SD.nx * SD.nz);
for (let i = 0; i < shoreDist.length; i++) shoreTexData[i] = Math.min(255, Math.round(shoreDist[i] / 60 * 255));
const shoreTex = new THREE.DataTexture(shoreTexData, SD.nx, SD.nz, THREE.RedFormat, THREE.UnsignedByteType);
shoreTex.minFilter = shoreTex.magFilter = THREE.LinearFilter; shoreTex.needsUpdate = true;
function shoreAt(x, z) {
  const fx = (x - SD.x0) / SD.w * SD.nx - 0.5, fz = (z - SD.z0) / SD.d * SD.nz - 0.5;
  const i = clamp(Math.floor(fx), 0, SD.nx - 2), j = clamp(Math.floor(fz), 0, SD.nz - 2), u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1);
  const D = shoreDist, W = SD.nx;
  return lerp(lerp(D[j * W + i], D[j * W + i + 1], u), lerp(D[(j + 1) * W + i], D[(j + 1) * W + i + 1], u), v);
}

// ---------------------------------------------------------------- water: the Anduin, planar reflections, shore foam, boat wakes
function makeReflector(planeY) {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: QT.refl >= 1 ? Math.min(4, renderer.capabilities.maxSamples) : 0 });
  return { y: planeY, rt, cam: new THREE.PerspectiveCamera(), mat: new THREE.Matrix4(), use: { value: QT.refl > 0 ? 1 : 0 } };
}
const riverRefl = makeReflector(WATER_Y);
const reflectors = [riverRefl];
const BOATS_U = { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] };
const WATER_FS = `
uniform sampler2D uRefl, tShore; uniform mat4 uReflMat; uniform float uUseRefl; uniform vec4 uSD; uniform vec4 uBoat[4];
vec3 gWN; float gFoam, gShal;
float wakeH(vec2 P, float t, inout float foam){
  float h = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 b = uBoat[i]; if (dot(b.zw, b.zw) < 0.5) continue;
    vec2 d = P - b.xy, f = b.zw, r = vec2(-f.y, f.x);
    float along = -dot(d, f), side = dot(d, r);
    if (along < -6.0 || along > 90.0 || abs(side) > 45.0) continue;
    float e = length(vec2(side / 1.0, (along + 0.2) / 3.3));
    foam += smoothstep(1.3, 0.9, e) * (0.55 + 0.45 * vnoise(P * 5.0 + t * 1.3)) * 0.9;
    float a2 = along + 3.0;
    if (a2 > 0.0) {
      float arm = abs(abs(side) - a2 * 0.36);
      float wdt = 0.3 + a2 * 0.06, fade = exp(-a2 / 20.0);
      float k = smoothstep(wdt * 1.6, 0.0, arm) * fade;
      foam += smoothstep(wdt, 0.0, arm) * exp(-a2 / 9.0) * smoothstep(0.25, 0.8, vnoise(vec2(a2 * 0.9 + t * 0.7, side * 1.7)) + vnoise(P * 3.0) * 0.3);
      foam += smoothstep(1.2 + a2 * 0.035, 0.0, abs(side)) * exp(-a2 / 11.0) * (0.3 + 0.9 * vnoise(P * 2.1 + f * t * 2.0));
      h += sin(arm * 5.5 - t * 3.0) * k * 0.35 + sin(a2 * 1.4 - t * 2.0) * smoothstep(a2 * 0.36, 0.0, abs(side)) * fade * 0.12;
    }
  }
  return h;
}
float riverH(vec2 P, float t){
  vec2 fl = vec2(0.0, -t * 1.5);
  return fbm(P * 0.3 + fl * 0.3) + 0.5 * fbm(P * vec2(0.9, 1.6) + fl * 0.95 + 5.0) + 0.18 * vnoise(P * 3.7 + fl * 2.2);
}
`;
function waterMaterial(R) {
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x0a1915), roughness: 0.06, metalness: 0, envMapIntensity: 0.55 });
  return M(m, {
    key: 'water',
    uniforms: { uRefl: { value: R.rt.texture }, uReflMat: { value: R.mat }, uUseRefl: R.use, tShore: { value: shoreTex }, uSD: { value: new THREE.Vector4(SD.x0, SD.z0, SD.w, SD.d) }, uBoat: BOATS_U },
    fsHead: WATER_FS,
    map: `
      vec2 P = vWPos.xz; float t = uTime; gFoam = 0.0;
      float sd = texture2D(tShore, (P - uSD.xy) / uSD.zw).r * 60.0;
      float e = 0.25, fw = 0.0, fd = 0.0;
      float h0 = riverH(P, t), hx = riverH(P + vec2(e, 0.0), t), hz = riverH(P + vec2(0.0, e), t);
      float w0 = wakeH(P, t, gFoam), wx = wakeH(P + vec2(e, 0.0), t, fw), wz = wakeH(P + vec2(0.0, e), t, fd);
      float dist = length(cameraPosition - vWPos);
      float amp = 0.11 * mix(1.0, 0.35, smoothstep(60.0, 600.0, dist));
      gWN = normalize(vec3(-((hx - h0) * amp + (wx - w0)) / e, 1.0, -((hz - h0) * amp + (wz - w0)) / e));
      // shore foam: lapping lines + drifting streaks downstream of the pedestals and the basin churn
      float lap = 0.5 + 0.5 * sin(sd * 2.2 - t * 1.6 + fbm(P * 0.15) * 6.0);
      float brk = smoothstep(0.3, 0.7, fbm(P * 0.35 + vec2(0.0, t * 0.3)));
      float shoreF = smoothstep(1.6 + brk, 0.1, sd) * (0.35 + 0.65 * vnoise(P * 2.6 + t)) * (0.4 + 0.6 * brk) + smoothstep(7.0, 1.0, sd) * smoothstep(0.8, 0.97, lap) * 0.35 * brk;
      float streak = fbm(vec2(P.x * 0.35, P.y * 0.05 + t * 0.12) + 3.0);
      shoreF += smoothstep(0.62, 0.8, streak) * exp(-sd / 18.0) * 0.55;
      float basin = smoothstep(-600.0, -690.0, P.y);
      shoreF += basin * smoothstep(0.45, 0.75, fbm(P * 0.12 + vec2(0.0, t * 0.25)) + vnoise(P * 1.3 + t) * 0.2);
      gFoam = clamp(gFoam + shoreF * 0.7, 0.0, 1.0);
      gShal = smoothstep(14.0, 0.0, sd);
      vec3 deep = vec3(0.035, 0.075, 0.065), shal = vec3(0.14, 0.17, 0.12);
      diffuseColor.rgb = mix(deep, shal, gShal * 0.7);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.88), gFoam * 0.9);
    `,
    normal: 'normal = normalize((viewMatrix * vec4(gWN, 0.0)).xyz);',
    rough: 'roughnessFactor = mix(0.05, 0.75, gFoam);',
    post: `
      {
        vec4 pr = uReflMat * vec4(vWPos + vec3(gWN.x, 0.0, gWN.z) * 2.6, 1.0);
        vec3 V = normalize(cameraPosition - vWPos);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(V, gWN), 0.0), 5.0);
        vec3 refl = texture2D(uRefl, pr.xy / pr.w).rgb;
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, refl * fres * (1.0 - gFoam), uUseRefl);
        // a little light scattered up from the silty, green water body
        reflectedLight.indirectDiffuse += vec3(0.012, 0.03, 0.024) * (1.0 - gFoam) * (0.6 + 0.4 * gShal);
      }
    `,
  });
}
const riverMat = waterMaterial(riverRefl);
{
  const g = new THREE.PlaneGeometry(1500, 3500, 1, 1); g.rotateX(-Math.PI / 2); g.translate(0, WATER_Y, 990);
  const river = new THREE.Mesh(g, riverMat); river.receiveShadow = true; scene.add(river); riverRefl.mesh = river;
}

// ---------------------------------------------------------------- falls: translucent animated curtains + spray
const fallU = { uTime: U.uTime, uSunDirW: { value: sunDir }, uSunCol: U.uSunCol, uSunI: { value: 4.6 * 0.3 }, uAmb: { value: new THREE.Vector3(0.16, 0.19, 0.23) } };
const fallMat = new THREE.ShaderMaterial({
  uniforms: fallU, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `attribute float aS; attribute float aU; attribute float aW; attribute float aSeed; varying float vS, vU, vW, vSeed; varying vec3 vP;
    void main(){ vS = aS; vU = aU; vW = aW; vSeed = aSeed; vec4 wp = modelMatrix * vec4(position, 1.0); vP = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: GLSL_NOISE + `
    uniform float uTime, uSunI; uniform vec3 uSunDirW, uSunCol, uAmb; varying float vS, vU, vW, vSeed; varying vec3 vP;
    void main(){
      float spd = 11.0 + vSeed * 4.0;
      float flow = vS - uTime * spd;
      float x = vU * vW;
      float n = fbm(vec2(x * 0.7 + vSeed * 13.0, flow * 0.07));
      float n2 = vnoise(vec2(x * 2.4 + 3.0 + vSeed * 7.0, flow * 0.3));
      float n3 = vnoise(vec2(x * 6.0 + 1.0, flow * 0.9));
      float edge = smoothstep(0.0, 0.18 + 0.12 * n, vU) * smoothstep(1.0, 0.82 - 0.12 * n, vU);
      // streaky sheets with gaps you can see through; thicker + whiter where the water breaks up lower down
      float k = clamp(vS / 60.0, 0.0, 1.0);
      float strands = smoothstep(0.38, 0.78, n * 0.62 + n2 * 0.3 + n3 * 0.15 + k * 0.08);
      float a = edge * (0.06 + 0.62 * strands) * (0.75 + 0.25 * k);
      float foam = smoothstep(0.6, 0.9, n2 * 0.6 + n3 * 0.5) * (0.4 + 0.6 * k);
      a = clamp(a + foam * 0.25 * edge, 0.0, 0.88) * smoothstep(0.0, 1.5, vS);
      vec3 V = normalize(cameraPosition - vP);
      float fw = pow(max(dot(-V, uSunDirW), 0.0), 6.0);
      vec3 body = mix(vec3(0.42, 0.52, 0.52), vec3(0.94, 0.96, 0.96), clamp(strands * 0.55 + foam, 0.0, 1.0));
      vec3 c = body * (uAmb * 3.4 + uSunCol * uSunI * (0.6 + 1.4 * fw)) * (0.8 + 0.3 * n2);
      gl_FragColor = vec4(c, a);
    }`,
});
const falls = [], mistSpots = [];
function pathAt(sArc) { let lo = 0, hi = PATH.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (PATH[m].s < sArc) lo = m; else hi = m; } return PATH[lo]; }
function addFall(P, width, strands, v0) {
  const H = P.h + 6 * (fbm2(P.s * 0.01, 4.4, 2) - 0.5);
  const oTop = wallOff(P.s, H, H);
  const lip = { x: P.x + P.nx * (oTop - 0.5), y: H - 1.5, z: P.z + P.nz * (oTop - 0.5) };
  const pts = []; let sAcc = 0, prev = null, need = 0;
  for (let y = lip.y; y >= -0.5; y -= 1.5) {
    const drop = lip.y - y;
    let out = v0 * Math.sqrt(2 * drop / 9.8) + 0.8;
    need = Math.max(need, oTop - wallOff(P.s, y, H) + 2.6); out = Math.max(out, need);
    const p = { x: lip.x - P.nx * out, y, z: lip.z - P.nz * out };
    if (prev) sAcc += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z); p.s = sAcc; pts.push(p); prev = p;
  }
  const side = new THREE.Vector3(-P.nz, 0, P.nx);
  for (let s = 0; s < strands; s++) {
    const off = (s - (strands - 1) / 2) * width * 0.22 + rr(-1, 1);
    const w0 = width * (strands > 1 ? 0.45 : 1) * rr(0.8, 1.2), seed = rng();
    const pos = [], aS = [], aU = [], aW = [], aSeed = [], idx = [];
    pts.forEach((p, i) => {
      const k = i / (pts.length - 1), w = w0 * (1 + k * 0.7);
      const cx = p.x + side.x * off - P.nx * s * 0.25, cz = p.z + side.z * off - P.nz * s * 0.25;
      pos.push(cx - side.x * w / 2, p.y, cz - side.z * w / 2, cx + side.x * w / 2, p.y, cz + side.z * w / 2);
      aS.push(p.s, p.s); aU.push(0, 1); aW.push(w, w); aSeed.push(seed, seed);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    for (const [n, arr] of [['aS', aS], ['aU', aU], ['aW', aW], ['aSeed', aSeed]]) g.setAttribute(n, new THREE.Float32BufferAttribute(arr, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, fallMat); m.renderOrder = 5; m.frustumCulled = false; scene.add(m);
  }
  const end = pts[pts.length - 1];
  falls.push({ lip, end, width, height: lip.y });
  mistSpots.push({ x: end.x, y: 0.5, z: end.z, r: width * 0.6, n: Math.round(clamp(width * lip.y / 18, 16, 260) * QT.mist), big: width > 14, nx: -P.nx, nz: -P.nz });
  if (width > 12) for (let i = 6; i < pts.length - 4; i += 14) mistSpots.push({ x: pts[i].x, y: pts[i].y, z: pts[i].z, r: width * 0.35, n: Math.round(6 * QT.mist), small: true, nx: -P.nx, nz: -P.nz });
}
{
  // arc of the basin: PATH indices where the U turns
  const arc = PATH.filter(p => p.zr < Z_END - 1);
  const sMid = arc.length ? arc[arc.length >> 1].s : 0;
  addFall(pathAt(sMid - 6), 46, 6, 4.5);
  addFall(pathAt(sMid - 40), 20, 3, 4.0);
  addFall(pathAt(sMid - 95), 15, 3, 3.5);
  addFall(pathAt(sMid + 80), 18, 3, 3.8);
  // thin cascades spilling off the gorge walls
  const left = PATH.filter(p => p.nx < -0.7 && p.zr < -260 && p.zr > -320), right = PATH.filter(p => p.nx > 0.7 && p.zr < -360 && p.zr > -420);
  if (left.length) addFall(left[left.length >> 1], 5, 2, 4.0);
  if (right.length) addFall(right[right.length >> 1], 7, 2, 4.2);
}
const FALLS_C = new THREE.Vector3(falls[0].end.x, 0, falls[0].end.z);
// spray + mist: one instanced billboard batch, fully animated in the vertex shader (deterministic in time)
let mistMesh = null;
{
  const base = new THREE.PlaneGeometry(1, 1);
  const N = mistSpots.reduce((a, s) => a + s.n, 0);
  const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('uv', base.getAttribute('uv'));
  const aO = new Float32Array(N * 3), aP = new Float32Array(N * 4), aD = new Float32Array(N * 2); let k = 0;
  for (const s of mistSpots) for (let i = 0; i < s.n; i++) {
    aO[k * 3] = s.x + rr(-1, 1) * s.r; aO[k * 3 + 1] = s.y; aO[k * 3 + 2] = s.z + rr(-1, 1) * s.r;
    aP[k * 4] = rng(); aP[k * 4 + 1] = (s.big ? rr(14, 30) : s.small ? rr(3, 7) : rr(6, 14)); aP[k * 4 + 2] = rr(0.6, 1.4); aP[k * 4 + 3] = (s.big ? 1 : 0.5) * rr(0.6, 1.2);
    aD[k * 2] = s.nx; aD[k * 2 + 1] = s.nz; k++;
  }
  g.setAttribute('aO', new THREE.InstancedBufferAttribute(aO, 3)); g.setAttribute('aP', new THREE.InstancedBufferAttribute(aP, 4)); g.setAttribute('aD', new THREE.InstancedBufferAttribute(aD, 2)); g.instanceCount = N;
  const mm = new THREE.ShaderMaterial({
    uniforms: fallU, transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aO; attribute vec4 aP; attribute vec2 aD; uniform float uTime; varying vec2 vUv; varying float vA; varying vec3 vP;
      void main(){
        float life = fract(aP.x + uTime * 0.05 * aP.z);
        vec3 p = aO + vec3(sin(aP.x * 40.0) * life * aP.y * 0.9, life * aP.y * 1.3 * aP.w, cos(aP.x * 23.0) * life * aP.y * 0.9);
        p.xz += aD * life * aP.y * 1.6;
        float size = aP.y * (0.6 + life * 1.5);
        vA = sin(3.14159 * life) * 0.28;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float rot = aP.x * 6.28 + uTime * 0.1;
        vec2 c = position.xy; c = vec2(c.x * cos(rot) - c.y * sin(rot), c.x * sin(rot) + c.y * cos(rot));
        mv.xy += c * size; vUv = uv; vP = p;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: GLSL_NOISE + `
      uniform float uSunI; uniform vec3 uSunDirW, uSunCol, uAmb; varying vec2 vUv; varying float vA; varying vec3 vP;
      void main(){
        vec2 q = vUv - 0.5; float r = length(q) * 2.0;
        float n = fbm(vUv * 3.0 + vA * 9.0);
        float a = smoothstep(1.0, 0.1, r) * (0.5 + 0.6 * n) * vA;
        vec3 V = normalize(cameraPosition - vP); float fw = pow(max(dot(-V, uSunDirW), 0.0), 4.0);
        vec3 c = vec3(0.9, 0.93, 0.95) * (uAmb * 3.4 + uSunCol * uSunI * (0.5 + 2.0 * fw));
        gl_FragColor = vec4(c, a);
      }`,
  });
  mistMesh = new THREE.Mesh(g, mm); mistMesh.frustumCulled = false; mistMesh.renderOrder = 6; scene.add(mistMesh);
}

// ---------------------------------------------------------------- elven boats (own boat + two of the Fellowship ahead)
status('LORIEN BOATS, GREY AS THE RIVER…');
const woodTex = canvasTex(256, 1024, (g, w, h) => {
  g.fillStyle = '#b9b4a8'; g.fillRect(0, 0, w, h);
  const r = mulberry32(77);
  for (let i = 0; i < 260; i++) { const x = r() * w, a = 0.04 + r() * 0.1; g.strokeStyle = r() < 0.5 ? 'rgba(90,84,72,' + a + ')' : 'rgba(235,232,222,' + a + ')'; g.lineWidth = 0.6 + r() * 2.2; g.beginPath(); g.moveTo(x, 0);
    for (let y = 0; y <= h; y += 32) g.lineTo(x + Math.sin(y * 0.01 + i) * 3 + (r() - 0.5) * 1.5, y); g.stroke(); }
  for (let i = 0; i < 14; i++) { const x = r() * w, y = r() * h; g.fillStyle = 'rgba(80,72,60,0.25)'; g.beginPath(); g.ellipse(x, y, 2 + r() * 3, 6 + r() * 10, 0, 0, 6.3); g.fill(); }
}, { repeat: true });
const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, color: 0xd8d3c8, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
const woodDark = new THREE.MeshStandardMaterial({ map: woodTex, color: 0x9a9285, roughness: 0.7, side: THREE.DoubleSide });
const cloakMat = new THREE.MeshStandardMaterial({ color: 0x5b6150, roughness: 0.95 });
const ropeMat = new THREE.MeshStandardMaterial({ color: 0xa79a7c, roughness: 0.95 });
const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4b3a2a, roughness: 0.8 });
const BOAT_L = 6.4;
function hullGun(u) { return 0.42 + 0.95 * ss(0.78, 1.0, u) ** 2 + 0.32 * ss(0.24, 0.0, u) ** 2; }
function hullGeo() {
  const NU = 72, NV = 26, pos = [], uv = [], idx = [];
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, z = BOAT_L / 2 - u * BOAT_L;
    const b = 0.8 * Math.pow(Math.sin(Math.PI * clamp(u, 0.004, 0.996)), 0.6), gun = hullGun(u), dep = 0.44 * Math.pow(Math.sin(Math.PI * clamp(u, 0.004, 0.996)), 0.3);
    for (let j = 0; j <= NV; j++) { const ph = -Math.PI / 2 + Math.PI * j / NV, c = Math.cos(ph);
      pos.push(b * Math.sin(ph), -dep * c + gun * (1 - c), z); uv.push(j / NV, u * 4); }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + NV + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function taperTube(pts, r0, r1, seg = 48, rad = 10) {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, rad, false); const p = g.getAttribute('position'); const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let k = 0; k <= seg; k++) { curve.getPointAt(k / seg, c); const r = lerp(r0, r1, k / seg); for (let j = 0; j <= rad; j++) { const i = k * (rad + 1) + j; v.fromBufferAttribute(p, i).sub(c).multiplyScalar(r).add(c); p.setXYZ(i, v.x, v.y, v.z); } }
  g.computeVertexNormals(); return g;
}
function gunwaleCurve(side) { const pts = []; for (let i = 1; i < 30; i++) { const u = i / 30, b = 0.8 * Math.pow(Math.sin(Math.PI * u), 0.6); pts.push([side * b, hullGun(u) + 0.01, BOAT_L / 2 - u * BOAT_L]); } return pts; }
const HULL = hullGeo();
const PROW = taperTube([[0, hullGun(1), -BOAT_L / 2], [0, 1.6, -3.4], [0, 1.95, -3.36], [0, 2.12, -3.1], [0, 2.06, -2.86], [0, 1.92, -2.84]], 0.09, 0.045);
const STERN = taperTube([[0, hullGun(0), BOAT_L / 2], [0, 1.0, 3.38], [0, 1.18, 3.3]], 0.08, 0.04, 16, 8);
const RAIL = [taperTube(gunwaleCurve(-1), 0.04, 0.04, 60, 6), taperTube(gunwaleCurve(1), 0.04, 0.04, 60, 6)];
function makeFigure(hood = 0) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.42, 0], [0.4, 0.25], [0.3, 0.7], [0.24, 0.92], [0.12, 1.02], [0, 1.04]].map(p => new THREE.Vector2(p[0], p[1])), 14), cloakMat);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), cloakMat); head.position.set(0, 1.12, -0.02); head.scale.set(1, 1.15, 1.1);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.9 })); face.position.set(0, 1.1, -0.1);
  g.add(body, head, face); body.castShadow = head.castShadow = true;
  const paddle = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.9, 6), woodDark); shaft.position.y = -0.55;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.02), woodDark); blade.position.y = -1.45;
  paddle.add(shaft, blade); paddle.position.set(0.32, 0.8, -0.1); g.add(paddle); g.userData.paddle = paddle;
  return g;
}
function makeBoat(own) {
  const b = new THREE.Group();
  const hull = new THREE.Mesh(HULL, woodMat); hull.castShadow = hull.receiveShadow = true; b.add(hull);
  const prow = new THREE.Mesh(PROW, woodMat); prow.castShadow = true; b.add(prow);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8), woodMat); head.position.set(0, 1.9, -2.8); head.scale.set(0.9, 1, 1.5); b.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.22, 8), woodMat); beak.rotation.x = Math.PI / 2 + 0.5; beak.position.set(0, 1.84, -2.66); b.add(beak);
  b.add(new THREE.Mesh(STERN, woodMat));
  for (const r of RAIL) { const m = new THREE.Mesh(r, woodDark); b.add(m); }
  for (const u of [0.3, 0.56, 0.78]) { const w = 0.8 * Math.pow(Math.sin(Math.PI * u), 0.6) * 1.9; const t = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.26), woodDark); t.position.set(0, 0.16, BOAT_L / 2 - u * BOAT_L); t.castShadow = true; b.add(t); }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 4.6), woodDark); floor.position.y = -0.22; b.add(floor);
  if (own) {
    // set dressing in our own boat: shipped oars, a rope coil, a pack and a rolled grey cloak
    for (const s of [-1, 1]) {
      const oar = new THREE.Group();
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 3.4, 8), woodDark); sh.rotation.x = Math.PI / 2; oar.add(sh);
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.75), woodDark); bl.position.z = -1.9; oar.add(bl);
      oar.position.set(s * 0.6, 0.47, -0.3); oar.rotation.y = s * 0.05; oar.rotation.z = s * 0.2; b.add(oar);
    }
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 8, 22), ropeMat); coil.rotation.x = Math.PI / 2; coil.position.set(-0.22, -0.16, -1.55); b.add(coil);
    const coil2 = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.04, 8, 20), ropeMat); coil2.rotation.x = Math.PI / 2; coil2.position.set(-0.22, -0.09, -1.55); b.add(coil2);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.3), leatherMat); pack.position.set(0.18, -0.04, -1.25); pack.rotation.y = 0.3; b.add(pack);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.62, 12), cloakMat); roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.29, -0.15); b.add(roll);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 6, 18), leatherMat); strap.rotation.y = Math.PI / 2; strap.position.set(0.12, 0.29, -0.15); b.add(strap);
  } else {
    const f1 = makeFigure(); f1.position.set(0, -0.15, -1.0); b.add(f1);
    const f2 = makeFigure(); f2.position.set(0, -0.15, 1.15); b.add(f2);
    b.userData.figs = [f1, f2];
  }
  scene.add(b);
  return b;
}
const myBoat = makeBoat(true);
const fBoats = [makeBoat(false), makeBoat(false)];
// boat track: z(t) via cubic Hermite over keys, x follows the river and slips toward the left king to pass under his hand
const BKEYS = [[0, 470], [8, 352], [16, 236], [24, 128], [31, 40], [37, -22], [45, -170], [60, -390]];
function boatZ(t) {
  const K = BKEYS; t = clamp(t, K[0][0], K[K.length - 1][0]); let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const m = j => { const a = K[Math.max(0, j - 1)], b = K[Math.min(K.length - 1, j + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
  const t0 = K[i][0], t1 = K[i + 1][0], h = t1 - t0, s = (t - t0) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * K[i][1] + (s3 - 2 * s2 + s) * h * m(i) + (-2 * s3 + 3 * s2) * K[i + 1][1] + (s3 - s2) * h * m(i + 1);
}
function boatX(z) { return riverX(z) - 11 * ss(330, 90, z) * ss(-230, -40, z); }
const _bq = new THREE.Quaternion(), _be = new THREE.Euler();
function placeBoat(b, x, z, heading, t, ph) {
  b.position.set(x, 0.1 + 0.035 * Math.sin(t * 1.3 + ph) + 0.015 * Math.sin(t * 2.7 + ph * 2), z);
  _be.set(0.012 * Math.sin(t * 0.9 + ph) - 0.01, heading, 0.016 * Math.sin(t * 0.73 + 1 + ph), 'YXZ'); b.quaternion.setFromEuler(_be);
  b.updateMatrixWorld(true);
}
const boatState = { x: 0, z: 0, heading: 0, fx: 0, fz: -1 };
function updateBoats(t, own = null) {
  let z, x, hd;
  if (own) { x = own.x; z = own.z; hd = own.heading; }
  else { z = boatZ(t); x = boatX(z); const z2 = boatZ(t + 0.25), x2 = boatX(z2); hd = Math.atan2(-(x2 - x), -(z2 - z)); if (z2 === z) hd = 0; }
  boatState.x = x; boatState.z = z; boatState.heading = hd; boatState.fx = -Math.sin(hd); boatState.fz = -Math.cos(hd);
  placeBoat(myBoat, x, z, hd, t, 0);
  BOATS_U.value[0].set(x, z, boatState.fx, boatState.fz);
  const offs = [[6, -34, 1.7], [-5, -66, 3.1]];
  fBoats.forEach((b, i) => {
    const zz = boatZ(t + 2.6 * (i + 1)) + 0 * offs[i][1], xx = boatX(zz) + offs[i][0] + 3 * Math.sin(t * 0.07 + i);
    const z3 = boatZ(t + 2.6 * (i + 1) + 0.25), x3 = boatX(z3) + offs[i][0] + 3 * Math.sin((t + 0.25) * 0.07 + i);
    const h = Math.atan2(-(x3 - xx), -(z3 - zz));
    placeBoat(b, xx, zz, h, t, offs[i][2]);
    BOATS_U.value[i + 1].set(xx, zz, -Math.sin(h), -Math.cos(h));
    b.userData.figs.forEach((f, k) => { const p = f.userData.paddle, ph = t * 2.1 + k * Math.PI + i; const side = (Math.floor((t * 2.1 + k * Math.PI + i) / (Math.PI * 2) + k) % 2) ? 1 : -1;
      p.position.x = 0.34 * side; p.rotation.set(0.6 * Math.sin(ph), 0, side * (0.35 + 0.1 * Math.cos(ph))); f.rotation.y = side * 0.15 * Math.sin(ph); });
  });
}

// ---------------------------------------------------------------- flora on cliff tops + ledges (grass tufts, shrubs, firs)
status('MOSS AND HEATHER ON THE ANCIENT STONE…');
const floraMats = {
  shrub: M(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), { key: 'shrub',
    map: 'diffuseColor.rgb *= (0.75 + 0.5 * fbm(vWPos.xz * 1.7 + vWPos.y * 2.0));',
  }),
  fir: M(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), { key: 'fir',
    map: 'diffuseColor.rgb *= (0.7 + 0.6 * vnoise(vWPos.xz * 3.0 + vWPos.y * 4.0));',
  }),
  tuft: M(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide }), { key: 'tuft',
    map: 'diffuseColor.rgb *= (0.65 + 0.55 * vnoise(vWPos.xz * 2.0));',
  }),
};
function bushGeo(seed) {
  const r = mulberry32(seed), parts = [];
  for (let i = 0; i < 6; i++) { const g = new THREE.IcosahedronGeometry(0.5 + r() * 0.35, 0); const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const f = 1 + (r() - 0.5) * 0.35; p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.8, p.getZ(k) * f); }
    g.translate((r() - 0.5) * 1.1, 0.35 + r() * 0.5, (r() - 0.5) * 1.1); parts.push(g); }
  const m = mergeGeometries(parts); m.computeVertexNormals(); return m;
}
function firGeo() {
  const parts = [];
  const tr = new THREE.CylinderGeometry(0.12, 0.2, 2.2, 6); tr.translate(0, 1.1, 0); parts.push(tr);
  for (let i = 0; i < 6; i++) { const r = 2.4 * (1 - i / 7), c = new THREE.ConeGeometry(r, 3.4 - i * 0.25, 9, 1, false); c.translate(0, 2.4 + i * 1.7, 0);
    const p = c.getAttribute('position'); for (let k = 0; k < p.count; k++) { const a = Math.atan2(p.getZ(k), p.getX(k)); const f = 1 + 0.18 * Math.sin(a * 5 + i * 2); p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); } parts.push(c); }
  const m = mergeGeometries(parts.map(g => g.toNonIndexed())); m.computeVertexNormals(); return m;
}
function tuftGeo() {
  const parts = []; const r = mulberry32(9);
  for (let i = 0; i < 9; i++) { const g = new THREE.PlaneGeometry(0.08, 0.7 + r() * 0.5, 1, 3); const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) { const y = p.getY(k) + 0.5; p.setZ(k, y * y * 0.25); } g.translate(0, 0.45, 0); g.rotateY(r() * Math.PI); g.rotateX((r() - 0.5) * 0.5); parts.push(g); }
  const m = mergeGeometries(parts); m.computeVertexNormals(); return m;
}
{
  const P = wallGeo.getAttribute('position'), N = wallGeo.getAttribute('normal'), T = wallGeo.getAttribute('aTop');
  const shrubs = [], firs = [], tufts = [];
  const fr = mulberry32(555), F = QT.flora;
  const near = (x, z) => Math.abs(z) < 1400 && Math.abs(x) < 900;
  for (let i = 0; i < P.count; i++) {
    const ny = N.getY(i), y = P.getY(i), top = T.getX(i);
    if (ny < 0.72 || y < 2.5) continue;
    const x = P.getX(i), z = P.getZ(i); if (!near(x, z)) continue;
    const ru = fr();
    if (!top) { // ledges
      if (ru < 0.055 * F) shrubs.push([x, y, z, 0.6 + fr() * 1.0]);
      else if (ru < 0.17 * F) tufts.push([x, y, z, 0.8 + fr() * 0.8]);
    } else {
      const d = Math.hypot(x - riverX(z), 0);
      if (ru < 0.5 * F && fr() < 0.6) shrubs.push([x + (fr() - 0.5) * 4, y, z + (fr() - 0.5) * 4, 0.8 + fr() * 1.6]);
      if (ru < 0.35 * F) tufts.push([x + (fr() - 0.5) * 3, y, z + (fr() - 0.5) * 3, 1 + fr()]);
      if (fr() < 0.18 * F && Math.abs(x - riverX(z)) > halfW(z) + 12) firs.push([x + (fr() - 0.5) * 6, y - 0.3, z + (fr() - 0.5) * 6, 0.7 + fr() * 0.9]);
    }
  }
  const put = (geo, mat, list, colA, colB, shadow) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), e = new THREE.Euler();
    list.forEach((L, i) => { e.set((fr() - 0.5) * 0.15, fr() * 6.28, (fr() - 0.5) * 0.15); q.setFromEuler(e); s.setScalar(L[3]); p.set(L[0], L[1], L[2]); m4.compose(p, q, s); im.setMatrixAt(i, m4); c.copy(colA).lerp(colB, fr()); im.setColorAt(i, c); });
    im.castShadow = shadow; im.receiveShadow = true; scene.add(im); return im;
  };
  put(bushGeo(1), floraMats.shrub, shrubs.slice(0, Math.round(9000 * F)), new THREE.Color(0.11, 0.16, 0.05), new THREE.Color(0.2, 0.24, 0.09), true);
  put(firGeo(), floraMats.fir, firs.slice(0, Math.round(5000 * F)), new THREE.Color(0.05, 0.09, 0.05), new THREE.Color(0.09, 0.13, 0.07), true);
  put(tuftGeo(), floraMats.tuft, tufts.slice(0, Math.round(30000 * F)), new THREE.Color(0.25, 0.3, 0.12), new THREE.Color(0.42, 0.42, 0.2), false);
}

// ---------------------------------------------------------------- birds: crows circling the kings, gulls over the falls
let birdMesh;
{
  const g = new THREE.BufferGeometry();
  // body + two wings (aWing = signed span factor for flapping)
  const P = [0, 0, -0.45, 0.05, 0, 0.35, -0.05, 0, 0.35,  0, 0, -0.1, 0.85, 0, 0.12, 0, 0, 0.22,  0, 0, -0.1, -0.85, 0, 0.12, 0, 0, 0.22];
  const W = [0, 0, 0, 0, 1, 0, 0, -1, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1));
  const n = QT.birds, ig = new THREE.InstancedBufferGeometry(); ig.index = null; ig.setAttribute('position', g.getAttribute('position')); ig.setAttribute('aWing', g.getAttribute('aWing'));
  const aC = new Float32Array(n * 4), aM = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const grp = i % 3;
    let cx, cy, cz, r;
    if (grp === 0) { cx = KINGS[0].x + rr(-15, 25); cy = rr(70, 110); cz = rr(-30, 40); r = rr(25, 60); }
    else if (grp === 1) { cx = KINGS[1].x + rr(-25, 15); cy = rr(60, 100); cz = rr(-40, 30); r = rr(20, 55); }
    else { cx = FALLS_C.x + rr(-60, 60); cy = rr(30, 120); cz = FALLS_C.z + rr(20, 160); r = rr(30, 80); }
    aC[i * 4] = cx; aC[i * 4 + 1] = cy; aC[i * 4 + 2] = cz; aC[i * 4 + 3] = r;
    aM[i * 4] = rr(0.12, 0.25) * (rng() < 0.5 ? -1 : 1); aM[i * 4 + 1] = rng() * 6.28; aM[i * 4 + 2] = rr(1.4, 2.4); aM[i * 4 + 3] = grp === 2 ? rr(1.6, 2.0) : rr(1.4, 1.9);
  }
  ig.setAttribute('aC', new THREE.InstancedBufferAttribute(aC, 4)); ig.setAttribute('aM', new THREE.InstancedBufferAttribute(aM, 4)); ig.instanceCount = n;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uSunDirW: { value: sunDir } }, side: THREE.DoubleSide,
    vertexShader: `attribute float aWing; attribute vec4 aC; attribute vec4 aM; uniform float uTime; varying float vL;
      void main(){
        float a = aM.y + uTime * aM.x;
        vec3 c = aC.xyz + vec3(cos(a) * aC.w, sin(a * 2.3 + aM.y) * 4.0, sin(a) * aC.w);
        vec3 fw = normalize(vec3(-sin(a), 0.0, cos(a)) * sign(aM.x));
        vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
        float flap = sin(uTime * aM.z * 6.0 + aM.y * 10.0);
        float glide = smoothstep(0.3, 0.7, sin(uTime * 0.4 + aM.y * 3.0) * 0.5 + 0.5);
        vec3 p = position * aM.w;
        p.y += abs(aWing) * flap * 0.45 * aM.w * (1.0 - glide * 0.85);
        vec3 w = c + rt * p.x + vec3(0.0, p.y, 0.0) - fw * p.z;
        vL = 0.6 + 0.4 * flap;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `varying float vL; void main(){ gl_FragColor = vec4(vec3(0.035, 0.032, 0.03) * vL, 1.0); }`,
  });
  birdMesh = new THREE.Mesh(ig, mat); birdMesh.frustumCulled = false; scene.add(birdMesh);
}

// ---------------------------------------------------------------- post: SSAO + volumetric river mist (+ the falls' spray cloud) + haze into the HDRI horizon + god rays
const MSAA = Math.min(Number(Q.get('msaa') ?? QT.msaa), renderer.capabilities.maxSamples);
const depthTex = new THREE.DepthTexture(4, 4); depthTex.type = THREE.UnsignedIntType;
const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: MSAA, depthTexture: depthTex });
const composer = new EffectComposer(renderer);
const AO_N = Number(Q.get('aon') ?? QT.ao), RAY_N = Number(Q.get('rayn') ?? QT.rays), VOL_N = Number(Q.get('voln') ?? QT.vol);
const FOG_FRAG = GLSL_NOISE + SKY_GLSL + TERR_SUN_GLSL + '\n#define AO_N ' + AO_N + '\n#define RAY_N ' + RAY_N + '\n#define VOL_N ' + VOL_N + '\n' + `
  uniform sampler2D tScene, tDepth; uniform mat4 uProjInv, uCamWorld, uProj; uniform vec3 uCamPos, uSunDir, uSunCol;
  uniform vec4 uFallsMist; uniform vec2 uRes, uSunUv; uniform float uTime, uAO, uRays, uSunVis, uMistD, uMistH, uMistB, uHazeD, uScat, uVol; varying vec2 vUv;
  vec3 viewPos(vec2 uv, float z){ vec4 ndc = vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vec4 vp = uProjInv * ndc; return vp.xyz / vp.w; }
  void main(){
    vec3 col = texture2D(tScene, vUv).rgb;
    if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
    col = min(col, vec3(40.0));
    float z = texture2D(tDepth, vUv).r;
    vec3 P = viewPos(vUv, z);
    vec3 wp = (uCamWorld * vec4(P, 1.0)).xyz;
    vec3 rd = wp - uCamPos; float d = length(rd); rd /= max(d, 1e-4);
    bool isSky = z >= 0.999999;
    if (isSky) { d = 22000.0; wp = uCamPos + rd * d; }
    float jit = hash12(gl_FragCoord.xy + fract(uTime * 7.31) * 113.0);
  #if AO_N > 0
    if (!isSky && d < 160.0) {
      vec2 px = 1.0 / uRes;
      vec3 Pl = viewPos(vUv - vec2(px.x, 0.0), texture2D(tDepth, vUv - vec2(px.x, 0.0)).r);
      vec3 Pr = viewPos(vUv + vec2(px.x, 0.0), texture2D(tDepth, vUv + vec2(px.x, 0.0)).r);
      vec3 Pd = viewPos(vUv - vec2(0.0, px.y), texture2D(tDepth, vUv - vec2(0.0, px.y)).r);
      vec3 Pu = viewPos(vUv + vec2(0.0, px.y), texture2D(tDepth, vUv + vec2(0.0, px.y)).r);
      vec3 ddx = abs(Pr.z - P.z) < abs(P.z - Pl.z) ? Pr - P : P - Pl;
      vec3 ddy = abs(Pu.z - P.z) < abs(P.z - Pd.z) ? Pu - P : P - Pd;
      vec3 N = normalize(cross(ddx, ddy)); if (dot(N, -P) < 0.0) N = -N;
      float radW = 0.9;
      float rUv = min(radW * uProj[1][1] / max(-P.z, 0.5) * 0.5, 0.1);
      float occ = 0.0;
      for (int i = 0; i < AO_N; i++) {
        float fi = (float(i) + jit) / float(AO_N);
        float ang = float(i) * 2.39996 + jit * 6.2831;
        vec2 suv = vUv + vec2(cos(ang), sin(ang)) * vec2(uRes.y / uRes.x, 1.0) * rUv * sqrt(fi);
        vec3 S = viewPos(suv, texture2D(tDepth, suv).r);
        vec3 v = S - P; float vv = dot(v, v);
        occ += max(0.0, dot(v, N) - 0.0006 * -P.z) / (vv + 0.04) * (1.0 - smoothstep(radW * radW, 4.0 * radW * radW, vv));
      }
      float ao = clamp(1.0 - occ * uAO / float(AO_N), 0.2, 1.0);
      col *= mix(1.0, ao, 1.0 - smoothstep(80.0, 160.0, d));
    }
  #endif
    float rays = 1.0;
  #if RAY_N > 0
    if (uSunVis > 0.001) {
      vec2 st = (uSunUv - vUv) / float(RAY_N); vec2 p = vUv + st * jit;
      float acc = 0.0, w = 1.0, ws = 0.0;
      for (int i = 0; i < RAY_N; i++) {
        float sk = texture2D(tDepth, clamp(p, 0.0, 1.0)).r >= 0.999999 ? 1.0 : 0.0;
        if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) sk = 0.7;
        acc += sk * w; ws += w; w *= 0.975; p += st;
      }
      rays = mix(1.0, acc / ws, uSunVis);
    }
  #endif
    float mu = max(dot(rd, uSunDir), 0.0);
    vec3 hz = skyAtLod(vec3(rd.x, 0.04, rd.z), 6.0);
    // valley mist: height-falloff density, marched through the cliff-shadow (horizon) map => real shafts of light in the gorge
    float dm = min(d, 2600.0);
    float sumD = 0.0, sumL = 0.0;
  #if VOL_N > 0
    { float stp = dm / float(VOL_N); float tt = stp * jit;
      for (int i = 0; i < VOL_N; i++) { vec3 p = uCamPos + rd * tt;
        float dens = exp(-max(p.y - uMistB, 0.0) * uMistH) * (0.55 + 0.9 * vnoise(p.xz * 0.008 + vec2(0.0, uTime * 0.02)));
        vec3 fq = (p - uFallsMist.xyz) / vec3(uFallsMist.w, uFallsMist.w * 0.55, uFallsMist.w);
        dens += 9.0 * exp(-dot(fq, fq)) * (0.6 + 0.8 * vnoise(p.xz * 0.03 + vec2(uTime * 0.05, 0.0)));
        sumD += dens * stp; sumL += dens * stp * terrSun(p); tt += stp; }
    }
  #else
    sumD = dm * exp(-max(min(uCamPos.y, wp.y) - uMistB, 0.0) * uMistH); sumL = sumD * 0.7;
  #endif
    float litF = sumL / max(sumD, 1e-4);
    float Tm = exp(-uMistD * sumD * (isSky ? 0.35 : 1.0));
    float phase = 0.25 + 1.2 * pow(mu, 6.0) + 2.5 * pow(mu, 40.0);
    vec3 mistC = hz * vec3(1.0, 1.0, 1.0) * 1.15 + uSunCol * phase * uScat * litF * mix(1.0, rays, 0.7);
    col = col * Tm + mistC * (1.0 - Tm);
    // aerial perspective toward the HDRI horizon colour
    float th = uHazeD * min(d, 9000.0) * exp(-max(min(uCamPos.y, wp.y), 0.0) * 0.0006) * (isSky ? 0.15 : 1.0);
    float Th = exp(-th);
    col = col * Th + (hz + uSunCol * (pow(mu, 8.0) * 0.25 + pow(mu, 50.0) * 0.4) * uScat) * (1.0 - Th);
    // screen-space god rays when the sun is in frame
    float path = isSky ? 1.0 : 1.0 - exp(-min(d, 4000.0) * 0.0006);
    col += uSunCol * uRays * pow(mu, 5.0) * rays * rays * path;
    gl_FragColor = vec4(col, 1.0);
  }
`;
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
const fogPass = new ShaderPass({
  uniforms: {
    tScene: { value: null }, tDepth: { value: null },
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
    uSunDir: { value: sunDir }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
    uSunCol: { value: new THREE.Vector3(1.05, 0.95, 0.8) }, uFallsMist: { value: new THREE.Vector4(FALLS_C.x, 10, FALLS_C.z + 30, 85) },
    uMistD: { value: Number(Q.get('mist') ?? 0.0011) }, uMistH: { value: 0.045 }, uMistB: { value: 1.0 }, uHazeD: { value: Number(Q.get('haze') ?? 0.0001) },
    uAO: { value: Number(Q.get('ao') ?? 0.55) }, uRays: { value: Number(Q.get('rays') ?? 0.08) }, uScat: { value: Number(Q.get('scat') ?? 0.45) },
    uSunUv: { value: new THREE.Vector2(0.5, 0.5) }, uSunVis: { value: 0 }, uTerrSh: U.uTerrSh, uTB: U.uTB,
    ...skyU,
  }, vertexShader: VS, fragmentShader: FOG_FRAG,
}, 'tNone');
fogPass.uniforms.tScene.value = sceneRT.texture; fogPass.uniforms.tDepth.value = depthTex; fogPass.uniforms.uSky.value = skyTex;
composer.addPass(fogPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), Number(Q.get('bloom') ?? 0.03), 0.2, Number(Q.get('bth') ?? 6.0));
composer.addPass(bloom);
composer.addPass(new OutputPass());
const FINISH_FRAG = `
  uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig, uCA, uSharp, uSat, uCon, uWarm; uniform vec2 uRes; varying vec2 vUv;
  float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  vec3 tap(vec2 uv){ return texture2D(tDiffuse, uv).rgb; }
  void main(){
    vec2 cc = vUv - 0.5; vec2 q = cc * vec2(uRes.x / uRes.y, 1.0); float r2 = dot(q, q);
    vec2 ca = cc * uCA * r2;
    vec3 c = vec3(tap(vUv - ca).r, tap(vUv).g, tap(vUv + ca).b);
    vec2 px = 1.0 / uRes;
    vec3 bl = (tap(vUv + vec2(px.x, 0.0)) + tap(vUv - vec2(px.x, 0.0)) + tap(vUv + vec2(0.0, px.y)) + tap(vUv - vec2(0.0, px.y))) * 0.25;
    c = max(c + (c - bl) * uSharp, 0.0);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float gx = max(c.g - max(c.r, c.b), 0.0); c.g -= gx * 0.15; c.r += gx * 0.06;
    c = mix(vec3(l), c, uSat);
    // golden-hour split tone: warm highlights, slightly teal shadows
    c += vec3(-0.01, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.4, l)) + vec3(0.03, 0.012, -0.02) * uWarm * smoothstep(0.35, 1.0, l);
    c = clamp(c, 0.0, 1.0);
    c = mix(c, c * c * (3.0 - 2.0 * c), uCon);
    c = c * 0.97 + 0.022;
    float v = smoothstep(1.3, 0.2, length(q)); c *= mix(1.0, v, uVig);
    float g = hash(vUv * uRes + fract(uTime * 13.7) * 91.0) - 0.5; c += g * uGrain * (0.6 + 0.4 * (1.0 - l));
    gl_FragColor = vec4(c, 1.0);
  }
`;
const finishPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uGrain: { value: Number(Q.get('grain') ?? 0.025) }, uVig: { value: 0.3 },
    uCA: { value: Number(Q.get('ca') ?? 0.003) }, uSharp: { value: Number(Q.get('sharp') ?? 0.3) }, uSat: { value: Number(Q.get('sat') ?? 1.0) }, uCon: { value: Number(Q.get('con') ?? 0.08) }, uWarm: { value: Number(Q.get('warm') ?? 0.35) } },
  vertexShader: VS, fragmentShader: FINISH_FRAG,
});
composer.addPass(finishPass);

// ---------------------------------------------------------------- sizing
let renderScale = Number(Q.get('scale') ?? 1);
const SS = CAPTURE ? Number(Q.get('ss') ?? 1) : 1;
let viewW = 1, viewH = 1;
function setSizes() {
  viewW = CAPTURE ? Number(Q.get('w') ?? innerWidth) : innerWidth;
  viewH = CAPTURE ? Number(Q.get('h') ?? innerHeight) : innerHeight;
  const pr = CAPTURE ? SS : Math.min(devicePixelRatio, 1.5) * renderScale;
  renderer.setPixelRatio(pr);
  renderer.setSize(viewW, viewH, !CAPTURE);
  if (CAPTURE) { renderer.domElement.style.width = viewW + 'px'; renderer.domElement.style.height = viewH + 'px'; }
  const w = Math.max(1, Math.floor(viewW * pr)), h = Math.max(1, Math.floor(viewH * pr));
  sceneRT.setSize(w, h);
  const rs = QT.refl || 0.5;
  for (const R of reflectors) R.rt.setSize(Math.max(1, Math.floor(w * rs)), Math.max(1, Math.floor(h * rs)));
  composer.setPixelRatio(pr); composer.setSize(viewW, viewH);
  finishPass.uniforms.uRes.value.set(w, h); fogPass.uniforms.uRes.value.set(w, h);
  camera.aspect = viewW / viewH;
  camera.fov = viewH > viewW ? 70 : 55;
  camera.updateProjectionMatrix();
}
setSizes();
addEventListener('resize', setSizes);

// ---------------------------------------------------------------- cinematic tour: wide approach -> into the boat -> beneath the raised hands -> on toward the falls
const UPV = new THREE.Vector3(0, 1, 0);
const KL = KINGS[0], KR = KINGS[1];
const SEAT = [0.42, 1.72, 1.9];
const TOUR = [ // [t, camera offset in boat space, look target (world), fov multiplier]
  [0,    [16, 30, 52],  [0, 50, -40], 0.92],
  [4.5,  [9, 15, 28],   [0, 47, -20], 0.95],
  [8.5,  [2, 4.2, 8.5], [-3, 42, -10], 1.0],
  [12,   SEAT,          [0, 44, -20], 1.0],
  [18,   SEAT,          [-6, 50, -10], 1.0],
  [24,   SEAT,          [KL.face.x + 4, KL.face.y + 2, KL.face.z], 1.04],
  [28,   SEAT,          [KL.hand.x, KL.hand.y + 2, KL.hand.z], 1.16],
  [31,   SEAT,          [-6, 105, -10], 1.3],
  [33.5, SEAT,          [KR.face.x - 4, KR.face.y + 6, KR.face.z + 2], 1.18],
  [37.5, SEAT,          [10, 34, -220], 1.02],
  [45,   SEAT,          [FALLS_C.x, 40, FALLS_C.z], 1.0],
];
const TOUR_LEN = TOUR[TOUR.length - 1][0];
const offCurve = new THREE.CatmullRomCurve3(TOUR.map(k => new THREE.Vector3(...k[1])), false, 'centripetal');
const lookCurve = new THREE.CatmullRomCurve3(TOUR.map(k => new THREE.Vector3(...k[2])), false, 'centripetal');
const _p = new THREE.Vector3(), _l = new THREE.Vector3();
function tourSeg(t) { t = clamp(t, 0, TOUR_LEN); let i = 0; while (i < TOUR.length - 2 && t > TOUR[i + 1][0]) i++; const f = clamp((t - TOUR[i][0]) / (TOUR[i + 1][0] - TOUR[i][0]), 0, 1); return [i, f]; }
let fovMul = 1;
let lookOff = { yaw: 0, pitch: 0 };
function tourCamera(t) {
  updateBoats(t);
  const [i, f] = tourSeg(t); const e = f * f * (3 - 2 * f) * 0.35 + f * 0.65; const u = (i + e) / (TOUR.length - 1);
  offCurve.getPoint(u, _p); lookCurve.getPoint(u, _l);
  fovMul = lerp(TOUR[i][3], TOUR[i + 1][3], f * f * (3 - 2 * f));
  myBoat.localToWorld(_p);
  if (_p.y < WATER_Y + 0.8) _p.y = WATER_Y + 0.8;
  camera.position.copy(_p); camera.up.set(0, 1, 0); camera.lookAt(_l);
  if (lookOff.yaw || lookOff.pitch) { camera.rotateOnWorldAxis(UPV, lookOff.yaw); camera.rotateX(lookOff.pitch); }
  applyFov();
}
function applyFov() { const base = viewH > viewW ? 70 : 55; const want = base * fovMul; if (Math.abs(camera.fov - want) > 1e-3) { camera.fov = want; camera.updateProjectionMatrix(); } }
// stills: boat time, camera ('seat' = in our boat, else world position), look target, fov multiplier
const SHOTS = {
  approach: { bt: 13, seat: true, look: [2, 44, -10], fov: 1.0 },
  between: { bt: 30.5, seat: true, look: [-6, 78, -6], fov: 1.38 },
  closeup: { bt: 26, pos: [KL.x + 30, KL.face.y - 14, 36], look: [KL.x + 5, KL.face.y + 5, 0], fov: 0.82 },
  falls: { bt: 58, seat: true, look: [FALLS_C.x + 10, 40, FALLS_C.z], fov: 1.0 },
  hand: { bt: 26, pos: [KL.hand.x + 10, KL.hand.y - 2, KL.hand.z + 16], look: [KL.hand.x, KL.hand.y - 1, KL.hand.z], fov: 0.8 },
  wide: { bt: 3, pos: [30, 70, 330], look: [0, 40, -60], fov: 1.0 },
};
function applyShot(name) {
  const s = SHOTS[name]; updateBoats(s.bt);
  if (s.seat) { _p.set(...SEAT); myBoat.localToWorld(_p); camera.position.copy(_p); } else camera.position.set(...s.pos);
  camera.up.set(0, 1, 0); camera.lookAt(new THREE.Vector3(...s.look)); fovMul = s.fov; applyFov();
  return s.bt;
}

// ---------------------------------------------------------------- sail (steer the boat yourself) / fly controls
let mode = 'tour';
let yaw = 0, pitch = 0, tourT = 0;
const sail = { x: 0, z: 0, heading: 0, v: 0, lookYaw: 0, lookPitch: 0.15 };
const keys = new Set();
const hintEl = document.getElementById('hint');
const HINT = {
  tour: 'Auto tour · T stops it · click Sail to steer the boat yourself · H hides the UI',
  sail: 'W/S row · A/D steer · drag or click to look · F fly · T tour · Esc releases the mouse',
  fly: 'Fly · WASD · E/Space up · Q/C down · Shift fast · F back to the boat · T tour',
  touch: 'Drag to look · two fingers to move forward · buttons switch modes',
};
function setMode(m) {
  if (m === 'sail' && mode !== 'sail') { sail.x = boatState.x; sail.z = boatState.z; sail.heading = boatState.heading; sail.v = 3; sail.lookYaw = 0; sail.lookPitch = 0.12; }
  if (m === 'fly' && mode !== 'fly') { const d = new THREE.Vector3(); camera.getWorldDirection(d); yaw = Math.atan2(d.x, d.z); pitch = Math.asin(clamp(d.y, -1, 1)); }
  if (m !== 'tour') lookOff.yaw = lookOff.pitch = 0;
  mode = m;
  hintEl.textContent = TOUCH ? (m === 'tour' ? HINT.tour.replace('T stops it · ', '') : HINT.touch) : HINT[m];
  for (const [id, mm2] of [['bTour', 'tour'], ['bSail', 'sail'], ['bFly', 'fly']]) document.getElementById(id)?.classList.toggle('on', m === mm2);
  if (m === 'tour' && document.pointerLockElement) document.exitPointerLock();
}
const touches = new Map();
if (!CAPTURE) {
  document.getElementById('bTour').onclick = () => setMode('tour');
  document.getElementById('bSail').onclick = () => setMode('sail');
  document.getElementById('bFly').onclick = () => setMode('fly');
  document.getElementById('bHide').onclick = () => document.getElementById('ui').classList.toggle('hidden');
  addEventListener('keydown', e => {
    keys.add(e.code);
    if (e.code === 'KeyT') setMode(mode === 'tour' ? 'sail' : 'tour');
    if (e.code === 'KeyF') setMode(mode === 'fly' ? 'sail' : 'fly');
    if (e.code === 'KeyH') document.getElementById('ui').classList.toggle('hidden');
    if (e.code === 'Space') e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  renderer.domElement.addEventListener('click', () => { if (!TOUCH) { if (mode === 'tour') setMode('sail'); renderer.domElement.requestPointerLock?.(); } });
  addEventListener('mousemove', e => {
    if (document.pointerLockElement !== renderer.domElement || mode === 'tour') return;
    if (mode === 'sail') { sail.lookYaw -= e.movementX * 0.0022; sail.lookPitch = clamp(sail.lookPitch - e.movementY * 0.0022, -0.6, 1.45); }
    else { yaw -= e.movementX * 0.0022; pitch = clamp(pitch - e.movementY * 0.0022, -1.45, 1.45); }
  });
  renderer.domElement.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  renderer.domElement.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) return;
    const t = touches.get(e.pointerId); const dx = e.clientX - t.x, dy = e.clientY - t.y; t.x = e.clientX; t.y = e.clientY;
    if (touches.size === 1) {
      if (mode === 'tour') { lookOff.yaw = clamp(lookOff.yaw + dx * 0.004, -1.2, 1.2); lookOff.pitch = clamp(lookOff.pitch + dy * 0.003, -0.6, 0.6); }
      else if (mode === 'sail') { sail.lookYaw += dx * 0.005; sail.lookPitch = clamp(sail.lookPitch + dy * 0.005, -0.6, 1.45); }
      else { yaw += dx * 0.005; pitch = clamp(pitch + dy * 0.005, -1.45, 1.45); }
    }
  });
  const end = e => { touches.delete(e.pointerId); };
  renderer.domElement.addEventListener('pointerup', end); renderer.domElement.addEventListener('pointercancel', end);
}
const _fw = new THREE.Vector3(), _rt = new THREE.Vector3(), _mv = new THREE.Vector3(), _la = new THREE.Vector3();
function sailUpdate(dt, t) {
  const fwd = keys.has('KeyW') || keys.has('ArrowUp') || touches.size >= 2, back = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft'), right = keys.has('KeyD') || keys.has('ArrowRight');
  sail.v = clamp(sail.v + ((fwd ? 4 : 0) - (back ? 4 : 0)) * dt - sail.v * 0.12 * dt, -3, 9);
  sail.heading += ((left ? 1 : 0) - (right ? 1 : 0)) * dt * 0.5 * clamp(0.3 + Math.abs(sail.v) * 0.2, 0, 1);
  const fx = -Math.sin(sail.heading), fz = -Math.cos(sail.heading);
  const nx = sail.x + (fx * sail.v) * dt, nz = sail.z + (fz * sail.v - 1.2) * dt; // current pulls south
  if (shoreAt(nx, nz) > 6 && nz > -700 && nz < 1750) { sail.x = nx; sail.z = nz; } else sail.v *= -0.3;
  updateBoats(t, { x: sail.x, z: sail.z, heading: sail.heading });
  _p.set(...SEAT); myBoat.localToWorld(_p); camera.position.copy(_p);
  const h = sail.heading + sail.lookYaw;
  _fw.set(-Math.sin(h) * Math.cos(sail.lookPitch), Math.sin(sail.lookPitch), -Math.cos(h) * Math.cos(sail.lookPitch));
  camera.up.set(0, 1, 0); camera.lookAt(_la.copy(_p).add(_fw)); fovMul = 1; applyFov();
}
function flyUpdate(dt, t) {
  updateBoats(t, { x: boatState.x, z: boatState.z, heading: boatState.heading });
  _fw.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const fwH = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  _rt.crossVectors(fwH, UPV).normalize();
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const sp = (run ? 110 : 26) * dt;
  _mv.set(0, 0, 0);
  if (keys.has('KeyW') || keys.has('ArrowUp') || touches.size >= 2) _mv.add(_fw);
  if (keys.has('KeyS') || keys.has('ArrowDown')) _mv.sub(_fw);
  if (keys.has('KeyD') || keys.has('ArrowRight')) _mv.add(_rt);
  if (keys.has('KeyA') || keys.has('ArrowLeft')) _mv.sub(_rt);
  if (keys.has('KeyE') || keys.has('Space')) _mv.y += 1; if (keys.has('KeyQ') || keys.has('KeyC')) _mv.y -= 1;
  if (_mv.lengthSq() > 0) _mv.normalize().multiplyScalar(sp);
  const cp = camera.position; cp.add(_mv); cp.y = clamp(cp.y, WATER_Y + 1.0, 2500);
  camera.up.set(0, 1, 0); camera.lookAt(_la.copy(cp).add(_fw)); fovMul = 1; applyFov();
}

// ---------------------------------------------------------------- frame
const _fwd = new THREE.Vector3(), _tc = new THREE.Vector3();
function updateShadowCam() {
  camera.getWorldDirection(_fwd);
  _fwd.y = 0; if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1); _fwd.normalize();
  const reach = SH * 0.6;
  _tc.copy(camera.position).addScaledVector(_fwd, reach); _tc.y = 30;
  const texel = (2 * SH) / sun.shadow.mapSize.x;
  _tc.x = Math.round(_tc.x / texel) * texel; _tc.z = Math.round(_tc.z / texel) * texel;
  sun.target.position.copy(_tc); sun.position.copy(_tc).addScaledVector(sunDir, 1500); sun.target.updateMatrixWorld();
}
const _rp = new THREE.Plane(), _cp4 = new THREE.Vector4(), _q4b = new THREE.Vector4(), _rl = new THREE.Vector3(), _rm = new THREE.Matrix4();
const _wn = new THREE.Vector3(0, 1, 0), _wpt = new THREE.Vector3();
const _bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
function renderReflection(R) {
  const cp = camera.position, Y = R.y, rc = R.cam;
  rc.position.set(cp.x, 2 * Y - cp.y, cp.z);
  _rm.extractRotation(camera.matrixWorld);
  _rl.set(0, 0, -1).applyMatrix4(_rm).add(cp); _rl.y = 2 * Y - _rl.y;
  rc.up.set(0, 1, 0).applyMatrix4(_rm); rc.up.y = -rc.up.y;
  rc.lookAt(_rl); rc.near = camera.near; rc.far = camera.far; rc.updateMatrixWorld();
  rc.projectionMatrix.copy(camera.projectionMatrix);
  R.mat.copy(_bias).multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
  _wpt.set(0, Y, 0); _rp.setFromNormalAndCoplanarPoint(_wn, _wpt); _rp.applyMatrix4(rc.matrixWorldInverse);
  _cp4.set(_rp.normal.x, _rp.normal.y, _rp.normal.z, _rp.constant);
  const e = rc.projectionMatrix.elements;
  _q4b.set((Math.sign(_cp4.x) + e[8]) / e[0], (Math.sign(_cp4.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  _cp4.multiplyScalar(2 / _cp4.dot(_q4b));
  e[2] = _cp4.x; e[6] = _cp4.y; e[10] = _cp4.z + 1 - 0.003; e[14] = _cp4.w;
  rc.projectionMatrixInverse.copy(rc.projectionMatrix).invert();
  skyMesh.position.copy(rc.position);
  R.mesh.visible = false; const bv = birdMesh.visible; birdMesh.visible = false;
  renderer.setRenderTarget(R.rt); renderer.render(scene, rc);
  R.mesh.visible = true; birdMesh.visible = bv;
}
const _sp = new THREE.Vector3(), _sd = new THREE.Vector3();
function updateSunScreen() {
  _sd.copy(sunDir).transformDirection(camera.matrixWorldInverse);
  if (_sd.z >= -0.02) { fogPass.uniforms.uSunVis.value = 0; return; }
  _sp.copy(sunDir).multiplyScalar(10000).add(camera.position).project(camera);
  fogPass.uniforms.uSunUv.value.set(_sp.x * 0.5 + 0.5, _sp.y * 0.5 + 0.5);
  const off = Math.max(Math.abs(_sp.x), Math.abs(_sp.y));
  fogPass.uniforms.uSunVis.value = clamp(1.6 - off * 0.6, 0, 1) * THREE.MathUtils.smoothstep(-_sd.z, 0.02, 0.25);
}
function renderFrame(t) {
  U.uTime.value = t; fogPass.uniforms.uTime.value = t; finishPass.uniforms.uTime.value = t;
  camera.updateMatrixWorld();
  updateShadowCam();
  U.uSunView.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
  fogPass.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
  fogPass.uniforms.uProj.value.copy(camera.projectionMatrix);
  fogPass.uniforms.uCamWorld.value.copy(camera.matrixWorld);
  fogPass.uniforms.uCamPos.value.copy(camera.position);
  updateSunScreen();
  renderer.shadowMap.needsUpdate = true;
  if (QT.refl > 0) { riverRefl.use.value = camera.position.y < 900 ? 1 : 0; if (riverRefl.use.value) renderReflection(riverRefl); }
  skyMesh.position.copy(camera.position);
  renderer.setRenderTarget(sceneRT); renderer.render(scene, camera); renderer.setRenderTarget(null);
  composer.render();
}

// ---------------------------------------------------------------- capture API + loop
window.__scene = {
  TOUR_LEN, SHOTS: Object.keys(SHOTS),
  renderAt(t) { tourCamera(t); renderFrame(t); return true; },
  renderShot(name) { const t = applyShot(name); renderFrame(t); return true; },
  renderPose(pos, look, t = 0, fov = 1) { updateBoats(t); camera.position.set(...pos); camera.up.set(0, 1, 0); camera.lookAt(new THREE.Vector3(...look)); fovMul = fov; applyFov(); renderFrame(t); return true; },
  info() { return { tier: TIER, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, kings: KINGS.map(k => [k.x, +k.top.toFixed(1), k.hand.toArray().map(v => +v.toFixed(1)), k.face.toArray().map(v => +v.toFixed(1))]), falls: falls.map(f => [f.lip.x | 0, f.lip.y | 0, f.lip.z | 0]), boat: [boatState.x | 0, boatState.z | 0], cam: camera.position.toArray().map(v => +v.toFixed(1)) }; },
  boatZ, shoreAt,
};
loadEl.classList.add('done');
if (CLEAN) document.getElementById('ui').style.display = 'none';
setMode('tour');
tourCamera(0);
window.__ready = true;
if (!CAPTURE) {
  let last = performance.now(), simT = 0, acc = 0, frames = 0;
  const fpsEl = document.getElementById('fps');
  renderer.setAnimationLoop(() => {
    const now = performance.now(); const dt = Math.min(0.1, (now - last) / 1000); last = now;
    simT += dt;
    if (mode === 'tour') { tourT += dt; if (tourT > TOUR_LEN + 5) tourT = 0; tourCamera(Math.min(tourT, TOUR_LEN)); lookOff.yaw *= 0.995; lookOff.pitch *= 0.995; }
    else if (mode === 'sail') sailUpdate(dt, simT); else flyUpdate(dt, simT);
    renderFrame(mode === 'tour' ? tourT : simT);
    acc += dt; frames++;
    if (acc > 1.5) {
      const fps = frames / acc; fpsEl.textContent = fps.toFixed(0) + ' fps · ' + TIER + ' · ' + Math.round(renderScale * 100) + '%';
      if (fps < 28 && renderScale > 0.5) { renderScale = Math.max(0.5, renderScale * 0.85); setSizes(); }
      else if (fps > 55 && renderScale < 1) { renderScale = Math.min(1, renderScale * 1.1); setSizes(); }
      acc = 0; frames = 0;
    }
  });
}
