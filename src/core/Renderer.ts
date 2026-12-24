import * as THREE from 'three';
import type { CameraPose, Vector3Like } from '../types';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDirection;
  void main() {
    vWorldDirection = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uBottom;
  uniform vec3 uSunColor;
  uniform vec3 uSunDirection;
  varying vec3 vWorldDirection;

  void main() {
    vec3 dir = normalize(vWorldDirection);
    float h = dir.y;
    vec3 color = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.52));
    color = mix(color, uBottom, smoothstep(0.0, -0.28, h));

    float sun = max(dot(dir, normalize(uSunDirection)), 0.0);
    float above = smoothstep(-0.08, 0.04, normalize(uSunDirection).y);
    color += uSunColor * (pow(sun, 900.0) * 3.2 + pow(sun, 36.0) * 0.28 + pow(sun, 5.0) * 0.10) * (0.25 + 0.75 * above);

    // A faint warm band along the horizon gives the low-poly valley more depth.
    color = mix(color, uHorizon * 1.06, exp(-abs(h) * 18.0) * 0.28);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

interface LightingKey {
  top: number;
  horizon: number;
  bottom: number;
  fog: number;
  sun: number;
  sunI: number;
  hemiI: number;
  exposure: number;
  hemiSky: number;
  hemiGround: number;
}

const LIGHT_NIGHT: LightingKey = {
  top: 0x060b17,
  horizon: 0x15213a,
  bottom: 0x080c12,
  fog: 0x0c1320,
  sun: 0x93a8de,
  sunI: 0.24,
  hemiI: 0.4,
  exposure: 0.98,
  hemiSky: 0x6f83b4,
  hemiGround: 0x2c3038,
};

const LIGHT_DUSK: LightingKey = {
  top: 0x24355a,
  horizon: 0xef9460,
  bottom: 0x423a35,
  fog: 0xc0916f,
  sun: 0xff9450,
  sunI: 1.75,
  hemiI: 0.62,
  exposure: 1.02,
  hemiSky: 0xa3a5c4,
  hemiGround: 0x50463c,
};

const LIGHT_DAY: LightingKey = {
  top: 0x2f587a,
  horizon: 0xd8bf9c,
  bottom: 0x59604f,
  fog: 0xb9ac94,
  sun: 0xffd09a,
  sunI: 2.6,
  hemiI: 0.92,
  exposure: 1.03,
  hemiSky: 0xb4ccd9,
  hemiGround: 0x5a5646,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function smooth01(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Owns the WebGL context, scene, sky, lights and the first-person camera rig.
 * It knows nothing about gameplay; callers push a camera pose every frame.
 */
export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sunTarget = new THREE.Vector3();
  private readonly lightDirection = new THREE.Vector3(0, 1, 0);
  private readonly skyDirection = new THREE.Vector3(-0.46, 0.58, 0.4).normalize();
  private readonly sky: THREE.Mesh;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly stars: THREE.Points;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly fog: THREE.Fog;
  private readonly cloudMaterial: THREE.MeshBasicMaterial;
  private readonly cloudClusters: Array<{ group: THREE.Group; speed: number }> = [];
  /** Short-lived world light that lets a muzzle flash illuminate nearby ground. */
  private readonly muzzleFlashLight: THREE.PointLight;

  private renderScale = 1;
  private cloudiness = 0;

  // Scratch colors reused every lighting update.
  private readonly cTop = new THREE.Color();
  private readonly cHorizon = new THREE.Color();
  private readonly cBottom = new THREE.Color();
  private readonly cFog = new THREE.Color();
  private readonly cSun = new THREE.Color();
  private readonly cHemiSky = new THREE.Color();
  private readonly cHemiGround = new THREE.Color();
  private readonly cCloud = new THREE.Color();
  private readonly cCloudDay = new THREE.Color(0xf7eddc);
  private readonly cCloudDusk = new THREE.Color(0xf4b085);
  private readonly cCloudNight = new THREE.Color(0x3b4963);
  private readonly cGrey = new THREE.Color(0x969a95);
  private readonly cA = new THREE.Color();
  private readonly cB = new THREE.Color();

  constructor(canvas: HTMLCanvasElement, baseFov: number) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xb9ac94);
    this.fog = new THREE.Fog(0xb9ac94, 58, 270);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      baseFov,
      window.innerWidth / Math.max(window.innerHeight, 1),
      0.08,
      650,
    );
    this.camera.rotation.order = 'YXZ';
    // The camera is in the graph so first-person weapon models (its children) render.
    this.scene.add(this.camera);

    const sky = this.buildSky();
    this.sky = sky.mesh;
    this.skyMaterial = sky.material;
    this.scene.add(this.sky);

    const stars = this.buildStars();
    this.stars = stars.points;
    this.starMaterial = stars.material;
    this.scene.add(this.stars);

    const clouds = this.buildClouds();
    this.cloudMaterial = clouds.material;
    this.scene.add(clouds.group);
    this.scene.add(this.buildMountains());

    const lights = this.buildLights();
    this.sun = lights.sun;
    this.hemi = lights.hemi;

    this.muzzleFlashLight = new THREE.PointLight(0xffc57a, 0, 24, 2);
    this.muzzleFlashLight.name = 'muzzle-flash-light';
    this.muzzleFlashLight.position.set(0, -100, 0);
    this.scene.add(this.muzzleFlashLight);

    this.setTimeOfDay(16, 0);
  }

  private buildSky(): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
    const material = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uTop: { value: new THREE.Color(0x2d4a61) },
        uHorizon: { value: new THREE.Color(0xdcb894) },
        uBottom: { value: new THREE.Color(0x5f6254) },
        uSunColor: { value: new THREE.Color(0xffd7a3) },
        uSunDirection: { value: this.skyDirection.clone() },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), material);
    mesh.name = 'sky-dome';
    mesh.frustumCulled = false;
    mesh.renderOrder = -20;
    return { mesh, material };
  }

  private buildStars(): { points: THREE.Points; material: THREE.PointsMaterial } {
    const count = 520;
    const positions = new Float32Array(count * 3);
    let seed = 1337;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < count; i++) {
      const theta = rand() * Math.PI * 2;
      const y = 0.04 + rand() * 0.96;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      positions[i * 3] = Math.cos(theta) * r * 470;
      positions[i * 3 + 1] = y * 470;
      positions[i * 3 + 2] = Math.sin(theta) * r * 470;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xdfe8ff,
      size: 1.7,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = -19;
    return { points, material };
  }

  /**
   * Low-poly cloud banks drift slowly across the valley. They are built from
   * flat-shaded icosahedrons and tint with the time of day.
   */
  private buildClouds(): { group: THREE.Group; material: THREE.MeshBasicMaterial } {
    const group = new THREE.Group();
    group.name = 'cloud-banks';
    const material = new THREE.MeshBasicMaterial({
      color: 0xf7eddc,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const blobGeo = new THREE.IcosahedronGeometry(1, 1);
    let seed = 90210;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let c = 0; c < 11; c++) {
      const cluster = new THREE.Group();
      const count = 3 + Math.floor(rand() * 3);
      for (let b = 0; b < count; b++) {
        const blob = new THREE.Mesh(blobGeo, material);
        blob.position.set((b - (count - 1) / 2) * 7.5 + (rand() - 0.5) * 4, (rand() - 0.5) * 2.4, (rand() - 0.5) * 7);
        blob.scale.set(7 + rand() * 6, 2.5 + rand() * 1.6, 5.5 + rand() * 4);
        blob.rotation.set(rand() * 0.3, rand() * Math.PI, rand() * 0.2);
        cluster.add(blob);
      }
      const angle = (c / 11) * Math.PI * 2 + 0.35;
      const radius = 95 + rand() * 145;
      cluster.position.set(Math.cos(angle) * radius, 56 + rand() * 22, Math.sin(angle) * radius);
      group.add(cluster);
      this.cloudClusters.push({ group: cluster, speed: 0.55 + rand() * 0.85 });
    }
    return { group, material };
  }

  /** Distant flat-shaded ridges close the horizon beyond the playable valley rim. */
  private buildMountains(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'distant-ridges';
    const nearMat = new THREE.MeshStandardMaterial({ color: 0x5f6d67, roughness: 1, metalness: 0, flatShading: true });
    const farMat = new THREE.MeshStandardMaterial({ color: 0x74807a, roughness: 1, metalness: 0, flatShading: true });
    let seed = 4421;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const layers = [
      { count: 13, rMin: 152, rMax: 176, hMin: 32, hMax: 56, mat: nearMat },
      { count: 15, rMin: 196, rMax: 232, hMin: 46, hMax: 84, mat: farMat },
    ];
    for (const layer of layers) {
      for (let i = 0; i < layer.count; i++) {
        const angle = (i / layer.count) * Math.PI * 2 + (rand() - 0.5) * 0.26;
        const radius = layer.rMin + rand() * (layer.rMax - layer.rMin);
        const height = layer.hMin + rand() * (layer.hMax - layer.hMin);
        const peak = new THREE.Mesh(new THREE.ConeGeometry(height * (0.62 + rand() * 0.22), height, 5, 1), layer.mat);
        peak.position.set(Math.cos(angle) * radius, height * 0.5 - 12, Math.sin(angle) * radius);
        peak.rotation.y = rand() * Math.PI;
        peak.matrixAutoUpdate = false;
        peak.updateMatrix();
        group.add(peak);
      }
    }
    return group;
  }

  private buildLights(): { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight } {
    const hemi = new THREE.HemisphereLight(0xb9ccda, 0x595543, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffd7a3, 2.55);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 170;
    sun.shadow.camera.left = -42;
    sun.shadow.camera.right = 42;
    sun.shadow.camera.top = 42;
    sun.shadow.camera.bottom = -42;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun);
    this.scene.add(sun.target);
    return { sun, hemi };
  }

  /** Parents an object (weapon view model) to the first-person camera. */
  attachViewModel(viewModel: THREE.Object3D): void {
    this.camera.add(viewModel);
  }

  /**
   * Applies the day/night cycle and a weather cloudiness value (0 clear .. 1 overcast).
   * `hours` is the 24h clock time (6 = sunrise, 12 = noon, 18 = sunset).
   */
  setTimeOfDay(hours: number, cloudiness = 0): void {
    this.cloudiness = clamp(cloudiness, 0, 1);

    const dayT = (hours - 6) / 12;
    const e = Math.sin(Math.PI * dayT); // -1 at midnight, +1 at noon

    // Sun path: east at 06:00, high in the south at noon, west at 18:00.
    let hx = Math.cos(Math.PI * dayT);
    let hz = 0.55;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
    const elev = clamp(e, -1, 1) * (60 * Math.PI / 180);
    const ce = Math.cos(elev);
    const se = Math.sin(elev);
    this.skyDirection.set(hx * ce, se, hz * ce);
    (this.skyMaterial.uniforms.uSunDirection.value as THREE.Vector3).copy(this.skyDirection);

    // Blend between night, dusk/dawn and day keys.
    let from: LightingKey;
    let to: LightingKey;
    let t: number;
    if (e <= -0.28) {
      from = LIGHT_NIGHT;
      to = LIGHT_NIGHT;
      t = 0;
    } else if (e < 0.08) {
      from = LIGHT_NIGHT;
      to = LIGHT_DUSK;
      t = smooth01(-0.28, 0.08, e);
    } else if (e < 0.42) {
      from = LIGHT_DUSK;
      to = LIGHT_DAY;
      t = smooth01(0.08, 0.42, e);
    } else {
      from = LIGHT_DAY;
      to = LIGHT_DAY;
      t = 0;
    }

    const mixColor = (target: THREE.Color, key: 'top' | 'horizon' | 'bottom' | 'fog' | 'sun' | 'hemiSky' | 'hemiGround'): void => {
      this.cA.setHex(from[key]);
      this.cB.setHex(to[key]);
      target.copy(this.cA).lerp(this.cB, t);
    };

    mixColor(this.cTop, 'top');
    mixColor(this.cHorizon, 'horizon');
    mixColor(this.cBottom, 'bottom');
    mixColor(this.cFog, 'fog');
    mixColor(this.cSun, 'sun');
    mixColor(this.cHemiSky, 'hemiSky');
    mixColor(this.cHemiGround, 'hemiGround');

    const cloud = this.cloudiness;
    this.cFog.lerp(this.cGrey, cloud * 0.55);
    this.cHorizon.lerp(this.cGrey, cloud * 0.35);

    const uniforms = this.skyMaterial.uniforms;
    (uniforms.uTop.value as THREE.Color).copy(this.cTop);
    (uniforms.uHorizon.value as THREE.Color).copy(this.cHorizon);
    (uniforms.uBottom.value as THREE.Color).copy(this.cBottom);
    (uniforms.uSunColor.value as THREE.Color).copy(this.cSun);

    this.fog.color.copy(this.cFog);
    this.fog.near = 58 - cloud * 28;
    this.fog.far = 270 - cloud * 110;
    (this.scene.background as THREE.Color).copy(this.cFog);

    this.sun.intensity = (from.sunI * (1 - t) + to.sunI * t) * (1 - 0.45 * cloud);
    this.sun.color.copy(this.cSun);
    this.hemi.intensity = (from.hemiI * (1 - t) + to.hemiI * t) * (1 - 0.18 * cloud);
    this.hemi.color.copy(this.cHemiSky);
    this.hemi.groundColor.copy(this.cHemiGround);
    this.renderer.toneMappingExposure = from.exposure * (1 - t) + to.exposure * t;

    // Cloud banks warm at dusk and cool to dark blue at night.
    const lightDay = clamp((e + 0.14) / 0.46, 0, 1);
    const duskGlow = clamp(1 - Math.abs(e - 0.14) / 0.26, 0, 1);
    this.cCloud.copy(this.cCloudNight).lerp(this.cCloudDay, lightDay).lerp(this.cCloudDusk, duskGlow * 0.5);
    this.cloudMaterial.color.copy(this.cCloud);
    this.cloudMaterial.opacity = 0.34 + 0.44 * lightDay + 0.08 * duskGlow - cloud * 0.06;

    // Stars fade in as the sun drops below the horizon and are hidden by cloud.
    this.starMaterial.opacity = clamp((-e - 0.02) * 3.2, 0, 1) * (1 - cloud * 0.85);
    this.stars.visible = this.starMaterial.opacity > 0.01;
  }

  /** Flashes a warm point light at the muzzle so night shots light the ground. */
  pulseMuzzleFlash(position: Vector3Like, strength = 55): void {
    this.muzzleFlashLight.position.set(position.x, position.y, position.z);
    this.muzzleFlashLight.intensity = Math.max(this.muzzleFlashLight.intensity, strength);
  }

  /** Advances decorative cloud drift and decays the muzzle-flash light. Safe in every game state. */
  update(dt: number): void {
    if (dt <= 0) return;
    for (const cloud of this.cloudClusters) {
      cloud.group.position.x += cloud.speed * dt;
      if (cloud.group.position.x > 250) cloud.group.position.x = -250;
    }
    if (this.muzzleFlashLight.intensity > 0) {
      this.muzzleFlashLight.intensity = Math.max(0, this.muzzleFlashLight.intensity - dt * 380);
    }
  }

  /** Toggles shadows and changes the internal render resolution scale. */
  setQuality(shadows: boolean, renderScale: number): void {
    this.renderScale = clamp(renderScale, 0.5, 1);
    this.renderer.shadowMap.enabled = shadows;
    this.sun.castShadow = shadows;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75) * this.renderScale);
    this.renderer.setSize(window.innerWidth, Math.max(window.innerHeight, 1), false);
  }

  /** Keeps the shadow-casting sun frustum centered near the player. */
  focusSun(focus: Vector3Like): void {
    // Keep the shadow light slightly above the horizon even after sunset.
    this.lightDirection.copy(this.skyDirection);
    if (this.lightDirection.y < 0.2) {
      this.lightDirection.y = 0.2;
      this.lightDirection.normalize();
    }
    this.sunTarget.set(focus.x, focus.y, focus.z);
    this.sun.position.copy(this.sunTarget).addScaledVector(this.lightDirection, 80);
    this.sun.target.position.copy(this.sunTarget);
    this.sun.target.updateMatrixWorld();
  }

  resize(width: number, height: number): void {
    const safeHeight = Math.max(height, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75) * this.renderScale);
    this.renderer.setSize(width, safeHeight, false);
    this.camera.aspect = width / safeHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Applies the player's first-person camera pose. Units are meters and radians. */
  applyCameraPose(pose: CameraPose): void {
    // Camera-local +X rotated by yaw, used for subtle lateral head bob.
    const rightX = Math.cos(pose.yaw);
    const rightZ = -Math.sin(pose.yaw);

    this.camera.position.set(
      pose.position.x + rightX * pose.bobX,
      pose.position.y + pose.eyeHeight + pose.bobY,
      pose.position.z + rightZ * pose.bobX,
    );
    this.camera.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');

    if (Math.abs(this.camera.fov - pose.fov) > 0.01) {
      this.camera.fov = pose.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Applies a free camera (third-person view or vehicle chase camera).
   * `yaw`/`pitch` describe the look direction the camera should face.
   */
  applyExternalCamera(eye: Vector3Like, yaw: number, pitch: number, fov: number): void {
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Slow scenic orbit shown behind the start screen. */
  applyPreviewCamera(timeSeconds: number, target: Vector3Like): void {
    const angle = 0.52 + Math.sin(timeSeconds * 0.055) * 0.2;
    const radius = 37;

    this.camera.position.set(
      target.x + Math.sin(angle) * radius,
      target.y + 12.5,
      target.z + Math.cos(angle) * radius,
    );
    this.camera.lookAt(target.x, target.y, target.z);

    if (Math.abs(this.camera.fov - 55) > 0.01) {
      this.camera.fov = 55;
      this.camera.updateProjectionMatrix();
    }
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.sky.geometry.dispose();
    this.skyMaterial.dispose();
    this.stars.geometry.dispose();
    this.starMaterial.dispose();
    this.renderer.dispose();
  }
}
