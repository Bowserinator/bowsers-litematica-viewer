/** Renders Minecraft item and block icons from Deepslate ItemModel/BlockModel definitions. */

import * as THREE from 'three';
import { Identifier, ItemRenderer, ItemStack, type Mesh } from 'deepslate';
import { resolveItemIdForBlock } from '../../common/minecraftData';
import type { BiomeDefinition } from '../../common/types';
import type { ResourcePackManager } from './resourcePack';

interface SharedOffscreenRenderer {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  meshSlot: THREE.Group;
  flatMat: THREE.MeshBasicMaterial;
  shadedMat: THREE.MeshLambertMaterial;
  currentSize: number;
}

let sharedRenderer: SharedOffscreenRenderer | null = null;
const iconCache = new Map<string, string>();
let lastItemAtlasVersion = -1;

function getOffscreenRenderer(): SharedOffscreenRenderer {
  if (sharedRenderer) return sharedRenderer;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'default',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(64, 64, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const ambient = new THREE.AmbientLight(0xffffff, 0.68);
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.48);
  keyLight.position.set(12, 24, 28);
  const fillLight = new THREE.DirectionalLight(0xffffff, 0.16);
  fillLight.position.set(-18, 6, 12);
  scene.add(ambient, keyLight, fillLight);

  const meshSlot = new THREE.Group();
  scene.add(meshSlot);

  // Matches Deepslate's ItemRenderer orthographic 0..16 GUI space.
  const camera = new THREE.OrthographicCamera(0, 16, 16, 0, 0.1, 500);
  camera.position.set(0, 0, 64);
  camera.lookAt(0, 0, 0);

  const flatMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
  });
  const shadedMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
  });

  sharedRenderer = {
    renderer,
    scene,
    camera,
    meshSlot,
    flatMat,
    shadedMat,
    currentSize: 64,
  };
  return sharedRenderer;
}

function deepslateMeshToGeometry(mesh: Mesh, tintOverride?: [number, number, number]): THREE.BufferGeometry {
  const quadCount = mesh.quads.length;
  const positions = new Float32Array(quadCount * 12);
  const normals = new Float32Array(quadCount * 12);
  const uvs = new Float32Array(quadCount * 8);
  const colors = new Float32Array(quadCount * 12);
  const indices = new Uint16Array(quadCount * 6);

  for (let qi = 0; qi < quadCount; qi++) {
    const quad = mesh.quads[qi];
    const verts = quad.vertices();
    const n = quad.normal();
    const base = qi * 4;
    const pBase = qi * 12;
    const uBase = qi * 8;
    const iBase = qi * 6;

    for (let vi = 0; vi < 4; vi++) {
      const v = verts[vi];
      const v3 = pBase + vi * 3;
      const v2 = uBase + vi * 2;
      positions[v3] = v.pos.x;
      positions[v3 + 1] = v.pos.y;
      positions[v3 + 2] = v.pos.z;
      normals[v3] = n.x;
      normals[v3 + 1] = n.y;
      normals[v3 + 2] = n.z;
      const uv = v.texture ?? [0, 0];
      uvs[v2] = uv[0];
      uvs[v2 + 1] = uv[1];
      if (tintOverride && v.color[0] === 1 && v.color[1] === 1 && v.color[2] === 1) {
        colors[v3] = tintOverride[0];
        colors[v3 + 1] = tintOverride[1];
        colors[v3 + 2] = tintOverride[2];
      } else {
        colors[v3] = v.color[0];
        colors[v3 + 1] = v.color[1];
        colors[v3 + 2] = v.color[2];
      }
    }
    indices[iBase] = base;
    indices[iBase + 1] = base + 1;
    indices[iBase + 2] = base + 2;
    indices[iBase + 3] = base;
    indices[iBase + 4] = base + 2;
    indices[iBase + 5] = base + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function buildDeepslateItemMesh(
  resourcePack: ResourcePackManager,
  itemId: string,
): Mesh {
  const id = Identifier.parse(itemId);
  const stack = new ItemStack(id, 1);
  const itemAtlas = resourcePack.getItemAtlasProvider();
  const resources = {
    getBlockModel: (mId: Identifier) => resourcePack.getBlockModel(mId),
    getItemModel: (mId: Identifier) => resourcePack.getItemModel(mId),
    getItemComponents: (mId: Identifier) => resourcePack.getItemComponents(mId),
    getTextureAtlas: () => itemAtlas.getTextureAtlas(),
    getTextureUV: (tId: Identifier) => itemAtlas.getTextureUV(tId),
    getPixelSize: () => itemAtlas.getPixelSize?.() ?? 1 / 64,
  };
  try {
    const mesh = ItemRenderer.getItemMesh(stack, resources, { display_context: 'gui' });
    if (!mesh.isEmpty()) return mesh;
  } catch {
    // Fall through to missing model
  }
  const missing = resourcePack.getItemModel(Identifier.parse('minecraft:__missing__'));
  return missing!.getMesh(stack, resources, { display_context: 'gui' });
}

export function renderItemIconSync(
  resourcePack: ResourcePackManager,
  blockOrItemId: string,
  biome: BiomeDefinition,
  size = 48,
): string {
  const itemVersion = resourcePack.itemVersion;
  if (lastItemAtlasVersion !== itemVersion) {
    iconCache.clear();
    lastItemAtlasVersion = itemVersion;
  }

  const itemId = resolveItemIdForBlock(blockOrItemId);
  const key = `${itemVersion}|${biome.id}|${itemId}|${size}`;
  const cached = iconCache.get(key);
  if (cached) return cached;

  const mesh = buildDeepslateItemMesh(resourcePack, itemId);
  const off = getOffscreenRenderer();
  const renderSize = Math.max(32, Math.min(128, size));
  if (off.currentSize !== renderSize) {
    off.renderer.setSize(renderSize, renderSize, false);
    off.currentSize = renderSize;
  }

  const geo = deepslateMeshToGeometry(mesh);
  let isFlatSprite = mesh.quads.length > 0;
  for (const quad of mesh.quads) {
    const n = quad.normal();
    if (Math.abs(n.x) > 0.01 || Math.abs(n.y) > 0.01) {
      isFlatSprite = false;
      break;
    }
  }
  const tex = resourcePack.threeItemAtlasTexture;
  const mat = isFlatSprite ? off.flatMat : off.shadedMat;
  if (mat.map !== tex) {
    mat.map = tex;
    mat.needsUpdate = true;
  }

  const threeMesh = new THREE.Mesh(geo, mat);
  off.meshSlot.add(threeMesh);
  off.renderer.render(off.scene, off.camera);
  const dataUrl = off.renderer.domElement.toDataURL('image/png');
  off.meshSlot.remove(threeMesh);
  geo.dispose();

  iconCache.set(key, dataUrl);
  return dataUrl;
}

export async function renderItemIconAsync(
  resourcePack: ResourcePackManager,
  blockOrItemId: string,
  biome: BiomeDefinition,
  size = 48,
): Promise<string> {
  await resourcePack.ensureItemsLoaded([blockOrItemId]);
  return renderItemIconSync(resourcePack, blockOrItemId, biome, size);
}
