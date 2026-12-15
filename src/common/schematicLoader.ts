import { parseNbt, type NbtCompound } from './nbtParser';
import { isAirBlock, normalizeBlockId } from './minecraftData';
import type {
  BlockState,
  SchematicData,
  SchematicMetadata,
  SchematicRegion,
  SupportedExtension,
  Vec3,
} from './types';

/**
 * Release-only Java Minecraft DataVersion lookup table (snapshots intentionally excluded).
 */
const RELEASE_DATA_VERSIONS: Array<{ dataVersion: number; version: string }> = [
  { dataVersion: 4189, version: '1.21.4' },
  { dataVersion: 4082, version: '1.21.3' },
  { dataVersion: 3955, version: '1.21.1' },
  { dataVersion: 3953, version: '1.21' },
  { dataVersion: 3839, version: '1.20.6' },
  { dataVersion: 3700, version: '1.20.4' },
  { dataVersion: 3578, version: '1.20.2' },
  { dataVersion: 3465, version: '1.20.1' },
  { dataVersion: 3463, version: '1.20' },
  { dataVersion: 3337, version: '1.19.4' },
  { dataVersion: 3218, version: '1.19.3' },
  { dataVersion: 3120, version: '1.19.2' },
  { dataVersion: 3105, version: '1.19' },
  { dataVersion: 2975, version: '1.18.2' },
  { dataVersion: 2865, version: '1.18.1' },
  { dataVersion: 2860, version: '1.18' },
  { dataVersion: 2730, version: '1.17.1' },
  { dataVersion: 2724, version: '1.17' },
  { dataVersion: 2586, version: '1.16.5' },
  { dataVersion: 2566, version: '1.16' },
  { dataVersion: 2230, version: '1.15.2' },
  { dataVersion: 1976, version: '1.14.4' },
  { dataVersion: 1631, version: '1.13.2' },
  { dataVersion: 1343, version: '1.12.2' },
  { dataVersion: 922, version: '1.11.2' },
  { dataVersion: 512, version: '1.10.2' },
];

export function resolveReleaseVersionFromDataVersion(dataVersion?: number): {
  label?: string;
  isExact: boolean;
  note?: string;
} {
  if (dataVersion === undefined || !Number.isFinite(dataVersion) || dataVersion <= 0) {
    return {
      label: undefined,
      isExact: false,
      note: 'Minecraft version metadata is absent; rendering uses fallback vanilla models.',
    };
  }
  const exact = RELEASE_DATA_VERSIONS.find((r) => r.dataVersion === dataVersion);
  if (exact) {
    return { label: exact.version, isExact: true };
  }
  // Ignore snapshots: match nearest release at or below dataVersion
  const nearest = RELEASE_DATA_VERSIONS.find((r) => r.dataVersion <= dataVersion);
  if (nearest) {
    return {
      label: nearest.version,
      isExact: false,
      note: `DataVersion ${dataVersion} matched to nearest release ${nearest.version} (snapshots excluded).`,
    };
  }
  return {
    label: '1.10.2',
    isExact: false,
    note: `DataVersion ${dataVersion} predates tracked releases; fallback models applied.`,
  };
}

export function parseBlockStateString(raw: string): BlockState {
  const bracketIdx = raw.indexOf('[');
  if (bracketIdx < 0) {
    return { name: normalizeBlockId(raw) };
  }
  const name = normalizeBlockId(raw.slice(0, bracketIdx));
  const propsStr = raw.slice(bracketIdx + 1, raw.endsWith(']') ? -1 : undefined);
  const properties: Record<string, string> = {};
  for (const pair of propsStr.split(',')) {
    const eq = pair.indexOf('=');
    if (eq > 0) {
      properties[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
    }
  }
  return { name, properties };
}

function asCompound(val: unknown): NbtCompound | null {
  if (val && typeof val === 'object' && !Array.isArray(val) && !ArrayBuffer.isView(val)) {
    return val as NbtCompound;
  }
  return null;
}

function asNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'bigint') return Number(val);
  return fallback;
}

function asString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : fallback;
}

function readVec3Compound(val: unknown): Vec3 {
  const c = asCompound(val);
  if (!c) return { x: 0, y: 0, z: 0 };
  return {
    x: asNumber(c.x, 0),
    y: asNumber(c.y, 0),
    z: asNumber(c.z, 0),
  };
}

function unpackLitematicBlockStates(
  longs: BigInt64Array,
  volume: number,
  paletteLen: number,
): Int32Array {
  const result = new Int32Array(volume);
  if (volume === 0 || paletteLen <= 1) return result;
  const bitsPerEntry = Math.max(2, Math.ceil(Math.log2(paletteLen)));
  const mask = (1n << BigInt(bitsPerEntry)) - 1n;
  const u64Mask = (1n << 64n) - 1n;

  for (let i = 0; i < volume; i++) {
    const bitIndex = i * bitsPerEntry;
    const longIndex = Math.floor(bitIndex / 64);
    const bitOffset = bitIndex % 64;
    const low = longIndex < longs.length ? longs[longIndex] & u64Mask : 0n;
    let value = (low >> BigInt(bitOffset)) & mask;
    if (bitOffset + bitsPerEntry > 64 && longIndex + 1 < longs.length) {
      const high = longs[longIndex + 1] & u64Mask;
      const spillBits = 64 - bitOffset;
      value = (value | (high << BigInt(spillBits))) & mask;
    }
    const idx = Number(value);
    result[i] = idx < paletteLen ? idx : 0;
  }
  return result;
}

function parseLitematic(
  root: NbtCompound,
  fileName: string,
  fileSizeBytes: number,
): SchematicData {
  const metaComp = asCompound(root.Metadata);
  const regionsComp = asCompound(root.Regions);
  if (!regionsComp) {
    throw new Error('Invalid .litematic file: missing "Regions" compound.');
  }

  const formatVersion = asNumber(root.Version, 5);
  const mcDataVersion = root.MinecraftDataVersion !== undefined ? asNumber(root.MinecraftDataVersion) : undefined;
  const versionInfo = resolveReleaseVersionFromDataVersion(mcDataVersion);
  const versionWarning =
    mcDataVersion !== undefined && mcDataVersion > 0 && mcDataVersion < 2566
      ? `Minecraft DataVersion (${mcDataVersion}${versionInfo.label ? `, MC ${versionInfo.label}` : ''}) is older than 1.16; some blocks may not render accurately.`
      : undefined;

  const regions: SchematicRegion[] = [];
  let regionIdx = 0;

  for (const [regionName, regionVal] of Object.entries(regionsComp)) {
    const reg = asCompound(regionVal);
    if (!reg) continue;

    const rawPos = readVec3Compound(reg.Position);
    const rawSize = readVec3Compound(reg.Size);
    const sx = Math.abs(rawSize.x);
    const sy = Math.abs(rawSize.y);
    const sz = Math.abs(rawSize.z);
    if (sx === 0 || sy === 0 || sz === 0) continue;

    // Litematica negative sizes extend backwards from Position
    const pos: Vec3 = {
      x: rawSize.x < 0 ? rawPos.x + rawSize.x + 1 : rawPos.x,
      y: rawSize.y < 0 ? rawPos.y + rawSize.y + 1 : rawPos.y,
      z: rawSize.z < 0 ? rawPos.z + rawSize.z + 1 : rawPos.z,
    };

    const rawPalette = Array.isArray(reg.BlockStatePalette) ? reg.BlockStatePalette : [];
    const palette: BlockState[] = rawPalette.map((entry) => {
      const c = asCompound(entry);
      const name = normalizeBlockId(asString(c?.Name, 'minecraft:air'));
      const propsComp = asCompound(c?.Properties);
      let properties: Record<string, string> | undefined;
      if (propsComp) {
        properties = {};
        for (const [pk, pv] of Object.entries(propsComp)) {
          properties[pk] = String(pv);
        }
      }
      return { name, properties };
    });
    if (palette.length === 0) {
      palette.push({ name: 'minecraft:air' });
    }

    const volume = sx * sy * sz;
    const rawBlockStates = reg.BlockStates;
    const blocks =
      rawBlockStates instanceof BigInt64Array
        ? unpackLitematicBlockStates(rawBlockStates, volume, palette.length)
        : new Int32Array(volume);

    let nonAirCount = 0;
    for (let i = 0; i < blocks.length; i++) {
      const st = palette[blocks[i]];
      if (st && !isAirBlock(st.name)) nonAirCount++;
    }

    const blockEntities: Record<string, NbtCompound> = {};
    const rawTileEntities = Array.isArray(reg.TileEntities) ? reg.TileEntities : [];
    for (const teVal of rawTileEntities) {
      const te = asCompound(teVal);
      if (!te) continue;
      const tx = asNumber(te.x, -1);
      const ty = asNumber(te.y, -1);
      const tz = asNumber(te.z, -1);
      if (tx >= 0 && ty >= 0 && tz >= 0 && tx < sx && ty < sy && tz < sz) {
        blockEntities[`${tx},${ty},${tz}`] = te;
      }
    }

    regions.push({
      id: `region-${regionIdx++}`,
      name: regionName,
      position: pos,
      size: { x: sx, y: sy, z: sz },
      palette,
      blocks,
      nonAirCount,
      blockEntities: Object.keys(blockEntities).length > 0 ? blockEntities : undefined,
    });
  }

  if (regions.length === 0) {
    throw new Error('This .litematic file contains no readable regions.');
  }

  const metadata: SchematicMetadata = {
    name: asString(metaComp?.Name, fileName.replace(/\.litematic$/i, '')),
    author: asString(metaComp?.Author) || undefined,
    description: asString(metaComp?.Description) || undefined,
    format: 'litematic',
    formatVersion,
    mcDataVersion,
    mcVersionLabel: versionInfo.label,
    isExactVersion: versionInfo.isExact,
    versionNote: versionInfo.note,
    versionWarning,
    fileName,
    fileSizeBytes,
    timeCreated: metaComp?.TimeCreated !== undefined ? asNumber(metaComp.TimeCreated) : undefined,
    timeModified: metaComp?.TimeModified !== undefined ? asNumber(metaComp.TimeModified) : undefined,
  };

  return finalizeSchematic(metadata, regions);
}

function decodeVarIntArray(data: Int8Array, expectedCount: number): Int32Array {
  const out = new Int32Array(expectedCount);
  let outIdx = 0;
  let i = 0;
  while (i < data.length && outIdx < expectedCount) {
    let value = 0;
    let shift = 0;
    while (i < data.length) {
      const byte = data[i++] & 0xff;
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
      if (shift > 35) throw new Error('Malformed VarInt in Sponge schematic BlockData.');
    }
    out[outIdx++] = value;
  }
  return out;
}

function parseSpongeSchem(
  root: NbtCompound,
  fileName: string,
  fileSizeBytes: number,
): SchematicData {
  // Sponge v3 wraps inside a "Schematic" compound
  const base = asCompound(root.Schematic) ?? root;
  const width = asNumber(base.Width, 0);
  const height = asNumber(base.Height, 0);
  const length = asNumber(base.Length, 0);
  if (width <= 0 || height <= 0 || length <= 0) {
    throw new Error('Invalid .schem file: Width, Height, and Length must be positive integers.');
  }

  const formatVersion = asNumber(base.Version, 2);
  const mcDataVersion = base.DataVersion !== undefined ? asNumber(base.DataVersion) : undefined;
  if (mcDataVersion !== undefined && mcDataVersion > 0 && mcDataVersion < 510) {
    throw new Error(
      `Unsupported Sponge .schem DataVersion (${mcDataVersion}). Java versions newer than 1.10 are supported.`,
    );
  }
  const versionInfo = resolveReleaseVersionFromDataVersion(mcDataVersion);

  // Sponge v3 places palette & data inside "Blocks" compound
  const blocksComp = asCompound(base.Blocks);
  const paletteComp = asCompound(blocksComp?.Palette ?? base.Palette);
  const blockData = (blocksComp?.Data ?? base.BlockData) as Int8Array | undefined;

  if (!paletteComp || !(blockData instanceof Int8Array)) {
    throw new Error('Invalid .schem file: missing Palette or BlockData.');
  }

  let maxIdx = 0;
  for (const val of Object.values(paletteComp)) {
    maxIdx = Math.max(maxIdx, asNumber(val, 0));
  }
  const palette: BlockState[] = new Array(maxIdx + 1).fill(null).map(() => ({ name: 'minecraft:air' }));
  for (const [stateStr, idxVal] of Object.entries(paletteComp)) {
    const idx = asNumber(idxVal, -1);
    if (idx >= 0 && idx < palette.length) {
      palette[idx] = parseBlockStateString(stateStr);
    }
  }

  const volume = width * height * length;
  const blocks = decodeVarIntArray(blockData, volume);

  let nonAirCount = 0;
  for (let i = 0; i < blocks.length; i++) {
    const st = palette[blocks[i]];
    if (st && !isAirBlock(st.name)) nonAirCount++;
  }

  const offsetArr = base.Offset instanceof Int32Array ? base.Offset : null;
  const position: Vec3 = offsetArr && offsetArr.length >= 3
    ? { x: offsetArr[0], y: offsetArr[1], z: offsetArr[2] }
    : { x: 0, y: 0, z: 0 };

  const metaComp = asCompound(base.Metadata);
  const metadata: SchematicMetadata = {
    name: asString(metaComp?.Name, fileName.replace(/\.schem$/i, '')),
    author: asString(metaComp?.Author) || undefined,
    format: 'schem',
    formatVersion,
    mcDataVersion,
    mcVersionLabel: versionInfo.label,
    isExactVersion: versionInfo.isExact,
    versionNote: versionInfo.note,
    fileName,
    fileSizeBytes,
    origin: position,
  };

  const blockEntities: Record<string, NbtCompound> = {};
  const rawBeList = Array.isArray(blocksComp?.BlockEntities)
    ? blocksComp.BlockEntities
    : Array.isArray(base.BlockEntities)
      ? base.BlockEntities
      : Array.isArray(base.TileEntities)
        ? base.TileEntities
        : [];
  for (const entry of rawBeList) {
    const c = asCompound(entry);
    if (!c) continue;
    let bx = -1;
    let by = -1;
    let bz = -1;
    if (c.Pos instanceof Int32Array && c.Pos.length >= 3) {
      bx = c.Pos[0];
      by = c.Pos[1];
      bz = c.Pos[2];
    } else if (Array.isArray(c.Pos) && c.Pos.length >= 3) {
      bx = asNumber(c.Pos[0], -1);
      by = asNumber(c.Pos[1], -1);
      bz = asNumber(c.Pos[2], -1);
    } else {
      bx = asNumber(c.x, -1);
      by = asNumber(c.y, -1);
      bz = asNumber(c.z, -1);
    }
    if (bx < 0 || by < 0 || bz < 0 || bx >= width || by >= height || bz >= length) continue;
    const dataComp = asCompound(c.Data);
    const merged: NbtCompound = dataComp
      ? { ...(c.Id !== undefined ? { id: c.Id } : {}), ...dataComp }
      : { ...c };
    blockEntities[`${bx},${by},${bz}`] = merged;
  }

  return finalizeSchematic(metadata, [
    {
      id: 'region-0',
      name: 'Main Region',
      position,
      size: { x: width, y: height, z: length },
      palette,
      blocks,
      nonAirCount,
      blockEntities: Object.keys(blockEntities).length > 0 ? blockEntities : undefined,
    },
  ]);
}

const LEGACY_BLOCK_IDS: Record<number, string> = {
  0: 'minecraft:air',
  1: 'minecraft:stone',
  2: 'minecraft:grass_block',
  3: 'minecraft:dirt',
  4: 'minecraft:cobblestone',
  5: 'minecraft:oak_planks',
  7: 'minecraft:bedrock',
  8: 'minecraft:water',
  9: 'minecraft:water',
  10: 'minecraft:lava',
  11: 'minecraft:lava',
  12: 'minecraft:sand',
  13: 'minecraft:gravel',
  14: 'minecraft:gold_ore',
  15: 'minecraft:iron_ore',
  16: 'minecraft:coal_ore',
  17: 'minecraft:oak_log',
  18: 'minecraft:oak_leaves',
  20: 'minecraft:glass',
  24: 'minecraft:sandstone',
  35: 'minecraft:white_wool',
  41: 'minecraft:gold_block',
  42: 'minecraft:iron_block',
  43: 'minecraft:stone_slab',
  44: 'minecraft:stone_slab',
  45: 'minecraft:bricks',
  47: 'minecraft:bookshelf',
  48: 'minecraft:mossy_cobblestone',
  49: 'minecraft:obsidian',
  50: 'minecraft:torch',
  53: 'minecraft:oak_stairs',
  54: 'minecraft:chest',
  55: 'minecraft:redstone_wire',
  57: 'minecraft:diamond_block',
  58: 'minecraft:crafting_table',
  61: 'minecraft:furnace',
  63: 'minecraft:oak_sign',
  67: 'minecraft:cobblestone_stairs',
  68: 'minecraft:oak_wall_sign',
  76: 'minecraft:redstone_torch',
  85: 'minecraft:oak_fence',
  87: 'minecraft:netherrack',
  89: 'minecraft:glowstone',
  90: 'minecraft:nether_portal',
  95: 'minecraft:white_stained_glass',
  98: 'minecraft:stone_bricks',
  101: 'minecraft:iron_bars',
  102: 'minecraft:glass_pane',
  109: 'minecraft:stone_brick_stairs',
  119: 'minecraft:end_portal',
  123: 'minecraft:redstone_lamp',
  124: 'minecraft:redstone_lamp',
  133: 'minecraft:emerald_block',
  152: 'minecraft:redstone_block',
  154: 'minecraft:hopper',
  155: 'minecraft:quartz_block',
  159: 'minecraft:terracotta',
  165: 'minecraft:slime_block',
  168: 'minecraft:prismarine',
  169: 'minecraft:sea_lantern',
  209: 'minecraft:end_gateway',
};

function parseLegacySchematic(
  root: NbtCompound,
  fileName: string,
  fileSizeBytes: number,
): SchematicData {
  const width = asNumber(root.Width, 0);
  const height = asNumber(root.Height, 0);
  const length = asNumber(root.Length, 0);
  const rawBlocks = root.Blocks;
  if (width <= 0 || height <= 0 || length <= 0 || !(rawBlocks instanceof Int8Array)) {
    throw new Error('Invalid legacy .schematic file: missing Width/Height/Length or Blocks byte array.');
  }
  const volume = width * height * length;
  const palette: BlockState[] = [{ name: 'minecraft:air' }];
  const paletteLookup = new Map<string, number>([['minecraft:air', 0]]);
  const blocks = new Int32Array(volume);
  let nonAirCount = 0;

  for (let i = 0; i < Math.min(volume, rawBlocks.length); i++) {
    const legacyId = rawBlocks[i] & 0xff;
    const mappedName = LEGACY_BLOCK_IDS[legacyId] ?? (legacyId === 0 ? 'minecraft:air' : 'minecraft:stone');
    let pIdx = paletteLookup.get(mappedName);
    if (pIdx === undefined) {
      pIdx = palette.length;
      palette.push({ name: mappedName });
      paletteLookup.set(mappedName, pIdx);
    }
    blocks[i] = pIdx;
    if (!isAirBlock(mappedName)) nonAirCount++;
  }

  const metadata: SchematicMetadata = {
    name: fileName.replace(/\.schematic$/i, ''),
    format: 'schematic',
    formatVersion: 1,
    mcVersionLabel: '1.12.2 (Legacy)',
    isExactVersion: false,
    versionNote: 'Legacy MCEdit .schematic numeric IDs mapped to modern Java block states.',
    fileName,
    fileSizeBytes,
  };

  const blockEntities: Record<string, NbtCompound> = {};
  const rawTileEntities = Array.isArray(root.TileEntities) ? root.TileEntities : [];
  for (const teVal of rawTileEntities) {
    const te = asCompound(teVal);
    if (!te) continue;
    const tx = asNumber(te.x, -1);
    const ty = asNumber(te.y, -1);
    const tz = asNumber(te.z, -1);
    if (tx >= 0 && ty >= 0 && tz >= 0 && tx < width && ty < height && tz < length) {
      blockEntities[`${tx},${ty},${tz}`] = te;
    }
  }

  return finalizeSchematic(metadata, [
    {
      id: 'region-0',
      name: 'Legacy Schematic',
      position: { x: 0, y: 0, z: 0 },
      size: { x: width, y: height, z: length },
      palette,
      blocks,
      nonAirCount,
      blockEntities: Object.keys(blockEntities).length > 0 ? blockEntities : undefined,
    },
  ]);
}

function parseJavaStructureNbt(
  root: NbtCompound,
  fileName: string,
  fileSizeBytes: number,
): SchematicData {
  const sizeList = Array.isArray(root.size) ? root.size : null;
  const blocksList = Array.isArray(root.blocks) ? root.blocks : null;
  const paletteList = Array.isArray(root.palette)
    ? root.palette
    : Array.isArray(root.palettes) && Array.isArray(root.palettes[0])
      ? (root.palettes[0] as unknown[])
      : null;

  if (!sizeList || sizeList.length !== 3 || !blocksList || !paletteList) {
    throw new Error(
      'This .nbt file is not a valid Minecraft Java structure template (expected "size", "palette", and "blocks" tags). Level saves and player data NBT files are not supported.',
    );
  }

  const sx = asNumber(sizeList[0], 0);
  const sy = asNumber(sizeList[1], 0);
  const sz = asNumber(sizeList[2], 0);
  if (sx <= 0 || sy <= 0 || sz <= 0) {
    throw new Error('Invalid structure .nbt file: structure dimensions must be positive.');
  }

  const palette: BlockState[] = [{ name: 'minecraft:air' }];
  for (const p of paletteList) {
    const c = asCompound(p);
    const name = normalizeBlockId(asString(c?.Name, 'minecraft:air'));
    const propsComp = asCompound(c?.Properties);
    let properties: Record<string, string> | undefined;
    if (propsComp) {
      properties = {};
      for (const [k, v] of Object.entries(propsComp)) {
        properties[k] = String(v);
      }
    }
    palette.push({ name, properties });
  }

  const volume = sx * sy * sz;
  const blocks = new Int32Array(volume);
  const blockEntities: Record<string, NbtCompound> = {};
  let nonAirCount = 0;

  for (const entry of blocksList) {
    const c = asCompound(entry);
    if (!c) continue;
    const pos = Array.isArray(c.pos) ? c.pos : null;
    const stateIdx = asNumber(c.state, -1) + 1;
    if (!pos || pos.length !== 3 || stateIdx < 1 || stateIdx >= palette.length) continue;
    const bx = asNumber(pos[0], -1);
    const by = asNumber(pos[1], -1);
    const bz = asNumber(pos[2], -1);
    if (bx < 0 || by < 0 || bz < 0 || bx >= sx || by >= sy || bz >= sz) continue;
    const flatIdx = bx + bz * sx + by * sx * sz;
    blocks[flatIdx] = stateIdx;
    if (!isAirBlock(palette[stateIdx].name)) nonAirCount++;
    const nbtComp = asCompound(c.nbt);
    if (nbtComp) {
      blockEntities[`${bx},${by},${bz}`] = nbtComp;
    }
  }

  const mcDataVersion = root.DataVersion !== undefined ? asNumber(root.DataVersion) : undefined;
  const versionInfo = resolveReleaseVersionFromDataVersion(mcDataVersion);

  const metadata: SchematicMetadata = {
    name: fileName.replace(/\.nbt$/i, ''),
    author: asString(root.author) || undefined,
    format: 'nbt',
    mcDataVersion,
    mcVersionLabel: versionInfo.label,
    isExactVersion: versionInfo.isExact,
    versionNote: versionInfo.note,
    fileName,
    fileSizeBytes,
  };

  return finalizeSchematic(metadata, [
    {
      id: 'region-0',
      name: 'Structure Template',
      position: { x: 0, y: 0, z: 0 },
      size: { x: sx, y: sy, z: sz },
      palette,
      blocks,
      nonAirCount,
      blockEntities: Object.keys(blockEntities).length > 0 ? blockEntities : undefined,
    },
  ]);
}

function parseBedrockMcstructure(
  root: NbtCompound,
  fileName: string,
  fileSizeBytes: number,
): SchematicData {
  const sizeList = Array.isArray(root.size) ? root.size : null;
  const structure = asCompound(root.structure);
  if (!sizeList || sizeList.length !== 3 || !structure) {
    throw new Error('Invalid .mcstructure file: missing "size" or "structure" compound.');
  }

  const sx = asNumber(sizeList[0], 0);
  const sy = asNumber(sizeList[1], 0);
  const sz = asNumber(sizeList[2], 0);
  if (sx <= 0 || sy <= 0 || sz <= 0) {
    throw new Error('Invalid .mcstructure file: structure dimensions must be positive.');
  }

  const blockIndicesOuter = Array.isArray(structure.block_indices) ? structure.block_indices : null;
  const layer0 = blockIndicesOuter && Array.isArray(blockIndicesOuter[0]) ? blockIndicesOuter[0] : null;
  const paletteRoot = asCompound(structure.palette);
  const defaultPalette = asCompound(paletteRoot?.default);
  const rawBlockPalette = Array.isArray(defaultPalette?.block_palette)
    ? defaultPalette.block_palette
    : null;

  if (!layer0 || !rawBlockPalette) {
    throw new Error('Invalid .mcstructure file: missing block_indices or default.block_palette.');
  }

  const palette: BlockState[] = [{ name: 'minecraft:air' }];
  for (const entry of rawBlockPalette) {
    const c = asCompound(entry);
    const name = normalizeBlockId(asString(c?.name, 'minecraft:air'));
    const statesComp = asCompound(c?.states);
    let properties: Record<string, string> | undefined;
    if (statesComp) {
      properties = {};
      for (const [k, v] of Object.entries(statesComp)) {
        properties[k] = String(v);
      }
    }
    palette.push({ name, properties });
  }

  const volume = sx * sy * sz;
  const blocks = new Int32Array(volume);
  let nonAirCount = 0;

  // Bedrock stores blocks in X-major, then Y, then Z order: z + y*sz + x*sy*sz
  for (let x = 0; x < sx; x++) {
    for (let y = 0; y < sy; y++) {
      for (let z = 0; z < sz; z++) {
        const bedrockIdx = z + y * sz + x * sy * sz;
        if (bedrockIdx >= layer0.length) continue;
        const pVal = asNumber(layer0[bedrockIdx], -1);
        if (pVal < 0 || pVal + 1 >= palette.length) continue;
        const flatIdx = x + z * sx + y * sx * sz;
        blocks[flatIdx] = pVal + 1;
        if (!isAirBlock(palette[pVal + 1].name)) nonAirCount++;
      }
    }
  }

  const originList = Array.isArray(root.structure_world_origin) ? root.structure_world_origin : null;
  const origin: Vec3 = originList && originList.length === 3
    ? {
        x: asNumber(originList[0], 0),
        y: asNumber(originList[1], 0),
        z: asNumber(originList[2], 0),
      }
    : { x: 0, y: 0, z: 0 };

  const formatVersion = asNumber(root.format_version, 1);

  const metadata: SchematicMetadata = {
    name: fileName.replace(/\.mcstructure$/i, ''),
    format: 'mcstructure',
    formatVersion,
    mcVersionLabel: `Bedrock Format v${formatVersion}`,
    isExactVersion: true,
    fileName,
    fileSizeBytes,
    origin,
  };

  const blockEntities: Record<string, NbtCompound> = {};
  const posData = asCompound(defaultPalette?.block_position_data);
  if (posData) {
    for (const [key, val] of Object.entries(posData)) {
      const idx = parseInt(key, 10);
      if (!Number.isFinite(idx) || idx < 0) continue;
      const entry = asCompound(val);
      const be = asCompound(entry?.block_entity_data);
      if (!be) continue;
      const bz = idx % sz;
      const by = Math.floor(idx / sz) % sy;
      const bx = Math.floor(idx / (sz * sy));
      if (bx >= 0 && by >= 0 && bz >= 0 && bx < sx && by < sy && bz < sz) {
        blockEntities[`${bx},${by},${bz}`] = be;
      }
    }
  }

  return finalizeSchematic(metadata, [
    {
      id: 'region-0',
      name: 'Bedrock Structure',
      position: origin,
      size: { x: sx, y: sy, z: sz },
      palette,
      blocks,
      nonAirCount,
      blockEntities: Object.keys(blockEntities).length > 0 ? blockEntities : undefined,
    },
  ]);
}

export function finalizeSchematic(
  metadata: SchematicMetadata,
  regions: SchematicRegion[],
): SchematicData {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const blockCounts: Record<string, number> = {};
  let totalBlocks = 0;

  for (const reg of regions) {
    minX = Math.min(minX, reg.position.x);
    minY = Math.min(minY, reg.position.y);
    minZ = Math.min(minZ, reg.position.z);
    maxX = Math.max(maxX, reg.position.x + reg.size.x);
    maxY = Math.max(maxY, reg.position.y + reg.size.y);
    maxZ = Math.max(maxZ, reg.position.z + reg.size.z);

    for (let i = 0; i < reg.blocks.length; i++) {
      const st = reg.palette[reg.blocks[i]];
      if (!st || isAirBlock(st.name)) continue;
      const norm = normalizeBlockId(st.name);
      blockCounts[norm] = (blockCounts[norm] ?? 0) + 1;
      totalBlocks++;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = minY = minZ = 0;
    maxX = maxY = maxZ = 1;
  }

  const uniqueBlockIds = Object.keys(blockCounts).sort();

  return {
    id: `schem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    metadata,
    minCoord: { x: minX, y: minY, z: minZ },
    size: {
      x: Math.max(1, maxX - minX),
      y: Math.max(1, maxY - minY),
      z: Math.max(1, maxZ - minZ),
    },
    regions,
    totalBlocks,
    uniqueBlockIds,
    blockCounts,
  };
}

export function detectExtension(fileName: string): SupportedExtension | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.litematic')) return '.litematic';
  if (lower.endsWith('.schem')) return '.schem';
  if (lower.endsWith('.schematic')) return '.schematic';
  if (lower.endsWith('.nbt')) return '.nbt';
  if (lower.endsWith('.mcstructure')) return '.mcstructure';
  return null;
}

export function parseSchematicBytes(
  fileName: string,
  bytes: Uint8Array,
): SchematicData {
  const ext = detectExtension(fileName);
  if (!ext) {
    throw new Error(
      `Unsupported file format "${fileName}". Supported formats: .litematic, .schem, .schematic, .nbt, .mcstructure.`,
    );
  }

  if (ext === '.mcstructure') {
    const parsed = parseNbt(bytes, true);
    return parseBedrockMcstructure(parsed.value, fileName, bytes.byteLength);
  }

  const parsed = parseNbt(bytes, false);
  switch (ext) {
    case '.litematic':
      return parseLitematic(parsed.value, fileName, bytes.byteLength);
    case '.schem':
      return parseSpongeSchem(parsed.value, fileName, bytes.byteLength);
    case '.schematic':
      return parseLegacySchematic(parsed.value, fileName, bytes.byteLength);
    case '.nbt':
      return parseJavaStructureNbt(parsed.value, fileName, bytes.byteLength);
  }
}
