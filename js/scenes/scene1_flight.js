import * as THREE from "../../vendor/three.module.min.js";
import { GIFT_CONFIG } from "../config.js";
import {
  createGlowTexture,
  createMoonTexture,
  createSkyGradientMaterial,
  createSnowflakeTexture,
  createSpotlightMaterial,
  createStudioEnvironment,
} from "../textures.js";

const AURORA_VERT = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float wave = sin(pos.x * 0.22 + uTime * 0.6) * 1.25 + cos(pos.x * 0.13 - uTime * 0.42) * 0.9;
    pos.z += wave;
    pos.y += sin(pos.x * 0.3 + uTime * 0.8) * 0.48;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const AURORA_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uOpacity;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float n1 = fbm(vec2(vUv.x * 5.5 + uTime * 0.12, vUv.y * 2.2 - uTime * 0.08));
    float n2 = fbm(vec2(vUv.x * 10.0 - uTime * 0.18, vUv.y * 3.0 + uTime * 0.06));
    float curtain = smoothstep(0.25, 0.85, n1 * 0.65 + n2 * 0.45);
    float vFade = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
    float hFade = smoothstep(0.0, 0.15, vUv.x) * (1.0 - smoothstep(0.85, 1.0, vUv.x));

    vec3 teal = vec3(0.22, 0.90, 0.84);
    vec3 emerald = vec3(0.32, 0.94, 0.66);
    vec3 violet = vec3(0.56, 0.44, 0.96);

    vec3 col = mix(emerald, teal, n1);
    col = mix(col, violet, pow(vUv.y, 1.35) * 0.55);

    gl_FragColor = vec4(col, curtain * vFade * hFade * uOpacity);
  }
`;

export class Scene1Flight {
  constructor(renderer, camera, audio, uiCallbacks) {
    this.renderer = renderer;
    this.camera = camera;
    this.audio = audio;
    this.ui = uiCallbacks;

    this.scene = new THREE.Scene();
    this.isPaused = false;
    this.mode = "flight";
    this.modeTime = 0;

    this._textures = [];
    this._disposables = [];
    this._auroraUniforms = [];
    this._snowLayers = [];
    this._smokePuffs = [];
    this._trailParticles = [];
    this._burstParticles = [];
    this._scarfSegments = [];
    this._reindeerLegs = [];
    this._antlerLights = [];

    this._shootingTimer = 2.0;
    this._shootingProgress = -1;
    this._shootingStart = new THREE.Vector3();
    this._shootingEnd = new THREE.Vector3();

    this._gaugeNorm = 0.5;
    this._landingStartPos = new THREE.Vector3();
    this._landingTarget = new THREE.Vector3(0, 2.55, 0);
    this._landingProgress = 0;
    this._completeFired = false;

    this._camTarget = new THREE.Vector3(0, 5.4, 0);
    this._camPos = new THREE.Vector3(3.1, 6.4, 13.0);
  }

  async init() {
    this.scene.background = new THREE.Color("#060c1d");
    this.scene.fog = new THREE.FogExp2("#0b1735", 0.015);
    this.scene.environment = createStudioEnvironment(this.renderer);

    this._glowTex = this._trackTex(createGlowTexture(128));
    this._cyanGlowTex = this._trackTex(
      createGlowTexture(
        128,
        "rgba(190, 255, 252, 1)",
        "rgba(61, 230, 216, 0.52)",
        "rgba(61, 230, 216, 0)"
      )
    );
    this._snowTex = this._trackTex(createSnowflakeTexture(128));
    this._moonTex = this._trackTex(createMoonTexture(512));

    this._buildLights();
    this._buildSkyMoonAndAurora();
    this._buildShootingStar();
    this._buildVillage();
    this._buildSnowParticles();
    this._buildSantaSleigh();
    this._buildParachuteSanta();
    this._buildSparkleTrailPool();
    this._buildBurstPool();

    return this;
  }

  _track(obj) {
    this._disposables.push(obj);
    return obj;
  }

  _trackTex(tex) {
    this._textures.push(tex);
    return tex;
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight("#8cbcff", "#141d3c", 0.9);
    this.scene.add(hemi);

    const moonKey = new THREE.DirectionalLight("#dbeeff", 1.5);
    moonKey.position.set(-7, 15, -10);
    this.scene.add(moonKey);

    const heroFill = new THREE.DirectionalLight("#ffd9b3", 0.85);
    heroFill.position.set(5, 7, 8);
    this.scene.add(heroFill);

    const warmVillage = new THREE.PointLight("#ffbe6b", 1.8, 28);
    warmVillage.position.set(0, 3.2, 2.5);
    this.scene.add(warmVillage);
  }

  _buildSkyMoonAndAurora() {
    // Atmospheric sky gradient dome
    const skyMat = this._track(
      createSkyGradientMaterial("#040816", "#0a1738", "#1a315e")
    );
    const skyDome = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(85, 32, 24)),
      skyMat
    );
    this.scene.add(skyDome);

    // Twinkling stars
    const count = 460;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const c1 = new THREE.Color("#fdf4e1");
    const c2 = new THREE.Color("#9ad8ff");
    for (let i = 0; i < count; i++) {
      const r = 38 + Math.random() * 26;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.48;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = 4 + r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 8;

      const mix = c1.clone().lerp(c2, Math.random());
      col[i * 3] = mix.r;
      col[i * 3 + 1] = mix.g;
      col[i * 3 + 2] = mix.b;
    }
    const starGeo = this._track(new THREE.BufferGeometry());
    starGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const starMat = this._track(
      new THREE.PointsMaterial({
        size: 0.4,
        map: this._glowTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.scene.add(new THREE.Points(starGeo, starMat));

    // Painted Full Moon high upper-left
    const moonGroup = new THREE.Group();
    moonGroup.position.set(-5.8, 17.2, -21);

    const moonMesh = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(1.65, 36, 36)),
      this._track(
        new THREE.MeshBasicMaterial({
          map: this._moonTex,
          fog: false,
        })
      )
    );
    moonGroup.add(moonMesh);

    const halo = new THREE.Sprite(
      this._track(
        new THREE.SpriteMaterial({
          map: this._glowTex,
          color: "#cfe7ff",
          transparent: true,
          opacity: 0.5,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      )
    );
    halo.scale.set(8.4, 8.4, 1);
    halo.position.z = -1.2;
    moonGroup.add(halo);
    this.scene.add(moonGroup);

    // Multi-ribbon FBM Aurora Borealis
    const configs = [
      { y: 12.6, z: -15.5, w: 40, h: 10, op: 0.62, rotY: 0.08 },
      { y: 14.5, z: -20, w: 44, h: 12, op: 0.46, rotY: -0.1 },
    ];
    for (const cfg of configs) {
      const geo = this._track(new THREE.PlaneGeometry(cfg.w, cfg.h, 52, 12));
      const uniforms = {
        uTime: { value: 0 },
        uOpacity: { value: cfg.op },
      };
      this._auroraUniforms.push(uniforms);
      const mat = this._track(
        new THREE.ShaderMaterial({
          vertexShader: AURORA_VERT,
          fragmentShader: AURORA_FRAG,
          uniforms,
          transparent: true,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
          fog: false,
        })
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, cfg.y, cfg.z);
      mesh.rotation.y = cfg.rotY;
      this.scene.add(mesh);
    }
  }

  _buildShootingStar() {
    this.shootingGroup = new THREE.Group();
    this.shootingGroup.visible = false;

    const head = new THREE.Sprite(
      this._track(
        new THREE.SpriteMaterial({
          map: this._glowTex,
          color: "#fff8df",
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      )
    );
    head.scale.set(0.95, 0.95, 1);
    this.shootingGroup.add(head);

    const tail = new THREE.Mesh(
      this._track(new THREE.ConeGeometry(0.055, 2.8, 8)),
      this._track(
        new THREE.MeshBasicMaterial({
          color: "#9ef6ff",
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        })
      )
    );
    tail.rotation.z = -Math.PI / 2;
    tail.position.x = -1.4;
    this.shootingGroup.add(tail);

    this.scene.add(this.shootingGroup);
  }

  _buildVillage() {
    const groundGeo = this._track(new THREE.PlaneGeometry(75, 75, 54, 54));
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const distCenter = Math.hypot(x, z);
      const hill =
        Math.sin(x * 0.16) * Math.cos(z * 0.14) * 1.15 +
        Math.max(0, (distCenter - 6) * 0.065);
      pos.setY(i, hill - 0.18);
    }
    groundGeo.computeVertexNormals();

    const groundMat = this._track(
      new THREE.MeshStandardMaterial({
        color: "#d4e2fa",
        roughness: 0.85,
        metalness: 0.04,
      })
    );
    this.scene.add(new THREE.Mesh(groundGeo, groundMat));

    const trunkMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#4d2f20", roughness: 0.9 })
    );
    const pineMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#15463d", roughness: 0.8 })
    );
    const snowCapMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#f3f8ff", roughness: 0.82 })
    );

    const makePine = (x, z, scale = 1) => {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(
        this._track(new THREE.CylinderGeometry(0.11, 0.16, 0.7, 8)),
        trunkMat
      );
      trunk.position.y = 0.35;
      g.add(trunk);

      for (let t = 0; t < 4; t++) {
        const r = (0.85 - t * 0.17) * 1.05;
        const h = 0.9 - t * 0.1;
        const cone = new THREE.Mesh(
          this._track(new THREE.ConeGeometry(r, h, 10)),
          pineMat
        );
        cone.position.y = 0.82 + t * 0.48;
        g.add(cone);

        const cap = new THREE.Mesh(
          this._track(new THREE.ConeGeometry(r * 0.72, h * 0.42, 10)),
          snowCapMat
        );
        cap.position.y = 1.0 + t * 0.48;
        g.add(cap);
      }

      g.position.set(x, 0, z);
      g.scale.setScalar(scale);
      this.scene.add(g);
    };

    const pineCoords = [
      [-4.2, -2.8, 1.15],
      [-3.1, -4.8, 0.95],
      [-5.6, -5.5, 1.3],
      [-2.3, 2.4, 0.9],
      [3.4, -2.2, 1.1],
      [4.8, -4.6, 1.35],
      [2.8, 2.9, 0.95],
      [-6.5, 1.2, 1.2],
      [6.2, 0.4, 1.15],
      [0.8, -6.5, 1.4],
      [-1.8, -7.2, 1.25],
      [5.5, -8.2, 1.4],
    ];
    for (const [x, z, s] of pineCoords) makePine(x, z, s);

    const wallMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#ead7c2", roughness: 0.82 })
    );
    const roofMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#8f1e30",
        roughness: 0.6,
        clearcoat: 0.15,
      })
    );
    const winMat = this._track(
      new THREE.MeshBasicMaterial({ color: "#ffda85" })
    );
    const brickMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#8c3532", roughness: 0.85 })
    );

    const makeCottage = (x, z, scale = 1, rotY = 0, isHero = false) => {
      const house = new THREE.Group();
      const body = new THREE.Mesh(
        this._track(new THREE.BoxGeometry(2.1, 1.45, 1.85)),
        wallMat
      );
      body.position.y = 0.72;
      house.add(body);

      const roof = new THREE.Mesh(
        this._track(new THREE.ConeGeometry(1.75, 1.15, 4)),
        roofMat
      );
      roof.position.y = 1.98;
      roof.rotation.y = Math.PI / 4;
      house.add(roof);

      const snowRoof = new THREE.Mesh(
        this._track(new THREE.ConeGeometry(1.62, 0.52, 4)),
        snowCapMat
      );
      snowRoof.position.y = 2.28;
      snowRoof.rotation.y = Math.PI / 4;
      house.add(snowRoof);

      for (const wx of [-0.52, 0.52]) {
        const win = new THREE.Mesh(
          this._track(new THREE.PlaneGeometry(0.42, 0.44)),
          winMat
        );
        win.position.set(wx, 0.82, 0.94);
        house.add(win);
      }

      const chimney = new THREE.Mesh(
        this._track(new THREE.BoxGeometry(0.48, 1.15, 0.48)),
        brickMat
      );
      chimney.position.set(isHero ? 0 : 0.6, 2.15, isHero ? 0 : -0.2);
      house.add(chimney);

      const rim = new THREE.Mesh(
        this._track(new THREE.BoxGeometry(0.58, 0.14, 0.58)),
        snowCapMat
      );
      rim.position.set(chimney.position.x, 2.74, chimney.position.z);
      house.add(rim);

      if (!isHero) {
        for (let s = 0; s < 3; s++) {
          const puff = new THREE.Sprite(
            this._track(
              new THREE.SpriteMaterial({
                map: this._glowTex,
                color: "#dce8ff",
                transparent: true,
                opacity: 0.22,
                depthWrite: false,
              })
            )
          );
          puff.scale.setScalar(0.35 + s * 0.12);
          puff.position.set(
            x + 0.6,
            (2.85 + s * 0.55) * scale,
            z - 0.2
          );
          this.scene.add(puff);
          this._smokePuffs.push({
            sprite: puff,
            baseX: x + 0.6,
            baseY: 2.85 * scale,
            phase: s * 1.1 + x,
          });
        }
      }

      if (isHero) {
        this._chimneyBeaconGroup = new THREE.Group();
        this._chimneyBeaconGroup.position.set(0, 2.82, 0);

        const beaconRing = new THREE.Mesh(
          this._track(new THREE.TorusGeometry(0.46, 0.04, 12, 36)),
          this._track(
            new THREE.MeshBasicMaterial({
              color: "#3de6d8",
              transparent: true,
              opacity: 0.9,
            })
          )
        );
        beaconRing.rotation.x = Math.PI / 2;
        this._chimneyBeaconGroup.add(beaconRing);
        this._beaconRing = beaconRing;

        const beamMat = this._track(createSpotlightMaterial("#3de6d8", 0.32));
        const beam = new THREE.Mesh(
          this._track(
            new THREE.CylinderGeometry(0.24, 0.52, 5.8, 20, 1, true)
          ),
          beamMat
        );
        beam.position.y = 2.9;
        this._chimneyBeaconGroup.add(beam);

        const glowSprite = new THREE.Sprite(
          this._track(
            new THREE.SpriteMaterial({
              map: this._cyanGlowTex,
              color: "#3de6d8",
              transparent: true,
              opacity: 0.85,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            })
          )
        );
        glowSprite.scale.set(2.2, 2.2, 1);
        this._chimneyBeaconGroup.add(glowSprite);

        this._chimneyBeaconGroup.visible = false;
        house.add(this._chimneyBeaconGroup);
      }

      house.position.set(x, 0, z);
      house.rotation.y = rotY;
      house.scale.setScalar(scale);
      this.scene.add(house);
      return house;
    };

    this.heroHouse = makeCottage(0, 0, 1.0, 0.12, true);
    this._landingTarget.set(0, 2.55, 0);

    makeCottage(-3.8, -1.2, 0.78, 0.45, false);
    makeCottage(3.7, -3.1, 0.82, -0.35, false);
    makeCottage(-1.6, -5.2, 0.72, 0.18, false);
  }

  _buildSnowParticles() {
    const createLayer = (count, size, tex, opacity, speedY) => {
      const pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 26;
        pos[i * 3 + 1] = Math.random() * 18;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 24 - 2;
      }
      const geo = this._track(new THREE.BufferGeometry());
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const mat = this._track(
        new THREE.PointsMaterial({
          size,
          map: tex,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const pts = new THREE.Points(geo, mat);
      this.scene.add(pts);
      this._snowLayers.push({ pts, speedY });
    };

    createLayer(280, 0.24, this._snowTex, 0.85, 1.45);
    createLayer(130, 0.56, this._glowTex, 0.34, 0.88);
  }

  _buildSantaCharacter(withScarf = true) {
    const santa = new THREE.Group();
    const velvetRedMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#a81a30",
        roughness: 0.72,
        sheen: 0.65,
        sheenColor: new THREE.Color("#ff8a9b"),
      })
    );
    const emeraldMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#1c7a56",
        roughness: 0.65,
        sheen: 0.5,
      })
    );
    const furMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#faf7f0", roughness: 0.82 })
    );
    const skinMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#ffd0b0",
        roughness: 0.45,
        clearcoat: 0.2,
      })
    );
    const blushMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#ff8c94", roughness: 0.65 })
    );
    const eyeMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#16161d",
        roughness: 0.1,
        clearcoat: 1.0,
      })
    );
    const catchlightMat = this._track(
      new THREE.MeshBasicMaterial({ color: "#ffffff" })
    );
    const goldMat = this._track(
      new THREE.MeshStandardMaterial({
        color: "#f3c978",
        metalness: 0.88,
        roughness: 0.2,
      })
    );
    const bootMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#1c1b22",
        roughness: 0.38,
        clearcoat: 0.4,
      })
    );

    const torso = new THREE.Mesh(
      this._track(new THREE.CylinderGeometry(0.27, 0.36, 0.66, 16)),
      velvetRedMat
    );
    torso.position.y = 0.45;
    santa.add(torso);

    const belt = new THREE.Mesh(
      this._track(new THREE.CylinderGeometry(0.325, 0.335, 0.09, 16)),
      bootMat
    );
    belt.position.y = 0.35;
    santa.add(belt);

    const buckle = new THREE.Mesh(
      this._track(new THREE.BoxGeometry(0.14, 0.12, 0.08)),
      goldMat
    );
    buckle.position.set(0, 0.35, 0.31);
    santa.add(buckle);

    const head = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(0.24, 18, 18)),
      skinMat
    );
    head.position.y = 0.96;
    santa.add(head);

    // Rosy cheeks + glossy eyes with catchlights
    for (const side of [-1, 1]) {
      const cheek = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(0.055, 8, 8)),
        blushMat
      );
      cheek.scale.set(1.1, 0.7, 0.5);
      cheek.position.set(side * 0.12, 0.92, 0.19);
      santa.add(cheek);

      const eye = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(0.032, 10, 10)),
        eyeMat
      );
      eye.position.set(side * 0.075, 0.98, 0.215);
      santa.add(eye);

      const glint = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(0.011, 6, 6)),
        catchlightMat
      );
      glint.position.set(side * 0.082, 0.992, 0.242);
      santa.add(glint);
    }

    // Sculpted snowball beard & mustache
    for (const [bx, by, bz, r] of [
      [0, 0.82, 0.14, 0.16],
      [-0.09, 0.85, 0.14, 0.11],
      [0.09, 0.85, 0.14, 0.11],
      [0, 0.73, 0.12, 0.13],
    ]) {
      const puff = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(r, 10, 10)),
        furMat
      );
      puff.position.set(bx, by, bz);
      santa.add(puff);
    }

    const hatBrim = new THREE.Mesh(
      this._track(new THREE.TorusGeometry(0.23, 0.055, 10, 20)),
      furMat
    );
    hatBrim.rotation.x = Math.PI / 2;
    hatBrim.position.y = 1.1;
    santa.add(hatBrim);

    const hatCone = new THREE.Mesh(
      this._track(new THREE.ConeGeometry(0.23, 0.46, 14)),
      velvetRedMat
    );
    hatCone.position.set(0, 1.32, -0.04);
    hatCone.rotation.x = -0.22;
    santa.add(hatCone);

    const pom = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(0.075, 10, 10)),
      furMat
    );
    pom.position.set(0, 1.52, -0.11);
    santa.add(pom);

    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(
        this._track(new THREE.CapsuleGeometry(0.088, 0.3, 6, 10)),
        velvetRedMat
      );
      arm.position.set(side * 0.33, 0.56, 0.05);
      arm.rotation.z = side * 0.45;
      santa.add(arm);

      const boot = new THREE.Mesh(
        this._track(new THREE.CapsuleGeometry(0.095, 0.2, 6, 10)),
        bootMat
      );
      boot.position.set(side * 0.14, 0.08, 0);
      santa.add(boot);
    }

    if (withScarf) {
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(
          this._track(new THREE.BoxGeometry(0.14, 0.055, 0.18)),
          i % 2 === 0 ? emeraldMat : goldMat
        );
        seg.position.set(0.08, 0.78 - i * 0.025, -0.2 - i * 0.16);
        santa.add(seg);
        this._scarfSegments.push(seg);
      }
    }

    return santa;
  }

  _buildSantaSleigh() {
    this.flightGroup = new THREE.Group();
    this.flightGroup.position.set(0, 4.05, 0);

    const lacquerRedMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#a8182e",
        roughness: 0.25,
        metalness: 0.15,
        clearcoat: 0.55,
      })
    );
    const goldMat = this._track(
      new THREE.MeshStandardMaterial({
        color: "#f3c978",
        metalness: 0.88,
        roughness: 0.2,
      })
    );

    const sleigh = new THREE.Group();
    const hull = new THREE.Mesh(
      this._track(new THREE.BoxGeometry(1.12, 0.52, 1.75)),
      lacquerRedMat
    );
    hull.position.y = 0.4;
    sleigh.add(hull);

    // Brass trim rail
    const trim = new THREE.Mesh(
      this._track(new THREE.BoxGeometry(1.16, 0.07, 1.78)),
      goldMat
    );
    trim.position.y = 0.65;
    sleigh.add(trim);

    for (const side of [-0.52, 0.52]) {
      const runner = new THREE.Mesh(
        this._track(new THREE.BoxGeometry(0.065, 0.075, 2.2)),
        goldMat
      );
      runner.position.set(side, 0.05, 0.08);
      sleigh.add(runner);
    }

    const santa = this._buildSantaCharacter(true);
    santa.scale.setScalar(0.85);
    santa.position.set(0, 0.45, -0.08);
    sleigh.add(santa);

    const sack = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(0.36, 12, 12)),
      this._track(
        new THREE.MeshStandardMaterial({ color: "#6e1322", roughness: 0.82 })
      )
    );
    sack.position.set(0, 0.72, -0.6);
    sleigh.add(sack);

    sleigh.position.set(0, 0, -0.95);
    this.flightGroup.add(sleigh);

    // Sculpted Caramel Rudolph with fairy-lit antlers
    const reindeer = new THREE.Group();
    const caramelMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#9a5f37",
        roughness: 0.58,
        clearcoat: 0.18,
      })
    );
    const hoofMat = this._track(
      new THREE.MeshStandardMaterial({ color: "#2c1b12", roughness: 0.65 })
    );
    const eyeMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#15151c",
        roughness: 0.08,
        clearcoat: 1.0,
      })
    );
    const whiteMat = this._track(
      new THREE.MeshBasicMaterial({ color: "#ffffff" })
    );

    const body = new THREE.Mesh(
      this._track(new THREE.CapsuleGeometry(0.28, 0.65, 10, 16)),
      caramelMat
    );
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.65;
    reindeer.add(body);

    const neck = new THREE.Mesh(
      this._track(new THREE.CylinderGeometry(0.14, 0.19, 0.48, 12)),
      caramelMat
    );
    neck.position.set(0, 0.96, 0.42);
    neck.rotation.x = 0.35;
    reindeer.add(neck);

    const rHead = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(0.21, 16, 16)),
      caramelMat
    );
    rHead.scale.set(0.9, 0.85, 1.25);
    rHead.position.set(0, 1.18, 0.6);
    reindeer.add(rHead);

    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(0.036, 10, 10)),
        eyeMat
      );
      eye.position.set(side * 0.12, 1.24, 0.75);
      reindeer.add(eye);

      const glint = new THREE.Mesh(
        this._track(new THREE.SphereGeometry(0.012, 6, 6)),
        whiteMat
      );
      glint.position.set(side * 0.128, 1.254, 0.78);
      reindeer.add(glint);
    }

    const nose = new THREE.Mesh(
      this._track(new THREE.SphereGeometry(0.075, 14, 14)),
      this._track(
        new THREE.MeshPhysicalMaterial({
          color: "#ff2e4c",
          emissive: "#ff1c3d",
          emissiveIntensity: 1.4,
          clearcoat: 1.0,
        })
      )
    );
    nose.position.set(0, 1.16, 0.86);
    reindeer.add(nose);

    const noseHalo = new THREE.Sprite(
      this._track(
        new THREE.SpriteMaterial({
          map: this._glowTex,
          color: "#ff4d6d",
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      )
    );
    noseHalo.scale.set(0.75, 0.75, 1);
    noseHalo.position.copy(nose.position);
    reindeer.add(noseHalo);

    // Golden antlers strung with tiny glowing fairy lights
    const bulbGeo = this._track(new THREE.SphereGeometry(0.028, 8, 8));
    for (const side of [-1, 1]) {
      const antler = new THREE.Mesh(
        this._track(new THREE.CylinderGeometry(0.024, 0.036, 0.48, 8)),
        goldMat
      );
      antler.position.set(side * 0.15, 1.45, 0.52);
      antler.rotation.z = side * -0.42;
      reindeer.add(antler);

      const prong = new THREE.Mesh(
        this._track(new THREE.CylinderGeometry(0.016, 0.022, 0.22, 6)),
        goldMat
      );
      prong.position.set(side * 0.24, 1.54, 0.54);
      prong.rotation.z = side * 0.35;
      reindeer.add(prong);

      for (let b = 0; b < 2; b++) {
        const lightMat = this._track(
          new THREE.MeshBasicMaterial({
            color: b === 0 ? "#ffe078" : "#5cefe3",
          })
        );
        const bulb = new THREE.Mesh(bulbGeo, lightMat);
        bulb.position.set(side * (0.17 + b * 0.08), 1.42 + b * 0.16, 0.55);
        reindeer.add(bulb);
        this._antlerLights.push(bulb);
      }
    }

    const legOffsets = [
      [-0.16, 0.36, 0.32, 0],
      [0.16, 0.36, 0.32, Math.PI * 0.35],
      [-0.16, 0.36, -0.32, Math.PI],
      [0.16, 0.36, -0.32, Math.PI * 1.35],
    ];
    for (const [lx, ly, lz, phase] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly + 0.15, lz);
      const leg = new THREE.Mesh(
        this._track(new THREE.CylinderGeometry(0.055, 0.042, 0.52, 8)),
        hoofMat
      );
      leg.position.y = -0.24;
      pivot.add(leg);
      reindeer.add(pivot);
      this._reindeerLegs.push({ pivot, phase });
    }

    reindeer.position.set(0, 0.05, 1.25);
    this.flightGroup.add(reindeer);

    for (const side of [-0.2, 0.2]) {
      const rein = new THREE.Mesh(
        this._track(new THREE.CylinderGeometry(0.013, 0.013, 1.85, 6)),
        goldMat
      );
      rein.rotation.x = Math.PI / 2;
      rein.position.set(side, 0.9, 0.3);
      this.flightGroup.add(rein);
    }

    this.scene.add(this.flightGroup);
  }

  _buildParachuteSanta() {
    this.parachuteGroup = new THREE.Group();
    this.parachuteGroup.visible = false;

    const santa = this._buildSantaCharacter(false);
    santa.scale.setScalar(0.75);
    santa.position.y = -0.45;
    this.parachuteGroup.add(santa);

    const canopyGroup = new THREE.Group();
    canopyGroup.position.y = 1.65;
    const redMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#b81d33",
        roughness: 0.55,
        sheen: 0.4,
        side: THREE.DoubleSide,
      })
    );
    const goldMat = this._track(
      new THREE.MeshPhysicalMaterial({
        color: "#f3c978",
        roughness: 0.38,
        metalness: 0.25,
        side: THREE.DoubleSide,
      })
    );

    const panels = 8;
    const arc = (Math.PI * 2) / panels;
    for (let i = 0; i < panels; i++) {
      const geo = this._track(
        new THREE.SphereGeometry(
          1.35,
          10,
          10,
          i * arc,
          arc,
          0,
          Math.PI * 0.46
        )
      );
      const panel = new THREE.Mesh(geo, i % 2 === 0 ? redMat : goldMat);
      canopyGroup.add(panel);
    }
    this.parachuteGroup.add(canopyGroup);

    const cordMat = this._track(
      new THREE.LineBasicMaterial({
        color: "#fdf4e1",
        transparent: true,
        opacity: 0.72,
      })
    );
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const pts = [
        new THREE.Vector3(Math.cos(a) * 1.28, 1.85, Math.sin(a) * 1.28),
        new THREE.Vector3(Math.cos(a) * 0.22, 0.28, Math.sin(a) * 0.22),
      ];
      const cordGeo = this._track(new THREE.BufferGeometry().setFromPoints(pts));
      this.parachuteGroup.add(new THREE.Line(cordGeo, cordMat));
    }

    this.scene.add(this.parachuteGroup);
  }

  _buildSparkleTrailPool() {
    for (let i = 0; i < 52; i++) {
      const sp = new THREE.Sprite(
        this._track(
          new THREE.SpriteMaterial({
            map: this._glowTex,
            color: i % 3 === 0 ? "#3de6d8" : "#f3c978",
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        )
      );
      sp.scale.setScalar(0.32);
      this.scene.add(sp);
      this._trailParticles.push({
        sprite: sp,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
      });
    }
    this._trailCursor = 0;
    this._trailAccum = 0;
  }

  _buildBurstPool() {
    for (let i = 0; i < 42; i++) {
      const sp = new THREE.Sprite(
        this._track(
          new THREE.SpriteMaterial({
            map: this._glowTex,
            color: i % 2 === 0 ? "#f3c978" : "#fff1c2",
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        )
      );
      sp.scale.setScalar(0.45);
      this.scene.add(sp);
      this._burstParticles.push({
        sprite: sp,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
      });
    }
  }

  _emitGoldenBurst(origin) {
    for (const p of this._burstParticles) {
      p.sprite.position.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const spd = 2.4 + Math.random() * 3.8;
      p.vel.set(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd + 1.8,
        Math.sin(phi) * Math.sin(theta) * spd
      );
      p.life = 0.01;
      p.maxLife = 0.9 + Math.random() * 0.45;
      p.sprite.material.opacity = 1;
    }
  }

  enter() {
    this.isPaused = false;
    this.mode = "flight";
    this.modeTime = 0;
    this._completeFired = false;
    this._landingProgress = 0;

    this.flightGroup.visible = true;
    this.parachuteGroup.visible = false;
    if (this._chimneyBeaconGroup) this._chimneyBeaconGroup.visible = false;

    this._camPos.set(3.2, 6.5, 13.0);
    this._camTarget.set(0, 5.5, 0);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camTarget);

    this.audio?.playNoel();
    this.ui?.setHud({
      badge: "01 · CHUYẾN BAY",
      headerLabel: GIFT_CONFIG.headerShort,
      showStars: false,
      starCount: 0,
      showSkip: true,
      showPause: true,
      showLetterBtn: true,
      showHeroTitle: true,
      showGauge: false,
      subtitle: "",
    });
    this.ui?.setGauge?.(false, 0.5, "");
  }

  exit() {
    this.ui?.setGauge?.(false, 0.5, "");
  }

  startParachuteGame() {
    if (this.mode === "parachute" || this.mode === "landing") return;
    this.mode = "parachute";
    this.modeTime = 0;
    this._completeFired = false;

    this.flightGroup.visible = false;
    this.parachuteGroup.visible = true;
    this.parachuteGroup.position.set(0, 5.9, 0);
    this.parachuteGroup.rotation.set(0, 0, 0);
    if (this._chimneyBeaconGroup) this._chimneyBeaconGroup.visible = true;

    this.audio?.playSfx("whoosh");
    this.ui?.setHud({
      badge: "01 · HẠ CÁNH",
      headerLabel: GIFT_CONFIG.headerShort,
      showStars: false,
      starCount: 0,
      showSkip: true,
      showPause: true,
      showLetterBtn: true,
      showHeroTitle: false,
      showGauge: true,
      subtitle: "Chạm đúng vùng vàng để hạ cánh vào ống khói!",
    });
    this.ui?.setGauge?.(
      true,
      0.5,
      "Chạm màn hình khi vào vùng vàng để hạ cánh!"
    );
  }

  landNow() {
    if (this.mode !== "parachute") {
      if (this.mode === "flight") {
        this.startParachuteGame();
      } else {
        return;
      }
    }
    this.mode = "landing";
    this._landingProgress = 0;
    this._landingStartPos.copy(this.parachuteGroup.position);
    this._emitGoldenBurst(this._landingTarget);
    this.audio?.playSfx("chime");
    this.ui?.setGauge?.(false, this._gaugeNorm, "");
    this.ui?.setHud({
      badge: "01 · HẠ CÁNH",
      showHeroTitle: false,
      showGauge: false,
      subtitle: "Chuẩn xác! Ông Noel đã vào ống khói rồi.",
    });
  }

  onPointerDown() {
    if (this.isPaused) return;
    if (this.mode === "parachute") {
      this.landNow();
    }
  }

  setPaused(paused) {
    this.isPaused = Boolean(paused);
  }

  update(dt, elapsed, pointer = { x: 0, y: 0 }) {
    if (this.isPaused) return;
    const clampedDt = Math.min(dt, 0.05);
    this.modeTime += clampedDt;

    for (const u of this._auroraUniforms) {
      u.uTime.value = elapsed;
    }

    // Periodic shooting star
    this._shootingTimer -= clampedDt;
    if (this._shootingTimer <= 0 && this._shootingProgress < 0) {
      this._shootingProgress = 0;
      this._shootingStart.set(-8 + Math.random() * 5, 16.5, -18);
      this._shootingEnd.set(6 + Math.random() * 4, 11.5, -18);
      this.shootingGroup.visible = true;
    }
    if (this._shootingProgress >= 0) {
      this._shootingProgress += clampedDt * 1.4;
      if (this._shootingProgress >= 1) {
        this._shootingProgress = -1;
        this.shootingGroup.visible = false;
        this._shootingTimer = 4.5 + Math.random() * 4;
      } else {
        this.shootingGroup.position.lerpVectors(
          this._shootingStart,
          this._shootingEnd,
          this._shootingProgress
        );
        this.shootingGroup.rotation.z = -0.38;
      }
    }

    // Chimney smoke wisps
    for (const s of this._smokePuffs) {
      const k = (elapsed * 0.35 + s.phase) % 1;
      s.sprite.position.set(
        s.baseX + Math.sin(elapsed * 1.5 + s.phase) * 0.16,
        s.baseY + k * 1.8,
        -0.2
      );
      s.sprite.material.opacity = Math.sin(k * Math.PI) * 0.25;
    }

    // Drift snow
    for (const layer of this._snowLayers) {
      const pos = layer.pts.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - layer.speedY * clampedDt;
        let x = pos.getX(i) + Math.sin(elapsed * 0.7 + i) * 0.2 * clampedDt;
        if (y < 0) y = 18;
        if (x > 13) x = -13;
        if (x < -13) x = 13;
        pos.setXY(i, x, y);
      }
      pos.needsUpdate = true;
    }

    if (this.mode === "flight") {
      const t = elapsed * 0.55;
      const sx = Math.sin(t) * 1.15;
      const sy = 4.05 + Math.sin(t * 2.1) * 0.28;
      const sz = Math.cos(t) * 0.65;
      this.flightGroup.position.set(sx, sy, sz);
      this.flightGroup.rotation.y = Math.PI * 0.38 + Math.cos(t) * 0.16;
      this.flightGroup.rotation.z = Math.sin(t) * 0.06;

      for (const l of this._reindeerLegs) {
        l.pivot.rotation.x = Math.sin(elapsed * 8.5 + l.phase) * 0.58;
      }
      this._scarfSegments.forEach((seg, idx) => {
        seg.position.x = 0.08 + Math.sin(elapsed * 9 + idx * 0.75) * 0.08;
        seg.position.y =
          0.78 - idx * 0.025 + Math.cos(elapsed * 7 + idx * 0.9) * 0.045;
      });
      this._antlerLights.forEach((b, idx) => {
        b.scale.setScalar(0.85 + 0.3 * Math.sin(elapsed * 6 + idx));
      });

      this._trailAccum += clampedDt;
      if (this._trailAccum > 0.036) {
        this._trailAccum = 0;
        const p = this._trailParticles[this._trailCursor];
        this._trailCursor =
          (this._trailCursor + 1) % this._trailParticles.length;
        const worldBack = new THREE.Vector3(0, 0.4, -1.9).applyMatrix4(
          this.flightGroup.matrixWorld
        );
        p.sprite.position.copy(worldBack);
        p.vel.set(
          (Math.random() - 0.5) * 0.5,
          -0.25 + Math.random() * 0.4,
          (Math.random() - 0.5) * 0.5
        );
        p.life = 0.01;
        p.maxLife = 0.85;
      }

      const desiredPos = new THREE.Vector3(
        3.2 + (pointer?.x || 0) * 0.8,
        6.5 + (pointer?.y || 0) * 0.45,
        13.0
      );
      this.camera.position.lerp(desiredPos, 0.08);
      this.camera.lookAt(0, 5.5, 0);
    } else if (this.mode === "parachute") {
      const descentY = Math.max(3.5, 5.9 - this.modeTime * 0.35);
      const swayX = Math.sin(this.modeTime * 2.1) * 0.52;
      this.parachuteGroup.position.set(swayX, descentY, 0);
      this.parachuteGroup.rotation.z = -Math.cos(this.modeTime * 2.1) * 0.14;
      this.parachuteGroup.rotation.y = Math.sin(this.modeTime * 0.9) * 0.2;

      if (this._beaconRing) {
        this._beaconRing.scale.setScalar(1 + Math.sin(elapsed * 5) * 0.12);
      }

      this._gaugeNorm = 0.5 + 0.46 * Math.sin(this.modeTime * 2.9);
      this.ui?.setGauge?.(
        true,
        this._gaugeNorm,
        "Chạm màn hình khi vào vùng vàng để hạ cánh!"
      );

      const desiredPos = new THREE.Vector3(
        (pointer?.x || 0) * 0.65,
        5.5 + (pointer?.y || 0) * 0.35,
        11.4
      );
      this.camera.position.lerp(desiredPos, 0.08);
      this.camera.lookAt(0, 3.2, 0);
    } else if (this.mode === "landing") {
      this._landingProgress = Math.min(
        1,
        this._landingProgress + clampedDt * 1.15
      );
      const ease =
        this._landingProgress < 0.5
          ? 2 * this._landingProgress * this._landingProgress
          : 1 - Math.pow(-2 * this._landingProgress + 2, 2) / 2;

      this.parachuteGroup.position.lerpVectors(
        this._landingStartPos,
        this._landingTarget,
        ease
      );
      this.parachuteGroup.scale.setScalar(Math.max(0.15, 1 - ease * 0.72));

      this.camera.position.lerp(new THREE.Vector3(0, 4.4, 8.8), 0.1);
      this.camera.lookAt(0, 2.6, 0);

      if (this._landingProgress >= 1 && !this._completeFired) {
        this._completeFired = true;
        this.mode = "done";
        this.ui?.onSceneComplete?.(2);
      }
    }

    for (const p of this._trailParticles) {
      if (p.life > 0) {
        p.life += clampedDt;
        const k = p.life / p.maxLife;
        if (k >= 1) {
          p.life = 0;
          p.sprite.material.opacity = 0;
        } else {
          p.sprite.position.addScaledVector(p.vel, clampedDt);
          p.sprite.material.opacity = (1 - k) * 0.85;
        }
      }
    }
    for (const p of this._burstParticles) {
      if (p.life > 0) {
        p.life += clampedDt;
        const k = p.life / p.maxLife;
        if (k >= 1) {
          p.life = 0;
          p.sprite.material.opacity = 0;
        } else {
          p.vel.y -= 4.2 * clampedDt;
          p.sprite.position.addScaledVector(p.vel, clampedDt);
          p.sprite.material.opacity = 1 - k;
        }
      }
    }
  }

  dispose() {
    for (const d of this._disposables) {
      if (typeof d.dispose === "function") d.dispose();
    }
    for (const t of this._textures) {
      t.dispose();
    }
    this._disposables = [];
    this._textures = [];
  }
}
