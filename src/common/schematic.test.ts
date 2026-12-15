import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'fflate';
import { parseSearchQuery, evaluateSearchQuery, replaceTokenInQuery } from './searchDsl';
import { parseSchematicBytes, resolveReleaseVersionFromDataVersion } from './schematicLoader';
import { buildRedstoneStorageSample } from './sampleSchematics';
import { buildMaterialList, formatMaterialsExport, formatStackCount, getBlockStackSize } from './minecraftData';

// Helper to craft real binary big-endian Java Structure NBT bytes for parser tests
function buildTestJavaStructureNbtBytes(): Uint8Array {
  const chunks: number[] = [];
  const pushU16 = (v: number) => {
    chunks.push((v >> 8) & 0xff, v & 0xff);
  };
  const pushI32 = (v: number) => {
    chunks.push((v >> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
  };
  const pushStr = (s: string) => {
    const enc = new TextEncoder().encode(s);
    pushU16(enc.length);
    for (const b of enc) chunks.push(b);
  };
  // Root TAG_Compound("")
  chunks.push(10);
  pushStr('');
  // DataVersion = 3955 (1.21.1)
  chunks.push(3);
  pushStr('DataVersion');
  pushI32(3955);
  // size: TAG_List of 3 TAG_Int -> [2, 1, 2]
  chunks.push(9);
  pushStr('size');
  chunks.push(3);
  pushI32(3);
  pushI32(2);
  pushI32(1);
  pushI32(2);
  // palette: TAG_List of 1 TAG_Compound -> [{ Name: "minecraft:diamond_block" }]
  chunks.push(9);
  pushStr('palette');
  chunks.push(10);
  pushI32(1);
  chunks.push(8);
  pushStr('Name');
  pushStr('minecraft:diamond_block');
  chunks.push(0); // end palette entry
  // blocks: TAG_List of 2 TAG_Compound
  chunks.push(9);
  pushStr('blocks');
  chunks.push(10);
  pushI32(2);
  for (const [x, y, z] of [
    [0, 0, 0],
    [1, 0, 1],
  ]) {
    chunks.push(3);
    pushStr('state');
    pushI32(0);
    chunks.push(9);
    pushStr('pos');
    chunks.push(3);
    pushI32(3);
    pushI32(x);
    pushI32(y);
    pushI32(z);
    chunks.push(0); // end block
  }
  chunks.push(0); // end root
  return gzipSync(new Uint8Array(chunks));
}

test('Search DSL parses boolean expressions, negation, parentheses, and layer ranges', () => {
  const blocks = ['minecraft:hopper', 'minecraft:chest', 'minecraft:trapped_chest', 'minecraft:stone_bricks'];
  const parsed = parseSearchQuery('layery:2-5 && (hopper || chest)', blocks, 'y');
  assert.equal(parsed.error, null);
  assert.equal(parsed.hasBlockFilter, true);
  assert.equal(parsed.hasLayerFilter, true);
  assert.deepEqual(parsed.layerOverrides.y, { min: 2, max: 5 });
  assert.equal(parsed.unknownBlocks.length, 0);

  assert.equal(evaluateSearchQuery(parsed.ast, 'minecraft:hopper', 0, 3, 0, 'y'), true);
  assert.equal(evaluateSearchQuery(parsed.ast, 'minecraft:hopper', 0, 6, 0, 'y'), false);
  assert.equal(evaluateSearchQuery(parsed.ast, 'minecraft:stone_bricks', 0, 3, 0, 'y'), false);

  const neg = parseSearchQuery('!(hopper || chest)', blocks, 'y');
  assert.equal(neg.error, null);
  assert.equal(evaluateSearchQuery(neg.ast, 'minecraft:stone_bricks', 0, 0, 0, 'y'), true);
  assert.equal(evaluateSearchQuery(neg.ast, 'minecraft:chest', 0, 0, 0, 'y'), false);
});

test('Search DSL flags unknown blocks and suggests similar block IDs', () => {
  const blocks = ['minecraft:trapped_chest', 'minecraft:hopper', 'minecraft:stone_bricks'];
  const parsed = parseSearchQuery('layer:12 && (chest || hoppr)', blocks, 'x');
  assert.equal(parsed.error, null);
  assert.deepEqual(parsed.layerOverrides.x, { min: 12, max: 12 });
  assert.equal(parsed.unknownBlocks.length, 2);
  assert.equal(parsed.unknownBlocks[0].normalizedId, 'minecraft:chest');
  assert.ok(parsed.unknownBlocks[0].suggestions.includes('minecraft:trapped_chest'));
  assert.ok(parsed.unknownBlocks[1].suggestions.includes('minecraft:hopper'));

  const replaced = replaceTokenInQuery(
    'layer:12 && (chest || hoppr)',
    parsed.unknownBlocks[0],
    'minecraft:trapped_chest',
  );
  assert.equal(replaced, 'layer:12 && (trapped_chest || hoppr)');
});

test('Binary gzipped Java structure .nbt parses accurately and rejects unrelated NBT', () => {
  const validBytes = buildTestJavaStructureNbtBytes();
  const schem = parseSchematicBytes('mini_vault.nbt', validBytes);
  assert.equal(schem.metadata.format, 'nbt');
  assert.equal(schem.metadata.mcVersionLabel, '1.21.1');
  assert.equal(schem.totalBlocks, 2);
  assert.equal(schem.blockCounts['minecraft:diamond_block'], 2);

  // Unrelated NBT (empty compound) must throw clear message
  const unrelatedBytes = new Uint8Array([10, 0, 0, 0]);
  assert.throws(
    () => parseSchematicBytes('level.nbt', unrelatedBytes),
    /not a valid Minecraft Java structure template/i,
  );
});

test('Version resolver ignores snapshots and matches releases', () => {
  const exact = resolveReleaseVersionFromDataVersion(3955);
  assert.equal(exact.label, '1.21.1');
  assert.equal(exact.isExact, true);

  const snap = resolveReleaseVersionFromDataVersion(3999);
  assert.equal(snap.label, '1.21.1');
  assert.equal(snap.isExact, false);
});

test('Material list calculates accurate stack counts and distinguishes items from blocks', () => {
  assert.equal(getBlockStackSize('minecraft:oak_sign'), 16);
  assert.equal(getBlockStackSize('minecraft:red_bed'), 1);
  assert.equal(getBlockStackSize('minecraft:slime_block'), 64);
  assert.equal(formatStackCount(65, 64), '65 (1s1)');
  assert.equal(formatStackCount(128, 64), '128 (2s0)');
  assert.equal(formatStackCount(33, 16), '33 (2s1)');

  const sample = buildRedstoneStorageSample();
  assert.equal(sample.regions.length, 3);
  assert.ok(sample.totalBlocks > 500);
  const mats = buildMaterialList(sample.blockCounts);
  const redstone = mats.find((m) => m.blockId === 'minecraft:redstone_wire');
  assert.ok(redstone);
  assert.equal(redstone.itemId, 'minecraft:redstone');
  assert.equal(redstone.itemDisplayName, 'Redstone Dust');

  const csv = formatMaterialsExport(mats, 'csv', sample.metadata.name);
  assert.ok(csv.includes('Display Name,Block ID,Count'));
  const json = JSON.parse(formatMaterialsExport(mats, 'json', sample.metadata.name));
  assert.equal(json.schematic, 'Redstone Storage Hall');
});
