/** Supplemental block entity geometry and sign text overlays not covered by Deepslate's built-in special renderers. */

import * as THREE from 'three';
import {
  BlockColors,
  BlockModel,
  Direction,
  BlockState as DeepslateBlockState,
  Identifier,
  Mesh,
  NbtByte,
  NbtCompound as DeepslateNbtCompound,
  NbtDouble,
  NbtInt,
  NbtList,
  NbtString,
  NbtType,
  SpecialRenderers,
  type Cull,
  type TextureAtlasProvider,
} from 'deepslate';
import type { NbtCompound, NbtTagValue } from '../../common/nbtParser';
import { normalizeBlockId, stripNamespace } from '../../common/minecraftData';
import type { BlockState } from '../../common/types';

type Mat4Arg = Parameters<Mesh['transform']>[0];

function toMat4(m: THREE.Matrix4): Mat4Arg {
  return m.elements as unknown as Mat4Arg;
}

function makeTransform(
  rotateYRad = 0,
  rotateXRad = 0,
  translatePx: [number, number, number] = [0, 0, 0],
): Mat4Arg {
  const m = new THREE.Matrix4();
  const t1 = new THREE.Matrix4().makeTranslation(8 + translatePx[0], 8 + translatePx[1], 8 + translatePx[2]);
  const ry = new THREE.Matrix4().makeRotationY(rotateYRad);
  const rx = new THREE.Matrix4().makeRotationX(rotateXRad);
  const t0 = new THREE.Matrix4().makeTranslation(-8, -8, -8);
  m.multiply(t1).multiply(ry).multiply(rx).multiply(t0);
  return toMat4(m);
}

function toDeepslateTag(val: NbtTagValue): NbtByte | NbtInt | NbtDouble | NbtString | DeepslateNbtCompound | NbtList | null {
  if (typeof val === 'string') return new NbtString(val);
  if (typeof val === 'number') {
    return Number.isInteger(val) ? new NbtInt(val) : new NbtDouble(val);
  }
  if (typeof val === 'bigint') return new NbtInt(Number(val));
  if (Array.isArray(val)) {
    const items = val.map((v) => toDeepslateTag(v)).filter((v): v is NonNullable<typeof v> => v !== null);
    if (items.length === 0) return new NbtList([], NbtType.End);
    return new NbtList(items as never[], items[0].getId());
  }
  if (val && typeof val === 'object' && !ArrayBuffer.isView(val)) {
    const map = new Map<string, ReturnType<typeof toDeepslateTag>>();
    for (const [k, v] of Object.entries(val as NbtCompound)) {
      const tag = toDeepslateTag(v);
      if (tag) map.set(k, tag);
    }
    return new DeepslateNbtCompound(map as never);
  }
  return null;
}

export function toDeepslateNbt(nbt?: NbtCompound): DeepslateNbtCompound | undefined {
  if (!nbt) return undefined;
  const converted = toDeepslateTag(nbt);
  return converted instanceof DeepslateNbtCompound ? converted : undefined;
}

const DOUBLE_CHEST_TEXTURES: Record<string, string> = {
  chest: 'normal',
  trapped_chest: 'trapped',
  copper_chest: 'copper',
  exposed_copper_chest: 'copper_exposed',
  weathered_copper_chest: 'copper_weathered',
  oxidized_copper_chest: 'copper_oxidized',
  waxed_copper_chest: 'copper',
  waxed_exposed_copper_chest: 'copper_exposed',
  waxed_weathered_copper_chest: 'copper_weathered',
  waxed_oxidized_copper_chest: 'copper_oxidized',
};

function doubleChestHalfMesh(
  chestKind: string,
  side: 'left' | 'right',
  facing: string,
  atlas: TextureAtlasProvider,
): Mesh {
  const texName = `entity/chest/${chestKind}_${side}`;
  const isLeft = side === 'left';
  const x0 = isLeft ? 1 : 0;
  const x1 = isLeft ? 16 : 15;
  const lockX0 = isLeft ? 15 : 0;
  const lockX1 = isLeft ? 16 : 1;

  type ChestFace = { uv: [number, number, number, number]; rotation: 180; texture: string };

  const baseFaces: Record<string, ChestFace> = {
    north: { uv: [10.75, 8.25, 14.5, 10.75], rotation: 180, texture: '#0' },
    south: { uv: [3.5, 8.25, 7.25, 10.75], rotation: 180, texture: '#0' },
    up: { uv: [7.25, 4.75, 11, 8.25], rotation: 180, texture: '#0' },
    down: { uv: [3.5, 4.75, 7.25, 8.25], rotation: 180, texture: '#0' },
    ...(isLeft
      ? { west: { uv: [7.25, 8.25, 10.75, 10.75], rotation: 180, texture: '#0' } }
      : { east: { uv: [0, 8.25, 3.5, 10.75], rotation: 180, texture: '#0' } }),
  };

  const lidFaces: Record<string, ChestFace> = {
    north: { uv: [10.75, 3.75, 14.5, 4.75], rotation: 180, texture: '#0' },
    south: { uv: [3.5, 3.75, 7.25, 4.75], rotation: 180, texture: '#0' },
    up: { uv: [7.25, 0, 11, 3.5], rotation: 180, texture: '#0' },
    down: { uv: [3.5, 0, 7.25, 3.5], rotation: 180, texture: '#0' },
    ...(isLeft
      ? { west: { uv: [7.25, 3.75, 10.75, 4.75], rotation: 180, texture: '#0' } }
      : { east: { uv: [0, 3.75, 3.5, 4.75], rotation: 180, texture: '#0' } }),
  };

  const lockFaces: Record<string, ChestFace> = {
    north: { uv: [0.25, 0.25, 0.5, 1.25], rotation: 180, texture: '#0' },
    south: { uv: [0.75, 0.25, 1, 1.25], rotation: 180, texture: '#0' },
    up: { uv: [0.25, 0, 0.5, 0.25], rotation: 180, texture: '#0' },
    down: { uv: [0.5, 0, 0.75, 0.25], rotation: 180, texture: '#0' },
    ...(isLeft
      ? { west: { uv: [0.5, 0.25, 0.75, 1.25], rotation: 180, texture: '#0' } }
      : { east: { uv: [0, 0.25, 0.25, 1.25], rotation: 180, texture: '#0' } }),
  };

  const model = new BlockModel(undefined, { 0: texName }, [
    { from: [x0, 0, 1], to: [x1, 10, 15], faces: baseFaces },
    { from: [x0, 10, 1], to: [x1, 14, 15], faces: lidFaces },
    { from: [lockX0, 7, 0], to: [lockX1, 11, 2], faces: lockFaces },
  ]);

  const mesh = model.getMesh(atlas, {});
  const rotY =
    facing === 'west'
      ? Math.PI / 2
      : facing === 'south'
        ? Math.PI
        : facing === 'east'
          ? (Math.PI * 3) / 2
          : 0;
  mesh.transform(makeTransform(rotY));
  return mesh;
}

const WALL_SKULL_FACTORIES: Record<string, (atlas: TextureAtlasProvider) => Mesh> = {
  skeleton_wall_skull: SpecialRenderers.headRenderer(Identifier.create('skeleton/skeleton'), 2),
  wither_skeleton_wall_skull: SpecialRenderers.headRenderer(Identifier.create('skeleton/wither_skeleton'), 2),
  zombie_wall_head: SpecialRenderers.headRenderer(Identifier.create('zombie/zombie'), 1),
  creeper_wall_head: SpecialRenderers.headRenderer(Identifier.create('creeper/creeper'), 2),
  dragon_wall_head: SpecialRenderers.dragonHeadRenderer(),
  piglin_wall_head: SpecialRenderers.piglinHeadRenderer(),
  player_wall_head: SpecialRenderers.headRenderer(Identifier.create('player/wide/steve'), 1),
};

function enchantingBookMesh(atlas: TextureAtlasProvider): Mesh {
  const model = new BlockModel(undefined, { 0: 'entity/enchanting_table_book' }, [
    {
      from: [5, 14, 4.5],
      to: [11, 15.2, 11.5],
      rotation: { origin: [8, 14.5, 8], axis: 'z', angle: 22.5 },
      faces: {
        north: { uv: [0, 0, 4, 4], texture: '#0' },
        south: { uv: [0, 0, 4, 4], texture: '#0' },
        east: { uv: [0, 0, 4, 4], texture: '#0' },
        west: { uv: [0, 0, 4, 4], texture: '#0' },
        up: { uv: [0, 0, 6, 4], texture: '#0' },
        down: { uv: [0, 0, 6, 4], texture: '#0' },
      },
    },
  ]);
  return model.getMesh(atlas, {});
}

function endPortalMesh(
  isGateway: boolean,
  atlas: TextureAtlasProvider,
  hasTexture: (id: string) => boolean,
): Mesh {
  const portalTex = hasTexture('minecraft:entity/end_portal')
    ? 'entity/end_portal'
    : 'entity/end_portal/end_portal';
  const model = new BlockModel(undefined, { 0: portalTex }, [
    {
      from: [0, isGateway ? 0 : 12, 0],
      to: [16, isGateway ? 16 : 12.05, 16],
      faces: isGateway
        ? {
            up: { uv: [0, 0, 16, 16], texture: '#0' },
            down: { uv: [0, 0, 16, 16], texture: '#0' },
            north: { uv: [0, 0, 16, 16], texture: '#0' },
            south: { uv: [0, 0, 16, 16], texture: '#0' },
            east: { uv: [0, 0, 16, 16], texture: '#0' },
            west: { uv: [0, 0, 16, 16], texture: '#0' },
          }
        : {
            up: { uv: [0, 0, 16, 16], texture: '#0' },
            down: { uv: [0, 0, 16, 16], texture: '#0' },
          },
    },
  ]);
  return model.getMesh(atlas, {});
}

function buildWaterloggedMesh(atlas: TextureAtlasProvider, cull: Cull): Mesh {
  const inset = 0.08;
  const yMin = cull['down'] ? 0 : inset;
  const yMax = cull['up'] ? 16 : 14.2222;
  const mesh = new BlockModel(
    undefined,
    {
      still: 'block/water_still',
      flow: 'block/water_flow',
    },
    [
      {
        from: [inset, yMin, inset],
        to: [16 - inset, yMax, 16 - inset],
        faces: {
          up: { texture: '#still', tintindex: 0, cullface: Direction.UP },
          down: { texture: '#still', tintindex: 0, cullface: Direction.DOWN },
          north: { texture: '#flow', tintindex: 0, cullface: Direction.NORTH },
          east: { texture: '#flow', tintindex: 0, cullface: Direction.EAST },
          south: { texture: '#flow', tintindex: 0, cullface: Direction.SOUTH },
          west: { texture: '#flow', tintindex: 0, cullface: Direction.WEST },
        },
      },
    ],
  ).getMesh(atlas, cull, BlockColors.water?.({}));
  const scale = new THREE.Matrix4().makeScale(0.0625, 0.0625, 0.0625);
  return mesh.transform(toMat4(scale));
}

export function resolveSignBlockId(normId: string): string {
  const norm = normalizeBlockId(normId);
  const short = stripNamespace(norm);
  if (short === 'sign' || short === 'standing_sign') return 'minecraft:oak_sign';
  if (short === 'wall_sign') return 'minecraft:oak_wall_sign';
  if (short === 'darkoak_standing_sign') return 'minecraft:dark_oak_sign';
  if (short === 'darkoak_wall_sign') return 'minecraft:dark_oak_wall_sign';
  if (short.endsWith('_standing_sign')) {
    return `minecraft:${short.replace(/_standing_sign$/, '_sign')}`;
  }
  return norm;
}

export function isSignBlock(normId: string): boolean {
  const short = stripNamespace(resolveSignBlockId(normId));
  return (
    short.endsWith('_sign') ||
    short.endsWith('_wall_sign') ||
    short.endsWith('_hanging_sign') ||
    short.endsWith('_wall_hanging_sign')
  );
}

/** Builds Deepslate special-renderer plus supplemental block entity geometry in block units (0..1). */
export function buildSpecialBlockEntityMesh(
  state: BlockState,
  blockEntity: NbtCompound | undefined,
  atlas: TextureAtlasProvider,
  cull: Cull,
  hasTexture: (id: string) => boolean,
  options?: { skipSignRenderers?: boolean },
): Mesh {
  const norm = normalizeBlockId(state.name);
  const resolvedNorm = resolveSignBlockId(norm);
  const short = stripNamespace(resolvedNorm);
  const props = state.properties ?? {};

  // Double chests replace Deepslate's single-chest mesh when left/right textures exist.
  const doubleKind = DOUBLE_CHEST_TEXTURES[short];
  if (doubleKind && (props.type === 'left' || props.type === 'right')) {
    const neededTex = `minecraft:entity/chest/${doubleKind}_${props.type}`;
    if (hasTexture(neededTex)) {
      const m = doubleChestHalfMesh(doubleKind, props.type, props.facing ?? 'south', atlas);
      const scale = new THREE.Matrix4().makeScale(0.0625, 0.0625, 0.0625);
      return m.transform(toMat4(scale));
    }
  }

  const signFallbackAtlas: TextureAtlasProvider = {
    getTextureAtlas: () => atlas.getTextureAtlas(),
    getTextureUV: (texId: Identifier) => {
      const key = texId.toString();
      if (!hasTexture(key)) {
        if (key.startsWith('minecraft:entity/signs/hanging/')) {
          const oakHanging = Identifier.create('entity/signs/hanging/oak');
          if (hasTexture(oakHanging.toString())) return atlas.getTextureUV(oakHanging);
        } else if (key.startsWith('minecraft:entity/signs/')) {
          const legacySign = Identifier.create('entity/sign');
          if (hasTexture(legacySign.toString())) return atlas.getTextureUV(legacySign);
          const oakSign = Identifier.create('entity/signs/oak');
          if (hasTexture(oakSign.toString())) return atlas.getTextureUV(oakSign);
        }
      }
      return atlas.getTextureUV(texId);
    },
    getPixelSize: () => atlas.getPixelSize?.() ?? 1 / 64,
  };

  const isWaterloggedOverlay = props.waterlogged === 'true' && short !== 'water' && short !== 'lava';
  let mesh: Mesh;
  if (options?.skipSignRenderers && isSignBlock(resolvedNorm)) {
    mesh = new Mesh();
  } else {
    const renderProps = isWaterloggedOverlay ? { ...props, waterlogged: 'false' } : props;
    const dsState = new DeepslateBlockState(Identifier.parse(resolvedNorm), renderProps);
    const dsNbt = toDeepslateNbt(blockEntity);
    mesh = SpecialRenderers.getBlockMesh(dsState, dsNbt, signFallbackAtlas, cull);
  }
  if (isWaterloggedOverlay) {
    mesh.merge(buildWaterloggedMesh(atlas, cull));
  }

  const extra = new Mesh();

  if (short === 'shulker_box') {
    const facing = props.facing ?? 'up';
    const shulker = SpecialRenderers.shulkerBoxRenderer(Identifier.create('shulker'))(atlas);
    let rx = 0;
    let ry = 0;
    if (facing === 'down') {
      rx = Math.PI;
    } else if (facing !== 'up') {
      ry =
        facing === 'east'
          ? Math.PI / 2
          : facing === 'north'
            ? Math.PI
            : facing === 'west'
              ? (Math.PI * 3) / 2
              : 0;
      rx = Math.PI / 2;
    }
    extra.merge(shulker.transform(makeTransform(ry, rx)));
  }

  const wallSkullFactory = WALL_SKULL_FACTORIES[short];
  if (wallSkullFactory) {
    const facing = props.facing ?? 'north';
    const skull = wallSkullFactory(atlas);
    const rotY =
      facing === 'west'
        ? Math.PI / 2
        : facing === 'south'
          ? Math.PI
          : facing === 'east'
            ? (Math.PI * 3) / 2
            : 0;
    const offset: [number, number, number] =
      facing === 'north'
        ? [0, 4, 4]
        : facing === 'south'
          ? [0, 4, -4]
          : facing === 'west'
            ? [4, 4, 0]
            : [-4, 4, 0];
    extra.merge(skull.transform(makeTransform(rotY, 0, offset)));
  }

  if (short === 'enchanting_table') {
    extra.merge(enchantingBookMesh(atlas));
  }

  if (short === 'end_portal' || short === 'end_gateway') {
    extra.merge(endPortalMesh(short === 'end_gateway', atlas, hasTexture));
  }

  if (!extra.isEmpty()) {
    const scale = new THREE.Matrix4().makeScale(0.0625, 0.0625, 0.0625);
    mesh.merge(extra.transform(toMat4(scale)));
  }

  return mesh;
}

const SIGN_COLORS: Record<string, string> = {
  black: '#111111',
  white: '#f2f2f2',
  orange: '#f07613',
  magenta: '#bd44b3',
  light_blue: '#3aafd9',
  yellow: '#fed83d',
  lime: '#80c71f',
  pink: '#f38baa',
  gray: '#474f52',
  light_gray: '#9d9d97',
  cyan: '#169c9c',
  purple: '#8932b8',
  blue: '#3c44aa',
  brown: '#835432',
  green: '#5e7c16',
  red: '#b02e26',
};

function parseTextComponent(raw: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{') || trimmed.startsWith('"') || trimmed.startsWith('[')) {
      try {
        return parseTextComponent(JSON.parse(trimmed));
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  if (Array.isArray(raw)) {
    return raw.map(parseTextComponent).join('');
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as { text?: unknown; extra?: unknown[] };
    const head = typeof obj.text === 'string' ? obj.text : '';
    const extra = Array.isArray(obj.extra) ? obj.extra.map(parseTextComponent).join('') : '';
    return head + extra;
  }
  return '';
}

interface SignFaceText {
  lines: string[];
  color: string;
  glowing: boolean;
}

function extractSignSide(sideNbt: unknown): SignFaceText | null {
  if (!sideNbt || typeof sideNbt !== 'object' || Array.isArray(sideNbt)) return null;
  const c = sideNbt as NbtCompound;
  const msgs = Array.isArray(c.messages) ? c.messages : [];
  const lines = msgs.slice(0, 4).map(parseTextComponent);
  if (!lines.some((l) => l.length > 0)) return null;
  const colorName = typeof c.color === 'string' ? c.color.toLowerCase() : 'black';
  return {
    lines,
    color: SIGN_COLORS[colorName] ?? SIGN_COLORS.black,
    glowing: Boolean(c.has_glowing_text),
  };
}

export function extractSignTexts(blockEntity?: NbtCompound): {
  front: SignFaceText | null;
  back: SignFaceText | null;
} {
  if (!blockEntity) return { front: null, back: null };
  const front = extractSignSide(blockEntity.front_text);
  const back = extractSignSide(blockEntity.back_text);
  if (front || back) return { front, back };

  const legacyLines = [blockEntity.Text1, blockEntity.Text2, blockEntity.Text3, blockEntity.Text4].map(
    parseTextComponent,
  );
  if (!legacyLines.some((l) => l.length > 0)) return { front: null, back: null };
  const colorName = typeof blockEntity.Color === 'string' ? blockEntity.Color.toLowerCase() : 'black';
  return {
    front: {
      lines: legacyLines,
      color: SIGN_COLORS[colorName] ?? SIGN_COLORS.black,
      glowing: Boolean(blockEntity.GlowingText),
    },
    back: null,
  };
}

export interface SignOverlayPlacement {
  state: BlockState;
  blockEntity?: NbtCompound;
  worldPos: [number, number, number];
}

interface SignFaceSpec {
  text: SignFaceText;
  width: number;
  height: number;
  matrix: THREE.Matrix4;
}

function drawSignTextToCell(
  ctx: CanvasRenderingContext2D,
  text: SignFaceText,
  ox: number,
  oy: number,
  w: number,
  h: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, w, h);
  ctx.clip();
  ctx.font = '600 22px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  text.lines.forEach((line, idx) => {
    if (!line) return;
    const y = oy + 22 + idx * 28;
    const cx = ox + w / 2;
    if (text.glowing) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.strokeText(line, cx, y, w - 16);
    }
    ctx.fillStyle = text.color;
    ctx.fillText(line, cx, y, w - 16);
  });
  ctx.restore();
}

function resolveSignPlacementFaces(
  state: BlockState,
  blockEntity: NbtCompound | undefined,
  worldPos: [number, number, number],
): SignFaceSpec[] | null {
  const short = stripNamespace(resolveSignBlockId(state.name));
  const isWallHanging = short.endsWith('_wall_hanging_sign');
  const isHanging = !isWallHanging && short.endsWith('_hanging_sign');
  const isWallSign = !isWallHanging && short.endsWith('_wall_sign');
  const isStandingSign = !isWallSign && !isHanging && !isWallHanging && short.endsWith('_sign');

  if (!isStandingSign && !isWallSign && !isHanging && !isWallHanging) return null;

  const { front, back } = extractSignTexts(blockEntity);
  if (!front && !back) return null;

  const props = state.properties ?? {};
  let rotY = 0;
  let width = 0.92;
  let height = 0.46;
  let centerY = 0.25;
  let frontZ = 0.05;
  let backZ = -0.05;

  if (isWallSign) {
    const facing = props.facing ?? 'south';
    rotY =
      facing === 'north'
        ? Math.PI
        : facing === 'east'
          ? Math.PI / 2
          : facing === 'west'
            ? -Math.PI / 2
            : 0;
    centerY = 0.02;
    frontZ = -0.39;
    backZ = -0.49;
  } else if (isStandingSign) {
    const rot = parseInt(props.rotation ?? '0', 10) || 0;
    rotY = (-rot / 16) * Math.PI * 2;
    centerY = 0.33;
    frontZ = 0.048;
    backZ = -0.048;
  } else if (isHanging) {
    const rot = parseInt(props.rotation ?? '0', 10) || 0;
    rotY = (-rot / 16) * Math.PI * 2;
    width = 0.82;
    height = 0.56;
    centerY = -0.18;
    frontZ = 0.07;
    backZ = -0.07;
  } else if (isWallHanging) {
    const facing = props.facing ?? 'south';
    rotY =
      facing === 'north'
        ? Math.PI
        : facing === 'east'
          ? Math.PI / 2
          : facing === 'west'
            ? -Math.PI / 2
            : 0;
    width = 0.82;
    height = 0.56;
    centerY = -0.18;
    frontZ = 0.07;
    backZ = -0.07;
  }

  const groupMat = new THREE.Matrix4()
    .makeTranslation(worldPos[0] + 0.5, worldPos[1] + 0.5, worldPos[2] + 0.5)
    .multiply(new THREE.Matrix4().makeRotationY(rotY));

  const faces: SignFaceSpec[] = [];
  if (front) {
    const m = groupMat.clone().multiply(new THREE.Matrix4().makeTranslation(0, centerY, frontZ));
    faces.push({ text: front, width, height, matrix: m });
  }
  if (back) {
    const m = groupMat
      .clone()
      .multiply(new THREE.Matrix4().makeTranslation(0, centerY, backZ))
      .multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    faces.push({ text: back, width, height, matrix: m });
  }
  return faces;
}

/** Merges all sign text overlays into batched atlas sheets and meshes. */
export function buildMergedSignTextOverlays(
  placements: SignOverlayPlacement[],
): { meshes: THREE.Object3D[]; dispose: () => void } | null {
  if (placements.length === 0) return null;

  const allFaces: SignFaceSpec[] = [];
  for (const p of placements) {
    const faces = resolveSignPlacementFaces(p.state, p.blockEntity, p.worldPos);
    if (faces) allFaces.push(...faces);
  }
  if (allFaces.length === 0) return null;

  const CELL_W = 256;
  const CELL_H = 128;
  const MAX_COLS = 8;
  const MAX_ROWS = 16;
  const MAX_PER_SHEET = MAX_COLS * MAX_ROWS;

  const uniqueTexts: SignFaceText[] = [];
  const textKeyToIndex = new Map<string, number>();
  const faceTexIndices: number[] = new Array(allFaces.length);

  for (let i = 0; i < allFaces.length; i++) {
    const t = allFaces[i].text;
    const key = `${t.lines.join('\n')}|${t.color}|${t.glowing ? 1 : 0}`;
    let idx = textKeyToIndex.get(key);
    if (idx === undefined) {
      idx = uniqueTexts.length;
      uniqueTexts.push(t);
      textKeyToIndex.set(key, idx);
    }
    faceTexIndices[i] = idx;
  }

  const sheetCount = Math.ceil(uniqueTexts.length / MAX_PER_SHEET);
  const sheetFaces: number[][] = Array.from({ length: sheetCount }, () => []);
  for (let i = 0; i < allFaces.length; i++) {
    const sheetIdx = Math.floor(faceTexIndices[i] / MAX_PER_SHEET);
    sheetFaces[sheetIdx].push(i);
  }

  const meshes: THREE.Object3D[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();
  const normMat = new THREE.Matrix3();

  for (let s = 0; s < sheetCount; s++) {
    const startTex = s * MAX_PER_SHEET;
    const endTex = Math.min(uniqueTexts.length, startTex + MAX_PER_SHEET);
    const count = endTex - startTex;
    const cols = Math.min(MAX_COLS, Math.max(1, Math.ceil(Math.sqrt(count * 0.5))));
    const rows = Math.ceil(count / cols);

    let texW = 256;
    while (texW < cols * CELL_W) texW *= 2;
    let texH = 128;
    while (texH < rows * CELL_H) texH *= 2;

    const canvas = document.createElement('canvas');
    canvas.width = texW;
    canvas.height = texH;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, texW, texH);

    for (let k = 0; k < count; k++) {
      const col = k % cols;
      const row = Math.floor(k / cols);
      drawSignTextToCell(ctx, uniqueTexts[startTex + k], col * CELL_W, row * CELL_H, CELL_W, CELL_H);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;

    const faceList = sheetFaces[s];
    const positions = new Float32Array(faceList.length * 12);
    const normals = new Float32Array(faceList.length * 12);
    const uvs = new Float32Array(faceList.length * 8);
    const indices = faceList.length * 4 <= 65535 ? new Uint16Array(faceList.length * 6) : new Uint32Array(faceList.length * 6);

    for (let fi = 0; fi < faceList.length; fi++) {
      const face = allFaces[faceList[fi]];
      const localTexIdx = faceTexIndices[faceList[fi]] - startTex;
      const col = localTexIdx % cols;
      const row = Math.floor(localTexIdx / cols);
      const u0 = (col * CELL_W) / texW;
      const u1 = ((col + 1) * CELL_W) / texW;
      const v0 = (row * CELL_H) / texH;
      const v1 = ((row + 1) * CELL_H) / texH;

      const hw = face.width * 0.5;
      const hh = face.height * 0.5;
      normMat.getNormalMatrix(face.matrix);
      tmpNorm.set(0, 0, 1).applyMatrix3(normMat).normalize();

      const corners: Array<[number, number, number, number]> = [
        [-hw, -hh, u0, v1],
        [hw, -hh, u1, v1],
        [hw, hh, u1, v0],
        [-hw, hh, u0, v0],
      ];

      const pBase = fi * 12;
      const uBase = fi * 8;
      const vBase = fi * 4;
      for (let vi = 0; vi < 4; vi++) {
        const [lx, ly, cu, cv] = corners[vi];
        tmpPos.set(lx, ly, 0).applyMatrix4(face.matrix);
        const p3 = pBase + vi * 3;
        const u2 = uBase + vi * 2;
        positions[p3] = tmpPos.x;
        positions[p3 + 1] = tmpPos.y;
        positions[p3 + 2] = tmpPos.z;
        normals[p3] = tmpNorm.x;
        normals[p3 + 1] = tmpNorm.y;
        normals[p3 + 2] = tmpNorm.z;
        uvs[u2] = cu;
        uvs[u2 + 1] = cv;
      }

      const iBase = fi * 6;
      indices[iBase] = vBase;
      indices[iBase + 1] = vBase + 1;
      indices[iBase + 2] = vBase + 2;
      indices[iBase + 3] = vBase;
      indices[iBase + 4] = vBase + 2;
      indices[iBase + 5] = vBase + 3;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.05,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 3;
    meshes.push(mesh);
    disposables.push(texture, geometry, material);
  }

  return {
    meshes,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
