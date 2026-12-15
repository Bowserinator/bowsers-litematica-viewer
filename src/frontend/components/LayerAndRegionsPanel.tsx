import React, { useRef } from 'react';
import type {
  LayerMode,
  LayerSliceState,
  SchematicRegion,
  SliceAxis,
} from '../../common/types';
import { IconChevronDown, IconChevronUp, IconClose, IconEye, IconEyeOff } from './CarbonIcons';
import { FlatSwitch, ToggleGroup } from './CommonUI';

interface LayerPanelProps {
  layerState: LayerSliceState;
  maxIndex: number; // inclusive max (size[axis] - 1)
  onChange: (next: LayerSliceState) => void;
  onStep: (delta: number) => void;
}

/**
 * Vertical layer slice panel (~50% viewport height).
 * Going UP on the vertical slider increases the layer coordinate.
 * Range mode enforces at least 1 block separation between endpoints.
 */
export const LayerPanel: React.FC<LayerPanelProps> = ({
  layerState,
  maxIndex,
  onChange,
  onStep,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const safeMax = Math.max(1, maxIndex);

  const valueToPercent = (v: number) =>
    Math.max(0, Math.min(100, (v / safeMax) * 100));

  const clientYToValue = (clientY: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return 0;
    // Top of track = maxIndex, bottom of track = 0
    const ratio = 1 - (clientY - rect.top) / rect.height;
    return Math.max(0, Math.min(maxIndex, Math.round(ratio * maxIndex)));
  };

  const startDrag = (handle: 'single' | 'min' | 'max') => (e: React.PointerEvent) => {
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}

    const update = (cy: number) => {
      const val = clientYToValue(cy);
      if (handle === 'single') {
        onChange({ ...layerState, single: val });
      } else if (handle === 'min') {
        const clamped = Math.min(val, Math.max(0, layerState.rangeMax - 1));
        onChange({ ...layerState, rangeMin: clamped });
      } else {
        const clamped = Math.max(val, Math.min(maxIndex, layerState.rangeMin + 1));
        onChange({ ...layerState, rangeMax: clamped });
      }
    };

    update(e.clientY);

    const onMove = (ev: PointerEvent) => update(ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleTrackClick = (e: React.MouseEvent) => {
    const val = clientYToValue(e.clientY);
    if (layerState.mode === 'single') {
      onChange({ ...layerState, single: val });
    } else {
      const distMin = Math.abs(val - layerState.rangeMin);
      const distMax = Math.abs(val - layerState.rangeMax);
      if (distMin <= distMax) {
        onChange({
          ...layerState,
          rangeMin: Math.min(val, Math.max(0, layerState.rangeMax - 1)),
        });
      } else {
        onChange({
          ...layerState,
          rangeMax: Math.max(val, Math.min(maxIndex, layerState.rangeMin + 1)),
        });
      }
    }
  };

  const labelReadout =
    layerState.mode === 'single'
      ? `${layerState.single}`
      : `${layerState.rangeMin}–${layerState.rangeMax}`;

  return (
    <aside
      aria-label="Layer slice controls"
      data-testid="layer-slice-panel"
      className="pointer-events-auto flex flex-col items-center gap-1.5 w-[156px] h-[52vh] min-h-[260px] max-h-[520px] shrink border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2 text-xs select-none"
    >
      {/* X Y Z axis toggle */}
      <ToggleGroup<SliceAxis>
        ariaLabel="Slice axis"
        compact
        value={layerState.axis}
        onChange={(axis) => onChange({ ...layerState, axis })}
        options={[
          { value: 'x', label: 'X' },
          { value: 'y', label: 'Y' },
          { value: 'z', label: 'Z' },
        ]}
      />

      {/* Single layer vs multi-layer range toggle */}
      <ToggleGroup<LayerMode>
        ariaLabel="Layer slice mode"
        compact
        value={layerState.mode}
        onChange={(mode) => {
          if (mode === 'range') {
            const rMin = Math.min(layerState.rangeMin, Math.max(0, maxIndex - 1));
            const rMax = Math.max(layerState.rangeMax, Math.min(maxIndex, rMin + 1));
            onChange({ ...layerState, mode, rangeMin: rMin, rangeMax: rMax });
          } else {
            onChange({ ...layerState, mode });
          }
        }}
        options={[
          { value: 'single', label: '1 Layer' },
          { value: 'range', label: 'Range' },
        ]}
      />

      {/* Current layer number readout */}
      <div className="text-center font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
        {labelReadout}{' '}
        <span className="text-[11px] font-normal text-[var(--text-muted)]">/ {maxIndex}</span>
      </div>

      {/* Vertical slider (up = higher) */}
      <div className="flex-1 min-h-[60px] flex items-center justify-center w-full py-1">
        <div
          ref={trackRef}
          onClick={handleTrackClick}
          className="relative w-3 h-full bg-[var(--border-subtle)] cursor-pointer touch-none"
        >
          {layerState.mode === 'single' ? (
            <>
              <div
                className="absolute bottom-0 left-0 right-0 bg-[var(--accent)]"
                style={{ height: `${valueToPercent(layerState.single)}%` }}
              />
              <button
                type="button"
                role="slider"
                aria-label="Active layer"
                aria-valuemin={0}
                aria-valuemax={maxIndex}
                aria-valuenow={layerState.single}
                onPointerDown={startDrag('single')}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    onStep(1);
                  } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
                    e.preventDefault();
                    onStep(-1);
                  }
                }}
                style={{ bottom: `calc(${valueToPercent(layerState.single)}% - 7px)` }}
                className="absolute left-1/2 -translate-x-1/2 w-6 h-3.5 border border-[var(--bg-surface)] bg-[var(--accent)] cursor-pointer touch-none"
              />
            </>
          ) : (
            <>
              <div
                className="absolute left-0 right-0 bg-[var(--accent)]"
                style={{
                  bottom: `${valueToPercent(layerState.rangeMin)}%`,
                  height: `${Math.max(
                    2,
                    valueToPercent(layerState.rangeMax) - valueToPercent(layerState.rangeMin),
                  )}%`,
                }}
              />
              {/* Upper bound handle */}
              <button
                type="button"
                role="slider"
                aria-label="Upper layer bound"
                aria-valuemin={layerState.rangeMin + 1}
                aria-valuemax={maxIndex}
                aria-valuenow={layerState.rangeMax}
                onPointerDown={startDrag('max')}
                style={{ bottom: `calc(${valueToPercent(layerState.rangeMax)}% - 7px)` }}
                className="absolute left-1/2 -translate-x-1/2 w-6 h-3.5 border border-[var(--bg-surface)] bg-[var(--accent)] cursor-pointer touch-none"
              />
              {/* Lower bound handle */}
              <button
                type="button"
                role="slider"
                aria-label="Lower layer bound"
                aria-valuemin={0}
                aria-valuemax={Math.max(0, layerState.rangeMax - 1)}
                aria-valuenow={layerState.rangeMin}
                onPointerDown={startDrag('min')}
                style={{ bottom: `calc(${valueToPercent(layerState.rangeMin)}% - 7px)` }}
                className="absolute left-1/2 -translate-x-1/2 w-6 h-3.5 border border-[var(--bg-surface)] bg-[var(--accent)] cursor-pointer touch-none"
              />
            </>
          )}
        </div>
      </div>

      {/* Up / Down step buttons */}
      <div className="flex items-center gap-1 w-full">
        <button
          type="button"
          onClick={() => onStep(-1)}
          aria-label="Previous layer"
          title="Previous layer (PageDown or [)"
          className="flex-1 flex items-center justify-center border border-[var(--border-strong)] bg-[var(--bg-toolbar)] py-1 hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <IconChevronDown size={14} />
        </button>
        <button
          type="button"
          onClick={() => onStep(1)}
          aria-label="Next layer"
          title="Next layer (PageUp or ])"
          className="flex-1 flex items-center justify-center border border-[var(--border-strong)] bg-[var(--bg-toolbar)] py-1 hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <IconChevronUp size={14} />
        </button>
      </div>

      {/* Exploded view & Ghost other layers toggles */}
      <div className="w-full border-t border-[var(--border-subtle)] pt-1.5 flex flex-col gap-1.5">
        <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-primary)] cursor-pointer">
          <span>Exploded</span>
          <FlatSwitch
            ariaLabel="Toggle exploded view"
            checked={layerState.exploded}
            onChange={(exploded) => onChange({ ...layerState, exploded })}
          />
        </label>
        <label className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-primary)] cursor-pointer">
          <span>Ghost others</span>
          <FlatSwitch
            ariaLabel="Toggle ghost other layers"
            checked={layerState.ghostOtherLayers}
            onChange={(ghostOtherLayers) => onChange({ ...layerState, ghostOtherLayers })}
          />
        </label>
      </div>
    </aside>
  );
};

/* -------------------------------------------------------------------------- */
/* Regions Visibility Panel (Litematica regions & bounds)                     */
/* -------------------------------------------------------------------------- */

interface RegionsPanelProps {
  regions: SchematicRegion[];
  visibleRegions: Record<string, boolean>;
  onToggleRegion: (regionId: string) => void;
  onClose: () => void;
}

export const RegionsPanel: React.FC<RegionsPanelProps> = ({
  regions,
  visibleRegions,
  onToggleRegion,
  onClose,
}) => {
  return (
    <aside
      aria-label="Schematic regions"
      data-testid="regions-panel"
      className="w-[240px] max-h-[42vh] flex flex-col border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-toolbar)] px-3 py-1.5">
        <span className="font-semibold text-[var(--text-primary)]">
          Regions ({regions.length})
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close regions panel"
          className="p-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <IconClose size={14} />
        </button>
      </div>

      <div className="overflow-auto divide-y divide-[var(--border-subtle)]">
        {regions.map((reg) => {
          const visible = visibleRegions[reg.id] !== false;
          return (
            <div
              key={reg.id}
              className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-[var(--bg-hover)]"
            >
              <div className="min-w-0">
                <div className={`font-medium truncate ${visible ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] line-through'}`}>
                  {reg.name}
                </div>
                <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                  {reg.size.x}×{reg.size.y}×{reg.size.z} · ({reg.position.x},{reg.position.y},{reg.position.z})
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleRegion(reg.id)}
                aria-label={`${visible ? 'Hide' : 'Show'} region ${reg.name}`}
                title={visible ? 'Hide region' : 'Show region'}
                className="p-1 border border-[var(--border-subtle)] bg-[var(--bg-toolbar)] text-[var(--text-primary)] hover:bg-[var(--bg-active)] cursor-pointer shrink-0"
              >
                {visible ? <IconEye size={14} /> : <IconEyeOff size={14} />}
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
