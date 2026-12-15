/** Minecraft biomes, block/item identifiers, stack calculations, container layouts, and exports. */

import type { NbtCompound } from './nbtParser';
import type { BiomeDefinition, MaterialEntry } from './types';

export const DEFAULT_BIOMES: BiomeDefinition[] = [
  { id: 'minecraft:plains', name: 'Plains', category: 'Temperate', temperature: 0.8, downfall: 0.4, grassColor: '#91bd59', foliageColor: '#77ab2f', waterColor: '#3f76e4' },
  { id: 'minecraft:forest', name: 'Forest', category: 'Temperate', temperature: 0.7, downfall: 0.8, grassColor: '#79c05a', foliageColor: '#59ae30', waterColor: '#3f76e4' },
  { id: 'minecraft:flower_forest', name: 'Flower Forest', category: 'Temperate', temperature: 0.7, downfall: 0.8, grassColor: '#79c05a', foliageColor: '#59ae30', waterColor: '#3f76e4' },
  { id: 'minecraft:birch_forest', name: 'Birch Forest', category: 'Temperate', temperature: 0.6, downfall: 0.6, grassColor: '#88bb67', foliageColor: '#6ba941', waterColor: '#3f76e4' },
  { id: 'minecraft:dark_forest', name: 'Dark Forest', category: 'Temperate', temperature: 0.7, downfall: 0.8, grassColor: '#507a32', foliageColor: '#59ae30', waterColor: '#3f76e4' },
  { id: 'minecraft:cherry_grove', name: 'Cherry Grove', category: 'Temperate', temperature: 0.5, downfall: 0.8, grassColor: '#b6db61', foliageColor: '#b6db61', waterColor: '#5db7ef' },
  { id: 'minecraft:meadow', name: 'Meadow', category: 'Highland', temperature: 0.5, downfall: 0.8, grassColor: '#83bb6d', foliageColor: '#63a948', waterColor: '#0e4ecf' },
  { id: 'minecraft:jungle', name: 'Jungle', category: 'Lush', temperature: 0.95, downfall: 0.9, grassColor: '#59c93c', foliageColor: '#30bb0b', waterColor: '#3f76e4' },
  { id: 'minecraft:bamboo_jungle', name: 'Bamboo Jungle', category: 'Lush', temperature: 0.95, downfall: 0.9, grassColor: '#59c93c', foliageColor: '#30bb0b', waterColor: '#3f76e4' },
  { id: 'minecraft:lush_caves', name: 'Lush Caves', category: 'Cave', temperature: 0.5, downfall: 0.5, grassColor: '#8eb971', foliageColor: '#71a74d', waterColor: '#3f76e4' },
  { id: 'minecraft:swamp', name: 'Swamp', category: 'Wetland', temperature: 0.8, downfall: 0.9, grassColor: '#6a7039', foliageColor: '#6a7039', waterColor: '#617b64' },
  { id: 'minecraft:mangrove_swamp', name: 'Mangrove Swamp', category: 'Wetland', temperature: 0.8, downfall: 0.9, grassColor: '#6a7039', foliageColor: '#8db127', waterColor: '#3a7a6a' },
  { id: 'minecraft:taiga', name: 'Taiga', category: 'Cold', temperature: 0.25, downfall: 0.8, grassColor: '#86b783', foliageColor: '#68a464', waterColor: '#3f76e4' },
  { id: 'minecraft:snowy_taiga', name: 'Snowy Taiga', category: 'Snowy', temperature: -0.5, downfall: 0.4, grassColor: '#80b497', foliageColor: '#60a17b', waterColor: '#3d57d6' },
  { id: 'minecraft:snowy_plains', name: 'Snowy Plains', category: 'Snowy', temperature: 0.0, downfall: 0.5, grassColor: '#80b497', foliageColor: '#60a17b', waterColor: '#3f76e4' },
  { id: 'minecraft:windswept_hills', name: 'Windswept Hills', category: 'Highland', temperature: 0.2, downfall: 0.3, grassColor: '#8ab689', foliageColor: '#6da36b', waterColor: '#3f76e4' },
  { id: 'minecraft:savanna', name: 'Savanna', category: 'Dry', temperature: 2.0, downfall: 0.0, grassColor: '#bfb755', foliageColor: '#aea42a', waterColor: '#3f76e4' },
  { id: 'minecraft:desert', name: 'Desert', category: 'Dry', temperature: 2.0, downfall: 0.0, grassColor: '#bfb755', foliageColor: '#aea42a', waterColor: '#3f76e4' },
  { id: 'minecraft:badlands', name: 'Badlands', category: 'Dry', temperature: 2.0, downfall: 0.0, grassColor: '#90814d', foliageColor: '#9e814d', waterColor: '#3f76e4' },
  { id: 'minecraft:mushroom_fields', name: 'Mushroom Fields', category: 'Rare', temperature: 0.9, downfall: 1.0, grassColor: '#55c93f', foliageColor: '#2bbb0f', waterColor: '#3f76e4' },
  { id: 'minecraft:warm_ocean', name: 'Warm Ocean', category: 'Ocean', temperature: 0.5, downfall: 0.5, grassColor: '#8eb971', foliageColor: '#71a74d', waterColor: '#43d5ee' },
  { id: 'minecraft:lukewarm_ocean', name: 'Lukewarm Ocean', category: 'Ocean', temperature: 0.5, downfall: 0.5, grassColor: '#8eb971', foliageColor: '#71a74d', waterColor: '#45adf2' },
  { id: 'minecraft:cold_ocean', name: 'Cold Ocean', category: 'Ocean', temperature: 0.5, downfall: 0.5, grassColor: '#8eb971', foliageColor: '#71a74d', waterColor: '#3d57d6' },
  { id: 'minecraft:pale_garden', name: 'Pale Garden', category: 'Temperate', temperature: 0.7, downfall: 0.8, grassColor: '#778272', foliageColor: '#878d76', waterColor: '#76889d' },
  { id: 'minecraft:nether_wastes', name: 'Nether Wastes', category: 'Nether', temperature: 2.0, downfall: 0.0, grassColor: '#bfb755', foliageColor: '#aea42a', waterColor: '#3f76e4' },
  { id: 'minecraft:the_end', name: 'The End', category: 'End', temperature: 0.5, downfall: 0.5, grassColor: '#8eb971', foliageColor: '#71a74d', waterColor: '#3f76e4' },
];

export function getBiomeById(id: string): BiomeDefinition {
  return DEFAULT_BIOMES.find((b) => b.id === id) ?? DEFAULT_BIOMES[0];
}

export function normalizeBlockId(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return 'minecraft:air';
  return trimmed.includes(':') ? trimmed : `minecraft:${trimmed}`;
}

export function stripNamespace(id: string): string {
  const idx = id.indexOf(':');
  return idx >= 0 ? id.slice(idx + 1) : id;
}

export function isAirBlock(id: string): boolean {
  const short = stripNamespace(normalizeBlockId(id));
  return (
    short === 'air' ||
    short === 'cave_air' ||
    short === 'void_air' ||
    short === 'structure_void'
  );
}

export function formatBlockName(id: string): string {
  const short = stripNamespace(normalizeBlockId(id));
  return short
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function formatStackCount(count: number, stackSize: number): string {
  if (stackSize <= 1) return `${count}`;
  const stacks = Math.floor(count / stackSize);
  const remainder = count % stackSize;
  if (stacks === 0) return `${count}`;
  return `${count} (${stacks}s${remainder})`;
}

export function getBlockStackSize(id: string): number {
  const short = stripNamespace(normalizeBlockId(id));
  if (
    short.includes('shulker_box') ||
    short.endsWith('_bed') ||
    short === 'cake' ||
    short === 'water' ||
    short === 'lava' ||
    short === 'powder_snow'
  ) {
    return 1;
  }
  if (
    short.endsWith('_sign') ||
    short.endsWith('_hanging_sign') ||
    short.endsWith('_banner') ||
    short === 'armor_stand'
  ) {
    return 16;
  }
  return 64;
}

const BLOCK_TO_ITEM_MAP: Record<string, string> = {
  redstone_wire: 'minecraft:redstone',
  tripwire: 'minecraft:string',
  wall_torch: 'minecraft:torch',
  soul_wall_torch: 'minecraft:soul_torch',
  redstone_wall_torch: 'minecraft:redstone_torch',
  copper_wall_torch: 'minecraft:copper_torch',
  water: 'minecraft:water_bucket',
  lava: 'minecraft:lava_bucket',
  powder_snow: 'minecraft:powder_snow_bucket',
  water_cauldron: 'minecraft:cauldron',
  lava_cauldron: 'minecraft:cauldron',
  powder_snow_cauldron: 'minecraft:cauldron',
  wheat: 'minecraft:wheat_seeds',
  carrots: 'minecraft:carrot',
  potatoes: 'minecraft:potato',
  beetroots: 'minecraft:beetroot_seeds',
  cocoa: 'minecraft:cocoa_beans',
  sweet_berry_bush: 'minecraft:sweet_berries',
  melon_stem: 'minecraft:melon_seeds',
  attached_melon_stem: 'minecraft:melon_seeds',
  pumpkin_stem: 'minecraft:pumpkin_seeds',
  attached_pumpkin_stem: 'minecraft:pumpkin_seeds',
  bamboo_sapling: 'minecraft:bamboo',
  tall_seagrass: 'minecraft:seagrass',
  kelp_plant: 'minecraft:kelp',
  twisting_vines_plant: 'minecraft:twisting_vines',
  weeping_vines_plant: 'minecraft:weeping_vines',
  cave_vines: 'minecraft:glow_berries',
  cave_vines_plant: 'minecraft:glow_berries',
  big_dripleaf_stem: 'minecraft:big_dripleaf',
  piston_head: 'minecraft:piston',
  moving_piston: 'minecraft:piston',
  frosted_ice: 'minecraft:ice',
  portal: 'minecraft:nether_portal',
  sign: 'minecraft:oak_sign',
  standing_sign: 'minecraft:oak_sign',
  wall_sign: 'minecraft:oak_sign',
  darkoak_standing_sign: 'minecraft:dark_oak_sign',
  darkoak_wall_sign: 'minecraft:dark_oak_sign',
};

/** Maps a placed block ID to the corresponding inventory item ID when they differ. */
export function resolveItemIdForBlock(blockId: string): string {
  const norm = normalizeBlockId(blockId);
  const short = stripNamespace(norm);
  if (BLOCK_TO_ITEM_MAP[short]) return BLOCK_TO_ITEM_MAP[short];
  if (short.includes('_wall_hanging_sign')) {
    return `minecraft:${short.replace('_wall_hanging_sign', '_hanging_sign')}`;
  }
  if (short.endsWith('_wall_sign')) {
    return `minecraft:${short.replace('_wall_sign', '_sign')}`;
  }
  if (short.endsWith('_standing_sign')) {
    return `minecraft:${short.replace('_standing_sign', '_sign')}`;
  }
  if (short.endsWith('_wall_banner')) {
    return `minecraft:${short.replace('_wall_banner', '_banner')}`;
  }
  if (short.endsWith('_wall_head')) {
    return `minecraft:${short.replace('_wall_head', '_head')}`;
  }
  if (short.endsWith('_wall_skull')) {
    return `minecraft:${short.replace('_wall_skull', '_skull')}`;
  }
  if (short.endsWith('_wall_fan')) {
    return `minecraft:${short.replace('_wall_fan', '_fan')}`;
  }
  if (short.startsWith('potted_')) {
    return `minecraft:${short.slice('potted_'.length)}`;
  }
  return norm;
}

export function getBlockLuminance(
  blockId: string,
  properties?: Record<string, string>,
): number {
  const short = stripNamespace(normalizeBlockId(blockId));
  if (
    short === 'glowstone' ||
    short === 'sea_lantern' ||
    short === 'shroomlight' ||
    short === 'jack_o_lantern' ||
    short === 'beacon' ||
    short === 'conduit' ||
    short === 'lantern' ||
    short === 'lava' ||
    short === 'froglight' ||
    short.endsWith('_froglight') ||
    short === 'copper_bulb' ||
    short === 'end_portal' ||
    short === 'end_gateway'
  ) {
    if (short === 'copper_bulb' && properties?.lit === 'false') return 0;
    return 15;
  }
  if (short === 'redstone_lamp' || short === 'furnace' || short === 'blast_furnace' || short === 'smoker') {
    return properties?.lit === 'true' ? 15 : 0;
  }
  if (short === 'campfire' || short === 'soul_campfire') {
    return properties?.lit === 'false' ? 0 : short === 'soul_campfire' ? 10 : 15;
  }
  if (short === 'torch' || short === 'wall_torch' || short === 'end_rod') return 14;
  if (short === 'soul_torch' || short === 'soul_wall_torch' || short === 'soul_lantern') return 10;
  if (short === 'crying_obsidian' || short === 'nether_portal' || short === 'portal') return 11;
  if (short === 'redstone_torch' || short === 'redstone_wall_torch') {
    return properties?.lit === 'false' ? 0 : 7;
  }
  if (short === 'enchanting_table' || short === 'ender_chest' || short === 'glow_lichen') return 7;
  if (short === 'magma_block') return 3;
  return 0;
}

export interface ContainerLayout {
  slots: number;
  columns: number;
  singleItemKey?: string;
}

export interface InventorySlotItem {
  slot: number;
  id: string;
  count: number;
  nbt?: NbtCompound;
}

export function getContainerLayout(blockId: string): ContainerLayout | null {
  const short = stripNamespace(normalizeBlockId(blockId));
  if (
    short === 'chest' ||
    short === 'trapped_chest' ||
    short === 'barrel' ||
    short.endsWith('copper_chest') ||
    short === 'shulker_box' ||
    short.endsWith('_shulker_box')
  ) {
    return { slots: 27, columns: 9 };
  }
  if (short === 'dispenser' || short === 'dropper' || short === 'crafter') {
    return { slots: 9, columns: 3 };
  }
  if (short === 'hopper') {
    return { slots: 5, columns: 5 };
  }
  if (short === 'furnace' || short === 'blast_furnace' || short === 'smoker') {
    return { slots: 3, columns: 3 };
  }
  if (short === 'brewing_stand') {
    return { slots: 5, columns: 5 };
  }
  if (short === 'campfire' || short === 'soul_campfire') {
    return { slots: 4, columns: 4 };
  }
  if (short === 'chiseled_bookshelf') {
    return { slots: 6, columns: 3 };
  }
  if (short === 'shelf' || short.endsWith('_shelf')) {
    return { slots: 3, columns: 3 };
  }
  if (short === 'jukebox') {
    return { slots: 1, columns: 1, singleItemKey: 'RecordItem' };
  }
  if (short === 'lectern') {
    return { slots: 1, columns: 1, singleItemKey: 'Book' };
  }
  if (short === 'decorated_pot' || short === 'suspicious_sand' || short === 'suspicious_gravel') {
    return { slots: 1, columns: 1, singleItemKey: 'item' };
  }
  return null;
}

function asCompound(v: unknown): NbtCompound | null {
  if (v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v)) {
    return v as NbtCompound;
  }
  return null;
}

function asNumber(v: unknown, fallback = 0): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'bigint') return Number(v);
  return fallback;
}

/** Extracts inventory items and container grid dimensions from a block entity. */
export function extractBlockEntityInventory(
  blockId: string,
  blockEntity?: NbtCompound,
): { slots: number; columns: number; items: Map<number, InventorySlotItem> } | null {
  const knownLayout = getContainerLayout(blockId);
  const items = new Map<number, InventorySlotItem>();

  if (blockEntity) {
    if (knownLayout?.singleItemKey) {
      const single = asCompound(blockEntity[knownLayout.singleItemKey]);
      if (single && typeof single.id === 'string' && single.id) {
        const count = Math.max(1, asNumber(single.count ?? single.Count, 1));
        items.set(0, { slot: 0, id: normalizeBlockId(single.id), count, nbt: single });
      }
    }

    const rawItems = Array.isArray(blockEntity.Items)
      ? blockEntity.Items
      : Array.isArray(blockEntity.items)
        ? blockEntity.items
        : null;

    if (rawItems) {
      rawItems.forEach((entry, idx) => {
        const c = asCompound(entry);
        if (!c || typeof c.id !== 'string' || !c.id) return;
        const slot = c.Slot !== undefined ? asNumber(c.Slot, idx) : c.slot !== undefined ? asNumber(c.slot, idx) : idx;
        const count = Math.max(1, asNumber(c.count ?? c.Count, 1));
        items.set(slot, { slot, id: normalizeBlockId(c.id), count, nbt: c });
      });
    }
  }

  if (knownLayout) {
    let maxSlot = knownLayout.slots - 1;
    for (const s of items.keys()) {
      if (s > maxSlot) maxSlot = s;
    }
    return { slots: maxSlot + 1, columns: knownLayout.columns, items };
  }

  if (items.size > 0) {
    let maxSlot = 0;
    for (const s of items.keys()) {
      if (s > maxSlot) maxSlot = s;
    }
    const slots = maxSlot + 1;
    return { slots, columns: Math.min(9, Math.max(1, slots)), items };
  }

  return null;
}

export function buildMaterialList(blockCounts: Record<string, number>): MaterialEntry[] {
  const rows: MaterialEntry[] = [];
  for (const [blockId, count] of Object.entries(blockCounts)) {
    if (count <= 0 || isAirBlock(blockId)) continue;
    const stackSize = getBlockStackSize(blockId);
    const displayName = formatBlockName(blockId);
    rows.push({
      blockId,
      displayName,
      count,
      stackSize,
      stackFormatted: formatStackCount(count, stackSize),
    });
  }
  rows.sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName));
  return rows;
}

export function formatMaterialsExport(
  rows: MaterialEntry[],
  format: 'text' | 'csv' | 'json',
  schematicName: string,
): string {
  if (format === 'json') {
    return JSON.stringify(
      {
        schematic: schematicName,
        totalUniqueBlocks: rows.length,
        totalBlocks: rows.reduce((acc, r) => acc + r.count, 0),
        materials: rows.map((r) => ({
          blockId: r.blockId,
          displayName: r.displayName,
          count: r.count,
          stackSize: r.stackSize,
          stacks: r.stackFormatted,
        })),
      },
      null,
      2,
    );
  }
  if (format === 'csv') {
    const header = 'Display Name,Block ID,Count,Stack Equivalent';
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = rows.map((r) =>
      [esc(r.displayName), esc(r.blockId), String(r.count), esc(r.stackFormatted)].join(','),
    );
    return [header, ...lines].join('\n');
  }
  const header = `Material List\n${'='.repeat(48)}`;
  const nameWidth = Math.max(0, ...rows.map((r) => r.displayName.length));
  const countWidth = Math.max(0, ...rows.map((r) => r.stackFormatted.length));
  const lines = rows.map(
    (r) =>
      `${r.displayName.padEnd(nameWidth)}  ${r.stackFormatted.padStart(countWidth)}  (${r.blockId})`,
  );
  return `${header}\n${lines.join('\n')}\n`;
}
