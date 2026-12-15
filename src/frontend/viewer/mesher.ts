/** Builds merged Three.js scene geometry from schematic voxels using Deepslate models and voxel AO. */

import * as THREE from 'three';
import { Direction, type Cull } from 'deepslate';
import { getBlockLuminance, isAirBlock, normalizeBlockId, stripNamespace } from '../../common/minecraftData';
import type { NbtCompound } from '../../common/nbtParser';
import {
  evaluateBlockOnlyPredicate,
  type BlockTagRegistry,
  type ParsedSearchQuery,
} from '../../common/searchDsl';
import type {
  BiomeDefinition,
  BlockState,
  LayerSliceState,
  SchematicData,
  SliceAxis,
} from '../../common/types';
import {
  canonicalBlockStateKey,
  extractCachedBlockMesh,
  hexToRgbTuple,
  rectsContainAll,
  rectsOverlapBounds,
  type BlockFaceProfile,
  type CachedBlockMesh,
  type Rect2D,
  type ResourcePackManager,
  type TextureAlphaMode,
} from './resourcePack';
import { buildMergedSignTextOverlays, type SignOverlayPlacement } from './specialBlockEntities';

export interface PickableBlock {
  x: number;
  y: number;
  z: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  regionName: string;
  state: BlockState;
  blockEntity?: NbtCompound;
  isFullOpaque?: boolean;
  isBanner?: boolean;
  stateKey?: string;
}

export interface MesherBuildOptions {
  schematic: SchematicData;
  visibleRegions: Record<string, boolean>;
  hiddenBlockIds: Set<string>;
  layerState: LayerSliceState;
  searchQuery: ParsedSearchQuery;
  blockTags: BlockTagRegistry;
  nonSearchOpacity: number;
  ghostLayerOpacity: number;
  searchHighlightOpacity: number;
  ambientOcclusionStrength: number;
  biome: BiomeDefinition;
  resourcePack: ResourcePackManager;
  glowingBoost?: number;
}

export interface BuiltSchematicScene {
  group: THREE.Group;
  pickableMap: Map<string, PickableBlock>;
  isExploded: boolean;
  worldAtlasVersion: number;
  visibleBlockCount: number;
  matchingSearchCount: number;
  boundingBox: THREE.Box3;
  pickBlock: (ray: THREE.Ray) => PickableBlock | null;
  updateOpacities: (
    nonSearchOpacity: number,
    ghostLayerOpacity: number,
    searchHighlightOpacity: number,
  ) => void;
  dispose: () => void;
}

class Float32Builder {
  data: Float32Array;
  length = 0;

  constructor(initialCapacity = 1024) {
    this.data = new Float32Array(initialCapacity);
  }

  ensure(extra: number): void {
    const required = this.length + extra;
    if (required <= this.data.length) return;
    let nextCap = this.data.length * 2;
    while (nextCap < required) nextCap *= 2;
    const next = new Float32Array(nextCap);
    next.set(this.data.subarray(0, this.length));
    this.data = next;
  }

  toBufferAttribute(itemSize: number): THREE.BufferAttribute {
    return new THREE.BufferAttribute(this.data.slice(0, this.length), itemSize);
  }
}

class Uint32Builder {
  data: Uint32Array;
  length = 0;

  constructor(initialCapacity = 1024) {
    this.data = new Uint32Array(initialCapacity);
  }

  ensure(extra: number): void {
    const required = this.length + extra;
    if (required <= this.data.length) return;
    let nextCap = this.data.length * 2;
    while (nextCap < required) nextCap *= 2;
    const next = new Uint32Array(nextCap);
    next.set(this.data.subarray(0, this.length));
    this.data = next;
  }

  toIndexAttribute(vertexCount: number): THREE.BufferAttribute {
    if (vertexCount <= 65535) {
      const out = new Uint16Array(this.length);
      for (let i = 0; i < this.length; i++) out[i] = this.data[i];
      return new THREE.BufferAttribute(out, 1);
    }
    return new THREE.BufferAttribute(this.data.slice(0, this.length), 1);
  }
}

interface QuadStream {
  positions: Float32Builder;
  normals: Float32Builder;
  uvs: Float32Builder;
  colors: Float32Builder;
  indices: Uint32Builder;
}

function createQuadStream(): QuadStream {
  return {
    positions: new Float32Builder(1536),
    normals: new Float32Builder(1536),
    uvs: new Float32Builder(1024),
    colors: new Float32Builder(1536),
    indices: new Uint32Builder(768),
  };
}

type RenderBucket =
  | 'solid'
  | 'solidEmissive'
  | 'cutout'
  | 'cutoutEmissive'
  | 'translucent'
  | 'faded'
  | 'ghost';

interface PaletteMeta {
  isAir: boolean;
  normId: string;
  stateKey: string;
  hidden: boolean;
  matchesSearch: boolean;
  faceProfile: BlockFaceProfile;
  isFullOpaque: boolean;
  isFluid: boolean;
  isWaterlogged: boolean;
  isEmissive: boolean;
  isBanner: boolean;
  isSign: boolean;
}

interface ActiveVoxel {
  state: BlockState;
  meta: PaletteMeta;
  regionName: string;
  blockEntity?: NbtCompound;
  inLayer: boolean;
  matchesSearch: boolean;
}

const CHUNK_SIZE = 32;

function inLayerRange(
  coord: number,
  axis: SliceAxis,
  layerState: LayerSliceState,
  searchQuery: ParsedSearchQuery,
): boolean {
  const override = searchQuery.layerOverrides[axis];
  if (override) {
    return coord >= override.min && coord <= override.max;
  }
  const hasAnyOverride = Object.keys(searchQuery.layerOverrides).length > 0;
  if (hasAnyOverride) return true;
  if (!layerState.enabled || layerState.axis !== axis) return true;
  if (layerState.mode === 'single') return coord === layerState.single;
  return coord >= layerState.rangeMin && coord <= layerState.rangeMax;
}

const AXES_X = [1, -1, 0, 0, 0, 0];
const AXES_Y = [0, 0, 1, -1, 0, 0];
const AXES_Z = [0, 0, 0, 0, 1, -1];

function computeVertexAo(
  lx: number,
  ly: number,
  lz: number,
  nx: number,
  ny: number,
  nz: number,
  vx: number,
  vy: number,
  vz: number,
  opaqueMask: Uint8Array,
  sx: number,
  sy: number,
  sz: number,
  aoStrength: number,
): number {
  let bestAxis = 0;
  let bestDot = -2;
  for (let i = 0; i < 6; i++) {
    const d = nx * AXES_X[i] + ny * AXES_Y[i] + nz * AXES_Z[i];
    if (d > bestDot) {
      bestDot = d;
      bestAxis = i;
    }
  }
  const anx = AXES_X[bestAxis];
  const any = AXES_Y[bestAxis];
  const anz = AXES_Z[bestAxis];

  const dx = lx - 0.5;
  const dy = ly - 0.5;
  const dz = lz - 0.5;
  const alongNormal = dx * anx + dy * any + dz * anz;
  const stepN = alongNormal > 0.35 ? 1 : 0;
  const bx = vx + anx * stepN;
  const by = vy + any * stepN;
  const bz = vz + anz * stepN;

  let t1x = 0, t1y = 0, t1z = 0;
  let t2x = 0, t2y = 0, t2z = 0;
  if (anx !== 0) {
    t1y = dy >= 0 ? 1 : -1;
    t2z = dz >= 0 ? 1 : -1;
  } else if (any !== 0) {
    t1x = dx >= 0 ? 1 : -1;
    t2z = dz >= 0 ? 1 : -1;
  } else {
    t1x = dx >= 0 ? 1 : -1;
    t2y = dy >= 0 ? 1 : -1;
  }

  const checkOcc = (cx: number, cy: number, cz: number): number => {
    if (cx < 0 || cy < 0 || cz < 0 || cx >= sx || cy >= sy || cz >= sz) return 0;
    return opaqueMask[cx + cz * sx + cy * sx * sz];
  };

  const s1 = checkOcc(bx + t1x, by + t1y, bz + t1z);
  const s2 = checkOcc(bx + t2x, by + t2y, bz + t2z);
  const corner = checkOcc(bx + t1x + t2x, by + t1y + t2y, bz + t1z + t2z);
  const occ = s1 && s2 ? 3 : s1 + s2 + corner;

  return 1 - (occ / 3) * 0.72 * aoStrength;
}

function appendHighlightVoxel(
  pos: Float32Builder,
  idx: Uint32Builder,
  edgePos: Float32Builder,
  px: number,
  py: number,
  pz: number,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  exploded: boolean,
  highlightMask: Uint8Array,
): void {
  const e = 0.015;
  const x0 = px - e;
  const y0 = py - e;
  const z0 = pz - e;
  const x1 = px + 1 + e;
  const y1 = py + 1 + e;
  const z1 = pz + 1 + e;

  const isHl = (nx: number, ny: number, nz: number): boolean => {
    if (exploded) return false;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= sx || ny >= sy || nz >= sz) return false;
    return highlightMask[nx + nz * sx + ny * sx * sz] === 1;
  };

  const nPosZ = isHl(x, y, z + 1);
  const nNegZ = isHl(x, y, z - 1);
  const nPosY = isHl(x, y + 1, z);
  const nNegY = isHl(x, y - 1, z);
  const nPosX = isHl(x + 1, y, z);
  const nNegX = isHl(x - 1, y, z);

  const emitFace = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
  ) => {
    const base = pos.length / 3;
    pos.ensure(12);
    idx.ensure(6);
    const p = pos.data;
    let pl = pos.length;
    p[pl++] = ax; p[pl++] = ay; p[pl++] = az;
    p[pl++] = bx; p[pl++] = by; p[pl++] = bz;
    p[pl++] = cx; p[pl++] = cy; p[pl++] = cz;
    p[pl++] = dx; p[pl++] = dy; p[pl++] = dz;
    pos.length = pl;

    const id = idx.data;
    let il = idx.length;
    id[il++] = base; id[il++] = base + 1; id[il++] = base + 2;
    id[il++] = base; id[il++] = base + 2; id[il++] = base + 3;
    idx.length = il;
  };

  if (!nPosZ) emitFace(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
  if (!nNegZ) emitFace(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0);
  if (!nPosY) emitFace(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0);
  if (!nNegY) emitFace(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
  if (!nPosX) emitFace(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1);
  if (!nNegX) emitFace(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0);

  const emitEdge = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
  ) => {
    edgePos.ensure(6);
    const ep = edgePos.data;
    let el = edgePos.length;
    ep[el++] = ax; ep[el++] = ay; ep[el++] = az;
    ep[el++] = bx; ep[el++] = by; ep[el++] = bz;
    edgePos.length = el;
  };

  const keepEdge = (f1: boolean, f2: boolean, diag: boolean): boolean =>
    exploded || (!f1 && !f2) || (f1 && f2 && !diag);

  if (keepEdge(nNegY, nNegZ, isHl(x, y - 1, z - 1))) emitEdge(x0, y0, z0, x1, y0, z0);
  if (keepEdge(nNegY, nPosZ, isHl(x, y - 1, z + 1))) emitEdge(x0, y0, z1, x1, y0, z1);
  if (keepEdge(nPosY, nNegZ, isHl(x, y + 1, z - 1))) emitEdge(x0, y1, z0, x1, y1, z0);
  if (keepEdge(nPosY, nPosZ, isHl(x, y + 1, z + 1))) emitEdge(x0, y1, z1, x1, y1, z1);

  if (keepEdge(nNegX, nNegZ, isHl(x - 1, y, z - 1))) emitEdge(x0, y0, z0, x0, y1, z0);
  if (keepEdge(nPosX, nNegZ, isHl(x + 1, y, z - 1))) emitEdge(x1, y0, z0, x1, y1, z0);
  if (keepEdge(nNegX, nPosZ, isHl(x - 1, y, z + 1))) emitEdge(x0, y0, z1, x0, y1, z1);
  if (keepEdge(nPosX, nPosZ, isHl(x + 1, y, z + 1))) emitEdge(x1, y0, z1, x1, y1, z1);

  if (keepEdge(nNegX, nNegY, isHl(x - 1, y - 1, z))) emitEdge(x0, y0, z0, x0, y0, z1);
  if (keepEdge(nPosX, nNegY, isHl(x + 1, y - 1, z))) emitEdge(x1, y0, z0, x1, y0, z1);
  if (keepEdge(nNegX, nPosY, isHl(x - 1, y + 1, z))) emitEdge(x0, y1, z0, x0, y1, z1);
  if (keepEdge(nPosX, nPosY, isHl(x + 1, y + 1, z))) emitEdge(x1, y1, z0, x1, y1, z1);
}

const _hitTarget = new THREE.Vector3();

function rayIntersectsTri(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): number {
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det > -1e-7 && det < 1e-7) return -1;
  const invDet = 1 / det;
  const tx = ox - ax, ty = oy - ay, tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < 0 || u + v > 1) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 0 ? t : -1;
}

function rayHitsCachedBlock(
  ray: THREE.Ray,
  vx: number,
  vy: number,
  vz: number,
  cached: CachedBlockMesh,
): boolean {
  const ox = ray.origin.x - vx;
  const oy = ray.origin.y - vy;
  const oz = ray.origin.z - vz;
  const dx = ray.direction.x;
  const dy = ray.direction.y;
  const dz = ray.direction.z;
  const pos = cached.positions;

  for (let qi = 0; qi < cached.quadCount; qi++) {
    const b = qi * 12;
    const t1 = rayIntersectsTri(
      ox, oy, oz, dx, dy, dz,
      pos[b], pos[b + 1], pos[b + 2],
      pos[b + 3], pos[b + 4], pos[b + 5],
      pos[b + 6], pos[b + 7], pos[b + 8],
    );
    if (t1 >= 0) return true;
    const t2 = rayIntersectsTri(
      ox, oy, oz, dx, dy, dz,
      pos[b], pos[b + 1], pos[b + 2],
      pos[b + 6], pos[b + 7], pos[b + 8],
      pos[b + 9], pos[b + 10], pos[b + 11],
    );
    if (t2 >= 0) return true;
  }
  return false;
}


const NON_BLOCKING_FLUID_SHORTS = new Set([
  'air',
  'cave_air',
  'void_air',
  'torch',
  'wall_torch',
  'soul_torch',
  'soul_wall_torch',
  'redstone_torch',
  'redstone_wall_torch',
  'redstone_wire',
  'rail',
  'powered_rail',
  'detector_rail',
  'activator_rail',
  'lever',
  'cobweb',
  'string',
  'tripwire',
  'tripwire_hook',
  'ladder',
  'scaffolding',
  'fire',
  'soul_fire',
  'snow',
  'grass',
  'short_grass',
  'tall_grass',
  'fern',
  'large_fern',
  'dead_bush',
  'seagrass',
  'tall_seagrass',
  'kelp',
  'kelp_plant',
  'dandelion',
  'poppy',
  'blue_orchid',
  'allium',
  'azure_bluet',
  'red_tulip',
  'orange_tulip',
  'white_tulip',
  'pink_tulip',
  'oxeye_daisy',
  'cornflower',
  'lily_of_the_valley',
  'wither_rose',
  'sunflower',
  'lilac',
  'rose_bush',
  'peony',
  'vine',
  'glow_lichen',
  'sugar_cane',
  'wheat',
  'carrots',
  'potatoes',
  'beetroots',
  'sweet_berry_bush',
  'nether_wart',
  'bamboo',
  'hanging_roots',
  'moss_carpet',
  'pink_petals',
  'lily_pad',
]);

function isNonBlockingForFluid(normId: string): boolean {
  const short = stripNamespace(normId);
  return (
    NON_BLOCKING_FLUID_SHORTS.has(short) ||
    short.endsWith('_sapling') ||
    short.endsWith('_button') ||
    short.endsWith('_pressure_plate') ||
    short.endsWith('_carpet')
  );
}

type FluidKind = 'water' | 'lava';

function getVoxelFluidKind(v: ActiveVoxel | undefined): FluidKind | null {
  if (!v) return null;
  if (v.meta.normId === 'minecraft:water' || v.meta.isWaterlogged) return 'water';
  if (v.meta.normId === 'minecraft:lava') return 'lava';
  return null;
}

function getVoxelFluidOwnHeight(v: ActiveVoxel): number {
  if (v.meta.isWaterlogged) return 8 / 9;
  const level = parseInt(v.state.properties?.level ?? '0', 10) || 0;
  const clamped = level & 15;
  const amount = clamped >= 8 ? 8 : Math.max(1, 8 - clamped);
  return amount / 9;
}

function getFluidCornerHeight(
  kind: FluidKind,
  cx: number,
  y: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  voxels: Array<ActiveVoxel | undefined>,
  exploded: boolean,
  fallbackHeight: number,
): number {
  if (exploded) return fallbackHeight;
  let sum = 0;
  let weight = 0;
  for (let dz = -1; dz <= 0; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= sz) continue;
    for (let dx = -1; dx <= 0; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= sx) continue;
      if (y + 1 < sy) {
        const above = voxels[nx + nz * sx + (y + 1) * sx * sz];
        if (getVoxelFluidKind(above) === kind) {
          return 1;
        }
      }
      const cell = voxels[nx + nz * sx + y * sx * sz];
      if (!cell) {
        weight += 1;
        continue;
      }
      if (getVoxelFluidKind(cell) === kind) {
        const h = getVoxelFluidOwnHeight(cell);
        if (h >= 0.8) {
          sum += h * 10;
          weight += 10;
        } else {
          sum += h;
          weight += 1;
        }
      } else if (!isNonBlockingForFluid(cell.meta.normId)) {
        weight += 1;
      }
    }
  }
  return weight > 0 ? sum / weight : fallbackHeight;
}

function buildSlopedFluidCachedMesh(
  kind: FluidKind,
  voxel: ActiveVoxel,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  voxels: Array<ActiveVoxel | undefined>,
  exploded: boolean,
  cull: Cull,
  biome: BiomeDefinition,
  resourcePack: ResourcePackManager,
): CachedBlockMesh {
  const ownH = getVoxelFluidOwnHeight(voxel);
  const hNW = getFluidCornerHeight(kind, x, y, z, sx, sy, sz, voxels, exploded, ownH);
  const hNE = getFluidCornerHeight(kind, x + 1, y, z, sx, sy, sz, voxels, exploded, ownH);
  const hSE = getFluidCornerHeight(kind, x + 1, y, z + 1, sx, sy, sz, voxels, exploded, ownH);
  const hSW = getFluidCornerHeight(kind, x, y, z + 1, sx, sy, sz, voxels, exploded, ownH);

  const stillInfo = resourcePack.getAtlasUvAndAlpha('minecraft:block/' + kind + '_still');
  const flowInfo = resourcePack.getAtlasUvAndAlpha('minecraft:block/' + kind + '_flow');
  const alphaMode: TextureAlphaMode = kind === 'water' ? 'translucent' : stillInfo.alphaMode;
  const tint = kind === 'water' ? hexToRgbTuple(biome.waterColor) : ([1, 1, 1] as [number, number, number]);

  const quads: Array<{
    pos: [number, number, number, number, number, number, number, number, number, number, number, number];
    uv: [number, number, number, number, number, number, number, number];
    norm: [number, number, number];
  }> = [];

  const [su0, sv0, su1, sv1] = stillInfo.uv;
  const [fu0, fv0, fu1, fv1] = flowInfo.uv;
  const flowHalfU = fu0 + (fu1 - fu0) * 0.5;
  const flowHalfV = fv0 + (fv1 - fv0) * 0.5;

  if (!cull.up) {
    const flowX = hNW + hSW - (hNE + hSE);
    const flowZ = hNW + hNE - (hSW + hSE);
    const isSloped = flowX * flowX + flowZ * flowZ > 1e-6;

    const e1x = 0, e1y = hSW - hNW, e1z = 1;
    const e2x = 1, e2y = hSE - hNW, e2z = 1;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz) || 1;

    const corners: Array<[number, number, number]> =
      hNW + hSE < hNE + hSW
        ? [
            [0, hNW, 0],
            [0, hSW, 1],
            [1, hSE, 1],
            [1, hNE, 0],
          ]
        : [
            [1, hNE, 0],
            [0, hNW, 0],
            [0, hSW, 1],
            [1, hSE, 1],
          ];

    let uvCoords: [number, number, number, number, number, number, number, number];
    if (!isSloped) {
      uvCoords = [
        su0 + corners[0][0] * (su1 - su0),
        sv0 + corners[0][2] * (sv1 - sv0),
        su0 + corners[1][0] * (su1 - su0),
        sv0 + corners[1][2] * (sv1 - sv0),
        su0 + corners[2][0] * (su1 - su0),
        sv0 + corners[2][2] * (sv1 - sv0),
        su0 + corners[3][0] * (su1 - su0),
        sv0 + corners[3][2] * (sv1 - sv0),
      ];
    } else {
      const angle = Math.atan2(flowZ, flowX) - Math.PI * 0.5;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const cu = (fu0 + fu1) * 0.5;
      const cv = (fv0 + fv1) * 0.5;
      const spanU = (fu1 - fu0) * 0.5;
      const spanV = (fv1 - fv0) * 0.5;
      const mapCorner = (lx: number, lz: number): [number, number] => {
        const dx = lx - 0.5;
        const dz = lz - 0.5;
        return [
          cu + (dx * cosA - dz * sinA) * spanU,
          cv + (dx * sinA + dz * cosA) * spanV,
        ];
      };
      const uv0 = mapCorner(corners[0][0], corners[0][2]);
      const uv1 = mapCorner(corners[1][0], corners[1][2]);
      const uv2 = mapCorner(corners[2][0], corners[2][2]);
      const uv3 = mapCorner(corners[3][0], corners[3][2]);
      uvCoords = [uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1], uv3[0], uv3[1]];
    }

    quads.push({
      pos: [
        corners[0][0], corners[0][1], corners[0][2],
        corners[1][0], corners[1][1], corners[1][2],
        corners[2][0], corners[2][1], corners[2][2],
        corners[3][0], corners[3][1], corners[3][2],
      ],
      uv: uvCoords,
      norm: [nx / nLen, ny / nLen, nz / nLen],
    });
  }

  if (!cull.down) {
    quads.push({
      pos: [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1],
      uv: [su0, sv0, su1, sv0, su1, sv1, su0, sv1],
      norm: [0, -1, 0],
    });
  }

  const pushSide = (
    x0: number, z0: number, h0: number,
    x1: number, z1: number, h1: number,
    nx: number, nz: number,
  ) => {
    if (h0 <= 0.001 && h1 <= 0.001) return;
    const vTop0 = fv0 + (1 - h0) * (flowHalfV - fv0);
    const vTop1 = fv0 + (1 - h1) * (flowHalfV - fv0);
    quads.push({
      pos: [x0, 0, z0, x1, 0, z1, x1, h1, z1, x0, h0, z0],
      uv: [fu0, flowHalfV, flowHalfU, flowHalfV, flowHalfU, vTop1, fu0, vTop0],
      norm: [nx, 0, nz],
    });
  };

  if (!cull.south) pushSide(0, 1, hSW, 1, 1, hSE, 0, 1);
  if (!cull.north) pushSide(1, 0, hNE, 0, 0, hNW, 0, -1);
  if (!cull.east) pushSide(1, 1, hSE, 1, 0, hNE, 1, 0);
  if (!cull.west) pushSide(0, 0, hNW, 0, 1, hSW, -1, 0);

  const quadCount = quads.length;
  const positions = new Float32Array(quadCount * 12);
  const normals = new Float32Array(quadCount * 3);
  const uvs = new Float32Array(quadCount * 8);
  const colors = new Float32Array(quadCount * 12);
  const alphaModes: TextureAlphaMode[] = new Array(quadCount);

  for (let qi = 0; qi < quadCount; qi++) {
    const q = quads[qi];
    positions.set(q.pos, qi * 12);
    normals.set(q.norm, qi * 3);
    uvs.set(q.uv, qi * 8);
    alphaModes[qi] = alphaMode;
    const cBase = qi * 12;
    for (let vi = 0; vi < 4; vi++) {
      colors[cBase + vi * 3] = tint[0];
      colors[cBase + vi * 3 + 1] = tint[1];
      colors[cBase + vi * 3 + 2] = tint[2];
    }
  }

  return { quadCount, positions, normals, uvs, colors, alphaModes };
}

export function buildSchematicMeshes(options: MesherBuildOptions): BuiltSchematicScene {
  const {
    schematic,
    visibleRegions,
    hiddenBlockIds,
    layerState,
    searchQuery,
    blockTags,
    nonSearchOpacity,
    ghostLayerOpacity,
    searchHighlightOpacity,
    ambientOcclusionStrength,
    biome,
    resourcePack,
    glowingBoost = 0,
  } = options;

  const sx = schematic.size.x;
  const sy = schematic.size.y;
  const sz = schematic.size.z;
  const volume = sx * sy * sz;

  const voxels: Array<ActiveVoxel | undefined> = new Array(volume);
  const opaqueMask = new Uint8Array(volume);
  const pickableMap = new Map<string, PickableBlock>();
  const pickableGrid: Array<PickableBlock | undefined> = new Array(volume);

  const hasBlockSearch = searchQuery.hasBlockFilter && !searchQuery.error;
  const minX = schematic.minCoord.x;
  const minY = schematic.minCoord.y;
  const minZ = schematic.minCoord.z;

  const explodeAxis: SliceAxis = layerState.axis;
  const exploded = layerState.enabled && layerState.exploded;
  const showGhost =
    layerState.enabled &&
    layerState.ghostOtherLayers &&
    Object.keys(searchQuery.layerOverrides).length === 0;

  let visibleBlockCount = 0;
  let matchingSearchCount = 0;

  const emptyProfile = resourcePack.getBlockFaceProfile({ name: 'minecraft:air' });

  for (const reg of schematic.regions) {
    if (visibleRegions[reg.id] === false) continue;

    const paletteMeta: PaletteMeta[] = reg.palette.map((state) => {
      if (!state || isAirBlock(state.name)) {
        return {
          isAir: true,
          normId: 'minecraft:air',
          stateKey: 'minecraft:air',
          hidden: true,
          matchesSearch: false,
          faceProfile: emptyProfile,
          isFullOpaque: false,
          isFluid: false,
          isWaterlogged: false,
          isEmissive: false,
          isBanner: false,
          isSign: false,
        };
      }
      const normId = normalizeBlockId(state.name);
      const hidden = hiddenBlockIds.has(normId);
      const matchesSearch =
        !hasBlockSearch || evaluateBlockOnlyPredicate(searchQuery.ast, normId, blockTags);
      const faceProfile = hidden ? emptyProfile : resourcePack.getBlockFaceProfile(state);
      const short = stripNamespace(normId);
      const isBanner = short.endsWith('_banner');
      const isSign = short.endsWith('_sign') || short.endsWith('_hanging_sign');
      return {
        isAir: false,
        normId,
        stateKey: canonicalBlockStateKey(state),
        hidden,
        matchesSearch,
        faceProfile,
        isFullOpaque: faceProfile.isFullOpaque,
        isFluid: faceProfile.isFluid,
        isWaterlogged: faceProfile.isWaterlogged,
        isEmissive: getBlockLuminance(normId, state.properties) > 0,
        isBanner,
        isSign,
      };
    });

    const rx = reg.size.x;
    const ry = reg.size.y;
    const rz = reg.size.z;
    const ox = reg.position.x - minX;
    const oy = reg.position.y - minY;
    const oz = reg.position.z - minZ;

    for (let y = 0; y < ry; y++) {
      const gy = oy + y;
      const inY = inLayerRange(gy, 'y', layerState, searchQuery);
      for (let z = 0; z < rz; z++) {
        const gz = oz + z;
        const inZ = inLayerRange(gz, 'z', layerState, searchQuery);
        for (let x = 0; x < rx; x++) {
          const idx = x + z * rx + y * rx * rz;
          const pIdx = reg.blocks[idx];
          const meta = paletteMeta[pIdx];
          if (!meta || meta.isAir || meta.hidden) continue;

          const gx = ox + x;
          const inX = inLayerRange(gx, 'x', layerState, searchQuery);
          const inLayer = inX && inY && inZ;
          if (!inLayer && !showGhost) continue;

          if (inLayer) {
            visibleBlockCount++;
            if (hasBlockSearch && meta.matchesSearch) matchingSearchCount++;
          }

          if (inLayer && hasBlockSearch && !meta.matchesSearch && nonSearchOpacity <= 0.005) {
            continue;
          }

          const gIdx = gx + gz * sx + gy * sx * sz;
          const state = reg.palette[pIdx];
          const blockEntity = reg.blockEntities?.[`${x},${y},${z}`];

          voxels[gIdx] = {
            state,
            meta,
            regionName: reg.name,
            blockEntity,
            inLayer,
            matchesSearch: meta.matchesSearch,
          };

          if (inLayer && meta.matchesSearch && meta.isFullOpaque) {
            opaqueMask[gIdx] = 1;
          }

          if (inLayer) {
            const ex = exploded && explodeAxis === 'x' ? gx : 0;
            const ey = exploded && explodeAxis === 'y' ? gy : 0;
            const ez = exploded && explodeAxis === 'z' ? gz : 0;
            const wx = gx + ex;
            const wy = gy + ey;
            const wz = gz + ez;
            const pickEntry: PickableBlock = {
              x: gx + minX,
              y: gy + minY,
              z: gz + minZ,
              worldX: wx,
              worldY: wy,
              worldZ: wz,
              regionName: reg.name,
              state,
              blockEntity,
              isFullOpaque: meta.isFullOpaque,
              isBanner: meta.isBanner,
              stateKey: meta.stateKey,
            };
            pickableMap.set(`${wx},${wy},${wz}`, pickEntry);
            if (!exploded) {
              pickableGrid[gIdx] = pickEntry;
            }
          }
        }
      }
    }
  }

  const FULL_FACE: Rect2D[] = [[0, 0, 16, 16]];
  const OPPOSITE_DIR: Record<Direction, Direction> = {
    [Direction.UP]: Direction.DOWN,
    [Direction.DOWN]: Direction.UP,
    [Direction.NORTH]: Direction.SOUTH,
    [Direction.SOUTH]: Direction.NORTH,
    [Direction.EAST]: Direction.WEST,
    [Direction.WEST]: Direction.EAST,
  };

  const getValidNeighbor = (
    self: ActiveVoxel,
    nx: number,
    ny: number,
    nz: number,
  ): ActiveVoxel | null => {
    if (exploded) return null;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= sx || ny >= sy || nz >= sz) return null;
    const neighbor = voxels[nx + nz * sx + ny * sx * sz];
    if (!neighbor) return null;
    if (neighbor.inLayer !== self.inLayer || neighbor.matchesSearch !== self.matchesSearch) {
      return null;
    }
    return neighbor;
  };

  const shouldCullLiquidFace = (
    self: ActiveVoxel,
    nx: number,
    ny: number,
    nz: number,
    dir: Direction,
  ): boolean => {
    const neighbor = getValidNeighbor(self, nx, ny, nz);
    if (!neighbor) return false;
    const opp = OPPOSITE_DIR[dir];
    if (neighbor.meta.isFullOpaque || rectsContainAll(neighbor.meta.faceProfile.opaqueRects[opp], FULL_FACE)) {
      return true;
    }
    if (self.meta.normId === 'minecraft:lava') {
      return neighbor.meta.normId === 'minecraft:lava';
    }
    return neighbor.meta.normId === 'minecraft:water' || neighbor.meta.isWaterlogged;
  };

  const shouldCullFace = (
    self: ActiveVoxel,
    nx: number,
    ny: number,
    nz: number,
    dir: Direction,
  ): boolean => {
    if (self.meta.isFluid) {
      return shouldCullLiquidFace(self, nx, ny, nz, dir);
    }
    const neighbor = getValidNeighbor(self, nx, ny, nz);
    if (!neighbor) return false;
    const cullRects = self.meta.faceProfile.cullableRects[dir];
    if (cullRects.length === 0) return false;
    const opp = OPPOSITE_DIR[dir];
    if (neighbor.meta.isFullOpaque || rectsContainAll(neighbor.meta.faceProfile.opaqueRects[opp], cullRects)) {
      return true;
    }
    return (
      self.meta.faceProfile.isSelfCulling &&
      neighbor.meta.normId === self.meta.normId &&
      rectsContainAll(neighbor.meta.faceProfile.selfCullRects[opp], cullRects)
    );
  };

  const chunksX = Math.max(1, Math.ceil(sx / CHUNK_SIZE));
  const chunksY = Math.max(1, Math.ceil(sy / CHUNK_SIZE));
  const chunksZ = Math.max(1, Math.ceil(sz / CHUNK_SIZE));
  const chunkCount = chunksX * chunksY * chunksZ;

  const chunkedBuckets: Record<
    'solid' | 'solidEmissive' | 'cutout' | 'cutoutEmissive',
    Array<QuadStream | undefined>
  > = {
    solid: new Array(chunkCount),
    solidEmissive: new Array(chunkCount),
    cutout: new Array(chunkCount),
    cutoutEmissive: new Array(chunkCount),
  };

  const singleBuckets: Record<'translucent' | 'faded' | 'ghost', QuadStream> = {
    translucent: createQuadStream(),
    faded: createQuadStream(),
    ghost: createQuadStream(),
  };

  const highlightMask = hasBlockSearch && searchHighlightOpacity > 0.01 ? new Uint8Array(volume) : null;
  const highlightList: Array<{ x: number; y: number; z: number; px: number; py: number; pz: number }> = [];
  const signPlacements: SignOverlayPlacement[] = [];

  const aoStrength = Math.max(0, Math.min(1, ambientOcclusionStrength));
  const BOUNDARY_FACE_INSET = 0.005;
  const BOUNDARY_TOL = 0.001;
  const getRawNeighbor = (nx: number, ny: number, nz: number): ActiveVoxel | null => {
    if (exploded) return null;
    if (nx < 0 || ny < 0 || nz < 0 || nx >= sx || ny >= sy || nz >= sz) return null;
    return voxels[nx + nz * sx + ny * sx * sz] ?? null;
  };

  for (let y = 0; y < sy; y++) {
    const cy = Math.min(chunksY - 1, y >> 5);
    for (let z = 0; z < sz; z++) {
      const cz = Math.min(chunksZ - 1, z >> 5);
      for (let x = 0; x < sx; x++) {
        const gIdx = x + z * sx + y * sx * sz;
        const voxel = voxels[gIdx];
        if (!voxel) continue;

        const cx = Math.min(chunksX - 1, x >> 5);
        const chunkIdx = cx + cz * chunksX + cy * chunksX * chunksZ;

        const cUp = shouldCullFace(voxel, x, y + 1, z, Direction.UP);
        const cDown = shouldCullFace(voxel, x, y - 1, z, Direction.DOWN);
        const cNorth = shouldCullFace(voxel, x, y, z - 1, Direction.NORTH);
        const cSouth = shouldCullFace(voxel, x, y, z + 1, Direction.SOUTH);
        const cEast = shouldCullFace(voxel, x + 1, y, z, Direction.EAST);
        const cWest = shouldCullFace(voxel, x - 1, y, z, Direction.WEST);

        const cullMask =
          (cUp ? 1 : 0) |
          (cDown ? 2 : 0) |
          (cNorth ? 4 : 0) |
          (cSouth ? 8 : 0) |
          (cEast ? 16 : 0) |
          (cWest ? 32 : 0);

        const cull: Cull = {
          up: cUp,
          down: cDown,
          north: cNorth,
          south: cSouth,
          east: cEast,
          west: cWest,
        };

        let liquidCull: Cull | undefined;
        let liquidCullMask = 0;
        if (voxel.meta.isWaterlogged) {
          const lUp = shouldCullLiquidFace(voxel, x, y + 1, z, Direction.UP);
          const lDown = shouldCullLiquidFace(voxel, x, y - 1, z, Direction.DOWN);
          const lNorth = shouldCullLiquidFace(voxel, x, y, z - 1, Direction.NORTH);
          const lSouth = shouldCullLiquidFace(voxel, x, y, z + 1, Direction.SOUTH);
          const lEast = shouldCullLiquidFace(voxel, x + 1, y, z, Direction.EAST);
          const lWest = shouldCullLiquidFace(voxel, x - 1, y, z, Direction.WEST);
          liquidCullMask =
            (lUp ? 1 : 0) |
            (lDown ? 2 : 0) |
            (lNorth ? 4 : 0) |
            (lSouth ? 8 : 0) |
            (lEast ? 16 : 0) |
            (lWest ? 32 : 0);
          liquidCull = {
            up: lUp,
            down: lDown,
            north: lNorth,
            south: lSouth,
            east: lEast,
            west: lWest,
          };
        }

        const ex = exploded && explodeAxis === 'x' ? x : 0;
        const ey = exploded && explodeAxis === 'y' ? y : 0;
        const ez = exploded && explodeAxis === 'z' ? z : 0;
        const px = x + ex;
        const py = y + ey;
        const pz = z + ez;

        if (highlightMask && voxel.inLayer && voxel.matchesSearch) {
          highlightMask[gIdx] = 1;
          highlightList.push({ x, y, z, px, py, pz });
        }

        if (voxel.inLayer && voxel.blockEntity && voxel.meta.isSign) {
          signPlacements.push({
            state: voxel.state,
            blockEntity: voxel.blockEntity,
            worldPos: [px, py, pz],
          });
        }

        let cachedMesh: CachedBlockMesh;
        if (voxel.meta.isFluid) {
          const fluidKind: FluidKind = voxel.meta.normId === 'minecraft:lava' ? 'lava' : 'water';
          cachedMesh = buildSlopedFluidCachedMesh(
            fluidKind,
            voxel,
            x,
            y,
            z,
            sx,
            sy,
            sz,
            voxels,
            exploded,
            cull,
            biome,
            resourcePack,
          );
        } else if (voxel.meta.isBanner && voxel.blockEntity) {
          const built = resourcePack.buildBlockMesh(
            voxel.state,
            voxel.blockEntity,
            cull,
            biome,
            undefined,
            liquidCull,
          );
          cachedMesh = extractCachedBlockMesh(built.mesh, built.quadAlphaModes);
        } else {
          cachedMesh = resourcePack.getCachedBlockMesh(
            voxel.state,
            voxel.meta.stateKey,
            cullMask,
            liquidCullMask,
            biome,
            cull,
            liquidCull,
          );
        }

        if (cachedMesh.quadCount === 0) continue;

        const isGhost = !voxel.inLayer;
        const isFaded = voxel.inLayer && hasBlockSearch && !voxel.matchesSearch;
        const isEmissive = !isGhost && !isFaded && voxel.meta.isEmissive;
        const applyAo = !isGhost && !isFaded && !isEmissive && aoStrength > 0.001;

        const nbUp = getRawNeighbor(x, y + 1, z);
        const nbDown = getRawNeighbor(x, y - 1, z);
        const nbNorth = getRawNeighbor(x, y, z - 1);
        const nbSouth = getRawNeighbor(x, y, z + 1);
        const nbEast = getRawNeighbor(x + 1, y, z);
        const nbWest = getRawNeighbor(x - 1, y, z);

        const cPos = cachedMesh.positions;
        const cNorm = cachedMesh.normals;
        const cUv = cachedMesh.uvs;
        const cCol = cachedMesh.colors;
        const cAlphas = cachedMesh.alphaModes;

        for (let qi = 0; qi < cachedMesh.quadCount; qi++) {
          const alphaMode: TextureAlphaMode = cAlphas[qi];

          let bucketName: RenderBucket;
          if (isGhost) {
            bucketName = 'ghost';
          } else if (isFaded) {
            bucketName = 'faded';
          } else if (alphaMode === 'translucent') {
            bucketName = 'translucent';
          } else if (alphaMode === 'cutout') {
            bucketName = isEmissive ? 'cutoutEmissive' : 'cutout';
          } else {
            bucketName = isEmissive ? 'solidEmissive' : 'solid';
          }

          let stream: QuadStream;
          if (bucketName === 'translucent' || bucketName === 'faded' || bucketName === 'ghost') {
            stream = singleBuckets[bucketName];
          } else {
            const arr = chunkedBuckets[bucketName];
            let s = arr[chunkIdx];
            if (!s) {
              s = createQuadStream();
              arr[chunkIdx] = s;
            }
            stream = s;
          }

          const base = stream.positions.length / 3;
          stream.positions.ensure(12);
          stream.normals.ensure(12);
          stream.uvs.ensure(8);
          stream.colors.ensure(12);
          stream.indices.ensure(6);

          const pDst = stream.positions.data;
          const nDst = stream.normals.data;
          const uDst = stream.uvs.data;
          const cDst = stream.colors.data;
          let pl = stream.positions.length;
          let nl = stream.normals.length;
          let ul = stream.uvs.length;
          let cl = stream.colors.length;

          const nBase = qi * 3;
          const nx = cNorm[nBase];
          const ny = cNorm[nBase + 1];
          const nz = cNorm[nBase + 2];

          const qPBase = qi * 12;
          const qUBase = qi * 8;

          let faceOffsetX = 0;
          let faceOffsetY = 0;
          let faceOffsetZ = 0;
          if (!exploded && (alphaMode !== 'opaque' || isFaded || isGhost)) {
            const x0 = cPos[qPBase];
            const y0 = cPos[qPBase + 1];
            const z0 = cPos[qPBase + 2];
            const x1 = cPos[qPBase + 3];
            const y1 = cPos[qPBase + 4];
            const z1 = cPos[qPBase + 5];
            const x2 = cPos[qPBase + 6];
            const y2 = cPos[qPBase + 7];
            const z2 = cPos[qPBase + 8];
            const x3 = cPos[qPBase + 9];
            const y3 = cPos[qPBase + 10];
            const z3 = cPos[qPBase + 11];

            if (nx > 0.9 && nbEast) {
              if (x0 >= 1 - BOUNDARY_TOL && x1 >= 1 - BOUNDARY_TOL && x2 >= 1 - BOUNDARY_TOL && x3 >= 1 - BOUNDARY_TOL) {
                const u0 = Math.min(z0, z1, z2, z3) * 16;
                const u1 = Math.max(z0, z1, z2, z3) * 16;
                const v0 = Math.min(y0, y1, y2, y3) * 16;
                const v1 = Math.max(y0, y1, y2, y3) * 16;
                if (rectsOverlapBounds(nbEast.meta.faceProfile.boundaryRects[Direction.WEST], u0, v0, u1, v1)) {
                  faceOffsetX = -BOUNDARY_FACE_INSET;
                }
              }
            } else if (nx < -0.9 && nbWest) {
              if (x0 <= BOUNDARY_TOL && x1 <= BOUNDARY_TOL && x2 <= BOUNDARY_TOL && x3 <= BOUNDARY_TOL) {
                const u0 = Math.min(z0, z1, z2, z3) * 16;
                const u1 = Math.max(z0, z1, z2, z3) * 16;
                const v0 = Math.min(y0, y1, y2, y3) * 16;
                const v1 = Math.max(y0, y1, y2, y3) * 16;
                if (rectsOverlapBounds(nbWest.meta.faceProfile.boundaryRects[Direction.EAST], u0, v0, u1, v1)) {
                  faceOffsetX = BOUNDARY_FACE_INSET;
                }
              }
            } else if (ny > 0.9 && nbUp) {
              if (y0 >= 1 - BOUNDARY_TOL && y1 >= 1 - BOUNDARY_TOL && y2 >= 1 - BOUNDARY_TOL && y3 >= 1 - BOUNDARY_TOL) {
                const u0 = Math.min(x0, x1, x2, x3) * 16;
                const u1 = Math.max(x0, x1, x2, x3) * 16;
                const v0 = Math.min(z0, z1, z2, z3) * 16;
                const v1 = Math.max(z0, z1, z2, z3) * 16;
                if (rectsOverlapBounds(nbUp.meta.faceProfile.boundaryRects[Direction.DOWN], u0, v0, u1, v1)) {
                  faceOffsetY = -BOUNDARY_FACE_INSET;
                }
              }
            } else if (ny < -0.9 && nbDown) {
              if (y0 <= BOUNDARY_TOL && y1 <= BOUNDARY_TOL && y2 <= BOUNDARY_TOL && y3 <= BOUNDARY_TOL) {
                const u0 = Math.min(x0, x1, x2, x3) * 16;
                const u1 = Math.max(x0, x1, x2, x3) * 16;
                const v0 = Math.min(z0, z1, z2, z3) * 16;
                const v1 = Math.max(z0, z1, z2, z3) * 16;
                if (rectsOverlapBounds(nbDown.meta.faceProfile.boundaryRects[Direction.UP], u0, v0, u1, v1)) {
                  faceOffsetY = BOUNDARY_FACE_INSET;
                }
              }
            } else if (nz > 0.9 && nbSouth) {
              if (z0 >= 1 - BOUNDARY_TOL && z1 >= 1 - BOUNDARY_TOL && z2 >= 1 - BOUNDARY_TOL && z3 >= 1 - BOUNDARY_TOL) {
                const u0 = Math.min(x0, x1, x2, x3) * 16;
                const u1 = Math.max(x0, x1, x2, x3) * 16;
                const v0 = Math.min(y0, y1, y2, y3) * 16;
                const v1 = Math.max(y0, y1, y2, y3) * 16;
                if (rectsOverlapBounds(nbSouth.meta.faceProfile.boundaryRects[Direction.NORTH], u0, v0, u1, v1)) {
                  faceOffsetZ = -BOUNDARY_FACE_INSET;
                }
              }
            } else if (nz < -0.9 && nbNorth) {
              if (z0 <= BOUNDARY_TOL && z1 <= BOUNDARY_TOL && z2 <= BOUNDARY_TOL && z3 <= BOUNDARY_TOL) {
                const u0 = Math.min(x0, x1, x2, x3) * 16;
                const u1 = Math.max(x0, x1, x2, x3) * 16;
                const v0 = Math.min(y0, y1, y2, y3) * 16;
                const v1 = Math.max(y0, y1, y2, y3) * 16;
                if (rectsOverlapBounds(nbNorth.meta.faceProfile.boundaryRects[Direction.SOUTH], u0, v0, u1, v1)) {
                  faceOffsetZ = BOUNDARY_FACE_INSET;
                }
              }
            }
          }

          let ao0 = 1;
          let ao1 = 1;
          let ao2 = 1;
          let ao3 = 1;

          for (let vi = 0; vi < 4; vi++) {
            const v3 = qPBase + vi * 3;
            const v2 = qUBase + vi * 2;
            const lx = cPos[v3];
            const ly = cPos[v3 + 1];
            const lz = cPos[v3 + 2];

            const ao = applyAo
              ? computeVertexAo(lx, ly, lz, nx, ny, nz, x, y, z, opaqueMask, sx, sy, sz, aoStrength)
              : 1;
            if (vi === 0) ao0 = ao;
            else if (vi === 1) ao1 = ao;
            else if (vi === 2) ao2 = ao;
            else ao3 = ao;

            pDst[pl++] = px + lx + faceOffsetX;
            pDst[pl++] = py + ly + faceOffsetY;
            pDst[pl++] = pz + lz + faceOffsetZ;
            nDst[nl++] = nx;
            nDst[nl++] = ny;
            nDst[nl++] = nz;
            uDst[ul++] = cUv[v2];
            uDst[ul++] = cUv[v2 + 1];
            cDst[cl++] = cCol[v3] * ao;
            cDst[cl++] = cCol[v3 + 1] * ao;
            cDst[cl++] = cCol[v3 + 2] * ao;
          }

          stream.positions.length = pl;
          stream.normals.length = nl;
          stream.uvs.length = ul;
          stream.colors.length = cl;

          const iDst = stream.indices.data;
          let il = stream.indices.length;
          if (ao0 + ao2 > ao1 + ao3) {
            iDst[il++] = base;
            iDst[il++] = base + 1;
            iDst[il++] = base + 2;
            iDst[il++] = base;
            iDst[il++] = base + 2;
            iDst[il++] = base + 3;
          } else {
            iDst[il++] = base + 1;
            iDst[il++] = base + 2;
            iDst[il++] = base + 3;
            iDst[il++] = base + 1;
            iDst[il++] = base + 3;
            iDst[il++] = base;
          }
          stream.indices.length = il;
        }
      }
    }
  }

  const group = new THREE.Group();
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const atlasTex = resourcePack.threeAtlasTexture;
  const worldAtlasVersion = resourcePack.worldVersion;
  resourcePack.retainAtlasTexture(atlasTex);

  const buildMeshFromStream = (
    stream: QuadStream,
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    renderOrder: number,
    pickable: boolean,
  ) => {
    if (stream.indices.length === 0) return;
    const vertexCount = stream.positions.length / 3;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', stream.positions.toBufferAttribute(3));
    geo.setAttribute('normal', stream.normals.toBufferAttribute(3));
    geo.setAttribute('uv', stream.uvs.toBufferAttribute(2));
    geo.setAttribute('color', stream.colors.toBufferAttribute(3));
    geo.setIndex(stream.indices.toIndexAttribute(vertexCount));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    disposableGeos.push(geo);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.renderOrder = renderOrder;
    if (pickable) mesh.userData.pickable = true;
    group.add(mesh);
  };

  const addBucket = (
    name: RenderBucket,
    matOptions: THREE.MeshLambertMaterialParameters,
    castShadow: boolean,
    receiveShadow: boolean,
    renderOrder: number,
    pickable: boolean,
  ): THREE.MeshLambertMaterial | null => {
    if (name === 'translucent' || name === 'faded' || name === 'ghost') {
      const stream = singleBuckets[name];
      if (stream.indices.length === 0) return null;
      const mat = new THREE.MeshLambertMaterial({
        map: atlasTex,
        vertexColors: true,
        ...matOptions,
      });
      disposableMats.push(mat);
      buildMeshFromStream(stream, mat, castShadow, receiveShadow, renderOrder, pickable);
      return mat;
    }

    const streams = chunkedBuckets[name];
    let hasAny = false;
    for (let i = 0; i < streams.length; i++) {
      if (streams[i] && streams[i]!.indices.length > 0) {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) return null;

    const mat = new THREE.MeshLambertMaterial({
      map: atlasTex,
      vertexColors: true,
      ...matOptions,
    });
    disposableMats.push(mat);
    for (let i = 0; i < streams.length; i++) {
      const s = streams[i];
      if (s && s.indices.length > 0) {
        buildMeshFromStream(s, mat, castShadow, receiveShadow, renderOrder, pickable);
      }
    }
    return mat;
  };

  const emissiveIntensity = 0.35 + glowingBoost * 1.4;

  addBucket('solid', { side: THREE.FrontSide }, true, true, 0, true);
  addBucket(
    'solidEmissive',
    {
      side: THREE.FrontSide,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: atlasTex,
      emissiveIntensity,
    },
    true,
    true,
    0,
    true,
  );
  addBucket('cutout', { alphaTest: 0.5, side: THREE.DoubleSide }, false, true, 0, true);
  addBucket(
    'cutoutEmissive',
    {
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: atlasTex,
      emissiveIntensity,
    },
    false,
    true,
    0,
    true,
  );
  addBucket(
    'translucent',
    { transparent: true, depthWrite: false, side: THREE.DoubleSide },
    false,
    false,
    2,
    true,
  );
  const fadedMat = addBucket(
    'faded',
    {
      transparent: true,
      opacity: Math.max(0.02, nonSearchOpacity),
      depthWrite: false,
      side: THREE.DoubleSide,
    },
    false,
    false,
    2,
    true,
  );
  const ghostMat = addBucket(
    'ghost',
    {
      transparent: true,
      opacity: Math.max(0.04, ghostLayerOpacity),
      depthWrite: false,
      side: THREE.DoubleSide,
    },
    false,
    false,
    1,
    false,
  );

  const signMerged = buildMergedSignTextOverlays(signPlacements);
  if (signMerged) {
    for (const obj of signMerged.meshes) group.add(obj);
  }

  let highlightMat: THREE.MeshBasicMaterial | null = null;
  let highlightEdgeMat: THREE.LineBasicMaterial | null = null;

  if (highlightMask && highlightList.length > 0) {
    const hPos = new Float32Builder(highlightList.length * 16);
    const hIdx = new Uint32Builder(highlightList.length * 12);
    const ePos = new Float32Builder(highlightList.length * 24);

    for (let i = 0; i < highlightList.length; i++) {
      const h = highlightList[i];
      appendHighlightVoxel(
        hPos,
        hIdx,
        ePos,
        h.px,
        h.py,
        h.pz,
        h.x,
        h.y,
        h.z,
        sx,
        sy,
        sz,
        exploded,
        highlightMask,
      );
    }

    if (hIdx.length > 0) {
      const hGeo = new THREE.BufferGeometry();
      hGeo.setAttribute('position', hPos.toBufferAttribute(3));
      hGeo.setIndex(hIdx.toIndexAttribute(hPos.length / 3));
      hGeo.computeVertexNormals();
      hGeo.computeBoundingSphere();
      disposableGeos.push(hGeo);

      highlightMat = new THREE.MeshBasicMaterial({
        color: 0xffa81c,
        transparent: true,
        opacity: Math.min(0.85, searchHighlightOpacity),
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      disposableMats.push(highlightMat);

      const hMesh = new THREE.Mesh(hGeo, highlightMat);
      hMesh.renderOrder = 5;
      group.add(hMesh);
    }

    if (ePos.length > 0) {
      const edgesGeo = new THREE.BufferGeometry();
      edgesGeo.setAttribute('position', ePos.toBufferAttribute(3));
      edgesGeo.computeBoundingSphere();
      disposableGeos.push(edgesGeo);

      highlightEdgeMat = new THREE.LineBasicMaterial({
        color: 0xffc13b,
        transparent: true,
        opacity: Math.min(1, searchHighlightOpacity + 0.35),
      });
      disposableMats.push(highlightEdgeMat);

      const edges = new THREE.LineSegments(edgesGeo, highlightEdgeMat);
      edges.renderOrder = 6;
      group.add(edges);
    }
  }

  const boundingBox = new THREE.Box3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(
      sx + (exploded && explodeAxis === 'x' ? Math.max(0, sx - 1) : 0),
      sy + (exploded && explodeAxis === 'y' ? Math.max(0, sy - 1) : 0),
      sz + (exploded && explodeAxis === 'z' ? Math.max(0, sz - 1) : 0),
    ),
  );

  const pickBlock = (ray: THREE.Ray): PickableBlock | null => {
    if (exploded) return null;
    if (!ray.intersectBox(boundingBox, _hitTarget)) return null;

    const dirX = ray.direction.x;
    const dirY = ray.direction.y;
    const dirZ = ray.direction.z;

    const inside =
      ray.origin.x >= 0 && ray.origin.x < sx &&
      ray.origin.y >= 0 && ray.origin.y < sy &&
      ray.origin.z >= 0 && ray.origin.z < sz;

    const startX = (inside ? ray.origin.x : _hitTarget.x) + dirX * 1e-4;
    const startY = (inside ? ray.origin.y : _hitTarget.y) + dirY * 1e-4;
    const startZ = (inside ? ray.origin.z : _hitTarget.z) + dirZ * 1e-4;

    let vx = Math.max(0, Math.min(sx - 1, Math.floor(startX)));
    let vy = Math.max(0, Math.min(sy - 1, Math.floor(startY)));
    let vz = Math.max(0, Math.min(sz - 1, Math.floor(startZ)));

    const stepX = dirX > 0 ? 1 : dirX < 0 ? -1 : 0;
    const stepY = dirY > 0 ? 1 : dirY < 0 ? -1 : 0;
    const stepZ = dirZ > 0 ? 1 : dirZ < 0 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(1 / dirX) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(1 / dirY) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dirZ) : Infinity;

    let tMaxX = stepX > 0 ? (vx + 1 - startX) * tDeltaX : stepX < 0 ? (startX - vx) * tDeltaX : Infinity;
    let tMaxY = stepY > 0 ? (vy + 1 - startY) * tDeltaY : stepY < 0 ? (startY - vy) * tDeltaY : Infinity;
    let tMaxZ = stepZ > 0 ? (vz + 1 - startZ) * tDeltaZ : stepZ < 0 ? (startZ - vz) * tDeltaZ : Infinity;

    const maxSteps = sx + sy + sz + 8;
    for (let step = 0; step < maxSteps; step++) {
      if (vx < 0 || vy < 0 || vz < 0 || vx >= sx || vy >= sy || vz >= sz) break;

      const candidate = pickableGrid[vx + vz * sx + vy * sx * sz];
      if (candidate) {
        if (candidate.isFullOpaque) return candidate;

        let cached: CachedBlockMesh;
        const gridVoxel = voxels[vx + vz * sx + vy * sx * sz];
        if (gridVoxel?.meta.isFluid) {
          const fluidKind: FluidKind = gridVoxel.meta.normId === 'minecraft:lava' ? 'lava' : 'water';
          cached = buildSlopedFluidCachedMesh(
            fluidKind,
            gridVoxel,
            vx,
            vy,
            vz,
            sx,
            sy,
            sz,
            voxels,
            exploded,
            {},
            biome,
            resourcePack,
          );
        } else if (candidate.isBanner && candidate.blockEntity) {
          const built = resourcePack.buildBlockMesh(
            candidate.state,
            candidate.blockEntity,
            {},
            biome,
          );
          cached = extractCachedBlockMesh(built.mesh, built.quadAlphaModes);
        } else {
          cached = resourcePack.getCachedBlockMesh(
            candidate.state,
            candidate.stateKey ?? canonicalBlockStateKey(candidate.state),
            0,
            0,
            biome,
            {},
          );
        }
        if (cached.quadCount > 0 && rayHitsCachedBlock(ray, vx, vy, vz, cached)) {
          return candidate;
        }
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          vx += stepX;
          tMaxX += tDeltaX;
        } else {
          vz += stepZ;
          tMaxZ += tDeltaZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          vy += stepY;
          tMaxY += tDeltaY;
        } else {
          vz += stepZ;
          tMaxZ += tDeltaZ;
        }
      }
    }

    return null;
  };

  const updateOpacities = (
    nextNonSearchOpacity: number,
    nextGhostOpacity: number,
    nextHighlightOpacity: number,
  ) => {
    if (fadedMat) {
      fadedMat.opacity = Math.max(0.02, nextNonSearchOpacity);
    }
    if (ghostMat) {
      ghostMat.opacity = Math.max(0.04, nextGhostOpacity);
    }
    if (highlightMat) {
      highlightMat.opacity = Math.min(0.85, nextHighlightOpacity);
    }
    if (highlightEdgeMat) {
      highlightEdgeMat.opacity = Math.min(1, nextHighlightOpacity + 0.35);
    }
  };

  return {
    group,
    pickableMap,
    isExploded: exploded,
    worldAtlasVersion,
    visibleBlockCount,
    matchingSearchCount,
    boundingBox,
    pickBlock,
    updateOpacities,
    dispose: () => {
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      signMerged?.dispose();
      resourcePack.releaseAtlasTexture(atlasTex);
    },
  };
}
