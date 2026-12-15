import React, { useEffect, useRef, useState } from 'react';
import type {
  BiomeDefinition,
  DisplayState,
  NavMode,
  RulerState,
} from '../../common/types';
import { BACKGROUND_PRESETS } from '../viewer/SchematicViewport';
import {
  IconBiome,
  IconCamera,
  IconChecklist,
  IconDisplay,
  IconFirstPerson,
  IconLayers,
  IconMaximize,
  IconMinimize,
  IconOrbit,
  IconRegions,
  IconReset,
  IconRuler,
  IconVideo,
} from './CarbonIcons';
import { ColorPicker, FlatSwitch, ToggleGroup } from './CommonUI';

interface BottomFloatingBarProps {
  navMode: NavMode;
  onNavModeChange: (m: NavMode) => void;
  layerPanelOpen: boolean;
  onToggleLayerPanel: () => void;
  regionsPanelOpen: boolean;
  onToggleRegionsPanel: () => void;
  regionCount: number;
  rulerState: RulerState;
  onToggleRuler: () => void;
  displayState: DisplayState;
  onUpdateDisplay: (patch: Partial<DisplayState>) => void;
  onResetView: () => void;
  biome: BiomeDefinition;
  onOpenBiomeModal: () => void;
  onOpenMaterials: () => void;
  onScreenshot: () => void;
  onOpenHighQualityRender: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const BottomFloatingBar: React.FC<BottomFloatingBarProps> = ({
  navMode,
  onNavModeChange,
  layerPanelOpen,
  onToggleLayerPanel,
  regionsPanelOpen,
  onToggleRegionsPanel,
  regionCount,
  rulerState,
  onToggleRuler,
  displayState,
  onUpdateDisplay,
  onResetView,
  biome,
  onOpenBiomeModal,
  onOpenMaterials,
  onScreenshot,
  onOpenHighQualityRender,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [displayOpen, setDisplayOpen] = useState(false);
  const displayMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!displayOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (!displayMenuRef.current?.contains(e.target as Node)) {
        setDisplayOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDisplayOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [displayOpen]);

  const toolBtnClass = (active = false) =>
    `inline-flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs border whitespace-nowrap shrink-0 cursor-pointer ${
      active
        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
        : 'border-transparent bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
    }`;

  return (
    <div
      role="toolbar"
      aria-label="Viewer controls"
      data-testid="bottom-floating-bar"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center justify-center flex-wrap md:flex-nowrap gap-0.5 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 w-max max-w-[96vw] shadow-md"
    >
      {/* Orbit / First Person toggle button group */}
      <ToggleGroup<NavMode>
        ariaLabel="Camera navigation mode"
        compact
        value={navMode}
        onChange={onNavModeChange}
        options={[
          { value: 'orbit', label: 'Orbit', icon: <IconOrbit size={14} /> },
          { value: 'first-person', label: 'First Person', icon: <IconFirstPerson size={14} /> },
        ]}
      />

      <span className="h-5 w-px bg-[var(--border-subtle)] mx-1 shrink-0" aria-hidden="true" />

      {/* Layer toggle */}
      <button
        type="button"
        aria-pressed={layerPanelOpen}
        onClick={onToggleLayerPanel}
        title="Layer slice controls"
        aria-label="Layer controls"
        className={toolBtnClass(layerPanelOpen)}
      >
        <IconLayers size={15} />
        <span className="hidden sm:inline">Layers</span>
      </button>

      {/* Regions toggle */}
      <button
        type="button"
        aria-pressed={regionsPanelOpen}
        onClick={onToggleRegionsPanel}
        title={`Regions (${regionCount})`}
        aria-label="Toggle regions panel"
        className={toolBtnClass(regionsPanelOpen)}
      >
        <IconRegions size={15} />
        <span className="hidden md:inline">Regions</span>
      </button>

      {/* Ruler tool toggle */}
      <button
        type="button"
        aria-pressed={rulerState.enabled}
        onClick={onToggleRuler}
        title="Ruler"
        aria-label="Ruler measurement tool"
        className={toolBtnClass(rulerState.enabled)}
      >
        <IconRuler size={15} />
        <span className="hidden sm:inline">Ruler</span>
      </button>

      {/* Display upward dropdown */}
      <div ref={displayMenuRef} className="relative">
        <button
          type="button"
          aria-expanded={displayOpen}
          aria-haspopup="dialog"
          onClick={() => setDisplayOpen((o) => !o)}
          title="Display options"
          aria-label="Display options"
          className={toolBtnClass(displayOpen)}
        >
          <IconDisplay size={15} />
          <span className="hidden sm:inline">Display</span>
        </button>

        {displayOpen && (
          <div
            data-testid="display-dropup-menu"
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2.5 w-[280px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 text-xs shadow-lg space-y-1.5 z-50"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text-primary)]">Camera</span>
              <button
                type="button"
                onClick={() => {
                  onResetView();
                  setDisplayOpen(false);
                }}
                className="inline-flex items-center gap-1 border border-[var(--border-strong)] bg-[var(--bg-toolbar)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <IconReset size={12} />
                Reset view
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="font-medium text-[var(--text-primary)]">Grid floor</span>
              <ToggleGroup<'on' | 'off'>
                ariaLabel="Floor grid visibility"
                compact
                value={displayState.gridFloor ? 'on' : 'off'}
                onChange={(v) => onUpdateDisplay({ gridFloor: v === 'on' })}
                options={[
                  { value: 'on', label: 'ON' },
                  { value: 'off', label: 'OFF' },
                ]}
              />
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="font-medium text-[var(--text-primary)]">Orthographic camera</span>
              <FlatSwitch
                ariaLabel="Toggle orthographic camera"
                checked={displayState.orthographic}
                onChange={(orthographic) => onUpdateDisplay({ orthographic })}
              />
            </label>

            <div className="border-t border-[var(--border-subtle)] pt-1.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--text-primary)]">Background</span>
                <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span>Custom</span>
                  <ColorPicker
                    ariaLabel="Custom background color"
                    value={displayState.customBackgroundColor}
                    selected={displayState.backgroundPreset === 'custom'}
                    onChange={(hex) =>
                      onUpdateDisplay({
                        backgroundPreset: 'custom',
                        customBackgroundColor: hex,
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-9 gap-1">
                {BACKGROUND_PRESETS.map((preset) => {
                  const selected = displayState.backgroundPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.label}
                      aria-label={`Background preset: ${preset.label}`}
                      aria-pressed={selected}
                      onClick={() => onUpdateDisplay({ backgroundPreset: preset.id })}
                      style={{
                        background: preset.gradient ?? preset.solid,
                      }}
                      className={`h-6 w-full border cursor-pointer ${
                        selected
                          ? 'border-2 border-[var(--accent)]'
                          : 'border-[var(--border-strong)] hover:border-[var(--text-primary)]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-1.5 flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--text-primary)]">Biome tint</span>
              <button
                type="button"
                onClick={() => {
                  setDisplayOpen(false);
                  onOpenBiomeModal();
                }}
                className="inline-flex items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-toolbar)] px-2 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span
                  className="inline-block w-3 h-3 border border-black/30"
                  style={{ backgroundColor: biome.grassColor }}
                />
                <IconBiome size={12} />
                <span>{biome.name}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Material list modal trigger */}
      <button
        type="button"
        onClick={onOpenMaterials}
        title="Material list"
        aria-label="Material list"
        className={toolBtnClass(false)}
      >
        <IconChecklist size={15} />
        <span className="hidden sm:inline">Materials</span>
      </button>

      <span className="h-5 w-px bg-[var(--border-subtle)] mx-1 shrink-0" aria-hidden="true" />

      {/* Screenshot */}
      <button
        type="button"
        onClick={onScreenshot}
        title="Take screenshot (clean view without UI)"
        aria-label="Capture screenshot"
        className={toolBtnClass(false)}
      >
        <IconCamera size={15} />
      </button>

      {/* High-quality still render */}
      <button
        type="button"
        onClick={onOpenHighQualityRender}
        title="High-quality still render studio"
        aria-label="High-quality render"
        className={toolBtnClass(false)}
      >
        <IconVideo size={15} />
      </button>

      {/* Fullscreen */}
      <button
        type="button"
        onClick={onToggleFullscreen}
        title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
        className={toolBtnClass(isFullscreen)}
      >
        {isFullscreen ? <IconMinimize size={15} /> : <IconMaximize size={15} />}
      </button>
    </div>
  );
};
