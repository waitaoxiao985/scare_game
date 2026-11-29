import * as THREE from 'three';

/**
 * 7F 天台夜空（Rooftop Night Sky）
 * ------------------------------------------------------------------
 * - 内翻球穹顶：只有竖直渐变（不含星点，避免低分辨率贴图被放大成柔光斑）
 * - GPU 星点云：星点用 Points 绘制，屏幕尺寸恒定，远近都锐利
 * - 冷月光晕 Sprite + 一盏不投影的月光补光
 * 只在 openSky 楼层启用，1F–6F 完全零开销。
 */

export interface RooftopSkyRig {
  group: THREE.Group;
  update: (elapsed: number, cameraX: number, cameraZ: number, cameraY: number) => void;
  dispose: () => void;
}

const DOME_RADIUS = 38;

function createGradientDomeTexture(): THREE.CanvasTexture {
  const w = 8;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // v=1（天顶）深蓝 → v=0（地平线）雾蓝
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#18283a');
  grad.addColorStop(0.3, '#0d1725');
  grad.addColorStop(0.62, '#070d19');
  grad.addColorStop(1.0, '#03060c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createMoonTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;

  // 外层冷月光晕
  const halo = ctx.createRadialGradient(cx, cy, 18, cx, cy, 124);
  halo.addColorStop(0, 'rgba(214, 232, 248, 0.34)');
  halo.addColorStop(0.35, 'rgba(150, 184, 214, 0.13)');
  halo.addColorStop(0.7, 'rgba(96, 130, 168, 0.05)');
  halo.addColorStop(1, 'rgba(96, 130, 168, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // 月盘
  const disc = ctx.createRadialGradient(cx - 8, cy - 10, 4, cx, cy, 42);
  disc.addColorStop(0, '#f6fbff');
  disc.addColorStop(0.62, '#dfeaf4');
  disc.addColorStop(1, '#b9cbdb');
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(cx, cy, 38, 0, Math.PI * 2);
  ctx.fill();

  // 月海斑点
  let seed = 4041999;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2;
    const r = rand() * 28;
    ctx.fillStyle = `rgba(150, 170, 190, ${0.1 + rand() * 0.14})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3 + rand() * 7, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 星点云：把星点分布在半球壳上，尺寸由着色器按距离衰减并夹紧，
 * 因此不会像低分辨率贴图那样被放大成柔光斑。
 */
function createStarField(count = 760): {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  geometry: THREE.BufferGeometry;
} {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const tints = new Float32Array(count);
  let seed = 20241127;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < count; i++) {
    // 只取地平线以上半球（避免星星穿过地面）
    const theta = rand() * Math.PI * 2;
    const y = 0.06 + Math.pow(rand(), 0.7) * 0.94;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const rad = DOME_RADIUS * 0.94;
    positions[i * 3] = Math.cos(theta) * r * rad;
    positions[i * 3 + 1] = y * rad;
    positions[i * 3 + 2] = Math.sin(theta) * r * rad;
    sizes[i] = rand() < 0.88 ? 0.55 + rand() * 0.75 : 1.1 + rand() * 0.9;
    tints[i] = rand();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aTint', new THREE.BufferAttribute(tints, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aTint;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying vec3 vTint;

      void main() {
        vec3 p = position;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        // 星点按自身亮度给出极小像素尺寸，远处不塌陷、近处不膨胀
        gl_PointSize = clamp(aSize * 1.9 * uPixelRatio, 1.0, 3.4);
        // 极缓慢的闪烁（每颗星相位不同）
        float twinkle = 0.72 + 0.28 * sin(uTime * 0.7 + aTint * 61.0);
        vAlpha = (0.35 + aTint * 0.55) * twinkle;
        vTint = mix(vec3(0.78, 0.86, 1.0), vec3(1.0, 0.95, 0.86), step(0.82, aTint));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vAlpha;
      varying vec3 vTint;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float r2 = dot(d, d);
        if (r2 > 0.25) discard;
        // 中心锐利、边缘一圈极淡的冷光晕
        float core = smoothstep(0.25, 0.02, r2);
        gl_FragColor = vec4(vTint, core * vAlpha * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -9;
  return { points, material, geometry };
}

export function createRooftopSky(): RooftopSkyRig {
  const group = new THREE.Group();

  const domeTex = createGradientDomeTexture();
  const domeGeo = new THREE.SphereGeometry(DOME_RADIUS, 32, 20);
  const domeMat = new THREE.MeshBasicMaterial({
    map: domeTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.renderOrder = -10;
  group.add(dome);

  const stars = createStarField();
  group.add(stars.points);

  const moonTex = createMoonTexture();
  const moonMat = new THREE.SpriteMaterial({
    map: moonTex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    fog: false,
    blending: THREE.AdditiveBlending,
  });
  const moon = new THREE.Sprite(moonMat);
  moon.scale.setScalar(5.5);
  moon.renderOrder = -8;
  group.add(moon);

  // 月面方向补光（不投影，只负责让天台边缘有一层冷青轮廓）
  const moonLight = new THREE.DirectionalLight(0x8fb4d2, 0.16);
  moonLight.position.set(-13, 15.5, -22);
  moonLight.target.position.set(0, 0, 0);
  group.add(moonLight, moonLight.target);

  return {
    group,
    update: (elapsed, cameraX, cameraZ, cameraY) => {
      // 穹顶与星点云始终跟随玩家，避免走出球体
      const cx = cameraX;
      const cy = cameraY - 1.2;
      const cz = cameraZ;
      dome.position.set(cx, cy, cz);
      stars.points.position.set(cx, cy, cz);
      stars.material.uniforms.uTime.value = elapsed;
      // 月光缓慢呼吸 + 月盘跟随（保持在玩家西北方的高空）
      moonMat.opacity = 0.82 + Math.sin(elapsed * 0.32) * 0.08;
      moon.position.set(cx - 15, 11.5, cz - 24);
    },
    dispose: () => {
      domeGeo.dispose();
      domeMat.dispose();
      domeTex.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      moonMat.dispose();
      moonTex.dispose();
      moonLight.dispose();
    },
  };
}
