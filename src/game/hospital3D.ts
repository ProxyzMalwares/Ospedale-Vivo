import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  BEDS,
  ITEMS,
  RECEPTION_DESK,
  RHYTHM_INFO,
  ROOMS,
  STATIONS,
  TRIAGE_INFO,
  WALLS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../shared/hospitalData';
import type { BedDef, Patient, PatientSpriteId, Player, ScrubColor, WorldState } from '../shared/types';
import {
  createBrushedSteel1024,
  createCeiling1024,
  createCorridorWallPbr1024,
  createExitSignTexture,
  createFabricTexture1024,
  createFloorPbr1024,
  createHeadwallConsoleTexture,
  createHospitalDoorTexture1024,
  createLiveEcgScreen,
  createNameTagTexture,
  createPrivacyCurtainPbr,
  createSignTexture,
  createSoftShadowTexture,
  createWallPlaqueTexture,
  createWallPbr1024,
  type LiveEcgScreen,
} from './hospital3DTextures';
import {
  animateArticulatedCharacter,
  animateFirstPersonViewmodel,
  buildHeldPropMesh,
  createArticulatedDoctor,
  createArticulatedPatient,
  createFirstPersonViewmodel,
  createLyingPatientHeadMesh,
  type ArticulatedCharacter,
  type FirstPersonViewmodel,
} from './hospital3DCharacters';
import {
  CinematicGradeShader,
  createFresnelGlassMaterial,
  createVolumetricConeMaterial,
} from './hospital3DShaders';

export const WORLD_SCALE = 1 / 40;
export const HOSPITAL_CEILING_Y = 3.25;
export const EYE_HEIGHT = 1.66;

export function worldTo3D(wx: number, wy: number): { x: number; z: number } {
  return { x: wx * WORLD_SCALE, z: wy * WORLD_SCALE };
}

export function threeToWorld(tx: number, tz: number): { x: number; y: number } {
  return { x: tx / WORLD_SCALE, y: tz / WORLD_SCALE };
}

export type CameraMode = 'fps' | 'thirdperson';

export interface AimedInteractable {
  kind: 'bed' | 'station' | 'patient_checkin' | 'reception';
  id: string;
  label: string;
}

export interface Hospital3DCallbacks {
  onInteractAimed: (target: AimedInteractable) => void;
  onPointerLockChange?: (locked: boolean) => void;
}

export interface Hospital3DSnapshot {
  world: WorldState;
  localPlayerId: string;
  localX: number;
  localY: number;
  localWalking: boolean;
  localCpr: boolean;
}

interface BedVisual {
  def: BedDef;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  lyingPatientGroup: THREE.Group;
  currentPatientSprite: PatientSpriteId | null;
  blanketMesh: THREE.Mesh;
  defibPadsGroup: THREE.Group;
  ecgScreen: LiveEcgScreen;
  codeBlueBeacon: THREE.Mesh;
  codeBlueCone: THREE.Mesh;
  codeBlueLight: THREE.PointLight | null;
  badgeSprite: THREE.Sprite;
  lastBadgeKey: string;
}

interface RemoteDoctorVisual {
  char: ArticulatedCharacter;
  targetPos: THREE.Vector3;
  scrubColor: ScrubColor;
}

interface PatientVisual {
  char: ArticulatedCharacter;
  targetPos: THREE.Vector3;
  spriteId: PatientSpriteId;
  lastTagKey: string;
}

// Doorways matching WALLS openings in hospitalData.ts
const DOORWAYS: Array<{ x1: number; x2: number; y: number; roomLabel: string; side: 'north' | 'south' }> = [
  { x1: 260, x2: 420, y: 412, roomLabel: '101-102 SHOCK', side: 'north' },
  { x1: 880, x2: 1040, y: 412, roomLabel: '201-202 CARDIO', side: 'north' },
  { x1: 1500, x2: 1660, y: 412, roomLabel: '301-302 TRAUMI', side: 'north' },
  { x1: 200, x2: 380, y: 696, roomLabel: 'ACCETTAZIONE', side: 'south' },
  { x1: 640, x2: 820, y: 696, roomLabel: 'ATTREZZATURE', side: 'south' },
  { x1: 1070, x2: 1250, y: 696, roomLabel: 'FARMACIA', side: 'south' },
  { x1: 1540, x2: 1720, y: 696, roomLabel: '401-402 MEDICINA', side: 'south' },
];

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const str = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|Software|Subzero|Warp/i.test(str);
  } catch {
    return false;
  }
}

export class Hospital3DEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private callbacks: Hospital3DCallbacks;
  private getSnapshot: () => Hospital3DSnapshot;
  private onUpdateLocalPlayer: (dt: number) => void;
  private isSoftwareGl: boolean;
  private maxAnisotropy: number;

  private raycaster = new THREE.Raycaster();
  private screenCenter = new THREE.Vector2(0, 0);
  private interactableMeshes: THREE.Object3D[] = [];
  private shaderMaterials: THREE.ShaderMaterial[] = [];

  private shadowTex: THREE.CanvasTexture;
  private steelTex: THREE.CanvasTexture;
  private headwallTex: THREE.CanvasTexture;
  private curtainPbr: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture };
  private doorPbr: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture };

  private doctors = new Map<string, RemoteDoctorVisual>();
  private patients = new Map<string, PatientVisual>();
  private beds = new Map<string, BedVisual>();

  private viewmodel: FirstPersonViewmodel | null = null;
  private viewmodelColor: ScrubColor | null = null;

  private cameraMode: CameraMode = 'fps';
  private lookYaw = Math.PI / 2; // Start looking straight down the iconic sky-blue Italian hospital corridor!
  private lookPitch = -0.02;
  private headBobPhase = 0;
  private headBobWeight = 0;
  private pointerLocked = false;
  private isDraggingLook = false;
  private dragMoved = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private currentAimed: AimedInteractable | null = null;

  private animFrameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    callbacks: Hospital3DCallbacks,
    getSnapshot: () => Hospital3DSnapshot,
    onUpdateLocalPlayer: (dt: number) => void
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.getSnapshot = getSnapshot;
    this.onUpdateLocalPlayer = onUpdateLocalPlayer;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    const probeRenderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    this.isSoftwareGl = detectSoftwareWebGL(probeRenderer);
    probeRenderer.dispose();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    container.appendChild(this.renderer.domElement);
    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    this.scene = new THREE.Scene();
    // Balanced clinical hospital atmosphere with crisp depth (no washed-out whiteout!)
    this.scene.background = new THREE.Color(0xc8d8e6);
    this.scene.fog = new THREE.FogExp2(0xd0dee9, 0.0068);

    // Physical IBL reflections (RoomEnvironment) toned down so steel & glass gleam naturally
    if (!this.isSoftwareGl) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.34;
      pmrem.dispose();
    }

    this.camera = new THREE.PerspectiveCamera(68, width / height, 0.08, 120);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.shadowTex = createSoftShadowTexture();
    this.steelTex = createBrushedSteel1024(this.maxAnisotropy);
    this.headwallTex = createHeadwallConsoleTexture(this.maxAnisotropy);
    this.curtainPbr = createPrivacyCurtainPbr(this.maxAnisotropy);
    this.doorPbr = createHospitalDoorTexture1024(this.maxAnisotropy);

    this.setupLighting();
    this.buildHospitalEnvironment();
    this.buildDoorwaysAndCorridorDetails();
    this.buildBeds();
    this.buildStations();
    this.buildReception();

    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(
        new UnrealBloomPass(new THREE.Vector2(width, height), 0.11, 0.32, 1.08)
      );
      const gradePass = new ShaderPass(CinematicGradeShader);
      gradePass.uniforms.uDarkness.value = 0.18;
      gradePass.uniforms.uWarmth.value = 0.015;
      this.composer.addPass(gradePass);
      // Convert the linear HDR result to the renderer's tone mapping and output color space.
      this.composer.addPass(new OutputPass());
    }

    this.attachInputListeners();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private setupLighting() {
    // Physically balanced Italian hospital daylight bounce — crisp shadows, zero overexposure
    const hemi = new THREE.HemisphereLight(0xe7f2ff, 0x9b9b91, 0.62);
    hemi.position.set(24, 10, 14);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xfffcf5, 0.58);
    dir.position.set(30, 22, 16);
    dir.target.position.set(24, 0, 14);
    this.scene.add(dir, dir.target);

    if (!this.isSoftwareGl) {
      dir.castShadow = true;
      dir.shadow.mapSize.set(2048, 2048);
      dir.shadow.camera.left = -28;
      dir.shadow.camera.right = 28;
      dir.shadow.camera.top = 20;
      dir.shadow.camera.bottom = -20;
      dir.shadow.camera.near = 2;
      dir.shadow.camera.far = 70;
      dir.shadow.bias = -0.0005;
      dir.shadow.normalBias = 0.025;
      dir.shadow.camera.updateProjectionMatrix();
    }

    // Recessed corridor ceiling LED downlights with realistic inverse-square falloff (decay=2)
    for (let cx = 6; cx <= 42; cx += 6) {
      const p = new THREE.PointLight(0xf1f7ff, 0.65, 10, 2);
      p.position.set(cx, HOSPITAL_CEILING_Y - 0.28, 14);
      this.scene.add(p);
    }
    // Natural clinical ceiling lights inside patient rooms
    for (const r of ROOMS) {
      if (r.type === 'corridor') continue;
      const cx = (r.x + r.w / 2) * WORLD_SCALE;
      const cz = (r.y + r.h / 2) * WORLD_SCALE;
      const p = new THREE.PointLight(0xfff7eb, 0.7, 11, 2);
      p.position.set(cx, HOSPITAL_CEILING_Y - 0.28, cz);
      this.scene.add(p);
    }
  }

  private buildHospitalEnvironment() {
    const mapW = WORLD_WIDTH * WORLD_SCALE;
    const mapH = WORLD_HEIGHT * WORLD_SCALE;

    // 1. Real-time planar corridor floor reflection ("ray-traced" glossy linoleum reflections!)
    if (!this.isSoftwareGl) {
      const floorReflector = new Reflector(new THREE.PlaneGeometry(mapW, mapH), {
        clipBias: 0.004,
        textureWidth: 512,
        textureHeight: 512,
        color: 0x8d9aa6,
      });
      floorReflector.rotation.x = -Math.PI / 2;
      floorReflector.position.set(mapW / 2, -0.008, mapH / 2);
      this.scene.add(floorReflector);
    }

    const subFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(mapW + 10, mapH + 10),
      new THREE.MeshStandardMaterial({ color: 0xb6c2cf, roughness: 0.85 })
    );
    subFloor.rotation.x = -Math.PI / 2;
    subFloor.position.set(mapW / 2, -0.02, mapH / 2);
    this.scene.add(subFloor);

    // 2. Authentic poured glossy linoleum / vinyl floors matching Reference Images 1 & 2
    for (const r of ROOMS) {
      const rx = r.w * WORLD_SCALE;
      const rz = r.h * WORLD_SCALE;
      const cx = (r.x + r.w / 2) * WORLD_SCALE;
      const cz = (r.y + r.h / 2) * WORLD_SCALE;
      const isCorridor = r.type === 'corridor';

      const baseFloorHex = isCorridor ? '#E2DDD4' : r.type === 'equipment' || r.type === 'pharmacy' ? '#D6DFE6' : '#DCE4EB';
      const pbr = createFloorPbr1024(
        baseFloorHex,
        this.maxAnisotropy,
        Math.max(1, rx / 4.2),
        Math.max(1, rz / 4.2),
        !isCorridor
      );

      const floorMat = new THREE.MeshPhysicalMaterial({
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: pbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        clearcoat: 0.55,
        clearcoatRoughness: 0.26,
        transparent: !this.isSoftwareGl,
        opacity: this.isSoftwareGl ? 1.0 : 0.84,
      });

      const floor = new THREE.Mesh(new THREE.PlaneGeometry(rx, rz), floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, 0, cz);
      floor.receiveShadow = !this.isSoftwareGl;
      this.scene.add(floor);

      // Iconic blue corridor floor edge border strips (exact Image 1!)
      if (isCorridor) {
        const borderMat = new THREE.MeshPhysicalMaterial({
          color: 0x3b6699,
          roughness: 0.22,
          clearcoat: 1.0,
        });
        for (const zEdge of [cz - rz / 2 + 0.36, cz + rz / 2 - 0.36]) {
          const border = new THREE.Mesh(new THREE.PlaneGeometry(rx, 0.56), borderMat);
          border.rotation.x = -Math.PI / 2;
          border.position.set(cx, 0.004, zEdge);
          this.scene.add(border);
        }

        // Physical glowing square recessed ceiling LED light fixtures down the corridor center!
        for (let lx = 4; lx <= 44; lx += 5.5) {
          const frame = new THREE.Mesh(
            new THREE.BoxGeometry(1.16, 0.05, 1.16),
            new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.4 })
          );
          frame.position.set(lx, HOSPITAL_CEILING_Y - 0.02, cz);
          const panel = new THREE.Mesh(
            new THREE.PlaneGeometry(0.96, 0.96),
            new THREE.MeshStandardMaterial({
              color: 0xffffff,
              emissive: 0xf1f8ff,
              emissiveIntensity: 0.92,
            })
          );
          panel.rotation.x = Math.PI / 2;
          panel.position.set(lx, HOSPITAL_CEILING_Y - 0.05, cz);
          this.scene.add(frame, panel);
        }
      } else {
        // Overhead crisp department sign above room entrance inside corridor
        const signTex = createSignTexture(r.shortName, r.subtitle, r.accentColor, this.maxAnisotropy);
        const signMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(2.6, 0.64),
          new THREE.MeshStandardMaterial({
            map: signTex,
            emissive: 0xffffff,
            emissiveMap: signTex,
            emissiveIntensity: 0.08,
            side: THREE.DoubleSide,
          })
        );
        signMesh.position.set(
          cx,
          HOSPITAL_CEILING_Y - 0.5,
          r.y < 400 ? cz + rz / 2 - 0.55 : cz - rz / 2 + 0.55
        );
        this.scene.add(signMesh);

        // Room ceiling LED panel
        const rLed = new THREE.Mesh(
          new THREE.PlaneGeometry(1.2, 1.2),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xf1f8ff,
            emissiveIntensity: 0.88,
          })
        );
        rLed.rotation.x = Math.PI / 2;
        rLed.position.set(cx, HOSPITAL_CEILING_Y - 0.04, cz);
        this.scene.add(rLed);
      }

      // Surgical lamp & soft volumetric cone inside Shock Room & Trauma
      if (r.type === 'shock' || r.type === 'trauma') {
        const housing = new THREE.Mesh(
          new THREE.CylinderGeometry(0.48, 0.54, 0.14, 24),
          new THREE.MeshStandardMaterial({ map: this.steelTex, roughness: 0.22, metalness: 0.9 })
        );
        housing.position.set(cx, HOSPITAL_CEILING_Y - 0.2, cz);
        this.scene.add(housing);
        const coneMat = createVolumetricConeMaterial(0xffffff, 0.045);
        this.shaderMaterials.push(coneMat);
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(2.1, HOSPITAL_CEILING_Y - 0.35, 24, 1, true),
          coneMat
        );
        cone.position.set(cx, (HOSPITAL_CEILING_Y - 0.35) / 2, cz);
        this.scene.add(cone);
      }
    }

    // 3. Smooth bright white Italian Hospital Ceiling with square LED grid (calibrated so it never blows out!)
    const ceilPbr = createCeiling1024(this.maxAnisotropy, mapW / 5.4, mapH / 5.4);
    const ceilMat = new THREE.MeshStandardMaterial({
      map: ceilPbr.map,
      emissive: 0xffffff,
      emissiveMap: ceilPbr.emissiveMap,
      emissiveIntensity: 0.18,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(mapW + 0.5, mapH + 0.5), ceilMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(mapW / 2, HOSPITAL_CEILING_Y, mapH / 2);
    this.scene.add(ceiling);

    // 4. Walls: Razor-sharp per-segment tiled 1024×1024 PBR (Albedo + Normal + Roughness!)
    const corridorWallPbr = createCorridorWallPbr1024(this.maxAnisotropy);
    const roomWallPbr = createWallPbr1024(this.maxAnisotropy);
    const wallMatCache = new Map<string, THREE.MeshStandardMaterial>();

    const getWallMat = (isCorridor: boolean, spanMeters: number): THREE.MeshStandardMaterial => {
      const repX = Math.max(1, Math.round(spanMeters / 3.2));
      const key = `${isCorridor ? 'C' : 'R'}_${repX}`;
      let mat = wallMatCache.get(key);
      if (mat) return mat;

      const base = isCorridor ? corridorWallPbr : roomWallPbr;
      const cloneRep = (src: THREE.CanvasTexture) => {
        const t = src.clone();
        t.repeat.set(repX, 1);
        t.needsUpdate = true;
        return t;
      };
      mat = new THREE.MeshStandardMaterial({
        map: cloneRep(base.map),
        normalMap: cloneRep(base.normalMap),
        normalScale: new THREE.Vector2(isCorridor ? 0.65 : 0.5, isCorridor ? 0.65 : 0.5),
        roughnessMap: cloneRep(base.roughnessMap),
        roughness: 1.0, // roughnessMap directly drives matte plaster vs glossy rail/baseboard!
        metalness: 0.03,
      });
      wallMatCache.set(key, mat);
      return mat;
    };

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.32,
      metalness: 0.08,
    });

    // A soft contact gradient anchors walls even where shadow maps are unavailable.
    const contactPositions: number[] = [];
    const contactUvs: number[] = [];
    const addContactStrip = (x0: number, z0: number, x1: number, z1: number, dx: number, dz: number) => {
      const y = 0.007;
      contactPositions.push(
        x0, y, z0, x1, y, z1, x1 + dx, y, z1 + dz,
        x0, y, z0, x1 + dx, y, z1 + dz, x0 + dx, y, z0 + dz
      );
      contactUvs.push(0, 0.5, 0, 0.5, 1, 0.5, 0, 0.5, 1, 0.5, 1, 0.5);
    };
    for (const w of WALLS) {
      const ww = w.w * WORLD_SCALE;
      const wh = w.h * WORLD_SCALE;
      const cx = (w.x + w.w / 2) * WORLD_SCALE;
      const cz = (w.y + w.h / 2) * WORLD_SCALE;
      const span = Math.max(ww, wh);
      const x0 = cx - ww / 2, x1 = cx + ww / 2;
      const z0 = cz - wh / 2, z1 = cz + wh / 2;
      const reach = 0.32;
      addContactStrip(x0, z0, x1, z0, 0, -reach);
      addContactStrip(x0, z1, x1, z1, 0, reach);
      addContactStrip(x0, z0, x0, z1, -reach, 0);
      addContactStrip(x1, z0, x1, z1, reach, 0);

      if (w.isGlass) {
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(ww, HOSPITAL_CEILING_Y, wh),
          getWallMat(true, span)
        );
        wall.position.set(cx, HOSPITAL_CEILING_Y / 2, cz);
        wall.castShadow = !this.isSoftwareGl;
        wall.receiveShadow = !this.isSoftwareGl;
        this.scene.add(wall);

        // Extruded 3D white crown molding at ceiling
        const crown = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.08, wh + 0.06), frameMat);
        crown.position.set(cx, HOSPITAL_CEILING_Y - 0.04, cz);
        this.scene.add(crown);

        // Extruded 3D white crash bumper rails projecting out from corridor walls (real shadow relief!)
        if (ww > wh) {
          const bumperMat = new THREE.MeshPhysicalMaterial({
            color: 0xeff3f7,
            roughness: 0.36,
            clearcoat: 0.35,
          });
          const rail = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.16, wh + 0.09), bumperMat);
          rail.position.set(cx, 1.18, cz);
          rail.castShadow = !this.isSoftwareGl;
          rail.receiveShadow = !this.isSoftwareGl;
          this.scene.add(rail);

          // Lower 3D deep-blue cove baseboard molding
          const baseMat = new THREE.MeshStandardMaterial({ color: 0x264b73, roughness: 0.48 });
          const base = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.18, wh + 0.07), baseMat);
          base.position.set(cx, 0.09, cz);
          this.scene.add(base);
        }
      } else {
        const isOuterCorridorEnd = w.y === 40 && (w.x === 40 || w.x === 1860);
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(ww, HOSPITAL_CEILING_Y, wh),
          getWallMat(isOuterCorridorEnd, span)
        );
        wall.position.set(cx, HOSPITAL_CEILING_Y / 2, cz);
        wall.castShadow = !this.isSoftwareGl;
        wall.receiveShadow = !this.isSoftwareGl;
        this.scene.add(wall);
      }
    }
    const gradient = new Uint8Array(64 * 4);
    for (let i = 0; i < 64; i++) {
      gradient.set([255, 255, 255, Math.round(255 * Math.pow(1 - i / 63, 2))], i * 4);
    }
    const contactMap = new THREE.DataTexture(gradient, 64, 1, THREE.RGBAFormat);
    contactMap.magFilter = THREE.LinearFilter;
    contactMap.minFilter = THREE.LinearFilter;
    contactMap.needsUpdate = true;
    const contactGeometry = new THREE.BufferGeometry();
    contactGeometry.setAttribute('position', new THREE.Float32BufferAttribute(contactPositions, 3));
    contactGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(contactUvs, 2));
    this.scene.add(new THREE.Mesh(contactGeometry, new THREE.MeshBasicMaterial({
      map: contactMap, color: 0x354353, transparent: true, opacity: 0.24,
      depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1,
    })));
  }

  /**
   * Builds exact Reference Image 1 corridor details:
   * - White/blue paneled doors swung partially open at every doorway
   * - Framed hospital certificates, hygiene & BLSD posters along the sky-blue wall
   * - Red glossy fire extinguishers with brass valve & black hose
   * - Glowing green USCITA emergency exit signs
   */
  private buildDoorwaysAndCorridorDetails() {
    const doorMat = new THREE.MeshStandardMaterial({
      map: this.doorPbr.map,
      normalMap: this.doorPbr.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.34,
      metalness: 0.06,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.42 });
    const steelMat = new THREE.MeshStandardMaterial({
      map: this.steelTex,
      roughness: 0.22,
      metalness: 0.9,
    });

    for (const d of DOORWAYS) {
      const p1 = worldTo3D(d.x1, d.y);
      const p2 = worldTo3D(d.x2, d.y);
      const dw = p2.x - p1.x;
      const cx = (p1.x + p2.x) / 2;
      const cz = p1.z + 0.2;
      const doorH = 2.48;

      // White molded doorway casing (left, right, header)
      const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(0.14, doorH, 0.54), trimMat);
      leftJamb.position.set(p1.x + 0.05, doorH / 2, cz);
      const rightJamb = leftJamb.clone();
      rightJamb.position.x = p2.x - 0.05;
      const header = new THREE.Mesh(new THREE.BoxGeometry(dw + 0.14, 0.16, 0.56), trimMat);
      header.position.set(cx, doorH + 0.06, cz);
      // Wall transom filling space above door to ceiling
      const transom = new THREE.Mesh(
        new THREE.BoxGeometry(dw, HOSPITAL_CEILING_Y - doorH - 0.12, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xa6cae2, roughness: 0.65 })
      );
      transom.position.set(cx, doorH + 0.14 + (HOSPITAL_CEILING_Y - doorH - 0.12) / 2, cz);
      this.scene.add(leftJamb, rightJamb, header, transom);

      // Left tall white/blue paneled door leaf swung open into room
      const leafW = Math.min(1.25, dw * 0.44);
      const leafPivot = new THREE.Group();
      leafPivot.position.set(p1.x + 0.12, 0, cz);
      leafPivot.rotation.y = d.side === 'north' ? -0.92 : 0.92;
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH - 0.06, 0.08), doorMat);
      leaf.position.set(leafW / 2, (doorH - 0.06) / 2, 0);
      leaf.castShadow = !this.isSoftwareGl;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 0.16), steelMat);
      handle.position.set(leafW - 0.14, 1.05, 0.02);
      leafPivot.add(leaf, handle);
      this.scene.add(leafPivot);

      // Silver room plaque mounted on wall right beside doorway
      const plaqueTex = createNameTagTexture(d.roomLabel, '', 'rgba(29,94,150,0.92)', this.maxAnisotropy);
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.28),
        new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.3 })
      );
      plaque.position.set(
        p2.x + 0.65,
        1.68,
        d.side === 'north' ? cz + 0.24 : cz - 0.24
      );
      if (d.side === 'south') plaque.rotation.y = Math.PI;
      this.scene.add(plaque);
    }

    // Framed hospital plaques, certificates & protocols in a neat row along sky-blue corridor walls (Image 1!)
    const plaqueSpots: Array<{ wx: number; wy: number; rotY: number; variant: number }> = [
      { wx: 150, wy: 432, rotY: 0, variant: 0 },
      { wx: 210, wy: 432, rotY: 0, variant: 1 },
      { wx: 520, wy: 432, rotY: 0, variant: 2 },
      { wx: 580, wy: 432, rotY: 0, variant: 0 },
      { wx: 750, wy: 432, rotY: 0, variant: 1 },
      { wx: 810, wy: 432, rotY: 0, variant: 0 },
      { wx: 1120, wy: 432, rotY: 0, variant: 2 },
      { wx: 1180, wy: 432, rotY: 0, variant: 1 },
      { wx: 1370, wy: 432, rotY: 0, variant: 0 },
      { wx: 1430, wy: 432, rotY: 0, variant: 2 },
      { wx: 1750, wy: 432, rotY: 0, variant: 1 },
      { wx: 440, wy: 692, rotY: Math.PI, variant: 1 },
      { wx: 880, wy: 692, rotY: Math.PI, variant: 2 },
      { wx: 1310, wy: 692, rotY: Math.PI, variant: 0 },
    ];
    for (const ps of plaqueSpots) {
      const p3 = worldTo3D(ps.wx, ps.wy);
      const tex = createWallPlaqueTexture(ps.variant, this.maxAnisotropy);
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.72, 0.03),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 })
      );
      frame.position.set(p3.x, 1.72, p3.z);
      frame.rotation.y = ps.rotY;
      this.scene.add(frame);
    }

    // Real 3D red glossy fire extinguishers mounted on corridor walls (Image 1!)
    const extMat = new THREE.MeshPhysicalMaterial({
      color: 0xcc1d1d,
      roughness: 0.22,
      metalness: 0.25,
      clearcoat: 0.85,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xca8a04, metalness: 0.88, roughness: 0.25 });
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6 });

    for (const [wx, wy, dir] of [
      [460, 440, 1],
      [1090, 440, 1],
      [1720, 440, 1],
      [580, 684, -1],
      [1480, 684, -1],
    ] as Array<[number, number, number]>) {
      const p3 = worldTo3D(wx, wy);
      const g = new THREE.Group();
      g.position.set(p3.x, 1.15, p3.z + dir * 0.14);

      const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.42, 8, 14), extMat);
      const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.1, 10), brassMat);
      valve.position.y = 0.31;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.28, 8), blackMat);
      nozzle.position.set(0.11, 0.14, 0);
      nozzle.rotation.z = -0.18;
      g.add(tank, valve, nozzle);
      this.scene.add(g);
    }

    // Glowing green Italian USCITA signs at both ends of corridor
    const exitTex = createExitSignTexture(this.maxAnisotropy);
    const exitMat = new THREE.MeshStandardMaterial({
      map: exitTex,
      emissive: 0x10b981,
      emissiveMap: exitTex,
      emissiveIntensity: 0.56,
      side: THREE.DoubleSide,
    });
    for (const [ex, ey, ry] of [
      [90, 560, Math.PI / 2],
      [1830, 560, -Math.PI / 2],
    ] as Array<[number, number, number]>) {
      const p3 = worldTo3D(ex, ey);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.34, 0.08), exitMat);
      sign.position.set(p3.x, HOSPITAL_CEILING_Y - 0.55, p3.z);
      sign.rotation.y = ry;
      this.scene.add(sign);
    }

    // Wall-mounted white hand-sanitizer dispensers beside every doorway
    const dispBodyMat = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.32, clearcoat: 0.4 });
    const dispGelMat = new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.68, roughness: 0.12 });
    for (const d of DOORWAYS) {
      const p1 = worldTo3D(d.x1, d.y);
      const zOff = d.side === 'north' ? 0.46 : -0.06;
      const g = new THREE.Group();
      g.position.set(p1.x - 0.38, 1.32, p1.z + zOff);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.09), dispBodyMat);
      const gel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.095), dispGelMat);
      gel.position.set(0, -0.02, d.side === 'north' ? 0.01 : -0.01);
      const spout = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.12), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
      spout.position.set(0, -0.15, d.side === 'north' ? 0.02 : -0.02);
      g.add(back, gel, spout);
      this.scene.add(g);
    }

    // Analog round hospital wall clocks with silver bezel & hands
    const buildClock = (wx: number, wy: number, rotY: number) => {
      const p3 = worldTo3D(wx, wy);
      const cg = new THREE.Group();
      cg.position.set(p3.x, 2.58, p3.z);
      cg.rotation.y = rotY;
      const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.045, 24), steelMat);
      bezel.rotation.x = Math.PI / 2;
      const face = new THREE.Mesh(
        new THREE.CircleGeometry(0.19, 24),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 })
      );
      face.position.z = 0.025;
      const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.1, 0.01), blackMat);
      hourHand.position.set(-0.02, 0.03, 0.032);
      hourHand.rotation.z = 0.65;
      const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.14, 0.01), blackMat);
      minHand.position.set(0.04, 0.04, 0.036);
      minHand.rotation.z = -0.82;
      const secHand = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.15, 0.01), extMat);
      secHand.position.set(0, -0.02, 0.04);
      secHand.rotation.z = 2.4;
      cg.add(bezel, face, hourHand, minHand, secHand);
      this.scene.add(cg);
    };
    buildClock(640, 434, 0);
    buildClock(1270, 434, 0);
    buildClock(955, 690, Math.PI);

    // Waiting room & corridor steel-frame cushioned benches
    const benchCushionMat = new THREE.MeshPhysicalMaterial({ color: 0x1e40af, roughness: 0.58, sheen: 0.28 });
    const buildBench = (wx: number, wy: number, rotY: number) => {
      const p3 = worldTo3D(wx, wy);
      const bg = new THREE.Group();
      bg.position.set(p3.x, 0, p3.z);
      bg.rotation.y = rotY;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.46), benchCushionMat);
      seat.position.y = 0.44;
      seat.castShadow = !this.isSoftwareGl;
      const back = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.42, 0.07), benchCushionMat);
      back.position.set(0, 0.72, -0.22);
      back.rotation.x = -0.1;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.06, 0.08), steelMat);
      beam.position.set(0, 0.36, 0);
      bg.add(seat, back, beam);
      for (const lx of [-0.72, 0, 0.72]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.42), steelMat);
        leg.position.set(lx, 0.18, 0);
        bg.add(leg);
      }
      this.scene.add(bg);
    };
    // Safe non-blocking corridor bays & Accettazione waiting bench
    buildBench(610, 456, 0);
    buildBench(1240, 456, 0);
    buildBench(140, 960, Math.PI);
    buildBench(435, 960, Math.PI);

    // Indoor potted plants for realistic hospital depth and organic color contrast
    const potMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.45, clearcoat: 0.25 });
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.95 });
    const leafDark = new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.65 });
    const leafLight = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.58 });
    const buildPlant = (wx: number, wy: number) => {
      const p3 = worldTo3D(wx, wy);
      const pg = new THREE.Group();
      pg.position.set(p3.x, 0, p3.z);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.42, 16), potMat);
      pot.position.y = 0.21;
      pot.castShadow = !this.isSoftwareGl;
      const soil = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), soilMat);
      soil.rotation.x = -Math.PI / 2;
      soil.position.y = 0.425;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.036, 0.55, 8), soilMat);
      trunk.position.y = 0.68;
      pg.add(pot, soil, trunk);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const cluster = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.18 + (i % 2) * 0.04, 1),
          i % 2 === 0 ? leafDark : leafLight
        );
        cluster.position.set(Math.cos(ang) * 0.17, 0.92 + (i % 3) * 0.1, Math.sin(ang) * 0.17);
        cluster.castShadow = !this.isSoftwareGl;
        pg.add(cluster);
      }
      const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 1), leafDark);
      crown.position.set(0, 1.24, 0);
      pg.add(crown);
      this.scene.add(pg);
    };
    buildPlant(110, 468);
    buildPlant(1800, 468);
    buildPlant(110, 745);
    buildPlant(1400, 745);

    // Stainless pedal waste bins (yellow biohazard & blue recycling)
    const binYellow = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.42 });
    const binBlue = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.42 });
    for (const [wx, wy, isBio] of [
      [230, 456, true],
      [855, 456, true],
      [1470, 456, true],
      [1510, 670, false],
      [1040, 670, false],
    ] as Array<[number, number, boolean]>) {
      const p3 = worldTo3D(wx, wy);
      const bin = new THREE.Group();
      bin.position.set(p3.x, 0, p3.z);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.52, 14), steelMat);
      body.position.y = 0.26;
      const lid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.165, 0.165, 0.05, 14),
        isBio ? binYellow : binBlue
      );
      lid.position.y = 0.53;
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.08), blackMat);
      pedal.position.set(0, 0.04, 0.16);
      bin.add(body, lid, pedal);
      this.scene.add(bin);
    }
  }

  /**
   * Builds authentic Reference Image 2 ICU Bed Bays:
   * - Molded ergonomic white ICU bed with rounded head/foot rails & crisp layered sheets
   * - Wall-mounted horizontal Medical Headwall Console (O2 / ARIA / VAC outlets) + coiled tubing
   * - Ceiling curtain rail + pleated light-blue privacy curtain draping beside each bed
   * - Rolling stainless IV pole with saline & red blood bags + dangling IV tubing
   * - Articulated swing-arm vital-signs monitor & keyboard workstation tray
   */
  private buildBeds() {
    const steelMat = new THREE.MeshStandardMaterial({
      map: this.steelTex,
      roughness: 0.2,
      metalness: 0.9,
    });
    const whiteMoldedMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f7fa,
      roughness: 0.32,
      metalness: 0.04,
      clearcoat: 0.5,
    });
    const mattressMat = new THREE.MeshPhysicalMaterial({
      map: createFabricTexture1024('#f8fafc', this.maxAnisotropy),
      roughness: 0.72,
      sheen: 0.32,
    });
    const pillowMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.85,
      sheen: 0.25,
    });
    const blanketMat = new THREE.MeshPhysicalMaterial({
      map: createFabricTexture1024('#dbeafe', this.maxAnisotropy),
      roughness: 0.78,
      sheen: 0.35,
    });
    const curtainMat = new THREE.MeshStandardMaterial({
      map: this.curtainPbr.map,
      normalMap: this.curtainPbr.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const headwallMat = new THREE.MeshStandardMaterial({
      map: this.headwallTex,
      roughness: 0.32,
      metalness: 0.1,
    });

    for (const def of BEDS) {
      const group = new THREE.Group();
      const bw = def.w * WORLD_SCALE;
      const bd = def.h * WORLD_SCALE;
      const pos = worldTo3D(def.x + def.w / 2, def.y + def.h / 2);
      group.position.set(pos.x, 0, pos.z);

      // Soft contact shadow
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(bw * 1.4, bd * 1.4),
        new THREE.MeshBasicMaterial({
          map: this.shadowTex,
          transparent: true,
          depthWrite: false,
          opacity: 0.48,
        })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.012;
      group.add(shadow);

      // 1. White molded ergonomic ICU bed frame + twin casters + side safety rails (Image 2!)
      const bedBase = new THREE.Mesh(new RoundedBoxGeometry(bw * 0.9, 0.16, bd * 0.86, 2, 0.06), whiteMoldedMat);
      bedBase.position.y = 0.5;
      bedBase.castShadow = !this.isSoftwareGl;
      group.add(bedBase);

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.48, 10), steelMat);
          leg.position.set(sx * (bw / 2 - 0.18), 0.24, sz * (bd / 2 - 0.12));
          group.add(leg);
        }
      }

      // Rounded headboard & footboard molded panels
      const headboard = new THREE.Mesh(new RoundedBoxGeometry(0.09, 0.58, bd * 0.98, 2, 0.04), whiteMoldedMat);
      headboard.position.set(-bw / 2 + 0.04, 0.86, 0);
      const footboard = new THREE.Mesh(new RoundedBoxGeometry(0.08, 0.44, bd * 0.94, 2, 0.035), whiteMoldedMat);
      footboard.position.set(bw / 2 - 0.04, 0.78, 0);
      group.add(headboard, footboard);

      // Side safety rails
      for (const sz of [-1, 1]) {
        const rail = new THREE.Mesh(new RoundedBoxGeometry(bw * 0.52, 0.26, 0.04, 2, 0.018), whiteMoldedMat);
        rail.position.set(-0.22, 0.82, sz * (bd / 2 - 0.02));
        group.add(rail);
      }

      // Thick plush clinical mattress + pillow
      const mattress = new THREE.Mesh(new RoundedBoxGeometry(bw - 0.12, 0.2, bd - 0.1, 3, 0.08), mattressMat);
      mattress.position.y = 0.68;
      mattress.receiveShadow = !this.isSoftwareGl;
      group.add(mattress);

      const pillow = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, bd * 0.46, 6, 12), pillowMat);
      pillow.rotation.x = Math.PI / 2;
      pillow.scale.set(1.2, 1, 0.62);
      pillow.position.set(-bw / 2 + 0.34, 0.82, 0);
      group.add(pillow);

      // 2. Medical Headwall Console Panel mounted on rear wall (exact Image 2!)
      const isSouthRoom = def.roomType === 'medicina';
      const consoleZ = isSouthRoom ? bd / 2 + 0.98 : -bd / 2 - 1.15;
      const headwall = new THREE.Mesh(new THREE.BoxGeometry(bw * 1.18, 0.66, 0.14), headwallMat);
      headwall.position.set(-0.1, 1.48, consoleZ);
      if (isSouthRoom) headwall.rotation.y = Math.PI;
      group.add(headwall);

      // Curved 3D hanging oxygen/suction hoses dropping from headwall!
      const hoseCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.35, 1.25, consoleZ + (isSouthRoom ? -0.08 : 0.08)),
        new THREE.Vector3(-0.32, 0.88, consoleZ + (isSouthRoom ? -0.25 : 0.25)),
        new THREE.Vector3(-0.08, 0.95, consoleZ + (isSouthRoom ? -0.18 : 0.18)),
        new THREE.Vector3(-0.08, 1.25, consoleZ + (isSouthRoom ? -0.08 : 0.08)),
      ]);
      const hoseMesh = new THREE.Mesh(
        new THREE.TubeGeometry(hoseCurve, 18, 0.014, 8, false),
        new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.4, transparent: true, opacity: 0.85 })
      );
      group.add(hoseMesh);

      // 3. Draped Pleated Privacy Curtain hanging from ceiling track beside each bed (exact Image 2!)
      const curtainX = bw / 2 + 0.42;
      const curtain = new THREE.Mesh(new THREE.PlaneGeometry(1.15, HOSPITAL_CEILING_Y - 0.3), curtainMat);
      curtain.position.set(curtainX, (HOSPITAL_CEILING_Y - 0.3) / 2 + 0.18, -0.35);
      curtain.rotation.y = Math.PI / 2 - 0.18;
      group.add(curtain);

      const railTrack = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 2.2), steelMat);
      railTrack.position.set(curtainX, HOSPITAL_CEILING_Y - 0.14, -0.15);
      group.add(railTrack);

      // 4. Rolling Stainless IV Stand with Translucent Saline Bag & Red Blood/Med Bag (Image 2!)
      const ivGroup = new THREE.Group();
      ivGroup.position.set(-bw / 2 - 0.25, 0, bd / 2 + 0.15);
      const ivBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.05, 6), steelMat);
      ivBase.position.y = 0.04;
      const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 2.02, 10), steelMat);
      ivPole.position.y = 1.04;
      const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.022, 0.022), steelMat);
      crossBar.position.y = 2.02;
      const salineBag = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.055, 0.14, 6, 10),
        new THREE.MeshPhysicalMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.78, roughness: 0.18 })
      );
      salineBag.position.set(-0.12, 1.84, 0);
      const bloodBag = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.05, 0.13, 6, 10),
        new THREE.MeshPhysicalMaterial({ color: 0xdc2626, transparent: true, opacity: 0.88, roughness: 0.2 })
      );
      bloodBag.position.set(0.12, 1.84, 0);
      ivGroup.add(ivBase, ivPole, crossBar, salineBag, bloodBag);
      group.add(ivGroup);

      // 5. Lying patient group (photorealistic head on pillow + crisp blue folded blanket)
      const lyingPatientGroup = new THREE.Group();
      lyingPatientGroup.position.set(0, 0.81, 0);
      lyingPatientGroup.visible = false;
      const blanketMesh = new THREE.Mesh(new RoundedBoxGeometry(bw * 0.62, 0.19, bd * 0.82, 3, 0.075), blanketMat);
      blanketMesh.position.set(bw * 0.11, 0.04, 0);
      blanketMesh.castShadow = !this.isSoftwareGl;
      lyingPatientGroup.add(blanketMesh);

      const defibPadsGroup = new THREE.Group();
      defibPadsGroup.visible = false;
      const padMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xca8a04,
        emissiveIntensity: 0.45,
      });
      const pad1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.16), padMat);
      pad1.position.set(-0.14, 0.16, -0.18);
      const pad2 = pad1.clone();
      pad2.position.set(0.06, 0.16, 0.18);
      defibPadsGroup.add(pad1, pad2);
      lyingPatientGroup.add(defibPadsGroup);
      group.add(lyingPatientGroup);

      // 6. Articulated Swing-Arm PC Workstation + Live ECG Monitor + Keyboard Tray (exact Image 2!)
      const wsGroup = new THREE.Group();
      wsGroup.position.set(-bw / 2 - 0.58, 0, 0.05);
      const wsPole = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 1.54, 12), steelMat);
      wsPole.position.y = 0.77;
      const wsBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      wsBase.position.y = 0.05;
      const ecgBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 0.48, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.34, metalness: 0.3 })
      );
      ecgBody.position.set(0.08, 1.58, 0.12);
      const ecgScreen = createLiveEcgScreen(this.maxAnisotropy);
      const scrMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.68, 0.4),
        new THREE.MeshStandardMaterial({
          map: ecgScreen.texture,
          emissive: 0xffffff,
          emissiveMap: ecgScreen.texture,
          emissiveIntensity: 0.9,
          roughness: 0.18,
        })
      );
      scrMesh.position.set(0.08, 1.58, 0.184);
      // Black keyboard tray right under monitor (Image 2!)
      const kbTray = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.035, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 })
      );
      kbTray.position.set(0.08, 1.12, 0.22);
      kbTray.rotation.x = 0.12;
      wsGroup.add(wsBase, wsPole, ecgBody, scrMesh, kbTray);
      group.add(wsGroup);

      // 7. Code Blue Beacon & Volumetric Red Alert Cone
      const codeBlueBeacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 0.2, 16),
        new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 2.2,
        })
      );
      codeBlueBeacon.position.set(0, 2.55, 0);
      codeBlueBeacon.visible = false;
      group.add(codeBlueBeacon);

      const coneMat = createVolumetricConeMaterial(0xef4444, 0.22);
      this.shaderMaterials.push(coneMat);
      const codeBlueCone = new THREE.Mesh(
        new THREE.ConeGeometry(1.65, 2.5, 20, 1, true),
        coneMat
      );
      codeBlueCone.position.set(0, 1.25, 0);
      codeBlueCone.visible = false;
      group.add(codeBlueCone);

      const codeBlueLight = !this.isSoftwareGl ? new THREE.PointLight(0xef4444, 0, 12, 1.5) : null;
      if (codeBlueLight) {
        codeBlueLight.position.set(0, 2.35, 0);
        group.add(codeBlueLight);
      }

      // Floating Room Number tag
      const tagTex = createNameTagTexture(
        `ROOM ${def.roomNumber}`,
        def.label,
        'rgba(29,94,150,0.88)',
        this.maxAnisotropy
      );
      const badgeSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false })
      );
      badgeSprite.scale.set(1.42, 0.35, 1);
      badgeSprite.position.set(0, 2.02, 0);
      badgeSprite.renderOrder = 15;
      group.add(badgeSprite);

      // Generous raycast hitbox for smooth FPS interaction
      const hitMesh = new THREE.Mesh(
        new THREE.BoxGeometry(bw + 0.55, 1.75, bd + 0.55),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.position.y = 0.9;
      hitMesh.userData = { interactKind: 'bed', interactId: def.id, label: `ROOM ${def.roomNumber} · ${def.label}` };
      group.add(hitMesh);
      this.interactableMeshes.push(hitMesh);

      this.scene.add(group);
      this.beds.set(def.id, {
        def,
        group,
        hitMesh,
        lyingPatientGroup,
        currentPatientSprite: null,
        blanketMesh,
        defibPadsGroup,
        ecgScreen,
        codeBlueBeacon,
        codeBlueCone,
        codeBlueLight,
        badgeSprite,
        lastBadgeKey: '',
      });
    }
  }

  private buildStations() {
    const steelMat = new THREE.MeshStandardMaterial({
      map: this.steelTex,
      roughness: 0.24,
      metalness: 0.88,
    });
    const shelfDeckMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      roughness: 0.28,
      metalness: 0.55,
      clearcoat: 0.3,
    });
    const trayAccentEq = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.35 });
    const trayAccentRx = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.35 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.52,
      roughness: 0.12,
      metalness: 0.08,
    });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });

    for (const s of STATIONS) {
      const g = new THREE.Group();
      const sw = s.w * WORLD_SCALE;
      const sd = s.h * WORLD_SCALE;
      const isVertical = sd > sw;
      const pos = worldTo3D(s.x + s.w / 2, s.y + s.h / 2);
      g.position.set(pos.x, 0, pos.z);
      const contact = new THREE.Mesh(
        new THREE.PlaneGeometry(sw * 1.3, sd * 1.5),
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.42, depthWrite: false })
      );
      contact.rotation.x = -Math.PI / 2;
      contact.position.y = 0.012;
      g.add(contact);

      // Rotate side shelves so front always faces cleanly into the room center
      const shelfLen = isVertical ? sd : sw;
      const shelfDepth = isVertical ? sw : sd;
      const rack = new THREE.Group();
      if (isVertical) {
        rack.rotation.y = s.id === 'equip_side' ? Math.PI / 2 : -Math.PI / 2;
      }
      g.add(rack);

      const rackHeight = 2.02;
      const postRadius = 0.032;

      // 4 tubular stainless steel corner posts + rubber leveling feet
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const post = new THREE.Mesh(
            new THREE.CylinderGeometry(postRadius, postRadius, rackHeight, 10),
            steelMat
          );
          post.position.set(sx * (shelfLen / 2 - 0.06), rackHeight / 2, sz * (shelfDepth / 2 - 0.06));
          post.castShadow = !this.isSoftwareGl;
          rack.add(post);

          const foot = new THREE.Mesh(
            new THREE.CylinderGeometry(0.052, 0.055, 0.05, 10),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
          );
          foot.position.set(sx * (shelfLen / 2 - 0.06), 0.025, sz * (shelfDepth / 2 - 0.06));
          rack.add(foot);
        }
      }

      // Cross X-bracing on the rear frame for authentic industrial stainless medical shelving
      const rearZ = shelfDepth / 2 - 0.06;
      for (const dir of [-1, 1]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(shelfLen * 0.92, 0.022, 0.022), steelMat);
        brace.position.set(0, rackHeight * 0.5, rearZ);
        brace.rotation.z = dir * 0.34;
        rack.add(brace);
      }

      // 4 open stainless steel shelf tiers with colored hospital lip trim
      const tierYs = [0.28, 0.82, 1.36, 1.88];
      for (const ty of tierYs) {
        const deck = new THREE.Mesh(new THREE.BoxGeometry(shelfLen, 0.05, shelfDepth), shelfDeckMat);
        deck.position.y = ty;
        deck.castShadow = !this.isSoftwareGl;
        deck.receiveShadow = !this.isSoftwareGl;
        rack.add(deck);

        // Front lip label rail
        const lip = new THREE.Mesh(
          new THREE.BoxGeometry(shelfLen, 0.055, 0.025),
          s.kind === 'equipment' ? trayAccentEq : trayAccentRx
        );
        lip.position.set(0, ty + 0.02, -shelfDepth / 2 + 0.015);
        rack.add(lip);
      }

      // Stock every open shelf tier with VISIBLE, realistic 3D items matching s.items!
      const items = s.items;
      if (s.kind === 'equipment') {
        const slotCount = Math.max(2, items.length);
        for (let i = 0; i < items.length; i++) {
          const itemId = items[i];
          const xNorm = slotCount === 1 ? 0 : i / (slotCount - 1) - 0.5;
          const xPos = xNorm * (shelfLen - 0.85);

          // Main tier (eye-level y=1.36 + deck) and middle tier duplicate so shelf looks richly stocked
          for (const tierY of [0.85, 1.39]) {
            const prop = buildHeldPropMesh(itemId, this.maxAnisotropy);
            const scale = itemId === 'ossigeno' ? 1.05 : 1.15;
            prop.scale.setScalar(scale);
            prop.position.set(xPos, tierY + (itemId === 'ossigeno' ? 0.25 : 0.16), -0.05);
            prop.rotation.y = Math.PI; // face forward toward player
            rack.add(prop);
          }
          // Bottom tier reserve supply crates
          const crate = new THREE.Mesh(
            new THREE.BoxGeometry(0.46, 0.28, 0.42),
            new THREE.MeshStandardMaterial({
              color: itemId === 'defibrillatore' ? 0xb91c1c : 0x334155,
              roughness: 0.45,
            })
          );
          crate.position.set(xPos, 0.45, 0);
          rack.add(crate);
        }
      } else {
        // Pharmacy shelving: neat rows of colored medicine bottles, glass vials & IV saline bags!
        const cols = items.length;
        for (let i = 0; i < items.length; i++) {
          const itemId = items[i];
          const def = ITEMS[itemId];
          const xNorm = cols === 1 ? 0 : i / (cols - 1) - 0.5;
          const xPos = xNorm * (shelfLen - 0.72);

          const vialMat = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(def.color),
            roughness: 0.18,
            metalness: 0.08,
            clearcoat: 0.9,
          });

          // Cluster of 3 bottles/bags per drug slot on both eye-level & mid shelves
          for (const tierY of [1.39, 0.85]) {
            for (const dx of [-0.11, 0, 0.11]) {
              if (itemId === 'fisiologica') {
                // Translucent hanging/standing IV saline bag
                const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.14, 6, 10), glassMat);
                bag.position.set(xPos + dx, tierY + 0.14, -0.04);
                const labelBand = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.054, 0.06, 10), vialMat);
                labelBand.position.set(xPos + dx, tierY + 0.14, -0.04);
                rack.add(bag, labelBand);
              } else {
                // Glass pharmacy bottle + colored label band + white screw cap
                const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.16, 12), vialMat);
                bottle.position.set(xPos + dx, tierY + 0.1, -0.08 + Math.abs(dx) * 0.4);
                const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 10), capMat);
                cap.position.set(xPos + dx, tierY + 0.195, -0.08 + Math.abs(dx) * 0.4);
                rack.add(bottle, cap);
              }
            }
          }

          // Bottom shelf color-coded storage bins
          const bin = new THREE.Mesh(
            new THREE.BoxGeometry(0.36, 0.22, 0.34),
            new THREE.MeshStandardMaterial({ color: new THREE.Color(def.color), roughness: 0.45 })
          );
          bin.position.set(xPos, 0.42, 0);
          rack.add(bin);
        }
      }

      const tagTex = createNameTagTexture(
        s.label,
        s.kind === 'equipment' ? 'Premi 1-4 · E apri' : 'Premi 1-7 · E apri',
        s.kind === 'equipment' ? 'rgba(185,28,28,0.92)' : 'rgba(3,105,161,0.92)',
        this.maxAnisotropy
      );
      const tag = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false })
      );
      tag.scale.set(1.66, 0.39, 1);
      tag.position.set(0, 2.38, 0);
      g.add(tag);

      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(sw + 0.42, 2.05, sd + 0.42),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hit.position.y = 1.02;
      hit.userData = { interactKind: 'station', interactId: s.id, label: s.label };
      g.add(hit);
      this.interactableMeshes.push(hit);

      this.scene.add(g);
    }
  }

  private buildReception() {
    const rw = RECEPTION_DESK.w * WORLD_SCALE;
    const rd = RECEPTION_DESK.h * WORLD_SCALE;
    const pos = worldTo3D(RECEPTION_DESK.x + RECEPTION_DESK.w / 2, RECEPTION_DESK.y + RECEPTION_DESK.h / 2);

    const g = new THREE.Group();
    g.position.set(pos.x, 0, pos.z);

    const contact = new THREE.Mesh(
      new THREE.PlaneGeometry(rw * 1.18, rd * 1.5),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.45, depthWrite: false })
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.012;
    g.add(contact);

    const desk = new THREE.Mesh(
      new RoundedBoxGeometry(rw, 1.12, rd, 2, 0.045),
      new THREE.MeshPhysicalMaterial({ color: 0xf4f7fa, roughness: 0.32, clearcoat: 0.45 })
    );
    desk.position.y = 0.56;
    desk.castShadow = !this.isSoftwareGl;
    g.add(desk);

    // Blue Italian hospital front panel strip
    const frontAccent = new THREE.Mesh(
      new THREE.BoxGeometry(rw, 0.24, rd + 0.04),
      new THREE.MeshStandardMaterial({ color: 0x2b5b84, roughness: 0.4 })
    );
    frontAccent.position.y = 0.88;
    g.add(frontAccent);

    const top = new THREE.Mesh(
      new RoundedBoxGeometry(rw + 0.14, 0.08, rd + 0.14, 2, 0.035),
      new THREE.MeshStandardMaterial({ map: this.steelTex, roughness: 0.24, metalness: 0.85 })
    );
    top.position.y = 1.16;
    g.add(top);

    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(rw - 0.1, 0.65, 0.05),
      createFresnelGlassMaterial()
    );
    glass.position.set(0, 1.52, -rd / 2 + 0.12);
    g.add(glass);

    const signTex = createSignTexture('ACCETTAZIONE', 'Triage e Check-In manuale', '#1d5e96', this.maxAnisotropy);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.64),
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissive: 0xffffff,
        emissiveMap: signTex,
        emissiveIntensity: 0.08,
        side: THREE.DoubleSide,
      })
    );
    sign.position.set(0, 2.38, 0);
    g.add(sign);

    // Dedicated raycast hitbox on the Reception Desk so players can aim anywhere at the desk for manual check-in!
    const deskHit = new THREE.Mesh(
      new THREE.BoxGeometry(rw + 0.4, 2.0, rd + 0.7),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    deskHit.position.y = 1.0;
    deskHit.userData = {
      interactKind: 'reception',
      interactId: 'reception_desk',
      label: 'Check-In Manuale · Accettazione',
    };
    g.add(deskHit);
    this.interactableMeshes.push(deskHit);

    this.scene.add(g);
  }

  private attachInputListeners() {
    const dom = this.renderer.domElement;

    const onMouseMove = (e: MouseEvent) => {
      if (this.pointerLocked) {
        this.lookYaw -= e.movementX * 0.0024;
        this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - e.movementY * 0.0022, -1.15, 1.05);
      } else if (this.isDraggingLook) {
        const dx = e.clientX - this.lastMouseX;
        const dy = e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
        this.lookYaw -= dx * 0.0042;
        this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.0038, -1.15, 1.05);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      this.isDraggingLook = true;
      this.dragMoved = false;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    };

    const onMouseUp = () => {
      const wasClick = !this.dragMoved;
      this.isDraggingLook = false;
      if (wasClick && this.currentAimed) {
        this.callbacks.onInteractAimed(this.currentAimed);
      }
    };

    const onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === dom;
      this.callbacks.onPointerLockChange?.(this.pointerLocked);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    // Smooth single-finger touch look on smartphones/tablets (supports multi-touch alongside virtual joystick!)
    let activeTouchId: number | null = null;
    let lastTouchX = 0;
    let lastTouchY = 0;
    let touchMoved = false;

    const onTouchStart = (e: TouchEvent) => {
      if (activeTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      activeTouchId = t.identifier;
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
      touchMoved = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier !== activeTouchId) continue;
        e.preventDefault();
        const dx = t.clientX - lastTouchX;
        const dy = t.clientY - lastTouchY;
        lastTouchX = t.clientX;
        lastTouchY = t.clientY;
        if (Math.hypot(dx, dy) > 3) touchMoved = true;
        this.lookYaw -= dx * 0.0052;
        this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.0046, -1.15, 1.05);
        break;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeTouchId) {
          const wasTap = !touchMoved;
          activeTouchId = null;
          if (wasTap && this.currentAimed) {
            this.callbacks.onInteractAimed(this.currentAimed);
          }
          break;
        }
      }
    };

    dom.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('touchstart', onTouchStart, { passive: true });
    dom.addEventListener('touchmove', onTouchMove, { passive: false });
    dom.addEventListener('touchend', onTouchEnd, { passive: true });
    dom.addEventListener('touchcancel', onTouchEnd, { passive: true });

    (this as unknown as { cleanupInputs?: () => void }).cleanupInputs = () => {
      dom.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('touchstart', onTouchStart);
      dom.removeEventListener('touchmove', onTouchMove);
      dom.removeEventListener('touchend', onTouchEnd);
      dom.removeEventListener('touchcancel', onTouchEnd);
    };
  }

  public requestPointerLock() {
    try {
      const fn = this.renderer.domElement.requestPointerLock;
      if (typeof fn === 'function') {
        const res = fn.call(this.renderer.domElement) as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      }
    } catch {
      // safe fallback
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public setCameraMode(mode: CameraMode) {
    this.cameraMode = mode;
    if (this.viewmodel) {
      this.viewmodel.root.visible = mode === 'fps';
    }
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public adjustCameraYaw(delta: number) {
    this.lookYaw += delta;
  }

  public getLookYaw(): number {
    return this.lookYaw;
  }

  public getForwardLookVector(): { x: number; z: number } {
    return { x: -Math.sin(this.lookYaw), z: -Math.cos(this.lookYaw) };
  }

  public getAimedTarget(): AimedInteractable | null {
    return this.currentAimed;
  }

  private handleResize() {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
  }

  private syncWorldVisuals(snap: Hospital3DSnapshot, dt: number) {
    const { world, localPlayerId } = snap;
    const localPlayer = world.players[localPlayerId];

    // 1. Local First-Person Viewmodel arms + held 3D equipment
    if (localPlayer) {
      if (!this.viewmodel || this.viewmodelColor !== localPlayer.scrubColor) {
        if (this.viewmodel) this.camera.remove(this.viewmodel.root);
        this.viewmodelColor = localPlayer.scrubColor;
        this.viewmodel = createFirstPersonViewmodel(localPlayer.scrubColor, this.maxAnisotropy);
        this.camera.add(this.viewmodel.root);
      }
      this.viewmodel.root.visible = this.cameraMode === 'fps';
      animateFirstPersonViewmodel(
        this.viewmodel,
        snap.localWalking,
        localPlayer.heldItems,
        dt,
        this.elapsed,
        snap.localCpr,
        this.maxAnisotropy
      );
    }

    // 2. Photorealistic Doctors (camera-facing human billboards + 3D held equipment!)
    const activeDocIds = new Set<string>();
    for (const pl of Object.values(world.players) as Player[]) {
      activeDocIds.add(pl.id);
      const isLocal = pl.id === localPlayerId;
      let vis = this.doctors.get(pl.id);
      if (!vis || vis.scrubColor !== pl.scrubColor) {
        if (vis) this.scene.remove(vis.char.root);
        const char = createArticulatedDoctor(
          pl.name,
          pl.role,
          pl.scrubColor,
          this.shadowTex,
          this.maxAnisotropy,
          isLocal
        );
        const p3 = worldTo3D(isLocal ? snap.localX : pl.x, isLocal ? snap.localY : pl.y);
        char.root.position.set(p3.x, 0, p3.z);
        this.scene.add(char.root);
        vis = {
          char,
          targetPos: new THREE.Vector3(p3.x, 0, p3.z),
          scrubColor: pl.scrubColor,
        };
        this.doctors.set(pl.id, vis);
      }

      if (isLocal) {
        vis.char.root.visible = this.cameraMode === 'thirdperson';
        vis.char.nameSprite.visible = false;
        const p3 = worldTo3D(snap.localX, snap.localY);
        vis.char.root.position.set(p3.x, 0, p3.z);
        animateArticulatedCharacter(
          vis.char,
          snap.localWalking,
          pl.heldItems,
          dt,
          this.elapsed,
          snap.localCpr,
          this.maxAnisotropy,
          this.camera.position
        );
      } else {
        vis.char.root.visible = true;
        const p3 = worldTo3D(pl.x, pl.y);
        vis.targetPos.set(p3.x, 0, p3.z);
        vis.char.root.position.lerp(vis.targetPos, Math.min(1, dt * 11));
        animateArticulatedCharacter(
          vis.char,
          pl.walking,
          pl.heldItems,
          dt,
          this.elapsed,
          false,
          this.maxAnisotropy,
          this.camera.position
        );
      }
    }
    for (const [id, vis] of this.doctors.entries()) {
      if (!activeDocIds.has(id)) {
        this.scene.remove(vis.char.root);
        this.doctors.delete(id);
      }
    }

    // 3. Photorealistic Waiting & Walking Patients
    const activePatIds = new Set<string>();
    for (const p of Object.values(world.patients) as Patient[]) {
      if (p.status !== 'WAITING_CHECKIN' && p.status !== 'WALKING_TO_BED') continue;
      activePatIds.add(p.id);
      let vis = this.patients.get(p.id);
      const tagKey = `${p.status}:${p.assignedTriage || 'NONE'}`;
      if (!vis || vis.spriteId !== p.sprite || vis.lastTagKey !== tagKey) {
        if (vis) {
          // CRITICAL: Always prune old raycast hit meshes before rebuilding the patient visual!
          this.interactableMeshes = this.interactableMeshes.filter((m) => {
            let cur: THREE.Object3D | null = m;
            while (cur) {
              if (cur === vis!.char.root) return false;
              cur = cur.parent;
            }
            return true;
          });
          this.scene.remove(vis.char.root);
        }
        const badgeHex =
          p.status === 'WAITING_CHECKIN'
            ? 'rgba(217,119,6,0.92)'
            : p.assignedTriage
            ? TRIAGE_INFO[p.assignedTriage].color
            : 'rgba(15,23,42,0.88)';
        const statusLabel = p.status === 'WAITING_CHECKIN' ? 'CHECK-IN MANUALE' : 'VERSO IL LETTO';
        const char = createArticulatedPatient(
          p.name,
          p.sprite,
          this.shadowTex,
          this.maxAnisotropy,
          statusLabel,
          badgeHex
        );
        const p3 = worldTo3D(p.x, p.y);
        char.root.position.set(p3.x, 0, p3.z);

        if (p.status === 'WAITING_CHECKIN') {
          const hit = new THREE.Mesh(
            new THREE.CylinderGeometry(0.48, 0.48, 1.9, 10),
            new THREE.MeshBasicMaterial({ visible: false })
          );
          hit.position.y = 0.95;
          hit.userData = {
            interactKind: 'patient_checkin',
            interactId: p.id,
            label: `Check-In · ${p.name}`,
          };
          char.root.add(hit);
          this.interactableMeshes.push(hit);
        }

        this.scene.add(char.root);
        vis = {
          char,
          targetPos: new THREE.Vector3(p3.x, 0, p3.z),
          spriteId: p.sprite,
          lastTagKey: tagKey,
        };
        this.patients.set(p.id, vis);
      }

      const p3 = worldTo3D(p.x, p.y);
      const dx = p3.x - vis.char.root.position.x;
      const dz = p3.z - vis.char.root.position.z;
      const walking = p.status === 'WALKING_TO_BED' && Math.hypot(dx, dz) > 0.04;
      vis.targetPos.set(p3.x, 0, p3.z);
      vis.char.root.position.lerp(vis.targetPos, Math.min(1, dt * 8));
      animateArticulatedCharacter(
        vis.char,
        walking,
        [],
        dt,
        this.elapsed,
        false,
        this.maxAnisotropy,
        this.camera.position
      );
    }

    for (const [id, vis] of this.patients.entries()) {
      if (!activePatIds.has(id)) {
        this.interactableMeshes = this.interactableMeshes.filter((m) => {
          let cur: THREE.Object3D | null = m;
          while (cur) {
            if (cur === vis.char.root) return false;
            cur = cur.parent;
          }
          return true;
        });
        this.scene.remove(vis.char.root);
        this.patients.delete(id);
      }
    }

    // 4. Beds, lying photorealistic patients, live ECG screens, rotating Code Blue beacons
    for (const [bedId, bv] of this.beds.entries()) {
      const occ = Object.values(world.patients).find(
        (p) =>
          p.bedId === bedId &&
          (p.status === 'IN_BED' || p.status === 'STABILIZED' || p.status === 'WALKING_TO_BED')
      );
      if (occ && (occ.status === 'IN_BED' || occ.status === 'STABILIZED')) {
        bv.lyingPatientGroup.visible = true;
        bv.defibPadsGroup.visible = occ.defibPlaced;
        if (bv.currentPatientSprite !== occ.sprite) {
          bv.currentPatientSprite = occ.sprite;
          const old = bv.lyingPatientGroup.getObjectByName('lyingHead');
          if (old) bv.lyingPatientGroup.remove(old);
          const head = createLyingPatientHeadMesh(occ.sprite);
          head.name = 'lyingHead';
          head.position.set(-0.62, 0.08, 0);
          bv.lyingPatientGroup.add(head);
        }

        bv.ecgScreen.update(occ.rhythm, occ.hr, occ.spo2, this.elapsed);

        const isArrest = occ.status === 'IN_BED' && RHYTHM_INFO[occ.rhythm].arrest;
        bv.codeBlueBeacon.visible = isArrest;
        bv.codeBlueCone.visible = isArrest;
        if (isArrest) {
          const pulse = 0.55 + Math.sin(this.elapsed * 9) * 0.45;
          bv.codeBlueBeacon.rotation.y += dt * 4.5;
          if (bv.codeBlueLight) bv.codeBlueLight.intensity = 2.6 * pulse;
          (bv.codeBlueCone.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.14 + 0.16 * pulse;
        } else if (bv.codeBlueLight) {
          bv.codeBlueLight.intensity = 0;
        }

        const badgeKey = `${occ.name}:${occ.rhythm}:${occ.status}`;
        if (badgeKey !== bv.lastBadgeKey) {
          bv.lastBadgeKey = badgeKey;
          const color =
            occ.status === 'STABILIZED'
              ? 'rgba(5,150,105,0.92)'
              : isArrest
              ? 'rgba(220,38,38,0.95)'
              : 'rgba(29,94,150,0.9)';
          bv.badgeSprite.material.map?.dispose();
          bv.badgeSprite.material.map = createNameTagTexture(
            `ROOM ${bv.def.roomNumber}`,
            `${occ.name.split(' ')[0]} · ${RHYTHM_INFO[occ.rhythm].short}`,
            color,
            this.maxAnisotropy
          );
          bv.badgeSprite.material.needsUpdate = true;
        }
        bv.hitMesh.userData.label = `ROOM ${bv.def.roomNumber} · ${occ.name}`;
      } else {
        bv.lyingPatientGroup.visible = false;
        bv.codeBlueBeacon.visible = false;
        bv.codeBlueCone.visible = false;
        if (bv.codeBlueLight) bv.codeBlueLight.intensity = 0;
        if (bv.lastBadgeKey !== 'EMPTY') {
          bv.lastBadgeKey = 'EMPTY';
          bv.badgeSprite.material.map?.dispose();
          bv.badgeSprite.material.map = createNameTagTexture(
            `ROOM ${bv.def.roomNumber}`,
            'Libero',
            'rgba(29,94,150,0.78)',
            this.maxAnisotropy
          );
          bv.badgeSprite.material.needsUpdate = true;
        }
        bv.hitMesh.userData.label = `ROOM ${bv.def.roomNumber} · ${bv.def.label} (Libero)`;
      }
    }
  }

  private updateCameraAndRaycast(snap: Hospital3DSnapshot, dt: number) {
    const p3 = worldTo3D(snap.localX, snap.localY);

    this.headBobWeight = THREE.MathUtils.damp(this.headBobWeight, snap.localWalking ? 1 : 0, 10, dt);
    if (snap.localWalking) this.headBobPhase += dt * 9.8;
    const bobY = Math.abs(Math.sin(this.headBobPhase)) * 0.04 * this.headBobWeight;

    if (this.cameraMode === 'fps') {
      this.camera.position.set(p3.x, EYE_HEIGHT + bobY, p3.z);
      this.camera.rotation.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
    } else {
      const dist = 3.2;
      const cx = p3.x + Math.sin(this.lookYaw) * dist;
      const cz = p3.z + Math.cos(this.lookYaw) * dist;
      this.camera.position.set(cx, 2.35, cz);
      this.camera.lookAt(p3.x, 1.38, p3.z);
    }

    this.raycaster.setFromCamera(this.screenCenter, this.camera);
    this.raycaster.far = 4.9;
    const hits = this.raycaster.intersectObjects(this.interactableMeshes, false);
    if (hits.length > 0) {
      const data = hits[0].object.userData as {
        interactKind?: AimedInteractable['kind'];
        interactId?: string;
        label?: string;
      };
      if (data.interactKind && data.interactId && data.label) {
        this.currentAimed = {
          kind: data.interactKind,
          id: data.interactId,
          label: data.label,
        };
        return;
      }
    }
    this.currentAimed = null;
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      setTimeout(() => {
        if (!this.disposed) this.renderFrame();
      }, 28);
    } else {
      this.animFrameId = requestAnimationFrame(() => this.renderFrame());
    }
  }

  private renderFrame() {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    for (const sm of this.shaderMaterials) {
      if (sm.uniforms.uTime) sm.uniforms.uTime.value = this.elapsed;
    }

    this.onUpdateLocalPlayer(dt);
    const snap = this.getSnapshot();
    this.syncWorldVisuals(snap, dt);
    this.updateCameraAndRaycast(snap, dt);

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.scheduleNextFrame();
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.animFrameId);
    this.resizeObserver.disconnect();
    const cleanup = (this as unknown as { cleanupInputs?: () => void }).cleanupInputs;
    if (cleanup) cleanup();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
