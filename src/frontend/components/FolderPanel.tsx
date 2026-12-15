import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { baseName, isTauriRuntime, joinPath, readSchematicPreview } from '../../backend/api';
import {
  ancestorDirs,
  buildTree,
  filterTree,
  flattenTree,
  type TreeNode,
} from '../../common/libraryTree';
import { resolveReleaseVersionFromDataVersion } from '../../common/schematicLoader';
import type { LibraryScan, SchematicPreview } from '../../common/types';
import {
  IconClose,
  IconCube,
  IconFolder,
  IconFolderOpen,
  IconReset,
  IconSearch,
} from './CarbonIcons';

export const FOLDER_PANEL_MIN_WIDTH = 200;
const FOLDER_PANEL_MAX_WIDTH = 640;
const KEYBOARD_RESIZE_STEP = 16;

/** Keeps a panel width within fixed bounds and below most of the window. */
export function clampPanelWidth(width: number): number {
  const max = Math.max(
    FOLDER_PANEL_MIN_WIDTH,
    Math.min(FOLDER_PANEL_MAX_WIDTH, Math.floor(window.innerWidth * 0.6)),
  );
  return Math.round(Math.min(max, Math.max(FOLDER_PANEL_MIN_WIDTH, width)));
}

const ROW_HEIGHT = 24;
const OVERSCAN_ROWS = 8;
const HOVER_DELAY_MS = 120;
const PREVIEW_CACHE_LIMIT = 150;
const PREVIEW_CARD_HEIGHT = 380;

const previewCache = new Map<string, SchematicPreview>();

function cachePreview(key: string, value: SchematicPreview): void {
  previewCache.delete(key);
  previewCache.set(key, value);
  if (previewCache.size > PREVIEW_CACHE_LIMIT) {
    const oldest = previewCache.keys().next().value;
    if (oldest !== undefined) previewCache.delete(oldest);
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ms: number | null | undefined): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatDims(size: [number, number, number]): string {
  return `${size[0]} × ${size[1]} × ${size[2]}`;
}

interface HoverTarget {
  node: TreeNode;
  top: number;
}

interface PreviewCardProps {
  absPath: string;
  node: TreeNode;
  top: number;
  left: number;
}

const PreviewCard: React.FC<PreviewCardProps> = ({ absPath, node, top, left }) => {
  const cacheKey = `${absPath}|${node.entry?.modified ?? ''}|${node.entry?.size ?? ''}`;
  const [preview, setPreview] = useState<SchematicPreview | null>(
    () => previewCache.get(cacheKey) ?? null,
  );
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const cached = previewCache.get(cacheKey);
    setFailed(null);
    if (cached) {
      setPreview(cached);
      return;
    }
    setPreview(null);
    let cancelled = false;
    readSchematicPreview(absPath)
      .then((data) => {
        if (cancelled) return;
        cachePreview(cacheKey, data);
        setPreview(data);
      })
      .catch((err) => {
        if (!cancelled) setFailed(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [absPath, cacheKey]);

  const versionLabel = preview?.dataVersion
    ? (resolveReleaseVersionFromDataVersion(preview.dataVersion).label ??
      `Data ${preview.dataVersion}`)
    : null;

  const rows: Array<[string, string | null]> = preview
    ? [
        ['Author', preview.author],
        ['Dimensions', preview.size ? formatDims(preview.size) : null],
        [
          'Blocks',
          preview.totalBlocks !== null ? preview.totalBlocks.toLocaleString() : null,
        ],
        [
          'Volume',
          preview.totalVolume !== null ? preview.totalVolume.toLocaleString() : null,
        ],
        ['Regions', preview.regionCount !== null ? String(preview.regionCount) : null],
        ['Version', versionLabel],
        ['File size', formatBytes(preview.fileSize)],
        ['Modified', formatDate(preview.timeModified ?? node.entry?.modified)],
        ['Created', formatDate(preview.timeCreated)],
      ]
    : [];

  const maxTop = Math.max(40, window.innerHeight - PREVIEW_CARD_HEIGHT);

  return (
    <div
      role="tooltip"
      data-testid="library-preview"
      className="pointer-events-none fixed z-40 w-72 border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs shadow-lg"
      style={{ left, top: Math.min(Math.max(40, top - 8), maxTop) }}
    >
      {preview?.thumbnail ? (
        <img
          src={preview.thumbnail}
          alt=""
          className="aspect-square w-full bg-[var(--bg-input)] object-contain"
          style={{ imageRendering: 'pixelated' }}
        />
      ) : (
        <div className="flex h-20 items-center justify-center bg-[var(--bg-input)] text-[var(--text-muted)]">
          <IconCube size={32} />
        </div>
      )}

      <div className="space-y-2 px-3 py-2.5">
        <div className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
          {preview?.name ?? node.name}
        </div>

        {!preview && !failed && <div className="text-[var(--text-muted)]">Loading…</div>}
        {failed && <div className="text-[var(--warn-text)]">{failed}</div>}
        {preview?.error && <div className="text-[var(--text-muted)]">{preview.error}</div>}

        {preview && (
          <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-2 gap-y-0.5">
            {rows.map(([label, value]) =>
              value ? (
                <React.Fragment key={label}>
                  <dt className="text-[var(--text-muted)]">{label}</dt>
                  <dd className="truncate text-[var(--text-primary)] tabular-nums">{value}</dd>
                </React.Fragment>
              ) : null,
            )}
          </dl>
        )}

        {preview && preview.regions.length > 0 && (
          <div className="border-t border-[var(--border-subtle)] pt-2">
            {preview.regions.slice(0, 6).map((r) => (
              <div key={r.name} className="flex justify-between gap-2">
                <span className="truncate text-[var(--text-secondary)]">{r.name}</span>
                <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                  {formatDims(r.size)}
                </span>
              </div>
            ))}
            {(preview.regionCount ?? preview.regions.length) > 6 && (
              <div className="text-[var(--text-muted)]">
                +{(preview.regionCount ?? preview.regions.length) - 6} more
              </div>
            )}
          </div>
        )}

        {preview?.description && (
          <div className="line-clamp-3 border-t border-[var(--border-subtle)] pt-2 text-[var(--text-secondary)]">
            {preview.description}
          </div>
        )}
      </div>
    </div>
  );
};

interface FolderPanelProps {
  open: boolean;
  /** Width in pixels while open */
  width: number;
  onWidthCommit: (width: number) => void;
  root: string;
  scan: LibraryScan | null;
  loading: boolean;
  error: string | null;
  /** Absolute path of the file currently shown in the viewer */
  selectedPath: string | null;
  onChooseFolder: () => void;
  onRefresh: () => void;
  onOpenFile: (absPath: string) => void;
}

function normalizeSlashes(path: string): string {
  return path.replace(/\\/g, '/');
}

const FolderPanelImpl: React.FC<FolderPanelProps> = ({
  open,
  width,
  onWidthCommit,
  root,
  scan,
  loading,
  error,
  selectedPath,
  onChooseFolder,
  onRefresh,
  onOpenFile,
}) => {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [hover, setHover] = useState<HoverTarget | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const listRef = useRef<HTMLDivElement | null>(null);
  const revealPending = useRef(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const panelWidth = dragWidth ?? clampPanelWidth(width);

  const beginResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragWidth(clampPanelWidth(e.clientX));
  }, []);

  const moveResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      setDragWidth(clampPanelWidth(e.clientX));
    }
  }, []);

  const endResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      e.currentTarget.releasePointerCapture(e.pointerId);
      const finalWidth = clampPanelWidth(e.clientX);
      setDragWidth(null);
      onWidthCommit(finalWidth);
    },
    [onWidthCommit],
  );

  const keyboardResize = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const delta =
        e.key === 'ArrowLeft' ? -KEYBOARD_RESIZE_STEP : e.key === 'ArrowRight' ? KEYBOARD_RESIZE_STEP : 0;
      if (!delta) return;
      e.preventDefault();
      onWidthCommit(clampPanelWidth(panelWidth + delta));
    },
    [onWidthCommit, panelWidth],
  );

  const tree = useMemo(() => buildTree(scan?.entries ?? []), [scan]);
  const visible = useMemo(() => filterTree(tree, query), [tree, query]);
  const rows = useMemo(() => flattenTree(tree, expanded, visible), [tree, expanded, visible]);

  const selectedRel = useMemo(() => {
    if (!selectedPath || !root) return null;
    const base = normalizeSlashes(root).replace(/\/+$/, '');
    const sel = normalizeSlashes(selectedPath);
    return sel.startsWith(`${base}/`) ? sel.slice(base.length + 1) : null;
  }, [selectedPath, root]);

  useEffect(() => {
    setExpanded(new Set());
    setQuery('');
    setHover(null);
  }, [root]);

  useEffect(() => {
    if (!selectedRel) return;
    revealPending.current = true;
    setExpanded((prev) => {
      const next = new Set(prev);
      for (const dir of ancestorDirs(selectedRel)) next.add(dir);
      return next;
    });
  }, [selectedRel, scan]);

  useEffect(() => {
    if (!revealPending.current || !selectedRel || !open) return;
    const idx = rows.findIndex((r) => r.node.path === selectedRel);
    if (idx < 0) return;
    revealPending.current = false;
    const el = listRef.current;
    if (!el) return;
    const top = idx * ROW_HEIGHT;
    if (top < el.scrollTop || top + ROW_HEIGHT > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 2);
    }
  }, [rows, selectedRel, open]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setViewportHeight(el.clientHeight));
    observer.observe(el);
    setViewportHeight(el.clientHeight);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) setHover(null);
  }, [open]);

  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  const toggleDir = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  }, []);

  const startHover = useCallback((node: TreeNode, el: HTMLElement) => {
    window.clearTimeout(hoverTimer.current);
    const top = el.getBoundingClientRect().top;
    hoverTimer.current = window.setTimeout(() => setHover({ node, top }), HOVER_DELAY_MS);
  }, []);

  const stopHover = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    setHover(null);
  }, []);

  const firstRow = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const lastRow = Math.min(
    rows.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN_ROWS,
  );

  const iconBtn =
    'flex h-8 w-8 shrink-0 items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40';

  let emptyMessage: string | null = null;
  if (!isTauriRuntime()) emptyMessage = 'Folder browsing is available in the desktop app.';
  else if (!root) emptyMessage = 'No folder selected.';
  else if (error) emptyMessage = error;
  else if (loading && !scan) emptyMessage = 'Scanning…';
  else if (scan && scan.entries.length === 0) emptyMessage = 'No schematics found.';
  else if (rows.length === 0) emptyMessage = 'No files match.';

  return (
    <>
      <aside
        aria-label="Schematic folder"
        aria-hidden={!open}
        inert={!open}
        data-testid="folder-panel"
        className={`relative h-full shrink-0 overflow-hidden bg-[var(--bg-surface)] pt-8 ${
          dragWidth === null ? 'transition-[width] duration-150 ease-out' : ''
        } ${open ? 'border-r border-[var(--border-subtle)]' : ''}`}
        style={{ width: open ? panelWidth : 0 }}
      >
        <div className="flex h-full flex-col" style={{ width: panelWidth }}>
          <div className="sticky top-0 z-10 flex h-8 shrink-0 items-center border-b border-[var(--border-subtle)] bg-[var(--bg-input)]">
            <span className="pl-2.5 text-[var(--text-muted)] pointer-events-none">
              <IconSearch size={14} />
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('');
              }}
              placeholder="Filter files by name"
              aria-label="Filter files by name"
              className="h-full min-w-0 flex-1 bg-transparent px-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear filter"
                className={iconBtn}
              >
                <IconClose size={13} />
              </button>
            )}
          </div>

          <div className="flex h-8 shrink-0 items-center border-b border-[var(--border-subtle)] bg-[var(--bg-toolbar)]">
            <span
              className="min-w-0 flex-1 truncate px-2.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
              title={root || undefined}
            >
              {root ? baseName(root) : 'Files'}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={!root || loading}
              title="Rescan folder"
              aria-label="Rescan folder"
              className={iconBtn}
            >
              <IconReset size={14} />
            </button>
            <button
              type="button"
              onClick={onChooseFolder}
              disabled={!isTauriRuntime()}
              title="Choose folder"
              aria-label="Choose folder"
              className={iconBtn}
            >
              <IconFolderOpen size={15} />
            </button>
          </div>

          <div
            ref={listRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
          >
            {emptyMessage ? (
              <div className="flex flex-col items-start gap-2 px-3 py-3 text-xs text-[var(--text-muted)]">
                <span>{emptyMessage}</span>
                {!root && isTauriRuntime() && (
                  <button
                    type="button"
                    onClick={onChooseFolder}
                    className="border border-[var(--border-strong)] bg-[var(--bg-toolbar)] px-3 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    Choose folder
                  </button>
                )}
              </div>
            ) : (
              <div style={{ height: rows.length * ROW_HEIGHT, position: 'relative' }}>
                <div style={{ transform: `translateY(${firstRow * ROW_HEIGHT}px)` }}>
                  {rows.slice(firstRow, lastRow).map(({ node, depth, expanded: isOpen }) => {
                    const isSelected = !node.isDir && node.path === selectedRel;
                    return (
                      <div
                        key={node.path}
                        role="treeitem"
                        aria-selected={isSelected}
                        aria-expanded={node.isDir ? isOpen : undefined}
                        title={node.path}
                        onClick={() =>
                          node.isDir ? toggleDir(node.path) : onOpenFile(joinPath(root, node.path))
                        }
                        onMouseEnter={(e) => {
                          if (!node.isDir) startHover(node, e.currentTarget);
                        }}
                        onMouseLeave={stopHover}
                        className={`flex items-center gap-1.5 pr-2 text-xs cursor-pointer select-none ${
                          isSelected
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                        style={{ height: ROW_HEIGHT, paddingLeft: 8 + depth * 14 }}
                      >
                        <span
                          className={
                            isSelected || !node.isDir ? '' : 'text-[var(--text-secondary)]'
                          }
                        >
                          {node.isDir ? (
                            isOpen ? (
                              <IconFolderOpen size={15} />
                            ) : (
                              <IconFolder size={15} />
                            )
                          ) : (
                            <IconCube size={15} />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{node.name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {scan?.truncated && (
            <div className="shrink-0 border-t border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-muted)]">
              Only the first {scan.entries.length.toLocaleString()} files are listed.
            </div>
          )}
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize file browser"
          aria-valuemin={FOLDER_PANEL_MIN_WIDTH}
          aria-valuenow={panelWidth}
          tabIndex={0}
          onPointerDown={beginResize}
          onPointerMove={moveResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onKeyDown={keyboardResize}
          className={`absolute bottom-0 right-0 top-8 z-10 w-1.5 cursor-col-resize touch-none hover:bg-[var(--accent)] focus-visible:bg-[var(--accent)] ${
            dragWidth !== null ? 'bg-[var(--accent)]' : ''
          }`}
        />
      </aside>

      {open && hover && (
        <PreviewCard
          absPath={joinPath(root, hover.node.path)}
          node={hover.node}
          top={hover.top}
          left={panelWidth + 6}
        />
      )}
    </>
  );
};

export const FolderPanel = React.memo(FolderPanelImpl);
