/** Deepslate resource pack adapter for blockstates, models, items, block tags, and texture atlas packing. */

import * as THREE from 'three';
import {
  BlockColors,
  BlockDefinition,
  BlockModel,
  Cull,
  Direction,
  Identifier,
  ItemModel,
  ItemRenderer,
  ItemStack,
  ItemTint,
  Mesh,
  NbtString,
  type BlockDefinitionProvider,
  type BlockModelProvider,
  type Color,
  type ItemComponentsProvider,
  type ItemModelProvider,
  type ItemRendererResources,
  type NbtTag,
  type TextureAtlasProvider,
  type UV,
} from 'deepslate';
import type { ParsedResourcePackAssets, RawTagDefinition } from '../../backend/api';
import { normalizeBlockId, resolveItemIdForBlock, stripNamespace } from '../../common/minecraftData';
import type { NbtCompound } from '../../common/nbtParser';
import type { BlockTagRegistry } from '../../common/searchDsl';
import type { BiomeDefinition, BlockState } from '../../common/types';
import {
  buildSpecialBlockEntityMesh,
  isSignBlock,
  resolveSignBlockId,
} from './specialBlockEntities';

export type TextureAlphaMode = 'opaque' | 'cutout' | 'translucent';

export type Rect2D = [number, number, number, number];

export interface BlockFaceProfile {
  opaqueRects: Record<Direction, Rect2D[]>;
  cullableRects: Record<Direction, Rect2D[]>;
  selfCullRects: Record<Direction, Rect2D[]>;
  boundaryRects: Record<Direction, Rect2D[]>;
  isFullOpaque: boolean;
  isSelfCulling: boolean;
  isFluid: boolean;
  isWaterlogged: boolean;
}

export interface CachedBlockMesh {
  quadCount: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  alphaModes: TextureAlphaMode[];
}

interface DecodedTexture {
  id: string;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  alphaMode: TextureAlphaMode;
}

interface AtlasEntry {
  uv: UV;
  alphaMode: TextureAlphaMode;
}

interface AtlasState {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  entries: Map<string, AtlasEntry>;
  decodedIds: Set<string>;
  width: number;
  height: number;
  missingUv: UV;
}

const MISSING_TEXTURE_SIZE = 16;
const MISSING_TEXTURE_ID = 'minecraft:__missing__';
const MAX_BLOCK_MESH_CACHE = 12000;

const GRASS_TINT_BLOCKS = new Set([
  'grass_block',
  'short_grass',
  'tall_grass',
  'fern',
  'large_fern',
  'potted_fern',
  'sugar_cane',
  'bush',
  'pink_petals',
  'wildflowers',
  'grass',
]);

const FOLIAGE_TINT_BLOCKS = new Set([
  'oak_leaves',
  'jungle_leaves',
  'acacia_leaves',
  'dark_oak_leaves',
  'mangrove_leaves',
  'vine',
  'leaf_litter',
]);

const WATER_TINT_BLOCKS = new Set([
  'water',
  'bubble_column',
  'cauldron',
  'water_cauldron',
]);

const BLOCKSTATE_FALLBACK_ALIASES: Record<string, string> = {
  'minecraft:grass': 'minecraft:short_grass',
  'minecraft:grass_path': 'minecraft:dirt_path',
  'minecraft:chain': 'minecraft:iron_chain',
  'minecraft:portal': 'minecraft:nether_portal',
};

const BLOCK_MODEL_FALLBACK_ALIASES: Record<string, string> = {
  'minecraft:block/grass': 'minecraft:block/short_grass',
  'minecraft:item/grass': 'minecraft:item/short_grass',
  'minecraft:block/grass_path': 'minecraft:block/dirt_path',
  'minecraft:item/grass_path': 'minecraft:item/dirt_path',
  'minecraft:block/chain': 'minecraft:block/iron_chain',
  'minecraft:item/chain': 'minecraft:item/iron_chain',
  'minecraft:block/portal': 'minecraft:block/nether_portal',
  'minecraft:item/portal': 'minecraft:item/nether_portal',
};

function resolveEffectiveBlockProps(
  normId: string,
  props: Record<string, string>,
): Record<string, string> {
  const canonical = BLOCKSTATE_FALLBACK_ALIASES[normId] ?? normId;
  if (canonical === 'minecraft:nether_portal' && !props.axis) {
    return { ...props, axis: props.portal_axis === 'z' ? 'z' : 'x' };
  }
  return props;
}

export function hexToRgbTuple(hex: string): Color {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function drawMissingTexture(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const half = size / 2;
  ctx.fillStyle = '#000000';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#f800f8';
  ctx.fillRect(x, y, half, half);
  ctx.fillRect(x + half, y + half, half, half);
}

function nextPowerOfTwo(n: number): number {
  let p = 16;
  while (p < n) p *= 2;
  return p;
}

function analyzeCanvasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): TextureAlphaMode {
  const data = ctx.getImageData(0, 0, width, height).data;
  let hasZero = false;
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i];
    if (a > 0 && a < 255) return 'translucent';
    if (a === 0) hasZero = true;
  }
  return hasZero ? 'cutout' : 'opaque';
}

function createAtlasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createMissingCubeModel(): BlockModel {
  return new BlockModel(
    undefined,
    { all: MISSING_TEXTURE_ID },
    [
      {
        from: [0, 0, 0],
        to: [16, 16, 16],
        faces: {
          up: { texture: '#all', cullface: Direction.UP },
          down: { texture: '#all', cullface: Direction.DOWN },
          north: { texture: '#all', cullface: Direction.NORTH },
          south: { texture: '#all', cullface: Direction.SOUTH },
          east: { texture: '#all', cullface: Direction.EAST },
          west: { texture: '#all', cullface: Direction.WEST },
        },
      },
    ],
    {
      gui: {
        rotation: [30, 225, 0],
        translation: [0, 0, 0],
        scale: [0.625, 0.625, 0.625],
      },
    },
  );
}

const MISSING_CUBE_MODEL = createMissingCubeModel();

function createMissingItemModel(): ItemModel {
  return {
    getMesh(_item, resources, context) {
      const mesh = MISSING_CUBE_MODEL.getMesh(resources, Cull.none());
      mesh.transform(MISSING_CUBE_MODEL.getDisplayTransform(context.display_context ?? 'gui'));
      return mesh;
    },
  };
}

const MISSING_ITEM_MODEL = createMissingItemModel();

const CARDINAL_DIRS: Direction[] = Direction.ALL;

const FULL_FACE_RECT: Rect2D = [0, 0, 16, 16];
const RECT_EPS = 0.0005;

const SELF_CULLING_SHORT_IDS = new Set([
  'glass',
  'tinted_glass',
  'ice',
  'frosted_ice',
  'slime_block',
  'honey_block',
  'glass_pane',
  'iron_bars',
  'water',
  'lava',
]);

function isSelfCullingBlockId(normId: string): boolean {
  const short = stripNamespace(normId);
  return (
    SELF_CULLING_SHORT_IDS.has(short) ||
    short.endsWith('_stained_glass') ||
    short.endsWith('_stained_glass_pane')
  );
}

function emptyFaceRectMap(): Record<Direction, Rect2D[]> {
  return {
    [Direction.UP]: [],
    [Direction.DOWN]: [],
    [Direction.NORTH]: [],
    [Direction.SOUTH]: [],
    [Direction.EAST]: [],
    [Direction.WEST]: [],
  };
}

const DIR_VECTORS: Record<Direction, [number, number, number]> = {
  [Direction.UP]: [0, 1, 0],
  [Direction.DOWN]: [0, -1, 0],
  [Direction.NORTH]: [0, 0, -1],
  [Direction.SOUTH]: [0, 0, 1],
  [Direction.EAST]: [1, 0, 0],
  [Direction.WEST]: [-1, 0, 0],
};

function vectorToDirection(x: number, y: number, z: number): Direction {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ay >= ax && ay >= az) return y >= 0 ? Direction.UP : Direction.DOWN;
  if (az >= ax && az >= ay) return z >= 0 ? Direction.SOUTH : Direction.NORTH;
  return x >= 0 ? Direction.EAST : Direction.WEST;
}

function rotateDirection(dir: Direction, rxDeg: number, ryDeg: number): Direction {
  if (!rxDeg && !ryDeg) return dir;
  const [vx, vy, vz] = DIR_VECTORS[dir];
  const v = new THREE.Vector3(vx, vy, vz);
  if (rxDeg) v.applyAxisAngle(new THREE.Vector3(1, 0, 0), -THREE.MathUtils.degToRad(rxDeg));
  if (ryDeg) v.applyAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(ryDeg));
  return vectorToDirection(v.x, v.y, v.z);
}

function isBoxOnFaceBoundary(
  dir: Direction,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): boolean {
  switch (dir) {
    case Direction.UP:
      return maxY >= 15.99;
    case Direction.DOWN:
      return minY <= 0.01;
    case Direction.NORTH:
      return minZ <= 0.01;
    case Direction.SOUTH:
      return maxZ >= 15.99;
    case Direction.WEST:
      return minX <= 0.01;
    case Direction.EAST:
      return maxX >= 15.99;
  }
}

function projectBoxToFaceRect(
  dir: Direction,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): Rect2D {
  switch (dir) {
    case Direction.UP:
    case Direction.DOWN:
      return [minX, minZ, maxX, maxZ];
    case Direction.NORTH:
    case Direction.SOUTH:
      return [minX, minY, maxX, maxY];
    case Direction.EAST:
    case Direction.WEST:
      return [minZ, minY, maxZ, maxY];
  }
}

function rectsContainRect(cover: Rect2D[], target: Rect2D): boolean {
  const [tu0, tv0, tu1, tv1] = target;
  if (tu1 - tu0 <= RECT_EPS || tv1 - tv0 <= RECT_EPS) return true;
  if (cover.length === 0) return false;

  for (let i = 0; i < cover.length; i++) {
    const [cu0, cv0, cu1, cv1] = cover[i];
    if (cu0 <= tu0 + RECT_EPS && cv0 <= tv0 + RECT_EPS && cu1 >= tu1 - RECT_EPS && cv1 >= tv1 - RECT_EPS) {
      return true;
    }
  }
  if (cover.length === 1) return false;

  const us = [tu0, tu1];
  const vs = [tv0, tv1];
  for (let i = 0; i < cover.length; i++) {
    const [cu0, cv0, cu1, cv1] = cover[i];
    if (cu0 > tu0 + RECT_EPS && cu0 < tu1 - RECT_EPS) us.push(cu0);
    if (cu1 > tu0 + RECT_EPS && cu1 < tu1 - RECT_EPS) us.push(cu1);
    if (cv0 > tv0 + RECT_EPS && cv0 < tv1 - RECT_EPS) vs.push(cv0);
    if (cv1 > tv0 + RECT_EPS && cv1 < tv1 - RECT_EPS) vs.push(cv1);
  }
  us.sort((a, b) => a - b);
  vs.sort((a, b) => a - b);

  for (let ui = 0; ui < us.length - 1; ui++) {
    if (us[ui + 1] - us[ui] <= RECT_EPS) continue;
    const mu = (us[ui] + us[ui + 1]) * 0.5;
    for (let vi = 0; vi < vs.length - 1; vi++) {
      if (vs[vi + 1] - vs[vi] <= RECT_EPS) continue;
      const mv = (vs[vi] + vs[vi + 1]) * 0.5;
      let covered = false;
      for (let ci = 0; ci < cover.length; ci++) {
        const [cu0, cv0, cu1, cv1] = cover[ci];
        if (mu >= cu0 - RECT_EPS && mu <= cu1 + RECT_EPS && mv >= cv0 - RECT_EPS && mv <= cv1 + RECT_EPS) {
          covered = true;
          break;
        }
      }
      if (!covered) return false;
    }
  }
  return true;
}

export function rectsContainAll(cover: Rect2D[], targets: Rect2D[]): boolean {
  if (targets.length === 0 || cover.length === 0) return false;
  for (let i = 0; i < targets.length; i++) {
    if (!rectsContainRect(cover, targets[i])) return false;
  }
  return true;
}

export function rectsOverlapBounds(
  rects: Rect2D[],
  tu0: number,
  tv0: number,
  tu1: number,
  tv1: number,
): boolean {
  if (tu1 - tu0 <= RECT_EPS || tv1 - tv0 <= RECT_EPS || rects.length === 0) return false;
  for (let i = 0; i < rects.length; i++) {
    const [cu0, cv0, cu1, cv1] = rects[i];
    if (cu1 > tu0 + RECT_EPS && tu1 > cu0 + RECT_EPS && cv1 > tv0 + RECT_EPS && tv1 > cv0 + RECT_EPS) {
      return true;
    }
  }
  return false;
}

function resolveAllBlockTags(rawTags: Map<string, RawTagDefinition>): Map<string, Set<string>> {
  const resolved = new Map<string, Set<string>>();
  const visiting = new Set<string>();

  const resolveOne = (tagId: string): Set<string> => {
    const existing = resolved.get(tagId);
    if (existing) return existing;
    if (visiting.has(tagId)) return new Set();
    visiting.add(tagId);

    const out = new Set<string>();
    const def = rawTags.get(tagId);
    if (def) {
      for (const entry of def.values) {
        const trimmed = entry.trim().toLowerCase();
        if (!trimmed) continue;
        if (trimmed.startsWith('#')) {
          const refId = normalizeBlockId(trimmed.slice(1));
          for (const block of resolveOne(refId)) {
            out.add(block);
          }
        } else {
          out.add(normalizeBlockId(trimmed));
        }
      }
    }

    visiting.delete(tagId);
    resolved.set(tagId, out);
    return out;
  };

  for (const tagId of rawTags.keys()) {
    resolveOne(tagId);
  }
  return resolved;
}

type Mat4Arg = Parameters<Mesh['transform']>[0];

function toMat4(m: THREE.Matrix4): Mat4Arg {
  return m.elements as unknown as Mat4Arg;
}

export function canonicalBlockStateKey(state: BlockState): string {
  const norm = normalizeBlockId(state.name);
  const props = state.properties;
  if (!props) return norm;
  const keys = Object.keys(props);
  if (keys.length === 0) return norm;
  keys.sort();
  return `${norm}|${keys.map((k) => `${k}=${props[k]}`).join(',')}`;
}

export function extractCachedBlockMesh(
  mesh: Mesh,
  quadAlphaModes: TextureAlphaMode[],
): CachedBlockMesh {
  const quadCount = mesh.quads.length;
  const positions = new Float32Array(quadCount * 12);
  const normals = new Float32Array(quadCount * 3);
  const uvs = new Float32Array(quadCount * 8);
  const colors = new Float32Array(quadCount * 12);
  const alphaModes: TextureAlphaMode[] = new Array(quadCount);

  for (let qi = 0; qi < quadCount; qi++) {
    const quad = mesh.quads[qi];
    const verts = quad.vertices();
    const n = quad.normal();
    const nBase = qi * 3;
    normals[nBase] = n.x;
    normals[nBase + 1] = n.y;
    normals[nBase + 2] = n.z;
    alphaModes[qi] = quadAlphaModes[qi] ?? 'opaque';

    const pBase = qi * 12;
    const uBase = qi * 8;
    for (let vi = 0; vi < 4; vi++) {
      const v = verts[vi];
      const v3 = pBase + vi * 3;
      const v2 = uBase + vi * 2;
      positions[v3] = v.pos.x;
      positions[v3 + 1] = v.pos.y;
      positions[v3 + 2] = v.pos.z;
      const uv = v.texture ?? [0, 0];
      uvs[v2] = uv[0];
      uvs[v2 + 1] = uv[1];
      colors[v3] = v.color[0];
      colors[v3 + 1] = v.color[1];
      colors[v3 + 2] = v.color[2];
    }
  }

  return { quadCount, positions, normals, uvs, colors, alphaModes };
}

/** Provides Deepslate block/item models, block tags, and separate world/item texture atlases. */
export class ResourcePackManager
  implements
    BlockDefinitionProvider,
    BlockModelProvider,
    ItemModelProvider,
    ItemComponentsProvider,
    TextureAtlasProvider
{
  private rawTextures = new Map<string, Uint8Array>();
  private animatedTextures = new Set<string>();
  private rawBlockstates = new Map<string, unknown>();
  private rawModels = new Map<string, unknown>();
  private rawItems = new Map<string, unknown>();
  private resolvedBlockTags = new Map<string, Set<string>>();
  private preferEntitySignKeys = new Set<string>();
  private hasLegacyEntitySignOverride = false;

  private blockDefCache = new Map<string, BlockDefinition | null>();
  private blockModelCache = new Map<string, BlockModel | null>();
  private itemModelCache = new Map<string, ItemModel | null>();
  private faceProfileCache = new Map<string, BlockFaceProfile>();
  private blockMeshCache = new Map<string, CachedBlockMesh>();
  private flatteningStack = new Set<string>();

  private decodedTextures = new Map<string, DecodedTexture>();
  private textureRefCounts = new Map<THREE.CanvasTexture, number>();

  private worldAtlas: AtlasState;
  private itemAtlas: AtlasState;
  private packVersionCounter = 0;
  private worldVersionCounter = 0;
  private itemVersionCounter = 0;

  private worldLoadChain: Promise<boolean> = Promise.resolve(false);
  private itemLoadChain: Promise<boolean> = Promise.resolve(false);
  private pendingItemIds = new Set<string>();
  private itemFlushPromise: Promise<boolean> | null = null;
  private itemAtlasProvider: TextureAtlasProvider;

  constructor() {
    this.worldAtlas = this.initAtlasState();
    this.itemAtlas = this.initAtlasState();
    this.itemAtlasProvider = {
      getTextureAtlas: () => {
        const ctx = this.itemAtlas.canvas.getContext('2d')!;
        return ctx.getImageData(0, 0, this.itemAtlas.width, this.itemAtlas.height);
      },
      getTextureUV: (id: Identifier) => {
        const entry = this.itemAtlas.entries.get(id.toString());
        return entry ? entry.uv : this.itemAtlas.missingUv;
      },
      getPixelSize: () => 1 / this.itemAtlas.width,
    };
  }

  private initAtlasState(): AtlasState {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const texture = createAtlasTexture(canvas);
    this.textureRefCounts.set(texture, 1);
    const state: AtlasState = {
      canvas,
      texture,
      entries: new Map(),
      decodedIds: new Set(),
      width: 64,
      height: 64,
      missingUv: [0, 0, MISSING_TEXTURE_SIZE / 64, MISSING_TEXTURE_SIZE / 64],
    };
    this.rebuildAtlasState(state);
    return state;
  }

  get version(): number {
    return this.packVersionCounter;
  }

  get worldVersion(): number {
    return this.worldVersionCounter;
  }

  get itemVersion(): number {
    return this.itemVersionCounter;
  }

  get threeAtlasTexture(): THREE.CanvasTexture {
    return this.worldAtlas.texture;
  }

  get threeItemAtlasTexture(): THREE.CanvasTexture {
    return this.itemAtlas.texture;
  }

  get blockTags(): BlockTagRegistry {
    return this.resolvedBlockTags;
  }

  getItemAtlasProvider(): TextureAtlasProvider {
    return this.itemAtlasProvider;
  }

  retainAtlasTexture(texture: THREE.CanvasTexture): void {
    this.textureRefCounts.set(texture, (this.textureRefCounts.get(texture) ?? 0) + 1);
  }

  releaseAtlasTexture(texture: THREE.CanvasTexture): void {
    const prev = this.textureRefCounts.get(texture);
    if (prev === undefined) return;
    if (prev <= 1) {
      this.textureRefCounts.delete(texture);
      texture.dispose();
    } else {
      this.textureRefCounts.set(texture, prev - 1);
    }
  }

  hasTexture(id: string): boolean {
    return this.rawTextures.has(normalizeBlockId(id));
  }

  /** Replaces active pack layers in priority order (lowest priority first, highest last). */
  setPacks(orderedPacks: ParsedResourcePackAssets[]): void {
    this.rawTextures.clear();
    this.animatedTextures.clear();
    this.rawBlockstates.clear();
    this.rawModels.clear();
    this.rawItems.clear();
    this.blockDefCache.clear();
    this.blockModelCache.clear();
    this.itemModelCache.clear();
    this.faceProfileCache.clear();
    this.blockMeshCache.clear();
    this.decodedTextures.clear();
    this.worldAtlas.decodedIds.clear();
    this.itemAtlas.decodedIds.clear();
    this.preferEntitySignKeys.clear();
    this.hasLegacyEntitySignOverride = false;

    const mergedTags = new Map<string, RawTagDefinition>();

    for (const pack of orderedPacks) {
      for (const [k, v] of Object.entries(pack.textures)) {
        this.rawTextures.set(k, v);
      }
      for (const k of pack.animatedTextures) {
        this.animatedTextures.add(k);
      }
      for (const [k, v] of Object.entries(pack.blockstates)) {
        this.rawBlockstates.set(k, v);
      }
      for (const [k, v] of Object.entries(pack.models)) {
        this.rawModels.set(k, v);
      }
      for (const [k, v] of Object.entries(pack.items)) {
        this.rawItems.set(k, v);
      }
      for (const k of Object.keys(pack.textures)) {
        if (k.startsWith('minecraft:block/') && k.endsWith('_hanging_sign')) {
          const wood = k.slice('minecraft:block/'.length, -'_hanging_sign'.length);
          this.preferEntitySignKeys.delete(`hanging:${wood}`);
        } else if (k.startsWith('minecraft:block/') && k.endsWith('_sign')) {
          const wood = k.slice('minecraft:block/'.length, -'_sign'.length);
          this.preferEntitySignKeys.delete(`sign:${wood}`);
          if (wood === 'oak') this.hasLegacyEntitySignOverride = false;
        } else if (k.startsWith('minecraft:entity/signs/hanging/')) {
          const wood = k.slice('minecraft:entity/signs/hanging/'.length);
          this.preferEntitySignKeys.add(`hanging:${wood}`);
        } else if (k.startsWith('minecraft:entity/signs/')) {
          const wood = k.slice('minecraft:entity/signs/'.length);
          this.preferEntitySignKeys.add(`sign:${wood}`);
        } else if (k === 'minecraft:entity/sign') {
          this.hasLegacyEntitySignOverride = true;
        }
      }
      for (const [k, def] of Object.entries(pack.blockTags)) {
        const prev = mergedTags.get(k);
        if (!prev || def.replace) {
          mergedTags.set(k, { replace: def.replace, values: [...def.values] });
        } else {
          mergedTags.set(k, { replace: false, values: [...prev.values, ...def.values] });
        }
      }
    }

    this.resolvedBlockTags = resolveAllBlockTags(mergedTags);
    this.rebuildAtlasState(this.worldAtlas);
    this.rebuildAtlasState(this.itemAtlas);
    this.packVersionCounter++;
    this.worldVersionCounter++;
    this.itemVersionCounter++;
  }

  private shouldPreferEntitySign(resolvedNormId: string): boolean {
    if (!isSignBlock(resolvedNormId)) return false;
    const short = stripNamespace(resolvedNormId);
    const isHanging = short.endsWith('_wall_hanging_sign') || short.endsWith('_hanging_sign');
    const wood = short
      .replace(/_wall_hanging_sign$/, '')
      .replace(/_hanging_sign$/, '')
      .replace(/_wall_sign$/, '')
      .replace(/_sign$/, '');
    if (isHanging) return this.preferEntitySignKeys.has(`hanging:${wood}`);
    return (
      this.preferEntitySignKeys.has(`sign:${wood}`) ||
      (wood === 'oak' && this.hasLegacyEntitySignOverride)
    );
  }

  getBlockDefinition(id: Identifier): BlockDefinition | null {
    const key = id.toString();
    if (this.blockDefCache.has(key)) return this.blockDefCache.get(key) ?? null;
    const fallbackKey = BLOCKSTATE_FALLBACK_ALIASES[key];
    const raw =
      this.rawBlockstates.get(key) ??
      (fallbackKey ? this.rawBlockstates.get(fallbackKey) : undefined);
    if (!raw) {
      this.blockDefCache.set(key, null);
      return null;
    }
    try {
      const def = BlockDefinition.fromJson(raw);
      this.blockDefCache.set(key, def);
      return def;
    } catch {
      this.blockDefCache.set(key, null);
      return null;
    }
  }

  getBlockModel(id: Identifier): BlockModel | null {
    const key = id.toString();
    if (this.blockModelCache.has(key)) return this.blockModelCache.get(key) ?? null;
    if (this.flatteningStack.has(key)) return null;
    const fallbackModelKey = BLOCK_MODEL_FALLBACK_ALIASES[key];
    const raw =
      this.rawModels.get(key) ??
      (fallbackModelKey ? this.rawModels.get(fallbackModelKey) : undefined) ??
      (key === 'minecraft:item/generated'
        ? { parent: 'minecraft:builtin/generated', gui_light: 'front' }
        : undefined);
    if (!raw) {
      this.blockModelCache.set(key, null);
      return null;
    }
    try {
      this.flatteningStack.add(key);
      const model = BlockModel.fromJson(raw);
      model.flatten(this);
      // Deepslate returns early when parent is directly builtin/generated without synthesizing layer quads.
      const internal = model as unknown as {
        generationMarker?: boolean;
        elements?: Array<{
          from: [number, number, number];
          to: [number, number, number];
          faces: Record<string, { texture: string; tintindex?: number }>;
        }>;
        textures?: Record<string, string>;
      };
      if (internal.generationMarker && (internal.elements?.length ?? 0) === 0 && internal.textures) {
        const layers = ['layer0', 'layer1', 'layer2', 'layer3', 'layer4'];
        for (let i = 0; i < layers.length; i++) {
          const layer = layers[i];
          if (!Object.prototype.hasOwnProperty.call(internal.textures, layer)) break;
          if (!internal.elements) internal.elements = [];
          internal.elements.push({
            from: [0, 0, 0],
            to: [16, 16, 0],
            faces: { south: { texture: `#${layer}`, tintindex: i } },
          });
        }
      }
      this.flatteningStack.delete(key);
      this.blockModelCache.set(key, model);
      return model;
    } catch {
      this.flatteningStack.delete(key);
      this.blockModelCache.set(key, null);
      return null;
    }
  }

  getItemModel(id: Identifier): ItemModel | null {
    const key = id.toString();
    if (this.itemModelCache.has(key)) return this.itemModelCache.get(key) ?? null;

    const rawItem = this.rawItems.get(key) as { model?: unknown } | undefined;
    if (rawItem && rawItem.model) {
      try {
        const parsed = ItemModel.fromJson(rawItem.model);
        this.itemModelCache.set(key, parsed);
        return parsed;
      } catch {
        // Fall through to legacy model lookup
      }
    }

    const fallbackTint = this.getBlockTint(key, {}, {
      id: 'plains',
      name: 'Plains',
      category: 'overworld',
      temperature: 0.8,
      downfall: 0.4,
      grassColor: '#91bd59',
      foliageColor: '#77ab2f',
      waterColor: '#3f76e4',
    });
    const legacyTints: ItemTint[] =
      fallbackTint && (fallbackTint[0] !== 1 || fallbackTint[1] !== 1 || fallbackTint[2] !== 1)
        ? [new ItemTint.Constant(fallbackTint)]
        : [];

    const candidates: Array<{ ns: string; path: string; itemKey: string }> = [
      { ns: id.namespace, path: id.path, itemKey: key },
    ];
    const fallbackItemKey = BLOCKSTATE_FALLBACK_ALIASES[key];
    if (fallbackItemKey) {
      const fbId = Identifier.parse(fallbackItemKey);
      candidates.push({ ns: fbId.namespace, path: fbId.path, itemKey: fallbackItemKey });
    }

    for (const c of candidates) {
      if (c.itemKey !== key) {
        const fbRawItem = this.rawItems.get(c.itemKey) as { model?: unknown } | undefined;
        if (fbRawItem && fbRawItem.model) {
          try {
            const parsed = ItemModel.fromJson(fbRawItem.model);
            this.itemModelCache.set(key, parsed);
            return parsed;
          } catch {
            // Fall through to legacy model lookup
          }
        }
      }
      const itemModelKey = `${c.ns}:item/${c.path}`;
      if (this.rawModels.has(itemModelKey)) {
        const m = new ItemModel.Model(Identifier.parse(itemModelKey), legacyTints);
        this.itemModelCache.set(key, m);
        return m;
      }

      if (c.itemKey === 'minecraft:nether_portal') {
        const portalModelId = Identifier.parse('minecraft:block/nether_portal_ns');
        if (this.rawModels.has(portalModelId.toString())) {
          const fallbackModel: ItemModel = {
            getMesh: (_item, resources, context) => {
              const bm = this.getBlockModel(portalModelId);
              if (!bm) return new Mesh();
              const mesh = bm.getMesh(resources, Cull.none());
              mesh.transform(MISSING_CUBE_MODEL.getDisplayTransform(context.display_context ?? 'gui'));
              return mesh;
            },
          };
          this.itemModelCache.set(key, fallbackModel);
          return fallbackModel;
        }
      }

      if (c.itemKey === 'minecraft:end_portal' || c.itemKey === 'minecraft:end_gateway') {
        const isGateway = c.itemKey === 'minecraft:end_gateway';
        const fallbackModel: ItemModel = {
          getMesh: (_item, resources, context) => {
            const portalTex = this.hasTexture('minecraft:entity/end_portal')
              ? 'entity/end_portal'
              : 'entity/end_portal/end_portal';
            const bm = new BlockModel(undefined, { 0: portalTex }, [
              {
                from: isGateway ? [0, 0, 0] : [0, 6, 0],
                to: isGateway ? [16, 16, 16] : [16, 10, 16],
                faces: {
                  up: { uv: [0, 0, 16, 16], texture: '#0' },
                  down: { uv: [0, 0, 16, 16], texture: '#0' },
                  north: { uv: [0, 0, 16, 16], texture: '#0' },
                  south: { uv: [0, 0, 16, 16], texture: '#0' },
                  east: { uv: [0, 0, 16, 16], texture: '#0' },
                  west: { uv: [0, 0, 16, 16], texture: '#0' },
                },
              },
            ]);
            const mesh = bm.getMesh(resources, Cull.none());
            mesh.transform(MISSING_CUBE_MODEL.getDisplayTransform(context.display_context ?? 'gui'));
            return mesh;
          },
        };
        this.itemModelCache.set(key, fallbackModel);
        return fallbackModel;
      }

      const blockModelKey = `${c.ns}:block/${c.path}`;
      if (this.rawModels.has(blockModelKey)) {
        const m = new ItemModel.Model(Identifier.parse(blockModelKey), legacyTints);
        this.itemModelCache.set(key, m);
        return m;
      }
    }

    this.itemModelCache.set(key, MISSING_ITEM_MODEL);
    return MISSING_ITEM_MODEL;
  }

  getItemComponents(id: Identifier): Map<string, NbtTag> {
    return new Map<string, NbtTag>([['minecraft:item_model', new NbtString(id.toString())]]);
  }

  getTextureAtlas(): ImageData {
    const ctx = this.worldAtlas.canvas.getContext('2d')!;
    return ctx.getImageData(0, 0, this.worldAtlas.width, this.worldAtlas.height);
  }

  getTextureUV(id: Identifier): UV {
    const entry = this.worldAtlas.entries.get(id.toString());
    return entry ? entry.uv : this.worldAtlas.missingUv;
  }

  getPixelSize(): number {
    return 1 / this.worldAtlas.width;
  }

  getAtlasUvAndAlpha(texId: string): { uv: UV; alphaMode: TextureAlphaMode } {
    const key = normalizeBlockId(texId);
    const entry = this.worldAtlas.entries.get(key);
    if (entry) return entry;
    return { uv: this.worldAtlas.missingUv, alphaMode: this.decodedTextures.get(key)?.alphaMode ?? "opaque" };
  }

  getTextureAlphaMode(id: Identifier): TextureAlphaMode {
    const key = id.toString();
    return (
      this.worldAtlas.entries.get(key)?.alphaMode ??
      this.decodedTextures.get(key)?.alphaMode ??
      'opaque'
    );
  }

  getBlockTint(blockId: string, props: Record<string, string>, biome: BiomeDefinition): Color | undefined {
    const short = stripNamespace(normalizeBlockId(blockId));
    if (GRASS_TINT_BLOCKS.has(short)) return hexToRgbTuple(biome.grassColor);
    if (FOLIAGE_TINT_BLOCKS.has(short)) return hexToRgbTuple(biome.foliageColor);
    if (WATER_TINT_BLOCKS.has(short)) return hexToRgbTuple(biome.waterColor);
    return BlockColors[short]?.(props);
  }

  getCachedBlockMesh(
    state: BlockState,
    stateKey: string,
    cullMask: number,
    liquidCullMask: number,
    biome: BiomeDefinition,
    cull: Cull,
    liquidCull?: Cull,
  ): CachedBlockMesh {
    const cacheKey = `${biome.id}|${stateKey}|${cullMask}|${liquidCullMask}`;
    const cached = this.blockMeshCache.get(cacheKey);
    if (cached) return cached;

    const { mesh, quadAlphaModes } = this.buildBlockMesh(
      state,
      undefined,
      cull,
      biome,
      undefined,
      liquidCull,
    );
    const extracted = extractCachedBlockMesh(mesh, quadAlphaModes);
    if (this.blockMeshCache.size >= MAX_BLOCK_MESH_CACHE) {
      this.blockMeshCache.clear();
    }
    this.blockMeshCache.set(cacheKey, extracted);
    return extracted;
  }

  /** Builds a Deepslate Mesh in block units (0..1) and tracks each quad's texture alpha mode. */
  buildBlockMesh(
    state: BlockState,
    blockEntity: NbtCompound | undefined,
    cull: Cull,
    biome: BiomeDefinition,
    atlasOverride?: TextureAtlasProvider,
    liquidCull?: Cull,
  ): { mesh: Mesh; quadAlphaModes: TextureAlphaMode[]; usedMissingFallback: boolean } {
    const norm = normalizeBlockId(state.name);
    const props = state.properties ?? {};
    const quadAlphaModes: TextureAlphaMode[] = [];
    const baseAtlas = atlasOverride ?? this;

    let lastAlpha: TextureAlphaMode = 'opaque';
    const trackingAtlas: TextureAtlasProvider = {
      getTextureAtlas: () => baseAtlas.getTextureAtlas(),
      getTextureUV: (texId: Identifier) => {
        lastAlpha = this.getTextureAlphaMode(texId);
        return baseAtlas.getTextureUV(texId);
      },
      getPixelSize: () => baseAtlas.getPixelSize?.() ?? this.getPixelSize(),
    };

    const appendMeshWithAlpha = (target: Mesh, src: Mesh, fallbackAlpha?: TextureAlphaMode) => {
      for (const q of src.quads) {
        target.quads.push(q);
        quadAlphaModes.push(fallbackAlpha ?? lastAlpha);
      }
    };

    const combined = new Mesh();
    const renderNorm = resolveSignBlockId(norm);
    const preferEntitySign = this.shouldPreferEntitySign(renderNorm);
    const def = preferEntitySign ? null : this.getBlockDefinition(Identifier.parse(renderNorm));
    let hadAnyGeometry = false;

    if (def) {
      const effectiveProps = resolveEffectiveBlockProps(renderNorm, props);
      const variants = def.getModelVariants(effectiveProps);
      const tint = this.getBlockTint(renderNorm, effectiveProps, biome);
      for (const variant of variants) {
        const newCull = Cull.rotate(cull, variant.x ?? 0, variant.y ?? 0);
        const model = this.getBlockModel(Identifier.parse(variant.model));
        if (!model) continue;

        const beforeCount = combined.quads.length;
        const perQuadAtlas: TextureAtlasProvider = {
          getTextureAtlas: () => baseAtlas.getTextureAtlas(),
          getTextureUV: (texId: Identifier) => {
            lastAlpha = this.getTextureAlphaMode(texId);
            quadAlphaModes.push(lastAlpha);
            return baseAtlas.getTextureUV(texId);
          },
          getPixelSize: () => baseAtlas.getPixelSize?.() ?? this.getPixelSize(),
        };

        const variantMesh = model.getMesh(perQuadAtlas, newCull, tint);
        while (quadAlphaModes.length > beforeCount + variantMesh.quads.length) {
          quadAlphaModes.pop();
        }
        while (quadAlphaModes.length < beforeCount + variantMesh.quads.length) {
          quadAlphaModes.push('opaque');
        }

        if (variant.x || variant.y) {
          const m = new THREE.Matrix4();
          const t1 = new THREE.Matrix4().makeTranslation(8, 8, 8);
          const ry = new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(variant.y ?? 0));
          const rx = new THREE.Matrix4().makeRotationX(-THREE.MathUtils.degToRad(variant.x ?? 0));
          const t0 = new THREE.Matrix4().makeTranslation(-8, -8, -8);
          m.multiply(t1).multiply(ry).multiply(rx).multiply(t0);
          variantMesh.transform(toMat4(m));
        }
        combined.merge(variantMesh);
        if (!variantMesh.isEmpty()) hadAnyGeometry = true;
      }

      if (!combined.isEmpty()) {
        const scale = new THREE.Matrix4().makeScale(0.0625, 0.0625, 0.0625);
        combined.transform(toMat4(scale));
      }
    }

    const specialAlphas: TextureAlphaMode[] = [];
    const specialIsWater: boolean[] = [];
    const specialAtlas: TextureAtlasProvider = {
      getTextureAtlas: () => baseAtlas.getTextureAtlas(),
      getTextureUV: (texId: Identifier) => {
        const key = texId.toString();
        const alpha = this.getTextureAlphaMode(texId);
        specialAlphas.push(alpha);
        specialIsWater.push(key === 'minecraft:block/water_still' || key === 'minecraft:block/water_flow');
        return baseAtlas.getTextureUV(texId);
      },
      getPixelSize: () => baseAtlas.getPixelSize?.() ?? this.getPixelSize(),
    };
    const specialMesh = buildSpecialBlockEntityMesh(
      state,
      blockEntity,
      specialAtlas,
      liquidCull ?? cull,
      (texId) => this.hasTexture(texId),
      { skipSignRenderers: hadAnyGeometry },
    );
    if (!specialMesh.isEmpty()) {
      hadAnyGeometry = true;
      const short = stripNamespace(norm);
      const waterRgb = hexToRgbTuple(biome.waterColor);
      specialMesh.quads.forEach((q, idx) => {
        const isWaterQuad = short === 'water' || Boolean(specialIsWater[idx]);
        if (isWaterQuad) q.setColor(waterRgb);
        combined.quads.push(q);
        const rawAlpha = specialAlphas[idx] ?? 'opaque';
        quadAlphaModes.push(isWaterQuad ? 'translucent' : rawAlpha);
      });
    }

    let usedMissingFallback = false;
    if (!hadAnyGeometry && !def) {
      usedMissingFallback = true;
      const fallback = MISSING_CUBE_MODEL.getMesh(trackingAtlas, cull);
      const scale = new THREE.Matrix4().makeScale(0.0625, 0.0625, 0.0625);
      fallback.transform(toMat4(scale));
      appendMeshWithAlpha(combined, fallback, 'opaque');
    }

    return { mesh: combined, quadAlphaModes, usedMissingFallback };
  }

  /** Computes per-face opaque/cullable 2D coverage rectangles for a block state. */
  getBlockFaceProfile(state: BlockState): BlockFaceProfile {
    const cacheKey = canonicalBlockStateKey(state);
    const cached = this.faceProfileCache.get(cacheKey);
    if (cached) return cached;

    const norm = normalizeBlockId(state.name);
    const props = state.properties ?? {};
    const short = stripNamespace(norm);
    const isFluid = short === 'water' || short === 'lava';
    const isWaterlogged = props.waterlogged === 'true';
    const isSelfCulling = isSelfCullingBlockId(norm);

    const opaqueRects = emptyFaceRectMap();
    const cullableRects = emptyFaceRectMap();
    const selfCullRects = emptyFaceRectMap();
    const boundaryRects = emptyFaceRectMap();

    if (isFluid) {
      for (const dir of CARDINAL_DIRS) {
        cullableRects[dir].push(FULL_FACE_RECT);
        selfCullRects[dir].push(FULL_FACE_RECT);
        boundaryRects[dir].push(FULL_FACE_RECT);
      }
      const profile: BlockFaceProfile = {
        opaqueRects,
        cullableRects,
        selfCullRects,
        boundaryRects,
        isFullOpaque: false,
        isSelfCulling: true,
        isFluid: true,
        isWaterlogged,
      };
      this.faceProfileCache.set(cacheKey, profile);
      return profile;
    }

    const renderNorm = resolveSignBlockId(norm);
    const preferEntitySign = this.shouldPreferEntitySign(renderNorm);
    const def = preferEntitySign ? null : this.getBlockDefinition(Identifier.parse(renderNorm));

    if (!def) {
      const probe = buildSpecialBlockEntityMesh(state, undefined, this, {}, (id) => this.hasTexture(id));
      const isFallbackCube = probe.isEmpty() && !isSignBlock(norm);
      if (isFallbackCube) {
        for (const dir of CARDINAL_DIRS) {
          opaqueRects[dir].push(FULL_FACE_RECT);
          cullableRects[dir].push(FULL_FACE_RECT);
          if (isSelfCulling) selfCullRects[dir].push(FULL_FACE_RECT);
          boundaryRects[dir].push(FULL_FACE_RECT);
        }
      } else if (short === 'end_gateway') {
        for (const dir of CARDINAL_DIRS) {
          boundaryRects[dir].push(FULL_FACE_RECT);
        }
      }
      const profile: BlockFaceProfile = {
        opaqueRects,
        cullableRects,
        selfCullRects,
        boundaryRects,
        isFullOpaque: isFallbackCube && !isWaterlogged,
        isSelfCulling,
        isFluid: false,
        isWaterlogged,
      };
      this.faceProfileCache.set(cacheKey, profile);
      return profile;
    }

    const variants = def.getModelVariants(resolveEffectiveBlockProps(renderNorm, props));
    for (const variant of variants) {
      const model = this.getBlockModel(Identifier.parse(variant.model));
      if (!model) continue;

      const rxDeg = variant.x ?? 0;
      const ryDeg = variant.y ?? 0;
      const mat = new THREE.Matrix4();
      if (rxDeg || ryDeg) {
        const t1 = new THREE.Matrix4().makeTranslation(8, 8, 8);
        const ry = new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(ryDeg));
        const rx = new THREE.Matrix4().makeRotationX(-THREE.MathUtils.degToRad(rxDeg));
        const t0 = new THREE.Matrix4().makeTranslation(-8, -8, -8);
        mat.multiply(t1).multiply(ry).multiply(rx).multiply(t0);
      }

      const internal = model as unknown as {
        elements?: Array<{
          from: number[];
          to: number[];
          rotation?: { angle?: number };
          faces?: Partial<Record<Direction, { texture?: string; cullface?: Direction }>>;
        }>;
        getTexture?: (ref: string) => Identifier;
      };

      for (const el of internal.elements ?? []) {
        if (!el.faces) continue;
        const hasElementRotation = Boolean(el.rotation && (el.rotation.angle ?? 0) !== 0);

        const p0 = new THREE.Vector3(el.from[0], el.from[1], el.from[2]);
        const p1 = new THREE.Vector3(el.to[0], el.to[1], el.to[2]);
        if (rxDeg || ryDeg) {
          p0.applyMatrix4(mat);
          p1.applyMatrix4(mat);
        }
        const minX = Math.min(p0.x, p1.x);
        const minY = Math.min(p0.y, p1.y);
        const minZ = Math.min(p0.z, p1.z);
        const maxX = Math.max(p0.x, p1.x);
        const maxY = Math.max(p0.y, p1.y);
        const maxZ = Math.max(p0.z, p1.z);

        for (const localDir of CARDINAL_DIRS) {
          const face = el.faces[localDir];
          if (!face?.texture) continue;

          let texId: Identifier | null = null;
          if (internal.getTexture) {
            try {
              texId = internal.getTexture(face.texture);
            } catch {
              texId = null;
            }
          }
          const alphaMode = texId ? this.getTextureAlphaMode(texId) : 'opaque';
          const worldDir = rotateDirection(localDir, rxDeg, ryDeg);

          if (!hasElementRotation && isBoxOnFaceBoundary(worldDir, minX, minY, minZ, maxX, maxY, maxZ)) {
            const rect = projectBoxToFaceRect(worldDir, minX, minY, minZ, maxX, maxY, maxZ);
            boundaryRects[worldDir].push(rect);
            if (alphaMode === 'opaque') {
              opaqueRects[worldDir].push(rect);
            }
            if (isSelfCulling) {
              selfCullRects[worldDir].push(rect);
            }
          }

          if (face.cullface) {
            const worldCullDir = rotateDirection(face.cullface, rxDeg, ryDeg);
            cullableRects[worldCullDir].push(
              hasElementRotation
                ? FULL_FACE_RECT
                : projectBoxToFaceRect(worldCullDir, minX, minY, minZ, maxX, maxY, maxZ),
            );
          }
        }
      }
    }

    if (short === 'end_gateway') {
      for (const dir of CARDINAL_DIRS) {
        boundaryRects[dir].push(FULL_FACE_RECT);
      }
    }

    const isFullOpaque =
      !isWaterlogged &&
      !isSignBlock(norm) &&
      CARDINAL_DIRS.every((dir) => rectsContainAll(opaqueRects[dir], [FULL_FACE_RECT]));

    const profile: BlockFaceProfile = {
      opaqueRects,
      cullableRects,
      selfCullRects,
      boundaryRects,
      isFullOpaque,
      isSelfCulling,
      isFluid: false,
      isWaterlogged,
    };
    this.faceProfileCache.set(cacheKey, profile);
    return profile;
  }

  /** Collects and decodes all textures referenced by a set of block states into the world atlas. */
  async ensureBlockStatesLoaded(
    states: Iterable<BlockState>,
    biome: BiomeDefinition,
  ): Promise<boolean> {
    const needed = new Set<string>();
    const seenStates = new Set<string>();
    const collector: TextureAtlasProvider = {
      getTextureAtlas: () => this.getTextureAtlas(),
      getTextureUV: (id: Identifier) => {
        needed.add(id.toString());
        return this.worldAtlas.missingUv;
      },
      getPixelSize: () => this.getPixelSize(),
    };

    for (const state of states) {
      const key = canonicalBlockStateKey(state);
      if (seenStates.has(key)) continue;
      seenStates.add(key);
      this.buildBlockMesh(state, undefined, {}, biome, collector);
    }
    return this.ensureWorldTexturesLoaded(needed);
  }

  /** Collects and decodes all textures referenced by a set of block or item IDs into the item atlas. */
  async ensureItemsLoaded(itemOrBlockIds: Iterable<string>): Promise<boolean> {
    const needed = new Set<string>();
    const collector: ItemRendererResources = {
      getBlockModel: (id) => this.getBlockModel(id),
      getItemModel: (id) => this.getItemModel(id),
      getItemComponents: (id) => this.getItemComponents(id),
      getTextureAtlas: () => this.itemAtlasProvider.getTextureAtlas(),
      getTextureUV: (id: Identifier) => {
        needed.add(id.toString());
        return this.itemAtlas.missingUv;
      },
      getPixelSize: () => this.itemAtlasProvider.getPixelSize?.() ?? 1 / this.itemAtlas.width,
    };

    for (const rawId of itemOrBlockIds) {
      const itemId = resolveItemIdForBlock(rawId);
      try {
        const stack = new ItemStack(Identifier.parse(itemId), 1);
        ItemRenderer.getItemMesh(stack, collector, { display_context: 'gui' });
      } catch {
        // Ignore invalid item IDs during pre-collection
      }
    }

    return this.ensureItemTexturesLoaded(needed);
  }

  private ensureWorldTexturesLoaded(textureIds: Iterable<string>): Promise<boolean> {
    const ids = [...textureIds];
    const run = this.worldLoadChain.then(() => this.loadTexturesIntoAtlas(ids, 'world'));
    this.worldLoadChain = run.catch(() => false);
    return run;
  }

  private ensureItemTexturesLoaded(textureIds: Iterable<string>): Promise<boolean> {
    for (const raw of textureIds) {
      this.pendingItemIds.add(raw);
    }
    if (!this.itemFlushPromise) {
      this.itemFlushPromise = Promise.resolve().then(() => {
        const batch = [...this.pendingItemIds];
        this.pendingItemIds.clear();
        this.itemFlushPromise = null;
        if (batch.length === 0) return false;
        const run = this.itemLoadChain.then(() => this.loadTexturesIntoAtlas(batch, 'item'));
        this.itemLoadChain = run.catch(() => false);
        return run;
      });
    }
    return this.itemFlushPromise;
  }

  private async decodeMissingTextures(textureIds: Iterable<string>): Promise<string[]> {
    const validNormalized: string[] = [];
    const toDecode: Array<{ id: string; bytes: Uint8Array }> = [];
    const queued = new Set<string>();

    for (const raw of textureIds) {
      const id = normalizeBlockId(raw);
      if (this.decodedTextures.has(id)) {
        validNormalized.push(id);
        continue;
      }
      if (queued.has(id)) continue;
      const bytes = this.rawTextures.get(id);
      if (bytes) {
        queued.add(id);
        toDecode.push({ id, bytes });
      }
    }

    if (toDecode.length > 0) {
      const decoded = await Promise.all(
        toDecode.map(async ({ id, bytes }): Promise<DecodedTexture | null> => {
          try {
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            const blob = new Blob([copy.buffer], { type: 'image/png' });
            const bitmap = await createImageBitmap(blob);
            const isEntity = id.includes(':entity/');
            const isAnimatedStrip =
              (this.animatedTextures.has(id) || !isEntity) &&
              bitmap.height > bitmap.width &&
              bitmap.height % bitmap.width === 0;
            const w = bitmap.width;
            const h = isAnimatedStrip ? bitmap.width : bitmap.height;

            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(bitmap, 0, 0, w, h, 0, 0, w, h);
            bitmap.close();

            const alphaMode = analyzeCanvasAlpha(ctx, w, h);
            return { id, canvas, width: w, height: h, alphaMode };
          } catch {
            return null;
          }
        }),
      );

      for (const item of decoded) {
        if (item) {
          this.decodedTextures.set(item.id, item);
          validNormalized.push(item.id);
        }
      }
    }

    return validNormalized;
  }

  private async loadTexturesIntoAtlas(
    textureIds: Iterable<string>,
    target: 'world' | 'item',
  ): Promise<boolean> {
    const availableIds = await this.decodeMissingTextures(textureIds);
    const atlas = target === 'world' ? this.worldAtlas : this.itemAtlas;

    let added = false;
    for (const id of availableIds) {
      if (!atlas.decodedIds.has(id) && this.decodedTextures.has(id)) {
        atlas.decodedIds.add(id);
        added = true;
      }
    }

    if (added) {
      this.rebuildAtlasState(atlas);
      if (target === 'world') {
        this.faceProfileCache.clear();
        this.blockMeshCache.clear();
        this.worldVersionCounter++;
      } else {
        this.itemVersionCounter++;
      }
    }
    return added;
  }

  private rebuildAtlasState(state: AtlasState): void {
    const pad = 1;
    const entries: DecodedTexture[] = [];
    for (const id of state.decodedIds) {
      const tex = this.decodedTextures.get(id);
      if (tex) entries.push(tex);
    }
    entries.sort((a, b) => b.height - a.height || b.width - a.width || a.id.localeCompare(b.id));

    const totalArea =
      (MISSING_TEXTURE_SIZE + pad * 2) ** 2 +
      entries.reduce((acc, e) => acc + (e.width + pad * 2) * (e.height + pad * 2), 0);

    let size = nextPowerOfTwo(Math.max(64, Math.ceil(Math.sqrt(totalArea * 1.25))));
    let placed: Array<{ item: DecodedTexture | null; x: number; y: number; w: number; h: number }> = [];

    while (size <= 4096) {
      placed = [];
      let cursorX = 0;
      let cursorY = 0;
      let rowH = 0;
      let fits = true;

      const placeRect = (item: DecodedTexture | null, w: number, h: number): boolean => {
        const bw = w + pad * 2;
        const bh = h + pad * 2;
        if (cursorX + bw > size) {
          cursorX = 0;
          cursorY += rowH;
          rowH = 0;
        }
        if (cursorY + bh > size) return false;
        placed.push({ item, x: cursorX + pad, y: cursorY + pad, w, h });
        cursorX += bw;
        rowH = Math.max(rowH, bh);
        return true;
      };

      placeRect(null, MISSING_TEXTURE_SIZE, MISSING_TEXTURE_SIZE);
      for (const e of entries) {
        if (!placeRect(e, e.width, e.height)) {
          fits = false;
          break;
        }
      }

      if (fits || size === 4096) break;
      size *= 2;
    }

    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = size;
    nextCanvas.height = size;
    const ctx = nextCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;

    state.width = size;
    state.height = size;
    state.canvas = nextCanvas;
    state.entries.clear();

    for (const p of placed) {
      const uv: UV = [p.x / size, p.y / size, (p.x + p.w) / size, (p.y + p.h) / size];
      if (!p.item) {
        drawMissingTexture(ctx, p.x, p.y, p.w);
        state.missingUv = uv;
        state.entries.set(MISSING_TEXTURE_ID, { uv, alphaMode: 'opaque' });
      } else {
        ctx.drawImage(p.item.canvas, p.x, p.y);
        if (p.w > 0 && p.h > 0) {
          ctx.drawImage(p.item.canvas, 0, 0, p.w, 1, p.x, p.y - 1, p.w, 1);
          ctx.drawImage(p.item.canvas, 0, p.h - 1, p.w, 1, p.x, p.y + p.h, p.w, 1);
          ctx.drawImage(p.item.canvas, 0, 0, 1, p.h, p.x - 1, p.y, 1, p.h);
          ctx.drawImage(p.item.canvas, p.w - 1, 0, 1, p.h, p.x + p.w, p.y, 1, p.h);
        }
        state.entries.set(p.item.id, { uv, alphaMode: p.item.alphaMode });
      }
    }

    const oldTex = state.texture;
    const nextTex = createAtlasTexture(nextCanvas);
    this.textureRefCounts.set(nextTex, 1);
    state.texture = nextTex;
    this.releaseAtlasTexture(oldTex);
  }

  dispose(): void {
    this.releaseAtlasTexture(this.worldAtlas.texture);
    this.releaseAtlasTexture(this.itemAtlas.texture);
    this.blockMeshCache.clear();
    this.faceProfileCache.clear();
  }
}
