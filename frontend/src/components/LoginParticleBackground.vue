<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";
import * as THREE from "three";
import { createLoginParticleFeedback, createLoginPointerTrail, LOGIN_EXIT_DURATION_MS, LOGIN_TRAIL_SLOTS } from "../utils/loginParticleEffects.js";

const props = defineProps({
  interactive: {
    type: Boolean,
    default: true
  },
  centerSelector: {
    type: String,
    default: ""
  },
  isPanelHovered: {
    type: Boolean,
    default: false
  },
  isInputActive: {
    type: Boolean,
    default: false
  },
  hoveredField: {
    type: String,
    default: ""
  },
  succeeded: {
    type: Boolean,
    default: false
  },
  failed: {
    type: Boolean,
    default: false
  },
  submitting: {
    type: Boolean,
    default: false
  }
});

const canvasRef = ref(null);
const fieldRef = ref(null);

let cleanup = () => {};

// --- 1. Fast 2D Poisson Disk Sampling (Bridson's Algorithm) ---
function generatePoissonDiskPoints(width, height, minDistance, maxDistance, tries = 20) {
  const cellSize = minDistance / Math.SQRT2;
  const gridWidth = Math.ceil(width / cellSize);
  const gridHeight = Math.ceil(height / cellSize);
  const grid = new Int32Array(gridWidth * gridHeight).fill(-1);

  const points = [];
  const activeList = [];

  function addPoint(x, y) {
    const point = [x, y];
    const index = points.length;
    points.push(point);
    activeList.push(index);
    const gx = Math.floor(x / cellSize);
    const gy = Math.floor(y / cellSize);
    if (gx >= 0 && gx < gridWidth && gy >= 0 && gy < gridHeight) {
      grid[gy * gridWidth + gx] = index;
    }
    return point;
  }

  // Initial center point
  addPoint(width * 0.5, height * 0.5);

  while (activeList.length > 0) {
    const randIdx = Math.floor(Math.random() * activeList.length);
    const pointIdx = activeList[randIdx];
    const point = points[pointIdx];
    let found = false;

    for (let t = 0; t < tries; t++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = minDistance + Math.random() * (maxDistance - minDistance);
      const nx = point[0] + Math.cos(angle) * radius;
      const ny = point[1] + Math.sin(angle) * radius;

      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const gx = Math.floor(nx / cellSize);
        const gy = Math.floor(ny / cellSize);

        let ok = true;
        const minX = Math.max(0, gx - 2);
        const maxX = Math.min(gridWidth - 1, gx + 2);
        const minY = Math.max(0, gy - 2);
        const maxY = Math.min(gridHeight - 1, gy + 2);

        for (let y = minY; y <= maxY && ok; y++) {
          for (let x = minX; x <= maxX; x++) {
            const neighbor = grid[y * gridWidth + x];
            if (neighbor !== -1) {
              const dx = points[neighbor][0] - nx;
              const dy = points[neighbor][1] - ny;
              if (dx * dx + dy * dy < minDistance * minDistance) {
                ok = false;
                break;
              }
            }
          }
        }

        if (ok) {
          addPoint(nx, ny);
          found = true;
          break;
        }
      }
    }

    if (!found) {
      activeList[randIdx] = activeList[activeList.length - 1];
      activeList.pop();
    }
  }

  return points;
}

// --- 2. Lightweight JS Simplex Noise for natural cursor wandering ---
class SimpleNoise1D {
  constructor() {
    this.p = new Uint8Array(512);
    const permutation = new Uint8Array(256);
    for (let i = 0; i < 256; i++) permutation[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
    }
    for (let i = 0; i < 512; i++) this.p[i] = permutation[i & 255];
  }
  getVal(x) {
    const xi = Math.floor(x);
    const xf = x - xi;
    const s = xf * xf * (3 - 2 * xf);
    const v0 = (this.p[xi & 255] / 255.0);
    const v1 = (this.p[(xi + 1) & 255] / 255.0);
    return v0 + s * (v1 - v0);
  }
}

// --- 3. GLSL Shaders with time-based damping ---
const NOISE_GLSL = `
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + 1.0 * C.xxx;
    vec3 x2 = x0 - i2 + 2.0 * C.xxx;
    vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;

    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));

    float n_ = 1.0 / 7.0;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }
`;

const simVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

const simFragmentShader = `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uPosition;
  uniform sampler2D uPosRefs;
  uniform vec2 uRingPos;
  uniform float uTime;
  uniform float uDeltaTime;
  uniform float uRingRadius;
  uniform float uRingWidth;
  uniform float uRingWidth2;
  uniform float uRingDisplacement;
  uniform float uInteractionStrength;

  ${NOISE_GLSL}

  void main() {
    vec2 simTexCoords = vUv;
    vec4 pFrame = texture2D(uPosition, simTexCoords);

    float scale = pFrame.z;
    float velocity = pFrame.w;
    vec2 refPos = texture2D(uPosRefs, simTexCoords).xy;

    float time = uTime * 0.5;
    vec2 curentPos = refPos;

    vec2 pos = pFrame.xy;
    pos *= 0.8;

    float dist = distance(curentPos.xy, uRingPos);

    float noise0 = snoise(vec3(curentPos.xy * 0.2 + vec2(18.4924, 72.9744), time * 0.5));
    float dist1 = distance(curentPos.xy + (noise0 * 0.005), uRingPos);

    float t = smoothstep(uRingRadius - (uRingWidth * 2.0), uRingRadius, dist) - smoothstep(uRingRadius, uRingRadius + uRingWidth, dist1);
    float t2 = smoothstep(uRingRadius - (uRingWidth2 * 2.0), uRingRadius, dist) - smoothstep(uRingRadius, uRingRadius + uRingWidth2, dist1);
    float t3 = 1.0 - smoothstep(uRingRadius, uRingRadius + uRingWidth2, dist);

    t = pow(max(t, 0.0), 2.0);
    t2 = pow(max(t2, 0.0), 3.0);

    t += t2 * 3.0;
    t += t3 * 0.4;
    t += snoise(vec3(curentPos.xy * 30.0 + vec2(11.4924, 12.9744), time * 0.5)) * t3 * 0.5;

    float nS = snoise(vec3(curentPos.xy * 2.0 + vec2(18.4924, 72.9744), time * 0.5));
    t += pow((nS + 1.5) * 0.5, 2.0) * 0.6;

    // Multi-scale noise fields
    float noise1 = snoise(vec3(curentPos.xy * 4.0 + vec2(88.494, 32.4397), time * 0.35));
    float noise2 = snoise(vec3(curentPos.xy * 4.0 + vec2(50.904, 120.947), time * 0.35));
    float noise3 = snoise(vec3(curentPos.xy * 20.0 + vec2(18.4924, 72.9744), time * 0.5));
    float noise4 = snoise(vec3(curentPos.xy * 20.0 + vec2(50.904, 120.947), time * 0.5));

    vec2 disp = vec2(noise1, noise2) * 0.03;
    disp += vec2(noise3, noise4) * 0.005;

    // Subtle sinusoidal wave
    disp.x += sin((refPos.x * 20.0) + (time * 4.0)) * 0.02 * clamp(dist, 0.0, 1.0);
    disp.y += cos((refPos.y * 20.0) + (time * 3.0)) * 0.02 * clamp(dist, 0.0, 1.0);

    // Keep the field gentle while the user interacts with the form.
    pos -= (uRingPos - (curentPos + disp)) * pow(t2, 0.75) * uRingDisplacement * uInteractionStrength;

    // Normalize the original 60 Hz recurrence to elapsed time.
    float frameStep = uDeltaTime * 60.0;
    scale = mix(scale, t, 1.0 - pow(0.8, frameStep));

    // The old position recurrence is p' = 0.2 * p + offset.
    vec2 finalPos = curentPos + disp + (pos * 0.25);
    vec2 settledPos = (finalPos - pFrame.xy * 0.2) / 0.8;
    finalPos = mix(pFrame.xy, settledPos, 1.0 - pow(0.2, frameStep));

    velocity = mix(velocity, scale * 0.5, 1.0 - pow(0.5, frameStep));

    gl_FragColor = vec4(finalPos, scale, velocity);
  }
`;

const renderVertexShader = `
  precision highp float;
  attribute vec4 seeds;

  uniform sampler2D uPosition;
  uniform float uTime;
  uniform float uParticleScale;
  uniform float uDisplayScale;
  uniform vec4 uTrailSegments[${LOGIN_TRAIL_SLOTS}];
  uniform float uTrailStrengths[${LOGIN_TRAIL_SLOTS}];
  uniform float uTrailRadius;
  uniform float uSuccess;
  uniform float uPixelRatio;
  uniform int uColorScheme;

  varying vec4 vSeeds;
  varying float vVelocity;
  varying vec2 vLocalPos;
  varying vec2 vScreenPos;
  varying float vScale;
  varying float vTrail;

  void main() {
    vec4 pos = texture2D(uPosition, uv);
    vSeeds = seeds;

    // Highlight only existing particles near recent mouse path segments.
    vTrail = 0.0;
    for (int i = 0; i < ${LOGIN_TRAIL_SLOTS}; i++) {
      if (uTrailStrengths[i] > 0.0) {
        vec2 start = uTrailSegments[i].xy;
        vec2 segment = uTrailSegments[i].zw - start;
        float along = clamp(dot(pos.xy - start, segment) / max(dot(segment, segment), 0.000001), 0.0, 1.0);
        float dist = distance(pos.xy, start + segment * along);
        float highlight = (1.0 - smoothstep(0.0, uTrailRadius, dist)) * uTrailStrengths[i];
        vTrail = max(vTrail, highlight);
      }
    }
    vTrail *= 1.0 - uSuccess;

    // One outward ease on success, with slight variation between particles.
    float spread = 1.0 - pow(1.0 - uSuccess, 3.0);
    vec2 direction = pos.xy / max(length(pos.xy), 0.0001);
    pos.xy += direction * spread * (0.065 + seeds.x * 0.055);

    vVelocity = pos.w;
    vScale = pos.z + vTrail * 0.14;
    vLocalPos = pos.xy;
    vec4 viewSpace = modelViewMatrix * vec4(vec3(pos.xy, 0.0), 1.0);

    gl_Position = projectionMatrix * viewSpace;
    vScreenPos = gl_Position.xy;

    gl_PointSize = (vScale * 7.0) * (uPixelRatio * 0.5) * uParticleScale * uDisplayScale * (1.0 + vTrail * 0.12);
  }
`;

const renderFragmentShader = `
  precision highp float;

  varying vec4 vSeeds;
  varying vec2 vScreenPos;
  varying vec2 vLocalPos;
  varying float vScale;
  varying float vVelocity;
  varying float vTrail;

  uniform vec3 uColor1;
  uniform vec3 uColor2;
  uniform vec3 uColor3;
  uniform vec3 uHoverColor;
  uniform vec3 uErrorColor;
  uniform float uError;
  uniform vec3 uPendingColor;
  uniform float uPending;
  uniform float uFieldHover;
  uniform float uSuccess;
  uniform vec2 uRingPos;
  uniform vec2 uRez;
  uniform float uAlpha;
  uniform float uTime;
  uniform int uColorScheme;

  ${NOISE_GLSL}

  // Signed distance function for rounded box (capsule / pill shape)
  float sdRoundBox(in vec2 p, in vec2 b, in vec4 r) {
    r.xy = (p.x > 0.0) ? r.xy : r.zw;
    r.x  = (p.y > 0.0) ? r.x  : r.y;
    vec2 q = abs(p) - b + r.x;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r.x;
  }

  // Rotate 2D uv by angle
  vec2 rotate(vec2 v, float a) {
    float s = sin(a);
    float c = cos(a);
    mat2 m = mat2(c, s, -s, c);
    return m * v;
  }

  void main() {
    float uBorderSize = 0.2;
    float ratio = uRez.x / uRez.y;

    // Noise fields
    float noiseAngle = snoise(vec3(vLocalPos * 10.0 + vec2(18.4924, 72.9744), uTime * 0.85));
    float noiseColor = snoise(vec3(vLocalPos * 2.0 + vec2(74.664, 91.556), uTime * 0.5));
    noiseColor = (noiseColor + 1.0) * 0.5;

    // Magnetic shockwave orientation: angle between particle and ring center
    float angle = atan(vLocalPos.y - uRingPos.y, vLocalPos.x - uRingPos.x);

    vec2 uv = gl_PointCoord.xy;
    uv -= vec2(0.5);
    uv.y *= -1.0;
    // Rotate capsule UV to align with force field lines
    uv = rotate(uv, -angle + (noiseAngle * 0.5));

    // Three-color ramp interpolation
    float h = 0.8;
    float progress = smoothstep(0.0, 0.75, pow(noiseColor, 2.0));
    vec3 col = mix(mix(uColor1, uColor2, progress / h), mix(uColor2, uColor3, (progress - h) / (1.0 - h)), step(h, progress));
    // Hover accent follows the field type, independent of the base palette.
    vec3 color = mix(col, uHoverColor, uFieldHover);
    vec3 accentColor = color;

    float rounded = sdRoundBox(uv, vec2(0.5, 0.2), vec4(0.25));
    rounded = 1.0 - smoothstep(0.0, 0.1, rounded);

    // Alpha smoothly modulated by scale
    float a = uAlpha * rounded * smoothstep(0.1, 0.2, vScale);
    if (a < 0.01) {
      discard;
    }

    color = clamp(color, 0.0, 1.0);
    color = mix(color, color * clamp(vVelocity, 0.0, 1.0), float(uColorScheme));
    float successLight = sin(uSuccess * 3.14159265);
    float highlight = max(vTrail * 0.55, successLight * 0.45);
    color = mix(color, clamp(accentColor * 1.15 + vec3(0.04), 0.0, 1.0), highlight);
    color = mix(color, uPendingColor, uPending);
    // Error feedback takes precedence over waiting and hover accents.
    color = mix(color, uErrorColor, uError);

    gl_FragColor = vec4(color, clamp(a, 0.0, 1.0));
  }
`;

onMounted(() => {
  const canvas = canvasRef.value;
  const field = fieldRef.value;
  if (!canvas || !field) return;

  let width = field.offsetWidth || window.innerWidth || 1;
  let height = field.offsetHeight || window.innerHeight || 1;

  // Mobile optimization: clamp DPR and dynamically scale particle density for small screens
  const isMobile = window.innerWidth < 768;
  const maxDPR = isMobile ? 1.5 : 2.0;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, maxDPR);

  const PARTICLES_SCALE = 0.59;
  const MOTION_SPEED = 0.45;
  const RING_WIDTH = 0.018;
  const RING_WIDTH2 = 0.107;
  const RING_DISPLACEMENT = 0.4;
  const pointerTrail = createLoginPointerTrail();
  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = motionPreference.matches;

  // Detect dark theme
  function isDarkMode() {
    return (
      document.documentElement.classList.contains("dark") ||
      document.documentElement.getAttribute("data-theme") === "dark"
    );
  }

  let isDark = isDarkMode();

  const colorPalettes = {
    light: {
      color1: new THREE.Color("#2c64ed"), // Google Blue
      color2: new THREE.Color("#f84242"), // Google Red
      color3: new THREE.Color("#ffcf03"), // Google Yellow
      hoverColor: new THREE.Color("#f97316"),
      loginColor: new THREE.Color("#16a34a"),
      errorColor: new THREE.Color("#dc4545"),
      pendingColor: new THREE.Color("#309bb5"),
      scheme: 1,
      bg: new THREE.Color(0xffffff)
    },
    dark: {
      color1: new THREE.Color("#7189ff"),
      color2: new THREE.Color("#3074f9"),
      color3: new THREE.Color("#000000"),
      hoverColor: new THREE.Color("#ffb454"),
      loginColor: new THREE.Color("#4ade80"),
      errorColor: new THREE.Color("#fb7777"),
      pendingColor: new THREE.Color("#70cddd"),
      scheme: 0,
      bg: new THREE.Color(0x0f172a)
    }
  };

  // 1. Setup Three.js Renderer
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
    stencil: false,
    precision: "highp"
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(pixelRatio);

  // Main Scene & Camera
  const mainScene = new THREE.Scene();
  mainScene.background = null;

  const mainCamera = new THREE.PerspectiveCamera(40, width / height, 0.1, 1000);
  mainCamera.position.z = 3.1;

  // Invisible plane for raycasting mouse coordinates in 3D
  const raycastPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(12.5, 12.5),
    new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
  );
  mainScene.add(raycastPlane);

  const raycaster = new THREE.Raycaster();
  const mouseNDC = new THREE.Vector2(-1000, -1000);
  let isIntersecting = false;
  const intersectionPoint = new THREE.Vector3();

  // 2. Generate Initial Particle Positions using Poisson Disk Sampling
  // Desktop: ~1.5万粒子 (minDistance=3.86) | Mobile: ~5500粒子 (minDistance=6.2)
  const pMinDist = isMobile ? 6.2 : 3.86;
  const pMaxDist = isMobile ? 7.6 : 4.86;
  const rawPoints = generatePoissonDiskPoints(500, 500, pMinDist, pMaxDist, 20);
  const particleCount = rawPoints.length;
  const simSize = 256;
  const totalTexelCount = simSize * simSize;

  // DataTexture RGBA Float
  const initialPosData = new Float32Array(totalTexelCount * 4);
  for (let i = 0; i < particleCount; i++) {
    const idx = i * 4;
    initialPosData[idx + 0] = (rawPoints[i][0] - 250) * (1.0 / 250.0);
    initialPosData[idx + 1] = (rawPoints[i][1] - 250) * (1.0 / 250.0);
    initialPosData[idx + 2] = 0.0;
    initialPosData[idx + 3] = 0.0;
  }

  const posTex = new THREE.DataTexture(
    initialPosData,
    simSize,
    simSize,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  posTex.needsUpdate = true;

  // 3. Setup GPGPU Simulation (Ping-Pong FBOs)
  const renderTargetOptions = {
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.FloatType,
    depthBuffer: false,
    stencilBuffer: false
  };

  let rt1 = new THREE.WebGLRenderTarget(simSize, simSize, renderTargetOptions);
  let rt2 = new THREE.WebGLRenderTarget(simSize, simSize, renderTargetOptions);

  renderer.setRenderTarget(rt1);
  renderer.clear();
  renderer.setRenderTarget(rt2);
  renderer.clear();
  renderer.setRenderTarget(null);

  const simScene = new THREE.Scene();
  const simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const simMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uPosition: { value: posTex },
      uPosRefs: { value: posTex },
      uRingPos: { value: new THREE.Vector2(0, 0) },
      uRingRadius: { value: 0.2 },
      uDeltaTime: { value: 0 },
      uRingWidth: { value: RING_WIDTH },
      uRingWidth2: { value: RING_WIDTH2 },
      uRingDisplacement: { value: RING_DISPLACEMENT },
      uTime: { value: 0 },
      uInteractionStrength: { value: 1.0 }
    },
    vertexShader: simVertexShader,
    fragmentShader: simFragmentShader
  });

  const simQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMaterial);
  simScene.add(simQuad);

  // 4. Setup Render Mesh & Particles Geometry
  const particleGeometry = new THREE.BufferGeometry();
  const uvCoords = new Float32Array(particleCount * 2);
  const dummyPositions = new Float32Array(particleCount * 3);
  const randomSeeds = new Float32Array(particleCount * 4);

  for (let i = 0; i < particleCount; i++) {
    const u = (i % simSize) / simSize;
    const v = Math.floor(i / simSize) / simSize;
    uvCoords[i * 2 + 0] = u;
    uvCoords[i * 2 + 1] = v;

    randomSeeds[i * 4 + 0] = Math.random();
    randomSeeds[i * 4 + 1] = Math.random();
    randomSeeds[i * 4 + 2] = Math.random();
    randomSeeds[i * 4 + 3] = Math.random();
  }

  particleGeometry.setAttribute("position", new THREE.BufferAttribute(dummyPositions, 3));
  particleGeometry.setAttribute("uv", new THREE.BufferAttribute(uvCoords, 2));
  particleGeometry.setAttribute("seeds", new THREE.BufferAttribute(randomSeeds, 4));

  const currentTheme = isDark ? colorPalettes.dark : colorPalettes.light;
  let particleScale = (width / pixelRatio / 2000.0) * PARTICLES_SCALE;
  // Convert a 34 CSS-pixel radius to particle-local coordinates (mesh scale = 5).
  const getTrailRadius = () => (2 * Math.tan(THREE.MathUtils.degToRad(mainCamera.fov / 2)) * mainCamera.position.z / 5) * (34 / height);

  const renderMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uPosition: { value: posTex },
      uTime: { value: 0 },
      uColor1: { value: currentTheme.color1.clone() },
      uColor2: { value: currentTheme.color2.clone() },
      uColor3: { value: currentTheme.color3.clone() },
      uHoverColor: { value: currentTheme.hoverColor.clone() },
      uErrorColor: { value: currentTheme.errorColor.clone() },
      uError: { value: 0.0 },
      uPendingColor: { value: currentTheme.pendingColor.clone() },
      uPending: { value: 0.0 },
      uDisplayScale: { value: 1.0 },
      uFieldHover: { value: 0.0 },
      uTrailSegments: { value: pointerTrail.segments },
      uTrailStrengths: { value: pointerTrail.strengths },
      uTrailRadius: { value: getTrailRadius() },
      uSuccess: { value: 0.0 },
      uAlpha: { value: 1.0 },
      uRingPos: { value: new THREE.Vector2(0, 0) },
      uRez: { value: new THREE.Vector2(width, height) },
      uParticleScale: { value: particleScale },
      uPixelRatio: { value: pixelRatio },
      uColorScheme: { value: currentTheme.scheme }
    },
    vertexShader: renderVertexShader,
    fragmentShader: renderFragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false
  });

  const particleMesh = new THREE.Points(particleGeometry, renderMaterial);
  particleMesh.position.set(0, 0, 0);
  particleMesh.scale.set(5, 5, 5);
  mainScene.add(particleMesh);

  // 5. Interaction Tracking & Physics Loop
  const noise1D = new SimpleNoise1D();
  const ringPos = new THREE.Vector2(0, 0);
  const cursorPos = new THREE.Vector2(0, 0);
  const fixedCenter = new THREE.Vector2(0, 0);
  const centerTarget = props.centerSelector ? field.parentElement?.querySelector(props.centerSelector) : null;
  let lastFrameTime = null;
  let motionTime = 0;
  let everRendered = false;
  let animationFrameId = null;
  let isRunning = true;
  let interactionStrength = 1.0;
  let fieldHoverFactor = 0.0;
  let successStartedAt = null;
  const particleFeedback = createLoginParticleFeedback();
  let trailTouchId = null;

  function updateTheme() {
    isDark = isDarkMode();
    const targetTheme = isDark ? colorPalettes.dark : colorPalettes.light;
    renderMaterial.uniforms.uColor1.value.copy(targetTheme.color1);
    renderMaterial.uniforms.uColor2.value.copy(targetTheme.color2);
    renderMaterial.uniforms.uColor3.value.copy(targetTheme.color3);
    renderMaterial.uniforms.uErrorColor.value.copy(targetTheme.errorColor);
    renderMaterial.uniforms.uPendingColor.value.copy(targetTheme.pendingColor);
    renderMaterial.uniforms.uColorScheme.value = targetTheme.scheme;
    renderMaterial.needsUpdate = true;
  }

  const themeObserver = new MutationObserver(() => {
    updateTheme();
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-theme"]
  });

  function updatePointer(clientX, clientY) {
    const rect = field.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    if (!rect.width || !rect.height || x < 0 || x > rect.width || y < 0 || y > rect.height) {
      onPointerLeave();
      return;
    }

    mouseNDC.x = (x / rect.width) * 2 - 1;
    mouseNDC.y = -(y / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouseNDC, mainCamera);
    const intersects = raycaster.intersectObject(raycastPlane);
    if (intersects.length > 0) {
      isIntersecting = true;
      intersectionPoint.copy(intersects[0].point);
    } else {
      isIntersecting = false;
    }
  }

  function onPointerMove(e) {
    // Touch is handled once via passive touch events, including native scrolling.
    if (!props.interactive || e.pointerType !== "mouse") return;
    updatePointer(e.clientX, e.clientY);
    if (e.pointerType === "mouse" && isIntersecting && !reduceMotion && !props.succeeded && !props.submitting && !props.failed) {
      pointerTrail.record(intersectionPoint.x / 5, intersectionPoint.y / 5, performance.now());
    }
  }

  function onTouchStart(e) {
    if (!props.interactive) return;
    onPointerLeave();
    if (e.touches.length !== 1 || props.succeeded || props.submitting || props.failed) return;
    const target = e.target;
    const isBackground = target?.closest?.(".login-screen") === field.closest(".login-screen")
      && !target.closest(".login-panel, .login-theme-switcher, .login-token-toast, input, textarea, button, a, [contenteditable]");
    if (isBackground) trailTouchId = e.touches[0].identifier;
    onTouchMove(e);
  }

  function onTouchMove(e) {
    if (!props.interactive) return;
    if (e.touches.length !== 1) {
      onPointerLeave();
      return;
    }
    const touch = e.touches[0];
    updatePointer(touch.clientX, touch.clientY);
    if (touch.identifier === trailTouchId && isIntersecting && !reduceMotion && !props.succeeded && !props.submitting && !props.failed) {
      pointerTrail.record(intersectionPoint.x / 5, intersectionPoint.y / 5, performance.now());
    }
  }

  function onPointerLeave() {
    isIntersecting = false;
    mouseNDC.set(-1000, -1000);
    pointerTrail.resetAnchor();
    trailTouchId = null;
  }

  function updateFixedCenter() {
    fixedCenter.set(0, 0);
    if (!centerTarget) return;
    const bounds = field.getBoundingClientRect();
    const target = centerTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = ((target.left + target.width / 2 - bounds.left) / bounds.width) * 2 - 1;
    const y = 1 - ((target.top + target.height / 2 - bounds.top) / bounds.height) * 2;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(mainCamera.fov / 2)) * mainCamera.position.z;
    // The simulation's p' = 0.2p + reference equilibrium scales references by 1.25.
    fixedCenter.set(
      x * halfHeight * mainCamera.aspect / (particleMesh.scale.x * 1.25),
      y * halfHeight / (particleMesh.scale.y * 1.25)
    );
  }

  function onResize() {
    width = field.offsetWidth || window.innerWidth || 1;
    height = field.offsetHeight || window.innerHeight || 1;
    const mobileNow = window.innerWidth < 768;
    pixelRatio = Math.min(window.devicePixelRatio || 1, mobileNow ? 1.5 : 2.0);

    renderer.setSize(width, height);
    renderer.setPixelRatio(pixelRatio);

    mainCamera.aspect = width / height;
    mainCamera.updateProjectionMatrix();
    updateFixedCenter();

    particleScale = (width / pixelRatio / 2000.0) * PARTICLES_SCALE;
    renderMaterial.uniforms.uParticleScale.value = particleScale;
    renderMaterial.uniforms.uRez.value.set(width, height);
    renderMaterial.uniforms.uPixelRatio.value = pixelRatio;
    renderMaterial.uniforms.uTrailRadius.value = getTrailRadius();
    pointerTrail.clear();
    renderMaterial.needsUpdate = true;
  }

  updateFixedCenter();
  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(field);
  if (centerTarget) resizeObserver.observe(centerTarget.parentElement || centerTarget);

  function onMotionPreferenceChange(event) {
    reduceMotion = event.matches;
    pointerTrail.clear();
  }
  motionPreference.addEventListener("change", onMotionPreferenceChange);

  if (props.interactive) {
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onPointerLeave, { passive: true });
    window.addEventListener("touchcancel", onPointerLeave, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onPointerLeave);
  }

  function animate(timestamp) {
    if (!isRunning) return;

    const dt = lastFrameTime === null ? 1 / 60 : Math.min(Math.max((timestamp - lastFrameTime) / 1000, 0), 0.05);
    lastFrameTime = timestamp;
    motionTime += dt * MOTION_SPEED;

    pointerTrail.update(timestamp);
    if (props.submitting || props.failed) pointerTrail.clear();
    if (props.succeeded && successStartedAt === null) {
      successStartedAt = timestamp;
      pointerTrail.clear();
    } else if (!props.succeeded) {
      successStartedAt = null;
    }
    renderMaterial.uniforms.uSuccess.value = reduceMotion || successStartedAt === null
      ? 0
      : Math.min(1, (timestamp - successStartedAt) / LOGIN_EXIT_DURATION_MS);

    // Ease color and size together without speeding up or pulsing the field.
    const hoverBlend = 1 - Math.exp(-dt / 0.18);
    const targetFieldHover = props.hoveredField ? 1.0 : 0.0;
    if (props.hoveredField) {
      const palette = isDark ? colorPalettes.dark : colorPalettes.light;
      const targetColor = props.hoveredField === "account"
        ? palette.color1
        : props.hoveredField === "login" ? palette.loginColor : palette.hoverColor;
      // Start with the right accent; blend when moving between active fields.
      renderMaterial.uniforms.uHoverColor.value.lerp(targetColor, fieldHoverFactor === 0 ? 1 : hoverBlend);
    }
    fieldHoverFactor += (targetFieldHover - fieldHoverFactor) * hoverBlend;
    if (Math.abs(targetFieldHover - fieldHoverFactor) < 0.001) {
      fieldHoverFactor = targetFieldHover;
    }
    renderMaterial.uniforms.uFieldHover.value = fieldHoverFactor;
    const feedback = particleFeedback.update({
      now: timestamp, dt, submitting: props.submitting, failed: props.failed,
      succeeded: props.succeeded, hoverScale: 1 + 0.6 * fieldHoverFactor, reduceMotion
    });
    renderMaterial.uniforms.uPending.value = feedback.pending;
    renderMaterial.uniforms.uError.value = feedback.error;
    renderMaterial.uniforms.uDisplayScale.value = feedback.scale;

    // Hover/focus settles the field instead of exciting repeated pulses.
    const targetStrength = props.submitting ? 0.4 : props.isInputActive ? 0.4 : props.isPanelHovered ? 0.55 : 1.0;
    interactionStrength += (targetStrength - interactionStrength) * (1 - Math.exp(-dt / 0.65));
    simMaterial.uniforms.uInteractionStrength.value = interactionStrength;

    if (!props.interactive) {
      ringPos.copy(fixedCenter);
    } else if (!props.submitting) {
      // Login keeps its existing pointer following and organic wandering.
      const tx = (noise1D.getVal(motionTime * 0.66 + 94.234) - 0.5) * 2.0;
      const ty = (noise1D.getVal(motionTime * 0.75 + 21.028) - 0.5) * 2.0;
      if (isIntersecting) {
        cursorPos.set(
          intersectionPoint.x * 0.175 + tx * 0.04,
          intersectionPoint.y * 0.175 + ty * 0.04
        );
      } else {
        cursorPos.set(tx * 0.2, ty * 0.1);
      }
      const followDuration = isIntersecting ? 1.15 : 1.8;
      ringPos.lerp(cursorPos, 1 - Math.exp(-dt / followDuration));
    }

    // Step A: GPGPU Simulation Pass (Ping-Pong)
    simMaterial.uniforms.uPosition.value = everRendered ? rt1.texture : posTex;
    simMaterial.uniforms.uTime.value = motionTime;
    simMaterial.uniforms.uDeltaTime.value = dt;
    simMaterial.uniforms.uRingRadius.value =
      0.175 + Math.sin(motionTime) * 0.015 + Math.cos(motionTime * 1.5) * 0.006;
    simMaterial.uniforms.uRingPos.value.copy(ringPos);

    renderer.setRenderTarget(rt2);
    renderer.render(simScene, simCamera);
    renderer.setRenderTarget(null);

    // Swap rt1 and rt2
    const tmp = rt1;
    rt1 = rt2;
    rt2 = tmp;
    everRendered = true;

    // Step B: Particle Render Pass
    renderMaterial.uniforms.uPosition.value = rt1.texture;
    renderMaterial.uniforms.uTime.value = motionTime;
    renderMaterial.uniforms.uRingPos.value.copy(ringPos);

    renderer.render(mainScene, mainCamera);

    animationFrameId = requestAnimationFrame(animate);
  }

  function handleVisibilityChange() {
    // Reset only the frame timestamp; preserve the noise and breathing phase.
    lastFrameTime = null;
    if (document.visibilityState === "visible") {
      if (animationFrameId === null) {
        animationFrameId = requestAnimationFrame(animate);
      }
    } else {
      pointerTrail.clear();
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
    }
  }

  document.addEventListener("visibilitychange", handleVisibilityChange);

  // Start loop
  handleVisibilityChange();

  // Cleanup
  cleanup = () => {
    isRunning = false;
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }

    themeObserver.disconnect();
    resizeObserver.disconnect();
    motionPreference.removeEventListener("change", onMotionPreferenceChange);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchend", onPointerLeave);
    window.removeEventListener("touchcancel", onPointerLeave);
    document.documentElement.removeEventListener("pointerleave", onPointerLeave);
    window.removeEventListener("blur", onPointerLeave);

    // Dispose Three.js objects
    particleGeometry.dispose();
    renderMaterial.dispose();
    posTex.dispose();
    rt1.dispose();
    rt2.dispose();
    simMaterial.dispose();
    simQuad.geometry.dispose();
    raycastPlane.geometry.dispose();
    raycastPlane.material.dispose();
    renderer.dispose();
  };
});

onBeforeUnmount(() => {
  cleanup();
});
</script>

<template>
  <div ref="fieldRef" class="login-particle-field" aria-hidden="true">
    <canvas ref="canvasRef" class="login-particle-canvas"></canvas>
  </div>
</template>
