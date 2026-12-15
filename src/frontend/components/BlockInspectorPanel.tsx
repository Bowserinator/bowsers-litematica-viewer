/** Selected block inspector showing blockstate properties, wrapped NBT data, and container inventory grid. */

import React, { useEffect, useMemo } from 'react';
import {
  extractBlockEntityInventory,
  formatBlockName,
  formatStackCount,
  getBlockStackSize,
} from '../../common/minecraftData';
import type { NbtCompound, NbtTagValue } from '../../common/nbtParser';
import type { BiomeDefinition, SelectedBlockInfo } from '../../common/types';
import type { ResourcePackManager } from '../viewer/resourcePack';
import { IconClose } from './CarbonIcons';
import { ItemModelIcon } from './ItemModelIcon';

interface BlockInspectorPanelProps {
  selected: SelectedBlockInfo;
  biome: BiomeDefinition;
  resourcePack: ResourcePackManager;
  packVersion: number;
  hidden: boolean;
  highlighted: boolean;
  onHighlightType: (blockId: string) => void;
  onHideType: (blockId: string) => void;
  onFocus: () => void;
  onClose: () => void;
}

const actionBtnClass = (active: boolean, grow: boolean) =>
  `${grow ? 'flex-1 ' : ''}border px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
    active
      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
  }`;

const OMITTED_NBT_KEYS = new Set(['x', 'y', 'z', 'Items', 'items']);

function formatNbtValue(val: NbtTagValue): string {
  if (typeof val === 'bigint') return `${val.toString()}L`;
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return String(val);
  if (val instanceof Int8Array || val instanceof Int32Array || val instanceof BigInt64Array) {
    return `[${Array.from(val as ArrayLike<number | bigint>, (v) => String(v)).join(', ')}]`;
  }
  if (Array.isArray(val)) {
    return `[${val.map((v) => formatNbtValue(v)).join(', ')}]`;
  }
  if (val && typeof val === 'object') {
    const entries = Object.entries(val as NbtCompound).map(
      ([k, v]) => `${k}: ${formatNbtValue(v)}`,
    );
    return `{${entries.join(', ')}}`;
  }
  return String(val);
}

export const BlockInspectorPanel: React.FC<BlockInspectorPanelProps> = ({
  selected,
  biome,
  resourcePack,
  packVersion,
  hidden,
  highlighted,
  onHighlightType,
  onHideType,
  onFocus,
  onClose,
}) => {
  const displayName = formatBlockName(selected.state.name);
  const stackSize = getBlockStackSize(selected.state.name);
  const countLabel = formatStackCount(selected.countInBuild, stackSize);
  const propEntries = selected.state.properties
    ? Object.entries(selected.state.properties)
    : [];

  const inventory = useMemo(
    () => extractBlockEntityInventory(selected.state.name, selected.blockEntity),
    [selected.state.name, selected.blockEntity],
  );

  const extraNbtEntries = useMemo(() => {
    if (!selected.blockEntity) return [];
    return Object.entries(selected.blockEntity).filter(([k]) => !OMITTED_NBT_KEYS.has(k));
  }, [selected.blockEntity]);

  useEffect(() => {
    const ids = [selected.state.name];
    if (inventory) {
      for (const item of inventory.items.values()) {
        ids.push(item.id);
      }
    }
    void resourcePack.ensureItemsLoaded(ids);
  }, [selected.state.name, inventory, resourcePack, packVersion]);

  const widePanel = inventory !== null && inventory.columns >= 7;

  return (
    <aside
      aria-label="Selected block details"
      data-testid="block-inspector-panel"
      className={`pointer-events-auto ${widePanel ? 'w-[304px]' : 'w-[264px]'} max-h-[calc(100vh-248px)] flex flex-col shrink-0 border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs`}
    >
      <div className="flex items-start gap-2.5 p-3 shrink-0">
        <ItemModelIcon
          itemId={selected.state.name}
          alt={displayName}
          biome={biome}
          resourcePack={resourcePack}
          packVersion={packVersion}
          size={48}
          className="border border-[var(--border-subtle)] bg-[var(--bg-toolbar)] shrink-0"
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-1">
            <div className="font-semibold text-[var(--text-primary)] leading-tight break-words">
              {displayName}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={hidden}
              title={hidden ? 'Show this block type before closing' : undefined}
              aria-label="Close block inspector"
              className="p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 shrink-0"
            >
              <IconClose size={13} />
            </button>
          </div>
          <div className="select-text font-mono text-[11px] text-[var(--text-muted)] [overflow-wrap:anywhere] mt-0.5">
            {selected.state.name}
          </div>
          {propEntries.length > 0 && (
            <div className="select-text mt-1 font-mono text-[10px] leading-snug text-[var(--text-secondary)] whitespace-normal [overflow-wrap:anywhere]">
              {propEntries.map(([k, v]) => `${k}=${v}`).join(', ')}
            </div>
          )}
        </div>
      </div>

      <div className="min-h-0 overflow-y-auto">
        <div className="border-t border-[var(--border-subtle)] px-3 py-2 flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
          <div className="flex justify-between tabular-nums">
            <span>Position</span>
            <span className="select-text font-mono text-[var(--text-primary)]">
              {selected.x}, {selected.y}, {selected.z}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Region</span>
            <span className="text-[var(--text-primary)] text-right [overflow-wrap:anywhere]">
              {selected.regionName}
            </span>
          </div>
          <div className="flex justify-between tabular-nums">
            <span>In build</span>
            <span className="font-mono text-[var(--text-primary)]">
              {countLabel} blocks
            </span>
          </div>
        </div>

        {inventory && (
          <div className="border-t border-[var(--border-subtle)] px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text-primary)]">Inventory</span>
              <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                {inventory.items.size} / {inventory.slots} slots
              </span>
            </div>
            <div
              data-testid="block-inspector-inventory"
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${inventory.columns}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: inventory.slots }, (_, slotIdx) => {
                const item = inventory.items.get(slotIdx);
                const itemName = item ? formatBlockName(item.id) : '';
                return (
                  <div
                    key={slotIdx}
                    title={
                      item
                        ? `${itemName} (${item.id}) × ${item.count}`
                        : `Slot ${slotIdx} (empty)`
                    }
                    className="relative aspect-square flex items-center justify-center border border-[var(--border-strong)] bg-[var(--bg-toolbar)]"
                  >
                    {item && (
                      <>
                        <ItemModelIcon
                          itemId={item.id}
                          alt={itemName}
                          biome={biome}
                          resourcePack={resourcePack}
                          packVersion={packVersion}
                          size={26}
                          className="w-[82%] h-[82%] object-contain"
                        />
                        {item.count > 1 && (
                          <span
                            className="pointer-events-none absolute right-0.5 bottom-0 font-mono text-[10px] font-bold leading-none text-white"
                            style={{ textShadow: '1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000' }}
                          >
                            {item.count}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {extraNbtEntries.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] px-3 py-2 space-y-1">
            <div className="text-[11px] font-medium text-[var(--text-primary)]">NBT Data</div>
            <div
              data-testid="block-inspector-nbt"
              className="select-text max-h-40 overflow-y-auto pr-1 space-y-1 font-mono text-[10px] leading-snug text-[var(--text-secondary)]"
            >
              {extraNbtEntries.map(([k, v]) => (
                <div key={k} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <span className="text-[var(--text-primary)]">{k}:</span>{' '}
                  <span>{formatNbtValue(v)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-[var(--border-subtle)] p-2 flex gap-1.5 bg-[var(--bg-toolbar)] shrink-0">
        <button
          type="button"
          aria-pressed={highlighted}
          onClick={() => onHighlightType(selected.state.name)}
          className={actionBtnClass(highlighted, true)}
        >
          Highlight these
        </button>
        <button
          type="button"
          aria-pressed={hidden}
          onClick={() => onHideType(selected.state.name)}
          className={actionBtnClass(hidden, true)}
        >
          Hide these
        </button>
        <button
          type="button"
          onClick={onFocus}
          title="Center camera on selected block (F)"
          className={actionBtnClass(false, false)}
        >
          Focus
        </button>
      </div>
    </aside>
  );
};
