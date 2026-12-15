/** Viewer settings dialog covering appearance, rendering, resource packs, data, and keyboard shortcuts. */

import React, { useMemo, useRef, useState } from 'react';
import {
  getEmbeddedDeepslateInfo,
  isTauriRuntime,
  pickResourcePackPath,
  readFileFromPath,
} from '../../backend/api';
import {
  RESOURCE_PACK_EXTENSIONS,
  type ResourcePackEntry,
  type ThemeMode,
  type ToastType,
  type ViewerSettings,
} from '../../common/types';
import {
  IconChevronDown,
  IconChevronUp,
  IconClose,
  IconFolderOpen,
} from './CarbonIcons';
import { ColorPicker, FlatSwitch, Modal, ToggleGroup } from './CommonUI';
import { SunPreview } from './SunPreview';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: ViewerSettings;
  onUpdateSettings: (patch: Partial<ViewerSettings>) => void;
  resourcePacks: ResourcePackEntry[];
  onAddResourcePackFile: (file: File) => void;
  onToggleResourcePack: (id: string) => void;
  onMoveResourcePack: (id: string, dir: -1 | 1) => void;
  onRemoveResourcePack: (id: string) => void;
  onNotify: (type: ToastType, message: string) => void;
}

type SettingsTab = 'appearance' | 'data' | 'shortcuts';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  resourcePacks,
  onAddResourcePackFile,
  onToggleResourcePack,
  onMoveResourcePack,
  onRemoveResourcePack,
  onNotify,
}) => {
  const [tab, setTab] = useState<SettingsTab>('appearance');
  const packInputRef = useRef<HTMLInputElement | null>(null);
  const deepslateInfo = useMemo(() => getEmbeddedDeepslateInfo(), []);

  const handleAddPackClick = async () => {
    if (!isTauriRuntime()) {
      packInputRef.current?.click();
      return;
    }
    try {
      const path = await pickResourcePackPath();
      if (!path) return;
      onAddResourcePackFile(await readFileFromPath(path));
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Failed to open resource pack.',
      );
    }
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'appearance', label: 'Appearance' },
    { id: 'data', label: 'Data' },
    { id: 'shortcuts', label: 'Shortcuts' },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      widthClass="w-[min(760px,94vw)]"
    >
      <div className="flex min-h-[440px] max-h-[70vh]">
        <nav
          aria-label="Settings sections"
          className="w-[150px] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-toolbar)] py-1.5 flex flex-col"
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`w-full text-left px-4 py-1.5 text-xs font-medium cursor-pointer border-y ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] border-[var(--border-subtle)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 flex-1 overflow-auto p-4 text-xs">
          {tab === 'appearance' && (
            <div className="space-y-3">
              <div className="space-y-2">
                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label className="text-[var(--text-primary)] font-medium">Theme</label>
                  <div>
                    <ToggleGroup<ThemeMode>
                      ariaLabel="Color theme"
                      value={settings.theme}
                      onChange={(theme) => onUpdateSettings({ theme })}
                      options={[
                        { value: 'light', label: 'Light' },
                        { value: 'dark', label: 'Dark' },
                        { value: 'system', label: 'System' },
                      ]}
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-2.5 space-y-1.5">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">Rendering</h3>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label
                    htmlFor="set-non-search-opacity"
                    title="The opacity of blocks that don't match the search filter"
                    className="text-[var(--text-primary)] font-medium underline decoration-dotted underline-offset-4 cursor-help"
                  >
                    Non-search block opacity
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-non-search-opacity"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.nonSearchOpacity}
                      onChange={(e) =>
                        onUpdateSettings({ nonSearchOpacity: parseFloat(e.target.value) })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {settings.nonSearchOpacity.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label
                    htmlFor="set-search-highlight"
                    className="text-[var(--text-primary)] font-medium"
                  >
                    Search highlight opacity
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-search-highlight"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.searchHighlightOpacity}
                      onChange={(e) =>
                        onUpdateSettings({
                          searchHighlightOpacity: parseFloat(e.target.value),
                        })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {settings.searchHighlightOpacity.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label
                    htmlFor="set-ghost-opacity"
                    className="text-[var(--text-primary)] font-medium"
                  >
                    Ghost layer opacity
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-ghost-opacity"
                      type="range"
                      min={0.05}
                      max={0.8}
                      step={0.05}
                      value={settings.ghostLayerOpacity}
                      onChange={(e) =>
                        onUpdateSettings({ ghostLayerOpacity: parseFloat(e.target.value) })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {settings.ghostLayerOpacity.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label
                    htmlFor="set-ao-strength"
                    className="text-[var(--text-primary)] font-medium"
                  >
                    Ambient occlusion
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-ao-strength"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={settings.ambientOcclusionStrength}
                      onChange={(e) =>
                        onUpdateSettings({
                          ambientOcclusionStrength: parseFloat(e.target.value),
                        })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {settings.ambientOcclusionStrength.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label htmlFor="set-aa" className="text-[var(--text-primary)] font-medium">
                    Antialiasing
                  </label>
                  <FlatSwitch
                    id="set-aa"
                    ariaLabel="Toggle antialiasing"
                    checked={settings.antialiasing}
                    onChange={(antialiasing) => onUpdateSettings({ antialiasing })}
                  />
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-start gap-3">
                  <div className="pt-1">
                    <div className="text-[var(--text-primary)] font-medium">Resource packs</div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Higher in list is higher priority
                    </div>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <input
                      ref={packInputRef}
                      type="file"
                      accept={RESOURCE_PACK_EXTENSIONS.join(',')}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onAddResourcePackFile(f);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddPackClick()}
                      className="inline-flex items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-toolbar)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <IconFolderOpen size={14} />
                      Add resource pack (.zip)
                    </button>

                    <div className="max-h-[180px] overflow-y-auto border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {resourcePacks.map((pack, idx) => (
                        <div
                          key={pack.id}
                          className="flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5 bg-[var(--bg-input)]"
                        >
                          <label className="flex min-w-0 flex-1 items-center gap-2 cursor-pointer">
                            <FlatSwitch
                              ariaLabel={`Enable ${pack.name}`}
                              checked={pack.enabled}
                              onChange={() => onToggleResourcePack(pack.id)}
                            />
                            <span className="truncate text-[var(--text-primary)]">
                              {pack.name}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                              {pack.source === 'default'
                                ? pack.textureCount > 0
                                  ? `Built-in · ${pack.textureCount} textures`
                                  : 'Built-in'
                                : `${pack.textureCount} textures`}
                            </span>
                          </label>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onMoveResourcePack(pack.id, -1)}
                              aria-label={`Move ${pack.name} up`}
                              className="p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
                            >
                              <IconChevronUp size={12} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === resourcePacks.length - 1}
                              onClick={() => onMoveResourcePack(pack.id, 1)}
                              aria-label={`Move ${pack.name} down`}
                              className="p-1 hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
                            >
                              <IconChevronDown size={12} />
                            </button>
                            {pack.source !== 'default' && (
                              <button
                                type="button"
                                onClick={() => onRemoveResourcePack(pack.id)}
                                aria-label={`Remove ${pack.name}`}
                                className="ml-1 p-1 hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                              >
                                <IconClose size={12} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-2.5 space-y-1.5">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">Lighting</h3>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label htmlFor="set-shadows" className="text-[var(--text-primary)] font-medium">
                    Sun shadows
                  </label>
                  <FlatSwitch
                    id="set-shadows"
                    ariaLabel="Toggle sun shadows"
                    checked={settings.sunShadows}
                    onChange={(sunShadows) => onUpdateSettings({ sunShadows })}
                  />
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label htmlFor="set-sun-angle" className="text-[var(--text-primary)] font-medium">
                    Sun direction
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-sun-angle"
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={settings.sunAngle}
                      onChange={(e) =>
                        onUpdateSettings({ sunAngle: parseInt(e.target.value, 10) })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {settings.sunAngle}°
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label
                    htmlFor="set-sun-elevation"
                    className="text-[var(--text-primary)] font-medium"
                  >
                    Sun elevation
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-sun-elevation"
                      type="range"
                      min={5}
                      max={90}
                      step={1}
                      value={settings.sunElevation}
                      onChange={(e) =>
                        onUpdateSettings({ sunElevation: parseInt(e.target.value, 10) })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {settings.sunElevation}°
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-start gap-3">
                  <div />
                  <SunPreview
                    heading={settings.sunAngle}
                    elevation={settings.sunElevation}
                    sunColor={settings.sunColor}
                  />
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label htmlFor="set-sun-color" className="text-[var(--text-primary)] font-medium">
                    Sun color
                  </label>
                  <div className="flex items-center gap-2">
                    <ColorPicker
                      id="set-sun-color"
                      ariaLabel="Sun color"
                      align="left"
                      value={settings.sunColor}
                      onChange={(sunColor) => onUpdateSettings({ sunColor })}
                    />
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {settings.sunColor}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label
                    htmlFor="set-amb-brightness"
                    className="text-[var(--text-primary)] font-medium"
                  >
                    Ambient brightness
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="set-amb-brightness"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={settings.ambientBrightness}
                      onChange={(e) =>
                        onUpdateSettings({
                          ambientBrightness: parseFloat(e.target.value),
                        })
                      }
                      className="flat-range flex-1"
                    />
                    <span className="w-10 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {Math.round(settings.ambientBrightness * 100)}%
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-3">
                  <label htmlFor="set-amb-color" className="text-[var(--text-primary)] font-medium">
                    Ambient color
                  </label>
                  <div className="flex items-center gap-2">
                    <ColorPicker
                      id="set-amb-color"
                      ariaLabel="Ambient color"
                      align="left"
                      value={settings.ambientColor}
                      onChange={(ambientColor) => onUpdateSettings({ ambientColor })}
                    />
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {settings.ambientColor}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'data' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-[170px_minmax(0,1fr)] items-center gap-3">
                <span className="text-[var(--text-primary)] font-medium">Embedded Deepslate</span>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                  {deepslateInfo.version} · {deepslateInfo.exportsCount} modules bundled locally
                </div>
              </div>

              <div className="grid grid-cols-[170px_minmax(0,1fr)] items-start gap-3 border-t border-[var(--border-subtle)] pt-2.5">
                <label htmlFor="set-deepslate-url" className="pt-1.5 text-[var(--text-primary)] font-medium">
                  Deepslate update URL
                </label>
                <div className="min-w-0 space-y-1">
                  <input
                    id="set-deepslate-url"
                    type="url"
                    value={settings.deepslateUpdateUrl}
                    onChange={(e) => onUpdateSettings({ deepslateUpdateUrl: e.target.value })}
                    className="w-full min-w-0 border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                  />
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Only for checking metadata, does not run code.
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)]">
              {[
                ['Ctrl+K, Ctrl+F, /', 'Focus block & layer search'],
                ['Ctrl / Shift + Scroll', 'Zoom slower (or adjust fly speed slower)'],
                ['H', 'Toggle interface visibility'],
                ['F', 'Focus camera on selected block'],
                ['PageUp / ]', 'Next build layer'],
                ['PageDown / [', 'Previous build layer'],
                ['M + ] or M + PageUp', 'Cycle layer mode (Single / Range) & axis'],
                ['M + [ or M + PageDown', 'Cycle layer mode backward'],
                ['WASD / Space / Shift / Ctrl', 'Move in First-Person mode (Scroll changes speed)'],
                ['Esc', 'Close active modal or clear tool'],
              ].map(([keys, desc]) => (
                <div key={keys} className="grid grid-cols-[170px_minmax(0,1fr)] gap-3 px-3 py-1.5">
                  <span className="font-mono text-[11px] font-medium text-[var(--text-primary)]">
                    {keys}
                  </span>
                  <span className="text-[var(--text-secondary)]">{desc}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
