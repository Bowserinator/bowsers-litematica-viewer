import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  dirName,
  hashFile,
  isTauriRuntime,
  loadBundledResourcePack,
  loadNativeSettings,
  loadPersistedSettings,
  loadResourcePackFromFile,
  OPEN_REQUEST_EVENT,
  type ParsedResourcePackAssets,
  parseSchematicWithProgress,
  pickFolderPath,
  pickSchematicPath,
  readFileFromPath,
  savePersistedSettings,
  scanSchematicFolder,
  takePendingOpenPaths,
} from './backend/api';
import { getBiomeById, normalizeBlockId, stripNamespace } from './common/minecraftData';
import { parseSearchQuery } from './common/searchDsl';
import {
  SUPPORTED_EXTENSIONS,
  type DisplayState,
  type LayerSliceState,
  type LibraryScan,
  type LoadProgress,
  type NavMode,
  type ResourcePackEntry,
  type RulerPoint,
  type RulerState,
  type SchematicData,
  type SelectedBlockInfo,
  type SliceAxis,
  type ToastMessage,
  type ToastType,
  type ViewerSettings,
} from './common/types';
import { BlockInspectorPanel } from './frontend/components/BlockInspectorPanel';
import { BottomFloatingBar } from './frontend/components/BottomFloatingBar';
import {
  IconAdd,
  IconEye,
  IconEyeOff,
  IconFitToScreen,
  IconFolderOpen,
  IconMenu,
  IconReset,
  IconSettings,
  IconSubtract,
} from './frontend/components/CarbonIcons';
import { ToastContainer } from './frontend/components/CommonUI';
import { FolderPanel } from './frontend/components/FolderPanel';
import { LayerPanel, RegionsPanel } from './frontend/components/LayerAndRegionsPanel';
import { MaterialListModal } from './frontend/components/MaterialListModal';
import { SearchBar } from './frontend/components/SearchBar';
import { SettingsModal } from './frontend/components/SettingsModal';
import {
  BiomePickerModal,
  HighQualityRenderModal,
  ScreenshotModal,
} from './frontend/components/ViewerModals';
import { OrientationCube } from './frontend/viewer/OrientationCube';
import { ResourcePackManager } from './frontend/viewer/resourcePack';
import {
  SchematicViewport,
  type SchematicViewportHandle,
} from './frontend/viewer/SchematicViewport';

function formatSupportedExtensionsList(): string {
  const list = [...SUPPORTED_EXTENSIONS];
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')}, or ${list[list.length - 1]}`;
}

function dragCarriesFiles(e: React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

export default function App() {
  // Persisted settings & theme
  const [settings, setSettings] = useState<ViewerSettings>(() => loadPersistedSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  );

  // Loaded schematic & progress
  const [schematic, setSchematic] = useState<SchematicData | null>(null);
  const [loadProgress, setLoadProgress] = useState<LoadProgress>({
    active: false,
    percent: 0,
    stage: '',
  });
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Viewer interactive state
  const [navMode, setNavMode] = useState<NavMode>('orbit');
  const [layerState, setLayerState] = useState<LayerSliceState>({
    enabled: false,
    axis: 'y',
    mode: 'single',
    single: 0,
    rangeMin: 0,
    rangeMax: 3,
    exploded: false,
    ghostOtherLayers: false,
  });
  const [savedLayerBeforeSearch, setSavedLayerBeforeSearch] =
    useState<LayerSliceState | null>(null);
  const [regionsPanelOpen, setRegionsPanelOpen] = useState(false);
  const [visibleRegions, setVisibleRegions] = useState<Record<string, boolean>>({});
  const [hiddenBlockIds, setHiddenBlockIds] = useState<Set<string>>(() => new Set());
  const [selectedBlock, setSelectedBlock] = useState<SelectedBlockInfo | null>(null);
  const [rulerState, setRulerState] = useState<RulerState>({
    enabled: false,
    pointA: null,
    pointB: null,
  });
  const [displayState, setDisplayState] = useState<DisplayState>({
    gridFloor: true,
    orthographic: false,
    backgroundPreset: 'gray',
    customBackgroundColor: '#303030',
    biomeId: 'minecraft:plains',
  });
  const [searchText, setSearchText] = useState('');
  const [visibleBlockCount, setVisibleBlockCount] = useState(0);
  const [matchingSearchCount, setMatchingSearchCount] = useState(0);

  // UI chrome visibility & modals
  const [uiHidden, setUiHidden] = useState(false);
  const [topHoverReveal, setTopHoverReveal] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [biomeModalOpen, setBiomeModalOpen] = useState(false);
  const [screenshotOpen, setScreenshotOpen] = useState(false);
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [hqRenderOpen, setHqRenderOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Folder browser
  const [libraryScan, setLibraryScan] = useState<LibraryScan | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryRefreshTick, setLibraryRefreshTick] = useState(0);
  const [currentFilePath, setCurrentFilePath] = useState<string | null>(null);

  // Resource packs (higher in list = higher priority)
  const [resourcePacks, setResourcePacks] = useState<ResourcePackEntry[]>([
    {
      id: 'vanilla-tweaks-redstone',
      name: 'vanilla_tweaks_redstone.zip',
      enabled: true,
      source: 'default',
      textureCount: 0,
    },
    {
      id: 'default-pack',
      name: 'default-resource-pack.zip',
      enabled: true,
      source: 'default',
      textureCount: 0,
    },
  ]);
  const [packAssetsById, setPackAssetsById] = useState<
    Record<string, ParsedResourcePackAssets>
  >({});
  const resourcePack = useMemo(() => new ResourcePackManager(), []);
  const [packVersion, setPackVersion] = useState(0);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const viewportRef = useRef<SchematicViewportHandle | null>(null);
  const cameraQuaternionRef = useRef<THREE.Quaternion>(new THREE.Quaternion());
  const mKeyHeldRef = useRef(false);
  const packFilesRef = useRef(new Map<string, { file: File; hash?: string }>());

  const dragDepthRef = useRef(0);

  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && systemPrefersDark);

  // Sync dark class to <html>
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Desktop builds restore settings from the config directory before anything is written back
  const [settingsRestored, setSettingsRestored] = useState(() => !isTauriRuntime());
  useEffect(() => {
    if (settingsRestored) return;
    let cancelled = false;
    void loadNativeSettings().then((stored) => {
      if (cancelled) return;
      if (stored) setSettings(stored);
      setSettingsRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [settingsRestored]);

  useEffect(() => {
    if (settingsRestored) savePersistedSettings(settings);
  }, [settings, settingsRestored]);

  const updateSettings = useCallback((patch: Partial<ViewerSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Toast helper
  const addToast = useCallback(
    (type: ToastType, message: string, durationMs = 3200) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    return () => {
      resourcePack.dispose();
    };
  }, [resourcePack]);

  useEffect(() => {
    let cancelled = false;
    const bundledPacks = [
      { id: 'vanilla-tweaks-redstone', url: './vanilla_tweaks_redstone.zip' },
      { id: 'default-pack', url: './default-resource-pack.zip' },
    ];
    void Promise.all(
      bundledPacks.map(async ({ id, url }) => ({
        id,
        assets: await loadBundledResourcePack(url),
      })),
    ).then((results) => {
      if (cancelled) return;
      const loadedById: Record<string, ParsedResourcePackAssets> = {};
      for (const { id, assets } of results) {
        if (assets) loadedById[id] = assets;
      }
      if (Object.keys(loadedById).length === 0) return;
      setPackAssetsById((prev) => ({ ...prev, ...loadedById }));
      setResourcePacks((prev) =>
        prev.map((p) => {
          const assets = loadedById[p.id];
          return assets
            ? {
                ...p,
                textureCount: Object.keys(assets.textures).length,
                modelCount: Object.keys(assets.models).length,
                tagCount: Object.keys(assets.blockTags).length,
              }
            : p;
        }),
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const ordered: ParsedResourcePackAssets[] = [];
    for (let i = resourcePacks.length - 1; i >= 0; i--) {
      const p = resourcePacks[i];
      if (!p.enabled) continue;
      const assets = packAssetsById[p.id];
      if (assets) ordered.push(assets);
    }
    resourcePack.setPacks(ordered);
    setPackVersion(resourcePack.version);
  }, [resourcePacks, packAssetsById, resourcePack]);

  const blockTags = useMemo(
    () => resourcePack.blockTags,
    [resourcePack, packVersion],
  );

  // Active biome
  const activeBiome = useMemo(
    () => getBiomeById(displayState.biomeId),
    [displayState.biomeId],
  );

  const parsedSearch = useMemo(
    () =>
      parseSearchQuery(
        searchText,
        schematic?.uniqueBlockIds ?? [],
        layerState.axis,
        blockTags,
      ),
    [searchText, schematic?.uniqueBlockIds, layerState.axis, blockTags],
  );

  const handleSearchChange = useCallback(
    (nextVal: string) => {
      const nextParsed = parseSearchQuery(
        nextVal,
        schematic?.uniqueBlockIds ?? [],
        layerState.axis,
        blockTags,
      );
      if (nextParsed.hasLayerFilter && !savedLayerBeforeSearch) {
        setSavedLayerBeforeSearch({ ...layerState });
      }
      if (!nextVal.trim() && savedLayerBeforeSearch) {
        setLayerState(savedLayerBeforeSearch);
        setSavedLayerBeforeSearch(null);
      }
      setSearchText(nextVal);
    },
    [schematic?.uniqueBlockIds, layerState, savedLayerBeforeSearch, blockTags],
  );

  // Max layer index along active axis
  const maxLayerIndex = useMemo(() => {
    if (!schematic) return 0;
    const dim =
      layerState.axis === 'x'
        ? schematic.size.x
        : layerState.axis === 'y'
          ? schematic.size.y
          : schematic.size.z;
    return Math.max(0, dim - 1);
  }, [schematic, layerState.axis]);

  // Clamp layer bounds whenever axis or schematic changes
  useEffect(() => {
    if (!schematic) return;
    setLayerState((prev) => {
      const single = Math.max(0, Math.min(maxLayerIndex, prev.single));
      const rangeMax = Math.max(
        Math.min(1, maxLayerIndex),
        Math.min(maxLayerIndex, prev.rangeMax),
      );
      const rangeMin = Math.max(0, Math.min(Math.max(0, rangeMax - 1), prev.rangeMin));
      if (
        single === prev.single &&
        rangeMin === prev.rangeMin &&
        rangeMax === prev.rangeMax
      ) {
        return prev;
      }
      return { ...prev, single, rangeMin, rangeMax };
    });
  }, [schematic, maxLayerIndex]);

  // Initialize schematic helper
  const applyLoadedSchematic = useCallback((data: SchematicData) => {
    const regVis: Record<string, boolean> = {};
    for (const r of data.regions) regVis[r.id] = true;
    setSchematic(data);
    setVisibleRegions(regVis);
    setHiddenBlockIds(new Set());
    setSelectedBlock(null);
    setSearchText('');
    setSavedLayerBeforeSearch(null);
    setRulerState({ enabled: false, pointA: null, pointB: null });
    setLayerState({
      enabled: false,
      axis: 'y',
      mode: 'single',
      single: Math.max(0, Math.floor((data.size.y - 1) / 2)),
      rangeMin: 0,
      rangeMax: Math.max(1, Math.min(3, data.size.y - 1)),
      exploded: false,
      ghostOtherLayers: false,
    });
    if (data.metadata.versionWarning) {
      addToast('warning', data.metadata.versionWarning, 6000);
    } else if (data.metadata.versionNote) {
      addToast('info', data.metadata.versionNote);
    }
  }, [addToast]);

  // Open local file
  const openFile = useCallback(
    async (file: File, path: string | null = null) => {
      setLoadProgress({ active: true, percent: 5, stage: `Opening ${file.name}...` });
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const loaded = await parseSchematicWithProgress(
          file.name,
          bytes,
          (percent, stage) => setLoadProgress({ active: true, percent, stage }),
        );
        applyLoadedSchematic(loaded);
        setCurrentFilePath(path);
      } catch (err) {
        addToast(
          'error',
          err instanceof Error ? err.message : `Failed to load ${file.name}.`,
        );
      } finally {
        setLoadProgress({ active: false, percent: 0, stage: '' });
      }
    },
    [applyLoadedSchematic, addToast],
  );

  const openPath = useCallback(
    async (path: string) => {
      try {
        await openFile(await readFileFromPath(path), path);
      } catch (err) {
        addToast('error', err instanceof Error ? err.message : String(err));
      }
    },
    [openFile, addToast],
  );

  // Open files requested by the OS or the command line, at launch and from later launches
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const openRequested = async () => {
      try {
        const paths = await takePendingOpenPaths();
        const latest = paths[paths.length - 1];
        if (latest) await openPath(latest);
      } catch (err) {
        addToast('error', err instanceof Error ? err.message : String(err));
      }
    };
    void openRequested();
    window.addEventListener(OPEN_REQUEST_EVENT, openRequested);
    return () => window.removeEventListener(OPEN_REQUEST_EVENT, openRequested);
  }, [openPath, addToast]);

  const libraryDir = settings.libraryDir;
  const folderPanelOpen = settings.folderPanelOpen;

  const handleOpenClick = useCallback(async () => {
    if (!isTauriRuntime()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const path = await pickSchematicPath();
      if (!path) return;
      if (!libraryDir) updateSettings({ libraryDir: dirName(path) });
      await openPath(path);
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : String(err));
    }
  }, [libraryDir, updateSettings, openPath, addToast]);

  const handleChooseFolder = useCallback(async () => {
    try {
      const dir = await pickFolderPath();
      if (dir) updateSettings({ libraryDir: dir });
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : String(err));
    }
  }, [updateSettings, addToast]);

  const handleFolderPanelWidth = useCallback(
    (width: number) => updateSettings({ folderPanelWidth: width }),
    [updateSettings],
  );
  const handleChooseFolderClick = useCallback(() => void handleChooseFolder(), [handleChooseFolder]);
  const handleRefreshLibrary = useCallback(() => setLibraryRefreshTick((t) => t + 1), []);
  const handleOpenFromPanel = useCallback((path: string) => void openPath(path), [openPath]);

  // Scan the library folder while the panel is open
  const scannedKeyRef = useRef('');
  useEffect(() => {
    if (!folderPanelOpen || !settingsRestored || !libraryDir || !isTauriRuntime()) return;
    const key = `${libraryDir}|${libraryRefreshTick}`;
    if (scannedKeyRef.current === key) return;
    scannedKeyRef.current = key;
    let cancelled = false;
    setLibraryLoading(true);
    setLibraryError(null);
    scanSchematicFolder(libraryDir)
      .then((scan) => {
        if (!cancelled) setLibraryScan(scan);
      })
      .catch((err) => {
        if (cancelled) return;
        setLibraryScan(null);
        setLibraryError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLibraryLoading(false);
      });
    return () => {
      cancelled = true;
      if (scannedKeyRef.current === key) scannedKeyRef.current = '';
    };
  }, [folderPanelOpen, settingsRestored, libraryDir, libraryRefreshTick]);

  // Step layers up/down
  const stepLayer = useCallback(
    (delta: number) => {
      setLayerState((prev) => {
        const enabled = true;
        if (prev.mode === 'single') {
          const nextVal = Math.max(0, Math.min(maxLayerIndex, prev.single + delta));
          return { ...prev, enabled, single: nextVal };
        }
        const span = Math.max(1, prev.rangeMax - prev.rangeMin);
        let nextMin = prev.rangeMin + delta;
        let nextMax = prev.rangeMax + delta;
        if (nextMin < 0) {
          nextMin = 0;
          nextMax = Math.min(maxLayerIndex, span);
        }
        if (nextMax > maxLayerIndex) {
          nextMax = maxLayerIndex;
          nextMin = Math.max(0, maxLayerIndex - span);
        }
        return { ...prev, enabled, rangeMin: nextMin, rangeMax: nextMax };
      });
    },
    [maxLayerIndex],
  );

  // Cycle layer mode (Single Y -> Range Y -> Single X -> Single Z -> Off)
  const cycleLayerMode = useCallback((dir: 1 | -1) => {
    const states: Array<{ enabled: boolean; mode: 'single' | 'range'; axis: SliceAxis }> = [
      { enabled: true, mode: 'single', axis: 'y' },
      { enabled: true, mode: 'range', axis: 'y' },
      { enabled: true, mode: 'single', axis: 'x' },
      { enabled: true, mode: 'range', axis: 'x' },
      { enabled: true, mode: 'single', axis: 'z' },
      { enabled: true, mode: 'range', axis: 'z' },
    ];
    setLayerState((prev) => {
      const idx = states.findIndex(
        (s) => s.enabled === prev.enabled && s.mode === prev.mode && s.axis === prev.axis,
      );
      const nextIdx =
        idx < 0 ? 0 : (idx + dir + states.length) % states.length;
      const target = states[nextIdx];
      return {
        ...prev,
        enabled: target.enabled,
        mode: target.mode,
        axis: target.axis,
      };
    });
  }, []);

  // Resource pack management
  const handleAddResourcePack = useCallback(
    async (file: File) => {
      try {
        const sameSize = [...packFilesRef.current.values()].filter(
          (p) => p.file.size === file.size,
        );
        if (sameSize.length > 0) {
          const newHash = await hashFile(file);
          for (const existing of sameSize) {
            existing.hash ??= await hashFile(existing.file);
            if (existing.hash === newHash) {
              addToast('warning', 'That pack is already imported');
              return;
            }
          }
        }

        const loaded = await loadResourcePackFromFile(file);
        packFilesRef.current.set(loaded.entry.id, { file });
        setResourcePacks((prev) => [loaded.entry, ...prev]);
        setPackAssetsById((prev) => ({ ...prev, [loaded.entry.id]: loaded.assets }));
        addToast(
          'success',
          `Loaded "${file.name}" (${loaded.entry.textureCount} textures).`,
        );
      } catch (err) {
        addToast(
          'error',
          err instanceof Error ? err.message : 'Failed to load resource pack.',
        );
      }
    },
    [addToast],
  );

  const handleToggleResourcePack = useCallback((id: string) => {
    setResourcePacks((prev) =>
      prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p)),
    );
  }, []);

  const handleMoveResourcePack = useCallback((id: string, dir: -1 | 1) => {
    setResourcePacks((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const swap = idx + dir;
      if (idx < 0 || swap < 0 || swap >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(swap, 0, item);
      return copy;
    });
  }, []);

  const handleRemoveResourcePack = useCallback((id: string) => {
    packFilesRef.current.delete(id);
    setResourcePacks((prev) => prev.filter((p) => p.id !== id));
    setPackAssetsById((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }, []);

  // Ruler pick handler (2-point measurement)
  const handleRulerPick = useCallback((pt: RulerPoint) => {
    setRulerState((prev) => {
      if (!prev.pointA || (prev.pointA && prev.pointB)) {
        return { enabled: true, pointA: pt, pointB: null };
      }
      return { enabled: true, pointA: prev.pointA, pointB: pt };
    });
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      addToast('warning', 'Fullscreen is unavailable in this window context.');
    }
  }, [addToast]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inTextInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      // Ctrl+K or Ctrl+F always focuses search bar
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        setUiHidden(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (inTextInput) return;

      if (e.key === '/') {
        e.preventDefault();
        setUiHidden(false);
        searchInputRef.current?.focus();
        return;
      }

      if (e.key.toLowerCase() === 'm') {
        mKeyHeldRef.current = true;
        return;
      }

      if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setUiHidden((v) => !v);
        return;
      }

      if (e.key.toLowerCase() === 'f' && selectedBlock) {
        e.preventDefault();
        viewportRef.current?.focusBlock(
          selectedBlock.x,
          selectedBlock.y,
          selectedBlock.z,
        );
        return;
      }

      if (!schematic) return;

      // PageUp/PageDown or [ / ] to cycle layers; M + key (or Shift + [ / ]) cycles layer mode
      if (e.key === 'PageUp' || e.key === ']') {
        e.preventDefault();
        if (mKeyHeldRef.current || e.shiftKey) {
          cycleLayerMode(1);
        } else {
          stepLayer(1);
        }
        return;
      }
      if (e.key === 'PageDown' || e.key === '[') {
        e.preventDefault();
        if (mKeyHeldRef.current || e.shiftKey) {
          cycleLayerMode(-1);
        } else {
          stepLayer(-1);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'm') {
        mKeyHeldRef.current = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [schematic, selectedBlock, stepLayer, cycleLayerMode]);

  // Effective layer readout for bottom-left HUD
  const activeLayerDisplay = useMemo(() => {
    const ovAxes = Object.keys(parsedSearch.layerOverrides) as SliceAxis[];
    if (ovAxes.length > 0) {
      const ax = ovAxes[0];
      const r = parsedSearch.layerOverrides[ax]!;
      const dim =
        ax === 'x'
          ? schematic?.size.x ?? 1
          : ax === 'y'
            ? schematic?.size.y ?? 1
            : schematic?.size.z ?? 1;
      return {
        axis: ax.toUpperCase(),
        text: r.min === r.max ? `${r.min}` : `${r.min} to ${r.max}`,
        total: Math.max(0, dim - 1),
      };
    }
    if (!layerState.enabled || !schematic) return null;
    const text =
      layerState.mode === 'single'
        ? `${layerState.single}`
        : `${layerState.rangeMin} to ${layerState.rangeMax}`;
    return {
      axis: layerState.axis.toUpperCase(),
      text,
      total: maxLayerIndex,
    };
  }, [parsedSearch.layerOverrides, layerState, schematic, maxLayerIndex]);

  const handleVisibleCountChange = useCallback((vis: number, match: number) => {
    setVisibleBlockCount(vis);
    setMatchingSearchCount(match);
  }, []);

  const selectedTypeId = selectedBlock ? normalizeBlockId(selectedBlock.state.name) : null;
  const selectedTypeHidden = selectedTypeId !== null && hiddenBlockIds.has(selectedTypeId);
  const selectedTypeHighlighted =
    selectedTypeId !== null && searchText.trim() === stripNamespace(selectedTypeId);

  const handleSelectBlock = useCallback(
    (info: SelectedBlockInfo | null) => {
      if (info === null && selectedTypeHidden) return;
      setSelectedBlock(info);
    },
    [selectedTypeHidden],
  );

  const setTypeHidden = useCallback((typeId: string, hide: boolean) => {
    setHiddenBlockIds((prev) => {
      const next = new Set(prev);
      if (hide) next.add(typeId);
      else next.delete(typeId);
      return next;
    });
  }, []);

  const handleToggleHighlightSelectedType = useCallback(() => {
    if (!selectedTypeId) return;
    if (selectedTypeHighlighted) {
      handleSearchChange('');
      return;
    }
    if (selectedTypeHidden) setTypeHidden(selectedTypeId, false);
    handleSearchChange(stripNamespace(selectedTypeId));
  }, [selectedTypeId, selectedTypeHighlighted, selectedTypeHidden, setTypeHidden, handleSearchChange]);

  const handleToggleHideSelectedType = useCallback(() => {
    if (!selectedTypeId) return;
    if (selectedTypeHidden) {
      setTypeHidden(selectedTypeId, false);
      return;
    }
    if (selectedTypeHighlighted) handleSearchChange('');
    setTypeHidden(selectedTypeId, true);
    addToast('info', `Hidden all ${selectedTypeId} blocks.`);
  }, [
    selectedTypeId,
    selectedTypeHidden,
    selectedTypeHighlighted,
    setTypeHidden,
    handleSearchChange,
    addToast,
  ]);

  const topBtnClass =
    'inline-flex items-center justify-center gap-1.5 px-2.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0';
  const topIconBtnClass = `${topBtnClass} w-8 px-0`;

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col"
      onDragEnter={(e) => {
        if (!dragCarriesFiles(e)) return;
        dragDepthRef.current += 1;
        setIsDraggingFile(true);
      }}
      onDragOver={(e) => {
        if (dragCarriesFiles(e)) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!dragCarriesFiles(e)) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        if (!dragCarriesFiles(e)) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFile(false);
        const f = e.dataTransfer.files?.[0];
        if (f) openFile(f);
      }}
    >
      {/* Hidden native file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={SUPPORTED_EXTENSIONS.join(',')}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) openFile(f);
          e.target.value = '';
        }}
      />

      {/* Top edge hover reveal strip when UI is hidden */}
      {uiHidden && (
        <div
          onMouseEnter={() => setTopHoverReveal(true)}
          className="fixed top-0 left-0 right-0 h-5 z-40"
        />
      )}

      {/* Top Toolbar */}
      <header
        onMouseLeave={() => setTopHoverReveal(false)}
        className={`fixed top-0 left-0 right-0 z-30 h-8 flex items-stretch justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-toolbar)] transition-opacity duration-150 ${
          uiHidden && !topHoverReveal
            ? 'opacity-0 pointer-events-none'
            : 'opacity-100'
        }`}
      >
        {/* Left: Folders, Open */}
        <div className="flex items-stretch shrink-0">
          <button
            type="button"
            onClick={() => updateSettings({ folderPanelOpen: !folderPanelOpen })}
            title="Toggle file browser"
            aria-label="Toggle file browser"
            aria-pressed={folderPanelOpen}
            className={`${topIconBtnClass} ${folderPanelOpen ? 'bg-[var(--bg-active)]' : ''}`}
          >
            <IconMenu size={16} />
          </button>

          <button
            type="button"
            onClick={() => void handleOpenClick()}
            title="Open schematic file"
            aria-label="Open file"
            className={topBtnClass}
          >
            <IconFolderOpen size={16} />
            <span className="hidden lg:inline">Open</span>
          </button>
        </div>

        {/* Center: Search bar */}
        <SearchBar
          value={searchText}
          onChange={handleSearchChange}
          parsed={parsedSearch}
          blockTags={blockTags}
          schematicBlockIds={schematic?.uniqueBlockIds ?? []}
          inputRef={searchInputRef}
          disabled={!schematic}
          matchCount={matchingSearchCount}
        />

        {/* Right: Hide UI Eye, Settings */}
        <div className="flex items-stretch shrink-0">
          <button
            type="button"
            onClick={() => {
              setUiHidden((v) => !v);
              setTopHoverReveal(false);
            }}
            title={uiHidden ? 'Show interface (H)' : 'Hide interface (H)'}
            aria-label={uiHidden ? 'Show interface' : 'Hide interface'}
            className={topIconBtnClass}
          >
            {uiHidden ? <IconEyeOff size={16} /> : <IconEye size={16} />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            aria-label="Open settings"
            className={topIconBtnClass}
          >
            <IconSettings size={16} />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <FolderPanel
          open={folderPanelOpen && !uiHidden}
          width={settings.folderPanelWidth}
          onWidthCommit={handleFolderPanelWidth}
          root={libraryDir}
          scan={libraryScan?.root === libraryDir ? libraryScan : null}
          loading={libraryLoading}
          error={libraryError}
          selectedPath={currentFilePath}
          onChooseFolder={handleChooseFolderClick}
          onRefresh={handleRefreshLibrary}
          onOpenFile={handleOpenFromPanel}
        />

      {/* Main Content Area (full viewport under top toolbar) */}
      <main className={`relative h-full min-w-0 flex-1 [transform:translateZ(0)] ${uiHidden ? 'pt-0' : 'pt-8'}`}>
        {!schematic ? (
          /* Empty State */
          <div
            data-testid="empty-state"
            className="h-full w-full flex flex-col items-center justify-center px-6 text-center"
          >
            <div className="text-[var(--text-muted)] mb-4">
              <IconFolderOpen size={56} />
            </div>

            <h1 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
              Open a {formatSupportedExtensionsList()} file
            </h1>

            <p className="text-xs text-[var(--text-muted)] mb-6">
              Drop a schematic file anywhere in this window or browse from disk.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleOpenClick()}
                className="inline-flex items-center gap-2 border border-[var(--accent)] bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
              >
                <IconFolderOpen size={15} />
                Open file
              </button>
            </div>
          </div>
        ) : (
          /* Active 3D Schematic Viewport */
          <div className="relative w-full h-full">
            <SchematicViewport
              ref={viewportRef}
              schematic={schematic}
              visibleRegions={visibleRegions}
              hiddenBlockIds={hiddenBlockIds}
              layerState={layerState}
              searchQuery={parsedSearch}
              settings={settings}
              displayState={displayState}
              navMode={navMode}
              rulerState={rulerState}
              biome={activeBiome}
              resourcePack={resourcePack}
              packVersion={packVersion}
              blockTags={blockTags}
              selectedBlock={selectedBlock}
              cameraQuaternionRef={cameraQuaternionRef}
              renderPaused={hqRenderOpen}
              onSelectBlock={handleSelectBlock}
              onRulerPick={handleRulerPick}
              onVisibleCountChange={handleVisibleCountChange}
            />

            {/* Top-left Orientation Cube + Stats HUD + Zoom / Inspector / Regions */}
            {!uiHidden && (
              <div className="pointer-events-none fixed left-3 top-11 z-20 flex flex-col items-start gap-1.5">
                <div className="flex items-start gap-2">
                  <div className="pointer-events-auto">
                    <OrientationCube
                      cameraQuaternionRef={cameraQuaternionRef}
                      onAlignView={(dir) => viewportRef.current?.alignView(dir)}
                      isDark={isDark}
                    />
                  </div>

                  <div
                    data-testid="schematic-stats-hud"
                    className="border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs leading-relaxed pointer-events-none select-none"
                  >
                    <div className="font-semibold text-[var(--text-primary)] tabular-nums">
                      {schematic.size.x} × {schematic.size.y} × {schematic.size.z}
                      <span className="font-normal text-[var(--text-muted)] ml-2">
                        .{schematic.metadata.format}
                        {schematic.metadata.mcVersionLabel
                          ? ` · ${schematic.metadata.mcVersionLabel}`
                          : ''}
                      </span>
                    </div>
                    <div className="text-[var(--text-secondary)] tabular-nums">
                      {schematic.totalBlocks.toLocaleString()} blocks
                      {activeLayerDisplay
                        ? `, ${visibleBlockCount.toLocaleString()} on current layer`
                        : ''}
                    </div>
                    {activeLayerDisplay && (
                      <div className="font-mono text-[11px] text-[var(--accent)] tabular-nums">
                        {activeLayerDisplay.axis} layer {activeLayerDisplay.text} of{' '}
                        {activeLayerDisplay.total}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pointer-events-auto grid grid-cols-4 border border-[var(--border-strong)] bg-[var(--bg-surface)] w-[104px]">
                  <button
                    type="button"
                    onClick={() => viewportRef.current?.zoomIn()}
                    title="Zoom in"
                    aria-label="Zoom in"
                    className="flex items-center justify-center py-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <IconAdd size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => viewportRef.current?.zoomOut()}
                    title="Zoom out"
                    aria-label="Zoom out"
                    className="flex items-center justify-center py-1.5 border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <IconSubtract size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => viewportRef.current?.resetView()}
                    title="Reset camera view"
                    aria-label="Reset camera view"
                    className="flex items-center justify-center py-1.5 border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <IconReset size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => viewportRef.current?.fitView()}
                    title="Fit schematic to view"
                    aria-label="Fit schematic to view"
                    className="flex items-center justify-center py-1.5 border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <IconFitToScreen size={13} />
                  </button>
                </div>

                {hiddenBlockIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setHiddenBlockIds(new Set())}
                    className="pointer-events-auto w-[104px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer text-left truncate"
                    title="Restore all hidden block types"
                  >
                    Show hidden ({hiddenBlockIds.size})
                  </button>
                )}

                {selectedBlock && (
                  <BlockInspectorPanel
                    selected={selectedBlock}
                    biome={activeBiome}
                    resourcePack={resourcePack}
                    packVersion={packVersion}
                    hidden={selectedTypeHidden}
                    highlighted={selectedTypeHighlighted}
                    onHighlightType={handleToggleHighlightSelectedType}
                    onHideType={handleToggleHideSelectedType}
                    onFocus={() =>
                      viewportRef.current?.focusBlock(
                        selectedBlock.x,
                        selectedBlock.y,
                        selectedBlock.z,
                      )
                    }
                    onClose={() => handleSelectBlock(null)}
                  />
                )}

                {regionsPanelOpen && (
                  <div className="pointer-events-auto">
                    <RegionsPanel
                      regions={schematic.regions}
                      visibleRegions={visibleRegions}
                      onToggleRegion={(id) =>
                        setVisibleRegions((prev) => ({ ...prev, [id]: prev[id] === false }))
                      }
                      onClose={() => setRegionsPanelOpen(false)}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Right: layer slice panel */}
            {!uiHidden && layerState.enabled && (
              <div className="pointer-events-none fixed right-3 top-11 bottom-20 z-20 flex flex-col items-end">
                <LayerPanel
                  layerState={layerState}
                  maxIndex={maxLayerIndex}
                  onChange={setLayerState}
                  onStep={stepLayer}
                />
              </div>
            )}

            {/* Bottom Floating Control Bar */}
            {!uiHidden && (
              <BottomFloatingBar
                navMode={navMode}
                onNavModeChange={setNavMode}
                layerPanelOpen={layerState.enabled}
                onToggleLayerPanel={() =>
                  setLayerState((prev) => ({ ...prev, enabled: !prev.enabled }))
                }
                regionsPanelOpen={regionsPanelOpen}
                onToggleRegionsPanel={() => setRegionsPanelOpen((v) => !v)}
                regionCount={schematic.regions.length}
                rulerState={rulerState}
                onToggleRuler={() =>
                  setRulerState((prev) =>
                    prev.enabled
                      ? { enabled: false, pointA: null, pointB: null }
                      : { enabled: true, pointA: null, pointB: null },
                  )
                }
                displayState={displayState}
                onUpdateDisplay={(patch) =>
                  setDisplayState((prev) => ({ ...prev, ...patch }))
                }
                onResetView={() => viewportRef.current?.resetView()}
                biome={activeBiome}
                onOpenBiomeModal={() => setBiomeModalOpen(true)}
                onOpenMaterials={() => setMaterialsOpen(true)}
                onScreenshot={() => {
                  const url = viewportRef.current?.captureScreenshot() ?? '';
                  setScreenshotUrl(url);
                  setScreenshotOpen(true);
                }}
                onOpenHighQualityRender={() => setHqRenderOpen(true)}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
              />
            )}
          </div>
        )}

        {/* Centered Loading Progress Bar */}
        {loadProgress.active && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[var(--bg-app)]/90">
            <div className="w-[min(360px,84vw)] space-y-2.5 text-center">
              <div className="h-2 w-full border border-[var(--border-strong)] bg-[var(--bg-surface)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-150"
                  style={{ width: `${loadProgress.percent}%` }}
                />
              </div>
              <div className="text-xs text-[var(--text-primary)] font-medium">
                {loadProgress.stage}
              </div>
            </div>
          </div>
        )}

        {/* Drag-and-drop overlay */}
        {isDraggingFile && (
          <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-[var(--bg-app)]/85 border-2 border-dashed border-[var(--accent)] m-3">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Drop schematic file to open
            </div>
          </div>
        )}
      </main>
      </div>

      {/* Modals */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        resourcePacks={resourcePacks}
        onAddResourcePackFile={handleAddResourcePack}
        onToggleResourcePack={handleToggleResourcePack}
        onMoveResourcePack={handleMoveResourcePack}
        onRemoveResourcePack={handleRemoveResourcePack}
        onNotify={addToast}
      />

      {schematic && (
        <>
          <MaterialListModal
            open={materialsOpen}
            onClose={() => setMaterialsOpen(false)}
            schematic={schematic}
            biome={activeBiome}
            resourcePack={resourcePack}
            packVersion={packVersion}
            onNotify={addToast}
          />
          <BiomePickerModal
            open={biomeModalOpen}
            onClose={() => setBiomeModalOpen(false)}
            selectedBiomeId={displayState.biomeId}
            onSelect={(biomeId) =>
              setDisplayState((prev) => ({ ...prev, biomeId }))
            }
          />
          <ScreenshotModal
            open={screenshotOpen}
            onClose={() => setScreenshotOpen(false)}
            imageDataUrl={screenshotUrl}
            schematicName={schematic.metadata.name}
            onNotify={addToast}
          />
          <HighQualityRenderModal
            open={hqRenderOpen}
            onClose={() => setHqRenderOpen(false)}
            schematicName={schematic.metadata.name}
            onRender={(opts, renderOpts) =>
              viewportRef.current?.captureHighQualityRender(opts, renderOpts) ?? ''
            }
            cameraControls={{
              orbit: (dAz, dPol) => viewportRef.current?.orbitCamera(dAz, dPol),
              pan: (dx, dy) => viewportRef.current?.panCamera(dx, dy),
              zoom: (factor) => viewportRef.current?.zoomCamera(factor),
              reset: () => viewportRef.current?.snapResetView(),
              fit: () => viewportRef.current?.snapFitView(),
              getPose: () => viewportRef.current?.getCameraPose() ?? null,
              setPose: (pose) => viewportRef.current?.setCameraPose(pose),
            }}
            onNotify={addToast}
          />
        </>
      )}

      {/* Top Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
