import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type {
  BackgroundPresetId,
  BiomeDefinition,
  DisplayState,
  LayerSliceState,
  NavMode,
  RenderStudioSettings,
  RulerPoint,
  RulerState,
  SchematicData,
  SelectedBlockInfo,
  ViewerSettings,
} from '../../common/types';
import type { BlockTagRegistry, ParsedSearchQuery } from '../../common/searchDsl';
import { buildSchematicMeshes, type BuiltSchematicScene, type PickableBlock } from './mesher';
import type { ResourcePackManager } from './resourcePack';

export interface PreviewCameraPose {
  position: [number, number, number];
  target: [number, number, number];
  orthoZoom: number;
}

export interface SchematicViewportHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  fitView: () => void;
  alignView: (dir: [number, number, number]) => void;
  focusBlock: (x: number, y: number, z: number) => void;
  orbitCamera: (deltaAzimuthRad: number, deltaPolarRad: number) => void;
  panCamera: (deltaXRatio: number, deltaYRatio: number) => void;
  zoomCamera: (factor: number) => void;
  snapResetView: () => void;
  snapFitView: () => void;
  getCameraPose: () => PreviewCameraPose | null;
  setCameraPose: (pose: PreviewCameraPose) => void;
  captureScreenshot: () => string;
  captureHighQualityRender: (
    opts: RenderStudioSettings,
    renderOpts?: { interactive?: boolean },
  ) => string;
}

interface SchematicViewportProps {
  schematic: SchematicData;
  visibleRegions: Record<string, boolean>;
  hiddenBlockIds: Set<string>;
  layerState: LayerSliceState;
  searchQuery: ParsedSearchQuery;
  settings: ViewerSettings;
  displayState: DisplayState;
  navMode: NavMode;
  rulerState: RulerState;
  biome: BiomeDefinition;
  resourcePack: ResourcePackManager;
  packVersion: number;
  blockTags: BlockTagRegistry;
  selectedBlock: SelectedBlockInfo | null;
  cameraQuaternionRef: React.MutableRefObject<THREE.Quaternion>;
  renderPaused?: boolean;
  onSelectBlock: (info: SelectedBlockInfo | null) => void;
  onRulerPick: (pt: RulerPoint) => void;
  onVisibleCountChange: (visibleCount: number, matchCount: number) => void;
}

export const BACKGROUND_PRESETS: Array<{
  id: BackgroundPresetId;
  label: string;
  solid?: string;
  gradient?: string;
  skyColors?: [string, string, string];
}> = [
  { id: 'black', label: 'Black', solid: '#0e0e0e' },
  { id: 'white', label: 'White', solid: '#f5f5f5' },
  { id: 'gray', label: 'Neutral Gray', solid: '#303030' },
  { id: 'blue-gray', label: 'Blueish Gray', solid: '#2b3440' },
  { id: 'greenscreen', label: 'Greenscreen', solid: '#00b140' },
  { id: 'nether', label: 'Nether Dark Red', solid: '#2b0d0d' },
  {
    id: 'day-sky',
    label: 'Day Sky',
    gradient: 'linear-gradient(180deg, #4b89ff 0%, #86b9ff 55%, #c9e1ff 100%)',
    skyColors: ['#4b89ff', '#86b9ff', '#c9e1ff'],
  },
  {
    id: 'sunset-sky',
    label: 'Sunset Sky',
    gradient: 'linear-gradient(180deg, #2d3e72 0%, #c9624b 56%, #f4b266 100%)',
    skyColors: ['#2d3e72', '#c9624b', '#f4b266'],
  },
  {
    id: 'night-sky',
    label: 'Night Sky',
    gradient: 'linear-gradient(180deg, #02030a 0%, #070b19 60%, #0e1428 100%)',
    skyColors: ['#02030a', '#070b19', '#0e1428'],
  },
];

function createSkyGradientTexture(top: string, mid: string, bottom: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(0.55, mid);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MATCH_TIME_STOPS: Array<{
  hour: number;
  top: THREE.Color;
  mid: THREE.Color;
  bot: THREE.Color;
}> = [
  { hour: 0, top: new THREE.Color('#03060f'), mid: new THREE.Color('#0a1228'), bot: new THREE.Color('#162040') },
  { hour: 4.5, top: new THREE.Color('#050916'), mid: new THREE.Color('#101a38'), bot: new THREE.Color('#1f2b4d') },
  { hour: 5.5, top: new THREE.Color('#14224a'), mid: new THREE.Color('#5b4b7a'), bot: new THREE.Color('#cf7b6a') },
  { hour: 6.5, top: new THREE.Color('#26488a'), mid: new THREE.Color('#df774b'), bot: new THREE.Color('#ffd685') },
  { hour: 8, top: new THREE.Color('#2b68db'), mid: new THREE.Color('#74b0f7'), bot: new THREE.Color('#d4ebff') },
  { hour: 12, top: new THREE.Color('#2463e6'), mid: new THREE.Color('#7cc0ff'), bot: new THREE.Color('#e3f2ff') },
  { hour: 16, top: new THREE.Color('#2d6be4'), mid: new THREE.Color('#7db6f8'), bot: new THREE.Color('#dceeff') },
  { hour: 17.5, top: new THREE.Color('#263973'), mid: new THREE.Color('#d96f45'), bot: new THREE.Color('#ffcf7d') },
  { hour: 18.5, top: new THREE.Color('#1b2454'), mid: new THREE.Color('#b84a48'), bot: new THREE.Color('#f08c55') },
  { hour: 19.5, top: new THREE.Color('#0c122e'), mid: new THREE.Color('#3a2b54'), bot: new THREE.Color('#6d415c') },
  { hour: 21, top: new THREE.Color('#040814'), mid: new THREE.Color('#0b142d'), bot: new THREE.Color('#182344') },
  { hour: 24, top: new THREE.Color('#03060f'), mid: new THREE.Color('#0a1228'), bot: new THREE.Color('#162040') },
];

function computeMatchTimeSky(timeOfDay: number): [string, string, string, boolean] {
  const t = ((timeOfDay % 24) + 24) % 24;
  let a = MATCH_TIME_STOPS[0];
  let b = MATCH_TIME_STOPS[MATCH_TIME_STOPS.length - 1];
  for (let i = 0; i < MATCH_TIME_STOPS.length - 1; i++) {
    if (t >= MATCH_TIME_STOPS[i].hour && t <= MATCH_TIME_STOPS[i + 1].hour) {
      a = MATCH_TIME_STOPS[i];
      b = MATCH_TIME_STOPS[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, b.hour - a.hour);
  const k = Math.max(0, Math.min(1, (t - a.hour) / span));
  const cTop = new THREE.Color().lerpColors(a.top, b.top, k);
  const cMid = new THREE.Color().lerpColors(a.mid, b.mid, k);
  const cBot = new THREE.Color().lerpColors(a.bot, b.bot, k);
  return [
    `#${cTop.getHexString()}`,
    `#${cMid.getHexString()}`,
    `#${cBot.getHexString()}`,
    t < 5.75 || t > 18.75,
  ];
}

/** Deterministic PRNG so the sky looks identical on every launch. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function starTint(t: number): [number, number, number] {
  const stops: Array<[number, number, number]> = [
    [0.66, 0.78, 1.0],
    [0.92, 0.95, 1.0],
    [1.0, 1.0, 1.0],
    [1.0, 0.92, 0.74],
    [1.0, 0.74, 0.56],
  ];
  const f = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(f);
  const k = f - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

/** Night-sky stars that stay small and round regardless of viewport shape or camera mode. */
function createStarField(pixelRatio: number): THREE.Points {
  const rand = mulberry32(0x5eed1234);
  const count = 2200;
  const dirs = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const colors = new Float32Array(count * 3);

  const bandNormal = new THREE.Vector3(0.35, 0.8, 0.5).normalize();
  const bandU = new THREE.Vector3().crossVectors(bandNormal, new THREE.Vector3(0, 1, 0)).normalize();
  const bandV = new THREE.Vector3().crossVectors(bandNormal, bandU).normalize();
  const clusters = Array.from({ length: 6 }, () => {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    return new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a));
  });

  const gauss = () => (rand() + rand() + rand() + rand() - 2) * 0.9;
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const pick = rand();
    if (pick < 0.58) {
      const z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      v.set(r * Math.cos(a), z, r * Math.sin(a));
    } else if (pick < 0.86) {
      const a = rand() * Math.PI * 2;
      v.copy(bandU).multiplyScalar(Math.cos(a)).addScaledVector(bandV, Math.sin(a));
      v.addScaledVector(bandNormal, gauss() * 0.14);
    } else {
      const c = clusters[Math.floor(rand() * clusters.length)];
      v.copy(c);
      v.x += gauss() * 0.07;
      v.y += gauss() * 0.07;
      v.z += gauss() * 0.07;
    }
    v.normalize();
    dirs.set([v.x, v.y, v.z], i * 3);

    const mag = Math.pow(rand(), 5);
    sizes[i] = (0.9 + mag * 1.7) * pixelRatio;
    const brightness = 0.28 + 0.72 * Math.min(1, Math.pow(rand(), 1.6) * 0.65 + mag * 0.6);
    const tint = starTint(Math.pow(rand(), 1.4));
    colors.set([tint[0] * brightness, tint[1] * brightness, tint[2] * brightness], i * 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dirs, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uViewRot: { value: new THREE.Matrix3() },
      uFocal: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: `
      uniform mat3 uViewRot;
      uniform vec2 uFocal;
      attribute float aSize;
      attribute vec3 aColor;
      varying vec3 vColor;
      void main() {
        vec3 d = uViewRot * position;
        vColor = aColor;
        if (d.z >= -0.0001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        gl_Position = vec4(d.x / -d.z * uFocal.x, d.y / -d.z * uFocal.y, 0.0, 1.0);
        gl_PointSize = aSize;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float a = smoothstep(0.5, 0.12, d);
        gl_FragColor = vec4(vColor, a);
      }
    `,
    blending: THREE.AdditiveBlending,
    transparent: false,
    depthTest: false,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -1000;
  points.visible = false;
  points.onBeforeRender = (renderer, _scene, camera) => {
    updateStarFieldView(material, camera, renderer);
  };
  return points;
}

const _starViewMatrix = new THREE.Matrix4();
const _starSize = new THREE.Vector2();
const STAR_FOV_FOCAL = 1 / Math.tan(THREE.MathUtils.degToRad(50) / 2);

function updateStarFieldView(
  mat: THREE.ShaderMaterial,
  camera: THREE.Camera,
  renderer: THREE.WebGLRenderer,
): void {
  _starViewMatrix.copy(camera.matrixWorld).invert();
  mat.uniforms.uViewRot.value.setFromMatrix4(_starViewMatrix);
  renderer.getSize(_starSize);
  const aspect = _starSize.x / Math.max(1, _starSize.y);
  mat.uniforms.uFocal.value.set(STAR_FOV_FOCAL / aspect, STAR_FOV_FOCAL);
  mat.uniformsNeedUpdate = true;
}

/** Offset from the scene center towards the sun for a heading, elevation, and distance. */
function sunOffset(headingDeg: number, elevationDeg: number, distance: number): THREE.Vector3 {
  const az = THREE.MathUtils.degToRad(headingDeg);
  const el = THREE.MathUtils.degToRad(elevationDeg);
  return new THREE.Vector3(
    Math.cos(el) * Math.cos(az),
    Math.sin(el),
    Math.cos(el) * Math.sin(az),
  ).multiplyScalar(distance);
}

function computeLightingIntensities(ambientBrightness: number): {
  ambientIntensity: number;
  sunIntensity: number;
} {
  const clamped = Math.max(0, Math.min(1, ambientBrightness));
  const ambLinear = Math.pow(clamped, 2.2);
  return {
    ambientIntensity: ambLinear * Math.PI,
    sunIntensity: (1 - ambLinear) * Math.PI,
  };
}

/** Ambient light color and intensity implied by the colors of a sky gradient. */
function skyAmbientLight(
  top: string,
  mid: string,
  bottom: string,
): { color: THREE.Color; intensity: number } {
  const colors = [new THREE.Color(top), new THREE.Color(mid), new THREE.Color(bottom)];
  const weights = [0.25, 0.35, 0.4];
  let luminance = 0;
  colors.forEach((c, i) => {
    luminance += weights[i] * (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
  });
  return {
    color: new THREE.Color(0xffffff).lerp(colors[1], 0.4),
    intensity: 0.15 + 0.3 * Math.sqrt(luminance),
  };
}

function syncSunLightBounds(
  sunLight: THREE.DirectionalLight,
  box: THREE.Box3 | undefined,
  headingDeg: number,
  elevationDeg: number,
): void {
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  if (box) {
    box.getCenter(center);
    box.getSize(size);
  } else {
    center.set(8, 5, 8);
    size.set(16, 10, 16);
  }
  const maxSpan = Math.max(size.x, size.y, size.z, 12);
  const halfExtent = maxSpan * 0.9;
  const distance = Math.max(72, maxSpan * 2.5);

  sunLight.target.position.copy(center);
  sunLight.target.updateMatrixWorld();
  sunLight.position.copy(center).add(sunOffset(headingDeg, elevationDeg, distance));

  sunLight.shadow.camera.left = -halfExtent;
  sunLight.shadow.camera.right = halfExtent;
  sunLight.shadow.camera.top = halfExtent;
  sunLight.shadow.camera.bottom = -halfExtent;
  sunLight.shadow.camera.near = Math.max(0.5, distance - maxSpan * 1.5);
  sunLight.shadow.camera.far = distance + maxSpan * 2;
  sunLight.shadow.camera.updateProjectionMatrix();
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const SchematicViewport = React.forwardRef<
  SchematicViewportHandle,
  SchematicViewportProps
>(function SchematicViewport(props, ref) {
  const {
    schematic,
    visibleRegions,
    hiddenBlockIds,
    layerState,
    searchQuery,
    settings,
    displayState,
    navMode,
    rulerState,
    biome,
    resourcePack,
    packVersion,
    blockTags,
    selectedBlock,
    cameraQuaternionRef,
    renderPaused = false,
    onVisibleCountChange,
  } = props;

  const mountRef = useRef<HTMLDivElement | null>(null);
  const [flySpeed, setFlySpeed] = useState(12);
  const [rulerScreenPos, setRulerScreenPos] = useState<{
    x: number;
    y: number;
    visible: boolean;
  }>({ x: 0, y: 0, visible: false });
  const [contextLost, setContextLost] = useState(false);

  // Store latest callbacks/props in refs so WebGL mounts once and never tears down on HUD state updates
  const propsRef = useRef(props);
  propsRef.current = props;
  const flySpeedRef = useRef(flySpeed);
  flySpeedRef.current = flySpeed;

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    perspCam: THREE.PerspectiveCamera;
    orthoCam: THREE.OrthographicCamera;
    activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera;
    controls: OrbitControls;
    sunLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    ambientLight: THREE.AmbientLight;
    gridHelper: THREE.GridHelper;
    gridStep: number;
    gridDivisions: number;
    gridFootprint: number;
    starField: THREE.Points;
    contactPlane: THREE.Mesh;
    schematicAnchor: THREE.Group;
    selectionBox: THREE.Group;
    rulerGroup: THREE.Group;
    builtScene: BuiltSchematicScene | null;
    bgTexture: THREE.Texture | null;
    isSoftwareGl: boolean;
    requestRender: () => void;
    fitCameraToBounds: (dir?: [number, number, number], immediate?: boolean) => void;
    focusCameraAt: (target: THREE.Vector3) => void;
    cancelTransition: () => void;
    syncFloorGrid: () => void;
    updateRulerLabel: () => void;
  } | null>(null);

  // Mount Three.js engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl && propsRef.current.settings.antialiasing,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl && propsRef.current.settings.sunShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      renderer.shadowMap.needsUpdate = true;
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;
    const aspect = width / height;

    const perspCam = new THREE.PerspectiveCamera(50, aspect, 0.1, 2000);
    perspCam.position.set(22, 18, 26);

    const frustum = 24;
    const orthoCam = new THREE.OrthographicCamera(
      (-frustum * aspect) / 2,
      (frustum * aspect) / 2,
      frustum / 2,
      -frustum / 2,
      -500,
      2000,
    );
    orthoCam.position.copy(perspCam.position);

    let activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera =
      propsRef.current.displayState.orthographic ? orthoCam : perspCam;

    renderer.domElement.style.touchAction = 'none';
    const controls = new OrbitControls(activeCam, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxDistance = 600;
    controls.minDistance = 2;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    const initLighting = computeLightingIntensities(propsRef.current.settings.ambientBrightness);
    const sunLight = new THREE.DirectionalLight(
      propsRef.current.settings.sunColor,
      initLighting.sunIntensity,
    );
    sunLight.castShadow = !isSoftwareGl && propsRef.current.settings.sunShadows;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.04;
    scene.add(sunLight);
    scene.add(sunLight.target);
    syncSunLightBounds(
      sunLight,
      undefined,
      propsRef.current.settings.sunAngle,
      propsRef.current.settings.sunElevation,
    );

    const hemiLight = new THREE.HemisphereLight(0xd9e9ff, 0x524c44, 0);
    scene.add(hemiLight);

    const ambientLight = new THREE.AmbientLight(
      propsRef.current.settings.ambientColor,
      initLighting.ambientIntensity,
    );
    scene.add(ambientLight);

    const gridHelper = new THREE.GridHelper(64, 64, 0x5a5a5a, 0x454545);
    gridHelper.position.y = -0.025;
    scene.add(gridHelper);

    const starField = createStarField(renderer.getPixelRatio());
    scene.add(starField);

    // Soft radial contact shadow plane beneath structure
    const contactCanvas = document.createElement('canvas');
    contactCanvas.width = 128;
    contactCanvas.height = 128;
    const cctx = contactCanvas.getContext('2d')!;
    const grad = cctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.34)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cctx.fillStyle = grad;
    cctx.fillRect(0, 0, 128, 128);
    const contactTex = new THREE.CanvasTexture(contactCanvas);
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.7,
      }),
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = -0.04;
    scene.add(contactPlane);

    const schematicAnchor = new THREE.Group();
    scene.add(schematicAnchor);

    // Selected block outline: inverts the pixels beneath it, dashed where hidden behind other geometry
    const selEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.03, 1.03, 1.03));
    const invertBlend = {
      color: 0xffffff,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneMinusDstColorFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
      depthWrite: false,
      toneMapped: false,
    };
    const selectionVisibleLines = new THREE.LineSegments(
      selEdges,
      new THREE.LineBasicMaterial(invertBlend),
    );
    const selectionHiddenLines = new THREE.LineSegments(
      selEdges,
      new THREE.LineDashedMaterial({
        ...invertBlend,
        dashSize: 0.1,
        gapSize: 0.07,
        depthFunc: THREE.GreaterDepth,
      }),
    );
    selectionHiddenLines.computeLineDistances();
    const selectionBox = new THREE.Group();
    selectionBox.add(selectionVisibleLines, selectionHiddenLines);
    selectionBox.visible = false;
    selectionBox.renderOrder = 9;
    selectionVisibleLines.renderOrder = 9;
    selectionHiddenLines.renderOrder = 9;
    scene.add(selectionBox);

    const rulerGroup = new THREE.Group();
    scene.add(rulerGroup);

    // Coalesced on-demand render loop with software-WebGL afterDraw pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const syncFloorGrid = (engOverride?: NonNullable<typeof engineRef.current>) => {
      const eng = engOverride ?? engineRef.current;
      if (!eng) return;
      if (!eng.gridHelper.visible) return;
      const vh = container.clientHeight || 600;
      let visibleWorldH = 24;
      if ((eng.activeCam as THREE.OrthographicCamera).isOrthographicCamera) {
        const o = eng.activeCam as THREE.OrthographicCamera;
        visibleWorldH = (o.top - o.bottom) / Math.max(0.01, o.zoom);
      } else {
        const p = eng.activeCam as THREE.PerspectiveCamera;
        const dist = Math.max(1, p.position.distanceTo(eng.controls.target));
        visibleWorldH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(p.fov * 0.5));
      }
      const pxPerBlock = Math.max(0.01, vh / Math.max(0.1, visibleWorldH));
      let step = 1;
      while (pxPerBlock * step < 14 && step < 256) {
        step *= 2;
      }
      const minDivs = Math.ceil((eng.gridFootprint * 1.8) / step / 2) * 2;
      const divisions = Math.min(128, Math.max(64, minDivs));

      if (step !== eng.gridStep || divisions !== eng.gridDivisions) {
        const wasVisible = eng.gridHelper.visible;
        eng.scene.remove(eng.gridHelper);
        eng.gridHelper.geometry.dispose();
        if (Array.isArray(eng.gridHelper.material)) {
          eng.gridHelper.material.forEach((m) => m.dispose());
        } else {
          eng.gridHelper.material.dispose();
        }
        const nextGrid = new THREE.GridHelper(divisions * step, divisions, 0x5a5a5a, 0x454545);
        nextGrid.visible = wasVisible;
        eng.scene.add(nextGrid);
        eng.gridHelper = nextGrid;
        eng.gridStep = step;
        eng.gridDivisions = divisions;
      }

      const snapUnit = step * 4;
      const snapX = Math.round(eng.controls.target.x / snapUnit) * snapUnit;
      const snapZ = Math.round(eng.controls.target.z / snapUnit) * snapUnit;
      eng.gridHelper.position.set(snapX, -0.025, snapZ);
    };

    const updateRulerLabel = () => {
      const eng = engineRef.current;
      const { rulerState: rs, schematic: sc } = propsRef.current;
      if (!eng || !rs.enabled || !rs.pointA || !rs.pointB) {
        setRulerScreenPos((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const mx = (rs.pointA.x + rs.pointB.x) / 2 - sc.minCoord.x + 0.5;
      const my = (rs.pointA.y + rs.pointB.y) / 2 - sc.minCoord.y + 0.5;
      const mz = (rs.pointA.z + rs.pointB.z) / 2 - sc.minCoord.z + 0.5;
      const v = new THREE.Vector3(mx, my, mz);
      v.project(eng.activeCam);
      const cw = container.clientWidth || 800;
      const ch = container.clientHeight || 600;
      const visible = v.z >= -1 && v.z <= 1;
      setRulerScreenPos({
        x: ((v.x + 1) / 2) * cw,
        y: ((-v.y + 1) / 2) * ch,
        visible,
      });
    };

    // Camera transition state
    let transitionActive = false;
    let transitionAnimated = false;
    let orthoTargetZoom: number | null = null;
    const camTargetPos = new THREE.Vector3();
    const lookTargetPos = new THREE.Vector3();

    // First-person movement state
    const fpKeys = new Set<string>();
    let fpDragging = false;
    let fpLastX = 0;
    let fpLastY = 0;
    const fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const _fwd = new THREE.Vector3();
    const _right = new THREE.Vector3();
    let lastTickTime = performance.now();

    const requestRender = () => {
      if (disposed || propsRef.current.renderPaused) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed || propsRef.current.renderPaused) {
          renderBusy = false;
          return;
        }
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.1, (now - lastTickTime) / 1000);
        lastTickTime = now;

        const eng = engineRef.current;
        if (!eng) return;

        let needsMoreFrames = false;

        // First-person WASD + Space/Shift/Ctrl movement
        if (propsRef.current.navMode === 'first-person' && fpKeys.size > 0) {
          const sprint = fpKeys.has('ControlLeft') || fpKeys.has('ControlRight') ? 2.2 : 1;
          const speed = flySpeedRef.current * sprint * Math.max(dt, 0.016);
          eng.activeCam.getWorldDirection(_fwd);
          _right.crossVectors(_fwd, eng.activeCam.up).normalize();

          if (fpKeys.has('KeyW')) eng.activeCam.position.addScaledVector(_fwd, speed);
          if (fpKeys.has('KeyS')) eng.activeCam.position.addScaledVector(_fwd, -speed);
          if (fpKeys.has('KeyD')) eng.activeCam.position.addScaledVector(_right, speed);
          if (fpKeys.has('KeyA')) eng.activeCam.position.addScaledVector(_right, -speed);
          if (fpKeys.has('Space')) eng.activeCam.position.y += speed;
          if (fpKeys.has('ShiftLeft') || fpKeys.has('ShiftRight')) eng.activeCam.position.y -= speed;

          eng.perspCam.position.copy(eng.activeCam.position);
          eng.orthoCam.position.copy(eng.activeCam.position);
          needsMoreFrames = true;
        } else if (transitionActive) {
          const factor =
            isSoftwareGl && !transitionAnimated
              ? 1
              : isSoftwareGl
                ? 0.45
                : 1 - Math.exp(-9 * Math.max(dt, 0.016));
          eng.activeCam.position.lerp(camTargetPos, factor);
          eng.controls.target.lerp(lookTargetPos, factor);
          let orthoSettled = true;
          if (orthoTargetZoom !== null && eng.activeCam === eng.orthoCam) {
            eng.orthoCam.zoom += (orthoTargetZoom - eng.orthoCam.zoom) * factor;
            eng.orthoCam.updateProjectionMatrix();
            orthoSettled = Math.abs(orthoTargetZoom - eng.orthoCam.zoom) < 0.01;
          }
          eng.controls.update();
          if (
            eng.activeCam.position.distanceToSquared(camTargetPos) < 0.005 &&
            eng.controls.target.distanceToSquared(lookTargetPos) < 0.005 &&
            orthoSettled
          ) {
            eng.activeCam.position.copy(camTargetPos);
            eng.controls.target.copy(lookTargetPos);
            if (orthoTargetZoom !== null && eng.activeCam === eng.orthoCam) {
              eng.orthoCam.zoom = orthoTargetZoom;
              eng.orthoCam.updateProjectionMatrix();
            }
            eng.controls.update();
            orthoTargetZoom = null;
            transitionAnimated = false;
            transitionActive = false;
          } else {
            needsMoreFrames = true;
          }
        } else if (propsRef.current.navMode === 'orbit') {
          if (eng.controls.update()) {
            needsMoreFrames = true;
          }
        }

        syncFloorGrid(eng);
        cameraQuaternionRef.current.copy(eng.activeCam.quaternion);
        updateRulerLabel();
        renderer.render(scene, eng.activeCam);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMoreFrames) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const cancelTransition = () => {
      transitionActive = false;
      transitionAnimated = false;
      orthoTargetZoom = null;
    };

    const fitCameraToBounds = (
      dir: [number, number, number] = [0.72, 0.56, 0.85],
      immediate = false,
    ) => {
      const eng = engineRef.current;
      if (!eng) return;
      const box =
        eng.builtScene?.boundingBox ??
        new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(16, 10, 16));
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 4);
      const dist = maxDim * 1.65;
      const dirVec = new THREE.Vector3(...dir).normalize();

      camTargetPos.copy(center).addScaledVector(dirVec, dist);
      lookTargetPos.copy(center);
      orthoTargetZoom = null;

      // Update ortho frustum too
      const aspectNow = (container.clientWidth || 800) / (container.clientHeight || 600);
      const halfH = maxDim * 0.72;
      eng.orthoCam.left = -halfH * aspectNow;
      eng.orthoCam.right = halfH * aspectNow;
      eng.orthoCam.top = halfH;
      eng.orthoCam.bottom = -halfH;
      eng.orthoCam.zoom = 1;
      eng.orthoCam.updateProjectionMatrix();

      if (isSoftwareGl || immediate) {
        eng.activeCam.position.copy(camTargetPos);
        eng.controls.target.copy(lookTargetPos);
        eng.controls.update();
        cameraQuaternionRef.current.copy(eng.activeCam.quaternion);
        transitionAnimated = false;
        transitionActive = false;
      } else {
        transitionAnimated = true;
        transitionActive = true;
      }
      requestRender();
    };

    const focusCameraAt = (target: THREE.Vector3) => {
      const eng = engineRef.current;
      if (!eng) return;
      const offset = eng.activeCam.position.clone().sub(eng.controls.target);
      if (offset.lengthSq() < 0.0001) {
        offset.set(0.72, 0.56, 0.85);
      }
      offset.normalize().multiplyScalar(8);
      camTargetPos.copy(target).add(offset);
      lookTargetPos.copy(target);
      if (eng.activeCam === eng.orthoCam) {
        const frustumH = eng.orthoCam.top - eng.orthoCam.bottom;
        orthoTargetZoom = Math.max(0.15, Math.min(12, frustumH / 8));
      } else {
        orthoTargetZoom = null;
      }
      transitionAnimated = true;
      transitionActive = true;
      requestRender();
    };

    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      transitionActive = false;
      transitionAnimated = false;
      orthoTargetZoom = null;
    });

    // Pointer interaction: picking blocks / ruler points + first-person look
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const activePointers = new Map<
      number,
      { startX: number; startY: number; pointerType: string }
    >();
    let hadMultiTouch = false;

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, {
        startX: e.clientX,
        startY: e.clientY,
        pointerType: e.pointerType,
      });
      if (activePointers.size > 1) {
        hadMultiTouch = true;
        fpDragging = false;
      }
      if (
        propsRef.current.navMode === 'first-person' &&
        e.button === 0 &&
        e.pointerType !== 'touch'
      ) {
        fpDragging = true;
        fpLastX = e.clientX;
        fpLastY = e.clientY;
        fpEuler.setFromQuaternion(engineRef.current!.activeCam.quaternion, 'YXZ');
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!fpDragging || propsRef.current.navMode !== 'first-person') return;
      const eng = engineRef.current;
      if (!eng) return;
      const dx = e.clientX - fpLastX;
      const dy = e.clientY - fpLastY;
      fpLastX = e.clientX;
      fpLastY = e.clientY;
      fpEuler.y -= dx * 0.004;
      fpEuler.x = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, fpEuler.x - dy * 0.004));
      eng.activeCam.quaternion.setFromEuler(fpEuler);
      requestRender();
    };

    const onPointerCancel = (e: PointerEvent) => {
      fpDragging = false;
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) {
        hadMultiTouch = false;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      fpDragging = false;
      const start = activePointers.get(e.pointerId);
      activePointers.delete(e.pointerId);
      const wasMultiTouch = hadMultiTouch;
      if (activePointers.size === 0) {
        hadMultiTouch = false;
      }
      if (wasMultiTouch || !start) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const moved = Math.hypot(e.clientX - start.startX, e.clientY - start.startY);
      const dragThreshold = e.pointerType === 'touch' ? 10 : 5;
      if (moved > dragThreshold) return;

      const eng = engineRef.current;
      if (!eng || !eng.builtScene) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, eng.activeCam);

      let found: PickableBlock | undefined | null = null;
      if (!eng.builtScene.isExploded) {
        found = eng.builtScene.pickBlock(raycaster.ray);
      } else {
        const pickTargets = eng.builtScene.group.children.filter((c) => c.userData.pickable);
        const hits = raycaster.intersectObjects(pickTargets, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const normal = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
          const inner = hit.point.clone().addScaledVector(normal, -0.05);
          found = eng.builtScene.pickableMap.get(
            `${Math.floor(inner.x)},${Math.floor(inner.y)},${Math.floor(inner.z)}`,
          );
          if (!found) {
            found = eng.builtScene.pickableMap.get(
              `${Math.floor(hit.point.x)},${Math.floor(hit.point.y)},${Math.floor(hit.point.z)}`,
            );
          }
        }
      }

      if (!found) {
        if (!propsRef.current.rulerState.enabled) {
          propsRef.current.onSelectBlock(null);
        }
        return;
      }

      if (propsRef.current.rulerState.enabled) {
        propsRef.current.onRulerPick({ x: found.x, y: found.y, z: found.z });
      } else {
        const countInBuild = propsRef.current.schematic.blockCounts[found.state.name] ?? 1;
        propsRef.current.onSelectBlock({
          x: found.x,
          y: found.y,
          z: found.z,
          regionName: found.regionName,
          state: found.state,
          countInBuild,
          blockEntity: found.blockEntity,
        });
      }
    };

    const onWheel = (e: WheelEvent) => {
      const eng = engineRef.current;
      const rawDelta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;
      const normDelta =
        e.deltaMode === 1 ? rawDelta * 16 : e.deltaMode === 2 ? rawDelta * 100 : rawDelta;
      const isSlow = e.ctrlKey || e.shiftKey;

      if (propsRef.current.navMode === 'first-person') {
        e.preventDefault();
        const step = isSlow ? 2 : 6;
        const delta = normDelta < 0 ? step : -step;
        setFlySpeed((prev) => Math.max(2, Math.min(48, prev + delta)));
        return;
      }

      if (eng) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const zoomIn = normDelta < 0;
        const ticks = Math.min(4, Math.abs(normDelta * 0.01));
        const baseScale = isSlow ? 0.95 : 0.68;
        const scale = Math.pow(baseScale, ticks);

        if (eng.activeCam === eng.orthoCam) {
          const factor = zoomIn ? 1 / scale : scale;
          eng.orthoCam.zoom = Math.max(0.15, Math.min(12, eng.orthoCam.zoom * factor));
          eng.orthoCam.updateProjectionMatrix();
        } else {
          const offset = eng.perspCam.position.clone().sub(eng.controls.target);
          const factor = zoomIn ? scale : 1 / scale;
          const nextLen = Math.max(
            eng.controls.minDistance,
            Math.min(eng.controls.maxDistance, offset.length() * factor),
          );
          offset.setLength(nextLen);
          eng.perspCam.position.copy(eng.controls.target).add(offset);
        }
        eng.controls.update();
        eng.requestRender();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (propsRef.current.navMode !== 'first-person') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'].includes(e.code)) {
        fpKeys.add(e.code);
        requestRender();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      fpKeys.delete(e.code);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false, capture: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const resizeObserver = new ResizeObserver(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 600;
      const asp = w / h;
      eng.perspCam.aspect = asp;
      eng.perspCam.updateProjectionMatrix();
      const halfH = (eng.orthoCam.top - eng.orthoCam.bottom) / 2;
      eng.orthoCam.left = -halfH * asp;
      eng.orthoCam.right = halfH * asp;
      eng.orthoCam.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    engineRef.current = {
      renderer,
      scene,
      perspCam,
      orthoCam,
      activeCam,
      controls,
      sunLight,
      hemiLight,
      ambientLight,
      gridHelper,
      gridStep: 1,
      gridDivisions: 64,
      gridFootprint: 32,
      starField,
      contactPlane,
      schematicAnchor,
      selectionBox,
      rulerGroup,
      builtScene: null,
      bgTexture: null,
      isSoftwareGl,
      requestRender,
      fitCameraToBounds,
      focusCameraAt,
      cancelTransition,
      syncFloorGrid: () => syncFloorGrid(),
      updateRulerLabel,
    };

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controls.dispose();
      engineRef.current?.builtScene?.dispose();
      engineRef.current?.bgTexture?.dispose();
      engineRef.current?.gridHelper.geometry.dispose();
      if (engineRef.current) {
        const gm = engineRef.current.gridHelper.material;
        if (Array.isArray(gm)) gm.forEach((m) => m.dispose());
        else gm.dispose();
      }
      contactTex.dispose();
      starField.geometry.dispose();
      (starField.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
      engineRef.current = null;
    };
  }, [cameraQuaternionRef]);

  const lastSchematicIdRef = useRef<string>("");
  const ensuredKeyRef = useRef<string>("");
  const ensuredPackRef = useRef<ResourcePackManager | null>(null);
  const showFaded = settings.nonSearchOpacity > 0.005;
  const showHighlight = settings.searchHighlightOpacity > 0.01;

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    let cancelled = false;
    const ensureKey = `${schematic.id}|${biome.id}|${packVersion}`;

    const rebuild = () => {
      if (cancelled || !engineRef.current) return;
      const activeEng = engineRef.current;
      if (activeEng.builtScene) {
        activeEng.schematicAnchor.remove(activeEng.builtScene.group);
        activeEng.builtScene.dispose();
      }

      const curSettings = propsRef.current.settings;
      const built = buildSchematicMeshes({
        schematic,
        visibleRegions,
        hiddenBlockIds,
        layerState,
        searchQuery,
        blockTags,
        nonSearchOpacity: curSettings.nonSearchOpacity,
        ghostLayerOpacity: curSettings.ghostLayerOpacity,
        searchHighlightOpacity: curSettings.searchHighlightOpacity,
        ambientOcclusionStrength: curSettings.ambientOcclusionStrength,
        biome,
        resourcePack,
      });
      activeEng.builtScene = built;
      activeEng.schematicAnchor.add(built.group);
      activeEng.renderer.shadowMap.needsUpdate = true;

      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      built.boundingBox.getCenter(center);
      built.boundingBox.getSize(size);
      const footprint = Math.max(size.x, size.z, 12);
      activeEng.gridFootprint = Math.max(size.x, size.z, 32);
      activeEng.syncFloorGrid();
      activeEng.contactPlane.position.set(center.x, -0.04, center.z);
      activeEng.contactPlane.scale.set(footprint * 0.08, footprint * 0.08, 1);

      syncSunLightBounds(
        activeEng.sunLight,
        built.boundingBox,
        curSettings.sunAngle,
        curSettings.sunElevation,
      );

      onVisibleCountChange(built.visibleBlockCount, built.matchingSearchCount);

      if (lastSchematicIdRef.current !== schematic.id) {
        lastSchematicIdRef.current = schematic.id;
        activeEng.fitCameraToBounds();
      } else {
        activeEng.requestRender();
      }
    };

    if (ensuredKeyRef.current === ensureKey && ensuredPackRef.current === resourcePack) {
      rebuild();
    } else {
      const paletteStates = schematic.regions.flatMap((r) => r.palette);
      void resourcePack.ensureBlockStatesLoaded(paletteStates, biome).then(() => {
        if (cancelled) return;
        ensuredKeyRef.current = ensureKey;
        ensuredPackRef.current = resourcePack;
        rebuild();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [
    schematic,
    visibleRegions,
    hiddenBlockIds,
    layerState,
    searchQuery,
    blockTags,
    showFaded,
    showHighlight,
    settings.ambientOcclusionStrength,
    biome,
    resourcePack,
    packVersion,
    onVisibleCountChange,
  ]);

  useEffect(() => {
    const eng = engineRef.current;
    if (!eng?.builtScene) return;
    eng.builtScene.updateOpacities(
      settings.nonSearchOpacity,
      settings.ghostLayerOpacity,
      settings.searchHighlightOpacity,
    );
    eng.requestRender();
  }, [
    settings.nonSearchOpacity,
    settings.ghostLayerOpacity,
    settings.searchHighlightOpacity,
  ]);

  // Sync camera mode (orthographic / perspective) & nav mode (orbit / first-person)
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    const prevCam = eng.activeCam;
    const nextCam = displayState.orthographic ? eng.orthoCam : eng.perspCam;
    if (prevCam !== nextCam) {
      nextCam.position.copy(prevCam.position);
      nextCam.quaternion.copy(prevCam.quaternion);
      eng.activeCam = nextCam;
      eng.controls.object = nextCam;
      eng.controls.update();
    }
    eng.controls.enabled = navMode === 'orbit';
    eng.gridHelper.visible = displayState.gridFloor;
    eng.requestRender();
  }, [displayState.orthographic, displayState.gridFloor, navMode]);

  useEffect(() => {
    if (!renderPaused) {
      engineRef.current?.requestRender();
    }
  }, [renderPaused]);

  // Sync lighting settings
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    syncSunLightBounds(
      eng.sunLight,
      eng.builtScene?.boundingBox,
      settings.sunAngle,
      settings.sunElevation,
    );
    const { ambientIntensity, sunIntensity } = computeLightingIntensities(
      settings.ambientBrightness,
    );
    eng.sunLight.color.set(settings.sunColor);
    eng.sunLight.intensity = sunIntensity;
    eng.ambientLight.color.set(settings.ambientColor);
    eng.ambientLight.intensity = ambientIntensity;
    eng.hemiLight.intensity = 0;
    eng.sunLight.castShadow = !eng.isSoftwareGl && settings.sunShadows;
    eng.renderer.shadowMap.enabled = !eng.isSoftwareGl && settings.sunShadows;
    eng.renderer.shadowMap.needsUpdate = true;
    eng.requestRender();
  }, [
    settings.sunAngle,
    settings.sunElevation,
    settings.sunColor,
    settings.ambientColor,
    settings.ambientBrightness,
    settings.sunShadows,
  ]);

  // Sync background preset & Minecraft sky gradients
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (eng.bgTexture) {
      eng.bgTexture.dispose();
      eng.bgTexture = null;
    }
    eng.starField.visible = displayState.backgroundPreset === 'night-sky';
    if (displayState.backgroundPreset === 'custom') {
      eng.scene.background = new THREE.Color(displayState.customBackgroundColor);
    } else {
      const preset = BACKGROUND_PRESETS.find((p) => p.id === displayState.backgroundPreset);
      if (preset?.skyColors) {
        const tex = createSkyGradientTexture(
          preset.skyColors[0],
          preset.skyColors[1],
          preset.skyColors[2],
        );
        eng.bgTexture = tex;
        eng.scene.background = tex;
      } else {
        eng.scene.background = new THREE.Color(preset?.solid ?? '#303030');
      }
    }
    eng.requestRender();
  }, [displayState.backgroundPreset, displayState.customBackgroundColor]);

  // Sync selected block highlight outline
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (!selectedBlock) {
      eng.selectionBox.visible = false;
    } else {
      const rx = selectedBlock.x - schematic.minCoord.x;
      const ry = selectedBlock.y - schematic.minCoord.y;
      const rz = selectedBlock.z - schematic.minCoord.z;
      const ex = layerState.exploded && layerState.axis === 'x' ? rx : 0;
      const ey = layerState.exploded && layerState.axis === 'y' ? ry : 0;
      const ez = layerState.exploded && layerState.axis === 'z' ? rz : 0;
      eng.selectionBox.position.set(rx + ex + 0.5, ry + ey + 0.5, rz + ez + 0.5);
      eng.selectionBox.visible = true;
    }
    eng.requestRender();
  }, [selectedBlock, schematic.minCoord, layerState.exploded, layerState.axis]);

  // Sync Ruler bounding box
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    while (eng.rulerGroup.children.length > 0) {
      const child = eng.rulerGroup.children[0] as THREE.Mesh;
      child.geometry?.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material?.dispose();
      eng.rulerGroup.remove(child);
    }

    if (rulerState.enabled && rulerState.pointA) {
      const a = rulerState.pointA;
      const b = rulerState.pointB ?? rulerState.pointA;
      const minX = Math.min(a.x, b.x) - schematic.minCoord.x;
      const minY = Math.min(a.y, b.y) - schematic.minCoord.y;
      const minZ = Math.min(a.z, b.z) - schematic.minCoord.z;
      const dx = Math.abs(a.x - b.x) + 1;
      const dy = Math.abs(a.y - b.y) + 1;
      const dz = Math.abs(a.z - b.z) + 1;

      const boxGeo = new THREE.BoxGeometry(dx + 0.04, dy + 0.04, dz + 0.04);
      const fillMat = new THREE.MeshBasicMaterial({
        color: 0x00b4d8,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const fillMesh = new THREE.Mesh(boxGeo, fillMat);
      fillMesh.position.set(minX + dx / 2, minY + dy / 2, minZ + dz / 2);
      fillMesh.renderOrder = 7;
      eng.rulerGroup.add(fillMesh);

      const edgeGeo = new THREE.EdgesGeometry(boxGeo);
      const edgeMesh = new THREE.LineSegments(
        edgeGeo,
        new THREE.LineBasicMaterial({ color: 0x4cc2ff }),
      );
      edgeMesh.position.copy(fillMesh.position);
      edgeMesh.renderOrder = 8;
      eng.rulerGroup.add(edgeMesh);

      const gridVerts: number[] = [];
      const hx = dx * 0.5 + 0.02;
      const hy = dy * 0.5 + 0.02;
      const hz = dz * 0.5 + 0.02;
      const x0 = -dx * 0.5;
      const y0 = -dy * 0.5;
      const z0 = -dz * 0.5;

      for (let ix = 1; ix < dx; ix++) {
        const lx = x0 + ix;
        gridVerts.push(lx, -hy, hz, lx, hy, hz, lx, -hy, -hz, lx, hy, -hz);
        gridVerts.push(lx, hy, -hz, lx, hy, hz, lx, -hy, -hz, lx, -hy, hz);
      }
      for (let iy = 1; iy < dy; iy++) {
        const ly = y0 + iy;
        gridVerts.push(-hx, ly, hz, hx, ly, hz, -hx, ly, -hz, hx, ly, -hz);
        gridVerts.push(hx, ly, -hz, hx, ly, hz, -hx, ly, -hz, -hx, ly, hz);
      }
      for (let iz = 1; iz < dz; iz++) {
        const lz = z0 + iz;
        gridVerts.push(hx, -hy, lz, hx, hy, lz, -hx, -hy, lz, -hx, hy, lz);
        gridVerts.push(-hx, hy, lz, hx, hy, lz, -hx, -hy, lz, hx, -hy, lz);
      }

      if (gridVerts.length > 0) {
        const gridGeo = new THREE.BufferGeometry();
        gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
        const gridMesh = new THREE.LineSegments(
          gridGeo,
          new THREE.LineBasicMaterial({
            color: 0x4cc2ff,
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
          }),
        );
        gridMesh.position.copy(fillMesh.position);
        gridMesh.renderOrder = 8;
        eng.rulerGroup.add(gridMesh);
      }
    }

    eng.updateRulerLabel();
    eng.requestRender();
  }, [rulerState, schematic.minCoord]);

  // Expose camera, screenshot, and high-quality render API to parent
  useImperativeHandle(ref, () => ({
    zoomIn: () => {
      const eng = engineRef.current;
      if (!eng) return;
      if (eng.activeCam === eng.orthoCam) {
        eng.orthoCam.zoom = Math.min(12, eng.orthoCam.zoom * 1.25);
        eng.orthoCam.updateProjectionMatrix();
      } else {
        const dir = eng.controls.target.clone().sub(eng.perspCam.position);
        eng.perspCam.position.addScaledVector(dir, 0.2);
      }
      eng.controls.update();
      eng.requestRender();
    },
    zoomOut: () => {
      const eng = engineRef.current;
      if (!eng) return;
      if (eng.activeCam === eng.orthoCam) {
        eng.orthoCam.zoom = Math.max(0.15, eng.orthoCam.zoom * 0.8);
        eng.orthoCam.updateProjectionMatrix();
      } else {
        const dir = eng.controls.target.clone().sub(eng.perspCam.position);
        eng.perspCam.position.addScaledVector(dir, -0.25);
      }
      eng.controls.update();
      eng.requestRender();
    },
    resetView: () => {
      engineRef.current?.fitCameraToBounds([0.72, 0.56, 0.85]);
    },
    fitView: () => {
      const eng = engineRef.current;
      if (!eng) return;
      const curDir = eng.activeCam.position.clone().sub(eng.controls.target);
      if (curDir.lengthSq() < 0.01) curDir.set(1, 0.8, 1);
      curDir.normalize();
      eng.fitCameraToBounds([curDir.x, curDir.y, curDir.z]);
    },
    alignView: (dir) => {
      engineRef.current?.fitCameraToBounds(dir);
    },
    focusBlock: (x, y, z) => {
      const eng = engineRef.current;
      if (!eng) return;
      const ls = propsRef.current.layerState;
      const rx = x - schematic.minCoord.x;
      const ry = y - schematic.minCoord.y;
      const rz = z - schematic.minCoord.z;
      const ex = ls.exploded && ls.axis === 'x' ? rx : 0;
      const ey = ls.exploded && ls.axis === 'y' ? ry : 0;
      const ez = ls.exploded && ls.axis === 'z' ? rz : 0;
      eng.focusCameraAt(new THREE.Vector3(rx + ex + 0.5, ry + ey + 0.5, rz + ez + 0.5));
    },
    orbitCamera: (deltaAzimuthRad, deltaPolarRad) => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.cancelTransition();
      const offset = eng.activeCam.position.clone().sub(eng.controls.target);
      if (offset.lengthSq() < 0.0001) offset.set(0.72, 0.56, 0.85);
      const spherical = new THREE.Spherical().setFromVector3(offset);
      spherical.theta -= deltaAzimuthRad;
      spherical.phi = Math.max(0.03, Math.min(Math.PI - 0.03, spherical.phi - deltaPolarRad));
      spherical.makeSafe();
      offset.setFromSpherical(spherical);
      eng.activeCam.position.copy(eng.controls.target).add(offset);
      eng.controls.update();
      eng.perspCam.position.copy(eng.activeCam.position);
      eng.orthoCam.position.copy(eng.activeCam.position);
      cameraQuaternionRef.current.copy(eng.activeCam.quaternion);
      eng.requestRender();
    },
    panCamera: (deltaXRatio, deltaYRatio) => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.cancelTransition();
      eng.activeCam.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(eng.activeCam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(eng.activeCam.matrixWorld, 1);
      let spanW = 24;
      let spanH = 24;
      if (eng.activeCam === eng.orthoCam) {
        spanH = (eng.orthoCam.top - eng.orthoCam.bottom) / Math.max(0.01, eng.orthoCam.zoom);
        const asp = (eng.orthoCam.right - eng.orthoCam.left) / Math.max(0.01, eng.orthoCam.top - eng.orthoCam.bottom);
        spanW = spanH * asp;
      } else {
        const dist = Math.max(1, eng.perspCam.position.distanceTo(eng.controls.target));
        spanH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(eng.perspCam.fov * 0.5));
        spanW = spanH * eng.perspCam.aspect;
      }
      const delta = new THREE.Vector3()
        .addScaledVector(right, -deltaXRatio * spanW)
        .addScaledVector(up, deltaYRatio * spanH);
      eng.activeCam.position.add(delta);
      eng.controls.target.add(delta);
      eng.controls.update();
      eng.perspCam.position.copy(eng.activeCam.position);
      eng.orthoCam.position.copy(eng.activeCam.position);
      eng.requestRender();
    },
    zoomCamera: (factor) => {
      const eng = engineRef.current;
      if (!eng || !Number.isFinite(factor) || factor <= 0) return;
      eng.cancelTransition();
      if (eng.activeCam === eng.orthoCam) {
        eng.orthoCam.zoom = Math.max(0.15, Math.min(12, eng.orthoCam.zoom / factor));
        eng.orthoCam.updateProjectionMatrix();
      } else {
        const offset = eng.perspCam.position.clone().sub(eng.controls.target);
        const nextLen = Math.max(
          eng.controls.minDistance,
          Math.min(eng.controls.maxDistance, offset.length() * factor),
        );
        offset.setLength(nextLen);
        eng.perspCam.position.copy(eng.controls.target).add(offset);
        eng.orthoCam.position.copy(eng.perspCam.position);
      }
      eng.controls.update();
      eng.requestRender();
    },
    snapResetView: () => {
      engineRef.current?.fitCameraToBounds([0.72, 0.56, 0.85], true);
    },
    snapFitView: () => {
      const eng = engineRef.current;
      if (!eng) return;
      const curDir = eng.activeCam.position.clone().sub(eng.controls.target);
      if (curDir.lengthSq() < 0.01) curDir.set(1, 0.8, 1);
      curDir.normalize();
      eng.fitCameraToBounds([curDir.x, curDir.y, curDir.z], true);
    },
    getCameraPose: () => {
      const eng = engineRef.current;
      if (!eng) return null;
      return {
        position: [eng.activeCam.position.x, eng.activeCam.position.y, eng.activeCam.position.z],
        target: [eng.controls.target.x, eng.controls.target.y, eng.controls.target.z],
        orthoZoom: eng.orthoCam.zoom,
      };
    },
    setCameraPose: (pose) => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.cancelTransition();
      eng.activeCam.position.set(pose.position[0], pose.position[1], pose.position[2]);
      eng.perspCam.position.copy(eng.activeCam.position);
      eng.orthoCam.position.copy(eng.activeCam.position);
      eng.controls.target.set(pose.target[0], pose.target[1], pose.target[2]);
      eng.orthoCam.zoom = pose.orthoZoom;
      eng.orthoCam.updateProjectionMatrix();
      eng.controls.update();
      cameraQuaternionRef.current.copy(eng.activeCam.quaternion);
      eng.requestRender();
    },
    captureScreenshot: () => {
      const eng = engineRef.current;
      if (!eng) return '';
      const prevSelVis = eng.selectionBox.visible;
      eng.selectionBox.visible = false;
      eng.renderer.render(eng.scene, eng.activeCam);
      const url = eng.renderer.domElement.toDataURL('image/png');
      eng.selectionBox.visible = prevSelVis;
      eng.requestRender();
      return url;
    },
    captureHighQualityRender: (opts, renderOpts) => {
      const eng = engineRef.current;
      if (!eng) return '';

      // Temporarily configure skybox, time-of-day sun, camera FOV, resolution, and emissive boost
      const prevBg = eng.scene.background;
      const prevSunPos = eng.sunLight.position.clone();
      const prevSunTarget = eng.sunLight.target.position.clone();
      const prevSunCol = eng.sunLight.color.clone();
      const prevSunInt = eng.sunLight.intensity;
      const prevAmbInt = eng.ambientLight.intensity;
      const prevAmbCol = eng.ambientLight.color.clone();
      const prevCastShadow = eng.sunLight.castShadow;
      const prevShadowsEnabled = eng.renderer.shadowMap.enabled;
      const prevHemiInt = eng.hemiLight.intensity;
      const prevToneMapping = eng.renderer.toneMapping;
      const prevExp = eng.renderer.toneMappingExposure;
      const prevSelVis = eng.selectionBox.visible;
      const prevGridVis = eng.gridHelper.visible;
      const prevStarsVis = eng.starField.visible;
      const prevFov = eng.perspCam.fov;
      const prevPixelRatio = eng.renderer.getPixelRatio();
      const cssW = mountRef.current?.clientWidth || 800;
      const cssH = mountRef.current?.clientHeight || 600;
      let resized = false;

      const skyMap: Record<
        Exclude<RenderStudioSettings['skybox'], 'match-time'>,
        [string, string, string, boolean]
      > = {
        'realistic-day': ['#2d6be4', '#7db6f8', '#dceeff', false],
        'golden-hour': ['#243366', '#d86c43', '#ffcf7d', false],
        'starry-night': ['#03060f', '#0a1228', '#162040', true],
        overcast: ['#646b73', '#969da6', '#c8ced6', false],
        nether: ['#1b0505', '#4a110e', '#7a2515', false],
      };
      const [sTop, sMid, sBot, stars] =
        opts.skybox === 'match-time'
          ? computeMatchTimeSky(opts.timeOfDay)
          : skyMap[opts.skybox];
      const tempSky = createSkyGradientTexture(sTop, sMid, sBot);
      eng.scene.background = tempSky;
      eng.starField.visible = stars;
      eng.selectionBox.visible = false;
      eng.gridHelper.visible = false;

      if (opts.fov && Math.abs(opts.fov - prevFov) > 0.01) {
        eng.perspCam.fov = Math.max(20, Math.min(100, opts.fov));
        eng.perspCam.updateProjectionMatrix();
      }

      if (!renderOpts?.interactive && opts.resolutionScale === 2) {
        const maxScale = Math.min(2.5, 2560 / Math.max(cssW, cssH, 1));
        const targetPr = Math.max(prevPixelRatio, Math.min(prevPixelRatio * 2, maxScale));
        if (targetPr > prevPixelRatio + 0.05) {
          eng.renderer.setPixelRatio(targetPr);
          eng.renderer.setSize(cssW, cssH, false);
          resized = true;
        }
      }

      // Time of day sun arc (6h sunrise -> 12h noon -> 18h sunset -> 0h night)
      const angle = ((opts.timeOfDay - 6) / 24) * Math.PI * 2;
      const elev = Math.sin(angle);
      const sunDir = new THREE.Vector3(Math.cos(angle) * 60, Math.max(8, elev * 70), 32);
      syncSunLightBounds(
        eng.sunLight,
        eng.builtScene?.boundingBox,
        THREE.MathUtils.radToDeg(Math.atan2(sunDir.z, sunDir.x)),
        THREE.MathUtils.radToDeg(Math.asin(sunDir.y / sunDir.length())),
      );
      const shadowsOn = opts.sunShadows && !eng.isSoftwareGl;
      eng.sunLight.castShadow = shadowsOn;
      eng.renderer.shadowMap.enabled = shadowsOn;

      if (elev < 0.05) {
        eng.sunLight.color.set('#6a8bd4');
        eng.sunLight.intensity = 0.9;
        eng.hemiLight.intensity = 0.2;
      } else if (elev < 0.35) {
        eng.sunLight.color.set('#ffae63');
        eng.sunLight.intensity = 2.4;
        eng.hemiLight.intensity = 0.35;
      } else {
        eng.sunLight.color.set('#fff6e5');
        eng.sunLight.intensity = 2.75;
        eng.hemiLight.intensity = 0.45;
      }
      const skyAmbient = skyAmbientLight(sTop, sMid, sBot);
      eng.ambientLight.color.copy(skyAmbient.color);
      eng.ambientLight.intensity = skyAmbient.intensity * opts.ambientLight;
      eng.hemiLight.intensity *= opts.ambientLight;
      eng.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      eng.renderer.toneMappingExposure = opts.exposure;

      const savedEmissive: Array<{
        mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
        intensity: number;
      }> = [];
      const seenMats = new Set<THREE.Material>();
      try {
        eng.schematicAnchor.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mat = (obj as THREE.Mesh).material;
            if (
              !Array.isArray(mat) &&
              !seenMats.has(mat) &&
              (mat instanceof THREE.MeshStandardMaterial ||
                mat instanceof THREE.MeshLambertMaterial) &&
              mat.emissiveIntensity > 0
            ) {
              seenMats.add(mat);
              savedEmissive.push({ mat, intensity: mat.emissiveIntensity });
              mat.emissiveIntensity = opts.glowingBlocks
                ? mat.emissiveIntensity * (1.2 + opts.glowIntensity * 2.4)
                : 0;
            }
          }
        });

        eng.renderer.shadowMap.needsUpdate = true;
        eng.renderer.render(eng.scene, eng.activeCam);

        const src = eng.renderer.domElement;
        const out = document.createElement('canvas');
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext('2d')!;
        ctx.drawImage(src, 0, 0);

        if (opts.glowingBlocks && opts.glowIntensity > 0.05) {
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.filter = `blur(${Math.round(8 + opts.glowIntensity * 14)}px) brightness(${0.35 + opts.glowIntensity * 0.45})`;
          ctx.globalAlpha = 0.45;
          ctx.drawImage(src, 0, 0);
          ctx.restore();
        }

        if (opts.tiltShiftStrength > 0.02) {
          const blurred = document.createElement('canvas');
          blurred.width = out.width;
          blurred.height = out.height;
          const bctx = blurred.getContext('2d')!;
          bctx.filter = `blur(${Math.round(opts.tiltShiftStrength * 14)}px)`;
          bctx.drawImage(out, 0, 0);

          const mask = document.createElement('canvas');
          mask.width = out.width;
          mask.height = out.height;
          const mctx = mask.getContext('2d')!;
          const fy = Math.max(0.05, Math.min(0.95, opts.tiltShiftFocus));
          const band = 0.16;
          const grad = mctx.createLinearGradient(0, 0, 0, out.height);
          grad.addColorStop(0, 'rgba(0,0,0,1)');
          grad.addColorStop(Math.max(0, fy - band), 'rgba(0,0,0,0)');
          grad.addColorStop(Math.min(1, fy + band), 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,1)');
          mctx.fillStyle = grad;
          mctx.fillRect(0, 0, out.width, out.height);

          bctx.globalCompositeOperation = 'destination-in';
          bctx.filter = 'none';
          bctx.drawImage(mask, 0, 0);

          ctx.drawImage(blurred, 0, 0);
        }

        return renderOpts?.interactive
          ? out.toDataURL('image/jpeg', 0.88)
          : out.toDataURL('image/png');
      } finally {
        for (const s of savedEmissive) s.mat.emissiveIntensity = s.intensity;
        if (resized) {
          eng.renderer.setPixelRatio(prevPixelRatio);
          eng.renderer.setSize(cssW, cssH, false);
        }
        if (eng.perspCam.fov !== prevFov) {
          eng.perspCam.fov = prevFov;
          eng.perspCam.updateProjectionMatrix();
        }
        eng.scene.background = prevBg;
        tempSky.dispose();
        eng.sunLight.position.copy(prevSunPos);
        eng.sunLight.target.position.copy(prevSunTarget);
        eng.sunLight.target.updateMatrixWorld();
        eng.sunLight.color.copy(prevSunCol);
        eng.sunLight.intensity = prevSunInt;
        eng.ambientLight.intensity = prevAmbInt;
        eng.ambientLight.color.copy(prevAmbCol);
        eng.sunLight.castShadow = prevCastShadow;
        eng.renderer.shadowMap.enabled = prevShadowsEnabled;
        const viewerSettings = propsRef.current.settings;
        syncSunLightBounds(
          eng.sunLight,
          eng.builtScene?.boundingBox,
          viewerSettings.sunAngle,
          viewerSettings.sunElevation,
        );
        eng.hemiLight.intensity = prevHemiInt;
        eng.renderer.toneMapping = prevToneMapping;
        eng.renderer.toneMappingExposure = prevExp;
        eng.selectionBox.visible = prevSelVis;
        eng.gridHelper.visible = prevGridVis;
        eng.starField.visible = prevStarsVis;
        eng.renderer.shadowMap.needsUpdate = true;
        eng.requestRender();
      }
    },
  }));

  const rulerDims =
    rulerState.enabled && rulerState.pointA && rulerState.pointB
      ? {
          dx: Math.abs(rulerState.pointA.x - rulerState.pointB.x) + 1,
          dy: Math.abs(rulerState.pointA.y - rulerState.pointB.y) + 1,
          dz: Math.abs(rulerState.pointA.z - rulerState.pointB.z) + 1,
        }
      : null;

  return (
    <div
      className={`relative w-full h-full overflow-hidden select-none touch-none overscroll-none ${
        renderPaused ? 'invisible pointer-events-none' : ''
      }`}
    >
      {/* Isolated WebGL mount container */}
      <div
        ref={mountRef}
        data-testid="schematic-webgl-viewport"
        className="w-full h-full touch-none"
      />

      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-primary)] z-20">
          <div className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-6 py-4 text-sm">
            WebGL rendering context was interrupted. Attempting recovery...
          </div>
        </div>
      )}

      {/* First-person fly speed hint */}
      {navMode === 'first-person' && (
        <div className="pointer-events-none absolute top-11 left-1/2 -translate-x-1/2 z-10 border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--text-secondary)]">
          First Person: WASD move · Space/Shift up/down · Ctrl boost · Drag look · Scroll speed ({flySpeed} blk/s)
        </div>
      )}

      {/* Ruler 3D-projected centered dimension label */}
      {rulerDims && rulerScreenPos.visible && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 px-3 py-2 text-center"
          style={{
            left: rulerScreenPos.x,
            top: rulerScreenPos.y,
            backgroundColor: 'color-mix(in srgb, var(--bg-surface) 65%, transparent)',
          }}
          data-testid="ruler-measurement-label"
        >
          <div className="text-base font-semibold tracking-tight text-[var(--text-primary)] tabular-nums whitespace-nowrap">
            {rulerDims.dx} × {rulerDims.dy} × {rulerDims.dz}
          </div>
          <div className="text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
            {(rulerDims.dx * rulerDims.dy * rulerDims.dz).toLocaleString()} blocks in selection
          </div>
        </div>
      )}
    </div>
  );
});
