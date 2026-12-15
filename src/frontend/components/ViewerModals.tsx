import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_BIOMES } from '../../common/minecraftData';
import type { RenderStudioSettings } from '../../common/types';
import {
  copyImageDataUrlToClipboard,
  saveDataUrlWithPicker,
  triggerDataUrlDownload,
} from '../../backend/api';
import type { PreviewCameraPose } from '../viewer/SchematicViewport';
import {
  IconAdd,
  IconCopy,
  IconFitToScreen,
  IconReset,
  IconSave,
  IconSubtract,
} from './CarbonIcons';
import { CustomSelect, FlatSwitch, Modal, ToggleGroup } from './CommonUI';

/* -------------------------------------------------------------------------- */
/* Biome Tint Picker Modal                                                    */
/* -------------------------------------------------------------------------- */

interface BiomePickerModalProps {
  open: boolean;
  onClose: () => void;
  selectedBiomeId: string;
  onSelect: (biomeId: string) => void;
}

export const BiomePickerModal: React.FC<BiomePickerModalProps> = ({
  open,
  onClose,
  selectedBiomeId,
  onSelect,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DEFAULT_BIOMES;
    return DEFAULT_BIOMES.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <Modal open={open} onClose={onClose} title="Biome Tint" widthClass="w-[min(560px,92vw)]">
      <div className="p-3 border-b border-[var(--border-subtle)] bg-[var(--bg-toolbar)]">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Minecraft biomes..."
          aria-label="Search Minecraft biomes"
          autoFocus
          className="w-full border border-[var(--border-strong)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
        />
      </div>

      <div className="max-h-[55vh] overflow-auto divide-y divide-[var(--border-subtle)]">
        {filtered.map((biome) => {
          const active = biome.id === selectedBiomeId;
          return (
            <button
              key={biome.id}
              type="button"
              onClick={() => {
                onSelect(biome.id);
                onClose();
              }}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs cursor-pointer ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
              }`}
            >
              <div className="min-w-0">
                <div className="font-medium truncate">{biome.name}</div>
                <div
                  className={`font-mono text-[11px] truncate ${
                    active ? 'opacity-85' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {biome.id} · {biome.category} · Temp {biome.temperature.toFixed(2)}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0" aria-hidden="true">
                <span
                  title={`Grass ${biome.grassColor}`}
                  className="w-5 h-5 border border-black/30"
                  style={{ backgroundColor: biome.grassColor }}
                />
                <span
                  title={`Foliage ${biome.foliageColor}`}
                  className="w-5 h-5 border border-black/30"
                  style={{ backgroundColor: biome.foliageColor }}
                />
                <span
                  title={`Water ${biome.waterColor}`}
                  className="w-5 h-5 border border-black/30"
                  style={{ backgroundColor: biome.waterColor }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
};

/* -------------------------------------------------------------------------- */
/* Screenshot Preview Modal                                                   */
/* -------------------------------------------------------------------------- */

interface ScreenshotModalProps {
  open: boolean;
  onClose: () => void;
  imageDataUrl: string;
  schematicName: string;
  onNotify: (type: 'error' | 'info' | 'success' | 'warning', message: string) => void;
}

export const ScreenshotModal: React.FC<ScreenshotModalProps> = ({
  open,
  onClose,
  imageDataUrl,
  schematicName,
  onNotify,
}) => {
  const handleCopy = async () => {
    try {
      await copyImageDataUrlToClipboard(imageDataUrl);
      onNotify('success', 'Screenshot copied to clipboard.');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Unable to copy screenshot to clipboard.',
      );
    }
  };

  const handleSave = async () => {
    const safe = schematicName.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || 'schematic';
    const defaultName = `${safe}_screenshot.png`;
    try {
      const outcome = await saveDataUrlWithPicker({
        title: 'Save Screenshot',
        defaultName,
        filterName: 'PNG Image',
        extension: 'png',
        mimeType: 'image/png',
        dataUrl: imageDataUrl,
      });
      if (outcome.status === 'saved') {
        onNotify('success', `Saved ${outcome.target}.`);
      } else if (outcome.status === 'unsupported') {
        triggerDataUrlDownload(defaultName, imageDataUrl);
        onNotify('success', 'Screenshot saved as PNG.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save screenshot.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Screenshot"
      widthClass="w-[min(860px,94vw)]"
      footer={
        <>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <IconCopy size={14} />
            Copy image
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
          >
            <IconSave size={14} />
            Save as
          </button>
        </>
      }
    >
      <div className="p-4 flex items-center justify-center bg-[var(--bg-app)]">
        {imageDataUrl ? (
          <img
            src={imageDataUrl}
            alt="Viewport screenshot without UI"
            className="max-h-[62vh] max-w-full border border-[var(--border-strong)] object-contain"
          />
        ) : (
          <div className="py-16 text-xs text-[var(--text-muted)]">Capturing viewport...</div>
        )}
      </div>
    </Modal>
  );
};

/* -------------------------------------------------------------------------- */
/* High-Quality Still Render Studio Modal                                     */
/* -------------------------------------------------------------------------- */

export interface RenderPreviewCameraControls {
  orbit: (deltaAzimuthRad: number, deltaPolarRad: number) => void;
  pan: (deltaXRatio: number, deltaYRatio: number) => void;
  zoom: (factor: number) => void;
  reset: () => void;
  fit: () => void;
  getPose: () => PreviewCameraPose | null;
  setPose: (pose: PreviewCameraPose) => void;
}

interface HighQualityRenderModalProps {
  open: boolean;
  onClose: () => void;
  schematicName: string;
  onRender: (opts: RenderStudioSettings, renderOpts?: { interactive?: boolean }) => string;
  cameraControls?: RenderPreviewCameraControls;
  onNotify: (type: 'error' | 'info' | 'success' | 'warning', message: string) => void;
}

const SLIDER_STYLE: React.CSSProperties = { marginTop: 2 };

const DEFAULT_RENDER_OPTS: RenderStudioSettings = {
  timeOfDay: 16.5,
  sunShadows: true,
  ambientLight: 1,
  tiltShiftFocus: 0.52,
  tiltShiftStrength: 0,
  skybox: 'match-time',
  glowingBlocks: true,
  glowIntensity: 0.25,
  exposure: 1.15,
  resolutionScale: 1,
  fov: 50,
};

export const HighQualityRenderModal: React.FC<HighQualityRenderModalProps> = ({
  open,
  onClose,
  schematicName,
  onRender,
  cameraControls,
  onNotify,
}) => {
  const [opts, setOpts] = useState<RenderStudioSettings>(DEFAULT_RENDER_OPTS);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [dragMode, setDragMode] = useState<'orbit' | 'pan'>('orbit');
  const [sensitivity, setSensitivity] = useState<number>(1);
  const [hasMovedCamera, setHasMovedCamera] = useState(false);

  const previewRef = useRef<HTMLDivElement | null>(null);
  const onRenderRef = useRef(onRender);
  onRenderRef.current = onRender;
  const cameraControlsRef = useRef(cameraControls);
  cameraControlsRef.current = cameraControls;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const initialPoseRef = useRef<PreviewCameraPose | null>(null);
  const wheelFinalizeTimerRef = useRef<number | null>(null);
  const dragRafRef = useRef<number>(0);

  const renderFrame = useCallback((interactive = false) => {
    const url = onRenderRef.current(optsRef.current, { interactive });
    if (url) setPreviewUrl(url);
  }, []);

  useEffect(() => {
    if (!open) return;
    initialPoseRef.current = cameraControlsRef.current?.getPose() ?? null;
    setHasMovedCamera(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    renderFrame(false);
  }, [open, opts, renderFrame]);

  useEffect(() => {
    return () => {
      if (wheelFinalizeTimerRef.current !== null) {
        window.clearTimeout(wheelFinalizeTimerRef.current);
      }
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
      }
    };
  }, []);

  // Preview pointer & multi-touch camera gestures
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pendingDragRef = useRef<{
    orbitDx: number;
    orbitDy: number;
    panDx: number;
    panDy: number;
    zoomFactor: number;
  }>({ orbitDx: 0, orbitDy: 0, panDx: 0, panDy: 0, zoomFactor: 1 });
  const prevPinchRef = useRef<{ dist: number; cx: number; cy: number } | null>(null);
  const dragButtonRef = useRef<number>(0);

  const flushPendingCamera = useCallback(
    (interactive: boolean) => {
      const cam = cameraControlsRef.current;
      const box = previewRef.current;
      if (!cam || !box) return;
      const p = pendingDragRef.current;
      const w = Math.max(200, box.clientWidth);
      const h = Math.max(200, box.clientHeight);
      const moved =
        Math.abs(p.orbitDx) > 0.01 ||
        Math.abs(p.orbitDy) > 0.01 ||
        Math.abs(p.panDx) > 0.01 ||
        Math.abs(p.panDy) > 0.01 ||
        Math.abs(p.zoomFactor - 1) > 0.0005;

      if (moved) {
        if (Math.abs(p.orbitDx) > 0.01 || Math.abs(p.orbitDy) > 0.01) {
          cam.orbit(
            (p.orbitDx / w) * Math.PI * 1.6 * sensitivity,
            (p.orbitDy / h) * Math.PI * 1.2 * sensitivity,
          );
        }
        if (Math.abs(p.panDx) > 0.01 || Math.abs(p.panDy) > 0.01) {
          cam.pan((p.panDx / w) * sensitivity, (p.panDy / h) * sensitivity);
        }
        if (Math.abs(p.zoomFactor - 1) > 0.0005) {
          cam.zoom(p.zoomFactor);
        }
        p.orbitDx = 0;
        p.orbitDy = 0;
        p.panDx = 0;
        p.panDy = 0;
        p.zoomFactor = 1;
        setHasMovedCamera(true);
        renderFrame(interactive);
      } else if (!interactive) {
        renderFrame(false);
      }
    },
    [renderFrame, sensitivity],
  );

  const scheduleInteractiveFlush = useCallback(() => {
    if (dragRafRef.current) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = 0;
      flushPendingCamera(true);
    });
  }, [flushPendingCamera]);

  const computeTwoFinger = () => {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return null;
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.max(1, Math.hypot(dx, dy)),
      cx: (pts[0].x + pts[1].x) * 0.5,
      cy: (pts[0].y + pts[1].y) * 0.5,
    };
  };

  useEffect(() => {
    const el = previewRef.current;
    if (!open || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (!cameraControlsRef.current) return;
      e.preventDefault();
      const rawDelta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;
      const normDelta =
        e.deltaMode === 1 ? rawDelta * 16 : e.deltaMode === 2 ? rawDelta * 100 : rawDelta;
      const isSlow = e.ctrlKey || e.shiftKey;
      const ticks = Math.min(4, Math.abs(normDelta * 0.01));
      const base = isSlow ? 0.96 : Math.max(0.65, 0.85 - (sensitivity - 1) * 0.12);
      const scale = Math.pow(base, ticks);
      const factor = normDelta < 0 ? scale : 1 / scale;
      pendingDragRef.current.zoomFactor *= factor;
      scheduleInteractiveFlush();
      if (wheelFinalizeTimerRef.current !== null) {
        window.clearTimeout(wheelFinalizeTimerRef.current);
      }
      wheelFinalizeTimerRef.current = window.setTimeout(() => {
        wheelFinalizeTimerRef.current = null;
        flushPendingCamera(false);
      }, 140);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open, sensitivity, scheduleInteractiveFlush, flushPendingCamera]);

  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cameraControlsRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      dragButtonRef.current = e.button;
      prevPinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      prevPinchRef.current = computeTwoFinger();
    }
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!cameraControlsRef.current) return;
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;

    if (pointersRef.current.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const isPan =
        dragMode === 'pan' ||
        e.shiftKey ||
        dragButtonRef.current === 1 ||
        dragButtonRef.current === 2;
      if (isPan) {
        pendingDragRef.current.panDx += dx;
        pendingDragRef.current.panDy += dy;
      } else {
        pendingDragRef.current.orbitDx += dx;
        pendingDragRef.current.orbitDy += dy;
      }
      scheduleInteractiveFlush();
    } else if (pointersRef.current.size >= 2) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const cur = computeTwoFinger();
      const prevPinch = prevPinchRef.current;
      if (cur && prevPinch) {
        pendingDragRef.current.panDx += cur.cx - prevPinch.cx;
        pendingDragRef.current.panDy += cur.cy - prevPinch.cy;
        if (prevPinch.dist > 1 && cur.dist > 1) {
          const ratio = prevPinch.dist / cur.dist;
          pendingDragRef.current.zoomFactor *= Math.pow(ratio, Math.max(0.5, sensitivity));
        }
        scheduleInteractiveFlush();
      }
      prevPinchRef.current = cur;
    }
  };

  const handlePreviewPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const hadPointer = pointersRef.current.has(e.pointerId);
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      prevPinchRef.current = null;
    }
    if (hadPointer && pointersRef.current.size === 0) {
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      flushPendingCamera(false);
    }
  };

  const formatHour = (h: number) => {
    const hrs = Math.floor(h) % 24;
    const mins = Math.round((h - Math.floor(h)) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  const handleSave = async () => {
    const crispUrl = onRenderRef.current(opts, { interactive: false }) || previewUrl;
    if (!crispUrl) return;
    if (crispUrl !== previewUrl) setPreviewUrl(crispUrl);
    const safe = schematicName.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || 'schematic';
    const defaultName = `${safe}_render.png`;
    try {
      const outcome = await saveDataUrlWithPicker({
        title: 'Save High-Quality Render',
        defaultName,
        filterName: 'PNG Image',
        extension: 'png',
        mimeType: 'image/png',
        dataUrl: crispUrl,
      });
      if (outcome.status === 'saved') {
        onNotify('success', `Saved ${outcome.target}.`);
      } else if (outcome.status === 'unsupported') {
        triggerDataUrlDownload(defaultName, crispUrl);
        onNotify('success', 'High-quality render saved as PNG.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save render.');
    }
  };

  const handleCopy = async () => {
    const crispUrl = onRenderRef.current(opts, { interactive: false }) || previewUrl;
    if (!crispUrl) return;
    if (crispUrl !== previewUrl) setPreviewUrl(crispUrl);
    try {
      await copyImageDataUrlToClipboard(crispUrl);
      onNotify('success', 'Render copied to clipboard.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to copy render.');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="High-Quality Still Render"
      widthClass="w-[min(980px,95vw)]"
      footer={
        <>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <IconCopy size={14} />
            Copy image
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 border border-[var(--accent)] bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
          >
            <IconSave size={14} />
            Save render
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-[276px_1fr] min-h-[460px]">
        {/* Controls sidebar */}
        <div className="relative border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--bg-toolbar)] text-xs">
          <div className="p-4 space-y-3.5 md:absolute md:inset-0 md:overflow-y-auto">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <label htmlFor="hq-tod" className="font-medium text-[var(--text-primary)]">
                  Time of day
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {formatHour(opts.timeOfDay)}
                </span>
              </div>
              <input
                id="hq-tod"
                type="range"
                min={0}
                max={23.5}
                step={0.5}
                value={opts.timeOfDay}
                onChange={(e) => setOpts({ ...opts, timeOfDay: parseFloat(e.target.value) })}
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />
              <label className="flex items-center gap-2 pt-0.5 font-medium text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={opts.sunShadows}
                  onChange={(e) => setOpts({ ...opts, sunShadows: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                Sun casts shadows
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="block font-medium text-[var(--text-primary)]">Skybox</span>
              <CustomSelect<RenderStudioSettings['skybox']>
                ariaLabel="Render skybox"
                value={opts.skybox}
                onChange={(skybox) => setOpts({ ...opts, skybox })}
                className="w-full"
                options={[
                  { value: 'match-time', label: 'Match Time' },
                  { value: 'realistic-day', label: 'Realistic Day Sky' },
                  { value: 'golden-hour', label: 'Golden Hour Sunset' },
                  { value: 'starry-night', label: 'Starry Night' },
                  { value: 'overcast', label: 'Soft Overcast' },
                  { value: 'nether', label: 'Nether Atmosphere' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <label htmlFor="hq-ambient" className="font-medium text-[var(--text-primary)]">
                  Ambient light
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {Math.round(opts.ambientLight * 100)}%
                </span>
              </div>
              <input
                id="hq-ambient"
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={opts.ambientLight}
                onChange={(e) => setOpts({ ...opts, ambientLight: parseFloat(e.target.value) })}
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />
              <span className="block text-[11px] text-[var(--text-muted)]">
                100% is the level set by the skybox
              </span>
            </div>

            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex justify-between">
                <label htmlFor="hq-fov" className="font-medium text-[var(--text-primary)]">
                  Field of view
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {Math.round(opts.fov ?? 50)}°
                </span>
              </div>
              <input
                id="hq-fov"
                type="range"
                min={25}
                max={90}
                step={1}
                value={opts.fov ?? 50}
                onChange={(e) => setOpts({ ...opts, fov: parseFloat(e.target.value) })}
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />

              <div className="flex justify-between pt-0.5">
                <label htmlFor="hq-sens" className="font-medium text-[var(--text-primary)]">
                  Move sensitivity
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {sensitivity.toFixed(1)}×
                </span>
              </div>
              <input
                id="hq-sens"
                type="range"
                min={0.4}
                max={2}
                step={0.1}
                value={sensitivity}
                onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />

              <div className="flex items-center justify-between pt-1">
                <span className="font-medium text-[var(--text-primary)]">Render scale</span>
                <ToggleGroup<'1' | '2'>
                  ariaLabel="Render resolution scale"
                  compact
                  value={String(opts.resolutionScale) as '1' | '2'}
                  onChange={(val) =>
                    setOpts({ ...opts, resolutionScale: val === '2' ? 2 : 1 })
                  }
                  options={[
                    { value: '1', label: '1×' },
                    { value: '2', label: '2×' },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <label className="flex items-center justify-between font-medium text-[var(--text-primary)] cursor-pointer">
                <span>Glowing blocks</span>
                <FlatSwitch
                  ariaLabel="Toggle glowing blocks"
                  checked={opts.glowingBlocks}
                  onChange={(glowingBlocks) => setOpts({ ...opts, glowingBlocks })}
                />
              </label>
              {opts.glowingBlocks && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <label htmlFor="hq-glow">Emissive glow</label>
                    <span className="font-mono tabular-nums">{opts.glowIntensity.toFixed(2)}</span>
                  </div>
                  <input
                    id="hq-glow"
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={opts.glowIntensity}
                    onChange={(e) =>
                      setOpts({ ...opts, glowIntensity: parseFloat(e.target.value) })
                    }
                    className="flat-range w-full"
                style={SLIDER_STYLE}
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex justify-between">
                <label htmlFor="hq-ts-focus" className="font-medium text-[var(--text-primary)]">
                  Tilt-shift focus
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {Math.round(opts.tiltShiftFocus * 100)}%
                </span>
              </div>
              <input
                id="hq-ts-focus"
                type="range"
                min={0.1}
                max={0.9}
                step={0.02}
                value={opts.tiltShiftFocus}
                onChange={(e) =>
                  setOpts({ ...opts, tiltShiftFocus: parseFloat(e.target.value) })
                }
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />

              <div className="flex justify-between pt-1">
                <label htmlFor="hq-ts-blur" className="font-medium text-[var(--text-primary)]">
                  Tilt-shift blur
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {Math.round(opts.tiltShiftStrength * 100)}%
                </span>
              </div>
              <input
                id="hq-ts-blur"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={opts.tiltShiftStrength}
                onChange={(e) =>
                  setOpts({ ...opts, tiltShiftStrength: parseFloat(e.target.value) })
                }
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />
            </div>

            <div className="space-y-1 border-t border-[var(--border-subtle)] pt-3">
              <div className="flex justify-between">
                <label htmlFor="hq-exp" className="font-medium text-[var(--text-primary)]">
                  Exposure
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {opts.exposure.toFixed(2)}
                </span>
              </div>
              <input
                id="hq-exp"
                type="range"
                min={0.6}
                max={1.8}
                step={0.05}
                value={opts.exposure}
                onChange={(e) => setOpts({ ...opts, exposure: parseFloat(e.target.value) })}
                className="flat-range w-full"
                style={SLIDER_STYLE}
              />
            </div>
          </div>
        </div>

        {/* Interactive rendered still preview */}
        <div className="flex flex-col bg-[var(--bg-app)] p-3 gap-2">
          {/* Preview camera controls bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <ToggleGroup<'orbit' | 'pan'>
                ariaLabel="Preview drag mode"
                compact
                value={dragMode}
                onChange={setDragMode}
                options={[
                  { value: 'orbit', label: 'Orbit' },
                  { value: 'pan', label: 'Pan' },
                ]}
              />
              <div className="inline-flex border border-[var(--border-strong)] bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={() => {
                    cameraControls?.zoom(0.8);
                    setHasMovedCamera(true);
                    renderFrame(false);
                  }}
                  title="Zoom in"
                  aria-label="Preview zoom in"
                  className="px-2 py-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <IconAdd size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    cameraControls?.zoom(1.25);
                    setHasMovedCamera(true);
                    renderFrame(false);
                  }}
                  title="Zoom out"
                  aria-label="Preview zoom out"
                  className="px-2 py-1 border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <IconSubtract size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    cameraControls?.fit();
                    setHasMovedCamera(true);
                    renderFrame(false);
                  }}
                  title="Fit build to frame"
                  aria-label="Preview fit build"
                  className="px-2 py-1 border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <IconFitToScreen size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    cameraControls?.reset();
                    setHasMovedCamera(true);
                    renderFrame(false);
                  }}
                  title="Reset isometric angle"
                  aria-label="Preview reset angle"
                  className="px-2 py-1 border-l border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <IconReset size={13} />
                </button>
              </div>
              {hasMovedCamera && initialPoseRef.current && (
                <button
                  type="button"
                  onClick={() => {
                    if (!initialPoseRef.current) return;
                    cameraControls?.setPose(initialPoseRef.current);
                    setHasMovedCamera(false);
                    renderFrame(false);
                  }}
                  className="border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Restore angle
                </button>
              )}
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Drag to move · Shift/right-drag to pan · Scroll/pinch to zoom
            </span>
          </div>

          <div
            ref={previewRef}
            data-testid="hq-render-preview"
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerEnd}
            onPointerCancel={handlePreviewPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            className="flex-1 flex items-center justify-center min-h-[340px] border border-[var(--border-strong)] bg-[var(--bg-surface)]/30 select-none touch-none overscroll-none cursor-grab active:cursor-grabbing overflow-hidden"
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="High-quality still render preview"
                draggable={false}
                className="max-h-[58vh] max-w-full object-contain pointer-events-none select-none"
              />
            ) : (
              <div className="text-xs text-[var(--text-muted)]">Rendering preview...</div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
