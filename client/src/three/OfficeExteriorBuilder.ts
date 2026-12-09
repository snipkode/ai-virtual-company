import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface SkyUniforms {
  uTopColor: { value: THREE.Color };
  uMidColor: { value: THREE.Color };
  uBottomColor: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uStarIntensity: { value: number };
}

export interface ExteriorBuildResult {
  evHeadlights: THREE.Mesh[];
  skyUniforms: SkyUniforms;
  skylineMaterials: THREE.MeshStandardMaterial[];
  groundMaterial: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
}

function createSkyDomeShader(): {
  material: THREE.ShaderMaterial;
  uniforms: SkyUniforms;
} {
  const uniforms: SkyUniforms = {
    uTopColor: { value: new THREE.Color('#02050e') },
    uMidColor: { value: new THREE.Color('#09162e') },
    uBottomColor: { value: new THREE.Color('#162b4d') },
    uSunDir: { value: new THREE.Vector3(-0.4, 0.55, 0.5).normalize() },
    uSunColor: { value: new THREE.Color('#fbbf24') },
    uStarIntensity: { value: 1.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBottomColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uStarIntensity;
      varying vec3 vWorldDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);
        vec3 col = mix(uBottomColor, uMidColor, smoothstep(-0.05, 0.25, h));
        col = mix(col, uTopColor, smoothstep(0.22, 0.88, h));

        // Soft sun / moon halo
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunDot, 18.0) * 0.42;
        col += uSunColor * pow(sunDot, 220.0) * 1.1;

        // Crisp procedural stars in upper night sky
        if (uStarIntensity > 0.01 && dir.y > 0.06) {
          float s = hash(floor(dir * 260.0));
          if (s > 0.9965) {
            float twinkle = smoothstep(0.9965, 1.0, s) * smoothstep(0.06, 0.35, dir.y);
            col += vec3(0.88, 0.95, 1.0) * twinkle * uStarIntensity * 1.4;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return { material, uniforms };
}

function createBuildingFacadeTexture(
  accentHex: string,
  seedInit: number,
  anisotropy: number
): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#091120';
  ctx.fillRect(0, 0, w, h);

  let seed = seedInit;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const cols = 12;
  const rows = 28;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 1; r < rows - 1; r++) {
    const floorLitProb = 0.25 + rand() * 0.45;
    for (let c = 1; c < cols - 1; c++) {
      if (rand() < floorLitProb) {
        const warm = rand() > 0.45;
        ctx.fillStyle = warm
          ? 'rgba(254, 243, 199, 0.72)'
          : 'rgba(125, 211, 252, 0.65)';
      } else {
        ctx.fillStyle = '#0f1b30';
      }
      ctx.fillRect(c * cellW + 3, r * cellH + 4, cellW - 6, cellH - 8);
    }
  }

  // Crown accent line
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 4, w, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createAsphaltRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle grain
  ctx.fillStyle = 'rgba(255,255,255,0.025)';
  for (let i = 0; i < 900; i++) {
    ctx.fillRect((i * 83) % 512, (i * 131) % 256, 2, 2);
  }

  // Dashed lane divider
  ctx.fillStyle = 'rgba(248, 250, 252, 0.5)';
  for (let x = 24; x < 512; x += 96) {
    ctx.fillRect(x, 124, 48, 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createPlazaStoneTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1f293b';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 64) {
    for (let x = 0; x < 512; x += 64) {
      ctx.fillStyle = ((x + y) / 64) % 2 === 0 ? '#243044' : '#1c2638';
      ctx.fillRect(x + 2, y + 2, 60, 60);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createPlazaTree(scene: THREE.Scene, x: number, z: number, scale = 1): void {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  tree.scale.setScalar(scale);

  const planter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.62, 0.34, 18),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.65 })
  );
  planter.position.y = 0.17;
  planter.receiveShadow = true;
  tree.add(planter);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.16, 1.85, 10),
    new THREE.MeshStandardMaterial({ color: '#452b18', roughness: 0.9 })
  );
  trunk.position.y = 1.1;
  trunk.castShadow = true;
  tree.add(trunk);

  const leafMat1 = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.78 });
  const leafMat2 = new THREE.MeshStandardMaterial({ color: '#166534', roughness: 0.82 });
  for (const [cx, cy, cz, r, alt] of [
    [0, 2.4, 0, 0.92, false],
    [-0.55, 2.05, 0.25, 0.66, true],
    [0.52, 2.1, -0.22, 0.64, false],
    [0.12, 2.85, 0.15, 0.58, true],
  ] as Array<[number, number, number, number, boolean]>) {
    const canopy = new THREE.Mesh(
      new THREE.DodecahedronGeometry(r, 1),
      alt ? leafMat2 : leafMat1
    );
    canopy.position.set(cx, cy, cz);
    canopy.castShadow = true;
    tree.add(canopy);
  }

  scene.add(tree);
}

function createAutonomousEvSedan(scene: THREE.Scene, x: number, z: number): THREE.Mesh[] {
  const ev = new THREE.Group();
  ev.position.set(x, 0, z);
  ev.rotation.y = -Math.PI / 2; // Parked facing West along drop-off lane

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: '#e2e8f0',
    metalness: 0.55,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const cabinGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#0f172a',
    metalness: 0.2,
    roughness: 0.06,
    clearcoat: 1.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#09090b', roughness: 0.82 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.9, roughness: 0.2 });

  const chassis = new THREE.Mesh(
    new RoundedBoxGeometry(1.92, 0.58, 4.45, 3, 0.14),
    bodyMat
  );
  chassis.position.set(0, 0.52, 0);
  chassis.castShadow = true;
  ev.add(chassis);

  const cabin = new THREE.Mesh(
    new RoundedBoxGeometry(1.64, 0.52, 2.35, 3, 0.16),
    cabinGlassMat
  );
  cabin.position.set(0, 0.96, -0.15);
  cabin.castShadow = true;
  ev.add(cabin);

  // Wheels
  for (const wx of [-0.9, 0.9]) {
    for (const wz of [-1.38, 1.38]) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 18), tireMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(wx, 0.32, wz);
      ev.add(tire);

      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.23, 12), rimMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(wx, 0.32, wz);
      ev.add(rim);
    }
  }

  // Headlight LED bar (+Z front) & Taillight LED bar (-Z rear)
  const headLed = new THREE.Mesh(
    new THREE.BoxGeometry(1.62, 0.06, 0.06),
    new THREE.MeshStandardMaterial({ color: '#e0f2fe', emissive: '#38bdf8', emissiveIntensity: 1.8 })
  );
  headLed.position.set(0, 0.58, 2.22);
  ev.add(headLed);

  const tailLed = new THREE.Mesh(
    new THREE.BoxGeometry(1.62, 0.06, 0.06),
    new THREE.MeshStandardMaterial({ color: '#fecaca', emissive: '#ef4444', emissiveIntensity: 1.6 })
  );
  tailLed.position.set(0, 0.62, -2.22);
  ev.add(tailLed);

  // Roof LiDAR sensor puck
  const lidar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.08, 16), rimMat);
  lidar.position.set(0, 1.25, -0.1);
  ev.add(lidar);

  scene.add(ev);
  return [headLed, tailLed];
}

export function buildOfficeExteriorHD(
  scene: THREE.Scene,
  anisotropy: number
): ExteriorBuildResult {
  const textures: THREE.Texture[] = [];
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // 1. Dynamic 4D GLSL Sky Dome (Night / Sunset / Daylight)
  const { material: skyMat, uniforms: skyUniforms } = createSkyDomeShader();
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(125, 32, 24), skyMat);
  scene.add(skyDome);

  // 2. Surrounding Campus Ground Plane (170m x 150m)
  const groundMaterial = new THREE.MeshStandardMaterial({
    color: '#09101d',
    roughness: 0.9,
    metalness: 0.08,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(170, 150), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.025;
  ground.receiveShadow = true;
  scene.add(ground);

  // 3. South Entrance Granite Plaza & Sidewalk (x in [-19, 19], z in [14.1, 20.6])
  const plazaTex = trackTex(createPlazaStoneTexture(anisotropy));
  const plaza = new THREE.Mesh(
    new THREE.BoxGeometry(38, 0.04, 6.6),
    new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.55, metalness: 0.14 })
  );
  plaza.position.set(0, -0.005, 17.3);
  plaza.receiveShadow = true;
  scene.add(plaza);

  // Drop-off Asphalt Boulevard (z = 20.6 .. 27.6)
  const roadTex = trackTex(createAsphaltRoadTexture(anisotropy));
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(96, 7.0),
    new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.85, metalness: 0.05 })
  );
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, -0.01, 24.1);
  road.receiveShadow = true;
  scene.add(road);

  // Glowing Curb Strip between Plaza and Boulevard
  const curb = new THREE.Mesh(
    new THREE.BoxGeometry(40, 0.09, 0.25),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5 })
  );
  curb.position.set(0, 0.02, 20.6);
  scene.add(curb);

  // Two Illuminated Reflective Water Feature Pools flanking Lobby Entrance
  const poolFrameMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45 });
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: '#0284c7',
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.82,
  });
  const poolGlowMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });

  for (const px of [-7.2, 7.2]) {
    const basin = new THREE.Mesh(new RoundedBoxGeometry(6.6, 0.22, 2.8, 2, 0.04), poolFrameMat);
    basin.position.set(px, 0.09, 17.4);
    basin.receiveShadow = true;
    scene.add(basin);

    const water = new THREE.Mesh(new THREE.PlaneGeometry(6.1, 2.3), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(px, 0.205, 17.4);
    scene.add(water);

    const trimGlow = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.02, 0.04), poolGlowMat);
    trimGlow.position.set(px, 0.19, 16.25);
    scene.add(trimGlow);
  }

  // Plaza Bollard Lights along Lobby Walkway
  const bollardMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.8 });
  const bollardGlowMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 1.5,
  });
  for (const bx of [-2.4, 2.4]) {
    for (const bz of [16.0, 18.2, 20.1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.72, 12), bollardMat);
      post.position.set(bx, 0.36, bz);
      post.castShadow = true;
      scene.add(post);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.12, 12), bollardGlowMat);
      cap.position.set(bx, 0.72, bz);
      scene.add(cap);
    }
  }

  // Landscaped Plaza Trees
  for (const [tx, tz, sc] of [
    [-12.6, 17.4, 1.05],
    [-3.6, 19.3, 0.92],
    [3.6, 19.3, 0.92],
    [12.6, 17.4, 1.05],
    [-22.5, -6.0, 1.15],
    [22.5, -4.0, 1.15],
  ] as Array<[number, number, number]>) {
    createPlazaTree(scene, tx, tz, sc);
  }

  // Autonomous Corporate EV Sedan parked in Drop-off Lane
  const evHeadlights = createAutonomousEvSedan(scene, 4.4, 22.3);

  // 4. Distant Illuminated City Skyline (radius 46..74m, clear of CAM-01 & CAM-06)
  const skylineSpecs: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    accent: string;
    seed: number;
  }> = [
    // North Horizon Towers
    { x: -38, z: -46, w: 12, d: 10, h: 38, accent: '#38bdf8', seed: 101 },
    { x: -18, z: -52, w: 14, d: 12, h: 54, accent: '#818cf8', seed: 202 },
    { x: 4, z: -48, w: 11, d: 11, h: 44, accent: '#22d3ee', seed: 303 },
    { x: 24, z: -54, w: 15, d: 12, h: 62, accent: '#f59e0b', seed: 404 },
    { x: 44, z: -44, w: 12, d: 10, h: 36, accent: '#10b981', seed: 505 },
    // East Horizon Towers
    { x: 48, z: -22, w: 11, d: 13, h: 48, accent: '#38bdf8', seed: 606 },
    { x: 52, z: 2, w: 13, d: 12, h: 58, accent: '#a855f7', seed: 707 },
    { x: 46, z: 24, w: 11, d: 11, h: 34, accent: '#22d3ee', seed: 808 },
    // West Horizon Towers (kept behind CAM-01/06 at x <= -46)
    { x: -48, z: -24, w: 12, d: 12, h: 46, accent: '#f59e0b', seed: 909 },
    { x: -52, z: 0, w: 13, d: 13, h: 56, accent: '#38bdf8', seed: 1010 },
    { x: -48, z: 26, w: 11, d: 11, h: 32, accent: '#10b981', seed: 1111 },
    // South Horizon Towers (across boulevard z >= 46)
    { x: -26, z: 50, w: 13, d: 11, h: 42, accent: '#6366f1', seed: 1212 },
    { x: 0, z: 54, w: 14, d: 12, h: 52, accent: '#38bdf8', seed: 1313 },
    { x: 28, z: 48, w: 12, d: 11, h: 38, accent: '#22d3ee', seed: 1414 },
  ];

  const skylineMaterials: THREE.MeshStandardMaterial[] = [];
  const roofCapMat = new THREE.MeshStandardMaterial({ color: '#0b1322', roughness: 0.7 });
  for (const b of skylineSpecs) {
    const tex = trackTex(createBuildingFacadeTexture(b.accent, b.seed, anisotropy));
    const sideMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      map: tex,
      emissive: '#ffffff',
      emissiveMap: tex,
      emissiveIntensity: 0.95,
      roughness: 0.35,
      metalness: 0.45,
    });
    skylineMaterials.push(sideMat);
    const tower = new THREE.Mesh(
      new THREE.BoxGeometry(b.w, b.h, b.d),
      [sideMat, sideMat, roofCapMat, roofCapMat, sideMat, sideMat]
    );
    tower.position.set(b.x, b.h / 2 - 0.05, b.z);
    scene.add(tower);

    // Subtle roof spire / crown glow
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 0.2, 0.25, b.d + 0.2),
      new THREE.MeshBasicMaterial({ color: b.accent })
    );
    crown.position.set(b.x, b.h - 0.1, b.z);
    scene.add(crown);
  }

  return { evHeadlights, skyUniforms, skylineMaterials, groundMaterial, textures };
}
