/** Platform bridge for schematic loading, resource pack parsing, settings persistence, and clipboard/file exports. */

import { strFromU8, unzipSync } from 'fflate';
import * as deepslate from 'deepslate';
import { parseSchematicBytes } from '../common/schematicLoader';
import {
  RESOURCE_PACK_EXTENSIONS,
  SUPPORTED_EXTENSIONS,
  type LibraryScan,
  type ResourcePackEntry,
  type SchematicData,
  type SchematicPreview,
  type ViewerSettings,
} from '../common/types';

const SETTINGS_STORAGE_KEY = 'litematic_viewer_settings_v1';
export const EMBEDDED_DEEPSLATE_VERSION = '0.27.3';

export const DEFAULT_SETTINGS: ViewerSettings = {
  theme: 'dark',
  nonSearchOpacity: 0.15,
  searchHighlightOpacity: 0.4,
  ghostLayerOpacity: 0.18,
  ambientOcclusionStrength: 1.0,
  antialiasing: true,
  sunShadows: true,
  sunAngle: 48,
  sunElevation: 50,
  sunColor: '#fff4df',
  ambientColor: '#ffffff',
  ambientBrightness: 0.42,
  libraryDir: '',
  folderPanelOpen: false,
  folderPanelWidth: 288,
  deepslateUpdateUrl: 'https://cdn.jsdelivr.net/npm/deepslate@latest/package.json',
  pinnedDeepslateVersion: `${EMBEDDED_DEEPSLATE_VERSION} (embedded)`,
};

export interface RawTagDefinition {
  replace: boolean;
  values: string[];
}

export interface ParsedResourcePackAssets {
  textures: Record<string, Uint8Array>;
  animatedTextures: Set<string>;
  blockstates: Record<string, unknown>;
  models: Record<string, unknown>;
  items: Record<string, unknown>;
  blockTags: Record<string, RawTagDefinition>;
}

export interface LoadedResourcePackData {
  entry: ResourcePackEntry;
  assets: ParsedResourcePackAssets;
}

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as TauriWindow).__TAURI_INTERNALS__);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const internals = (window as TauriWindow).__TAURI_INTERNALS__;
  if (!internals) {
    throw new Error('Tauri IPC runtime is not active in browser mode.');
  }
  return internals.invoke<T>(cmd, args);
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function dirName(path: string): string {
  const idx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return idx > 0 ? path.slice(0, idx) : '';
}

export function joinPath(root: string, relative: string): string {
  return `${root.replace(/[\\/]+$/, '')}/${relative}`;
}

/** Dispatched on `window` when another launch asks this window to open a file. */
export const OPEN_REQUEST_EVENT = 'litematic:open-requested';

/** Files passed on the command line or via "Open with" that have not been opened yet. */
export function takePendingOpenPaths(): Promise<string[]> {
  return tauriInvoke<string[]>('take_pending_open_paths');
}

export async function readFileFromPath(path: string): Promise<File> {
  const buffer = await tauriInvoke<ArrayBuffer>('read_binary_file', { path });
  return new File([buffer], baseName(path));
}

async function pickNativeFile(
  title: string,
  filterName: string,
  extensions: readonly string[],
): Promise<string | null> {
  return tauriInvoke<string | null>('pick_file', { title, filterName, extensions });
}

export function pickSchematicPath(): Promise<string | null> {
  return pickNativeFile('Open schematic', 'Schematics', SUPPORTED_EXTENSIONS);
}

export function pickResourcePackPath(): Promise<string | null> {
  return pickNativeFile('Add resource pack', 'Resource packs', RESOURCE_PACK_EXTENSIONS);
}

export function pickFolderPath(): Promise<string | null> {
  return tauriInvoke<string | null>('pick_folder', { title: 'Choose schematic folder' });
}

export function pickSavePath(
  title: string,
  defaultName: string,
  filterName: string,
  extensions: readonly string[],
): Promise<string | null> {
  return tauriInvoke<string | null>('pick_save_file', {
    title,
    defaultName,
    filterName,
    extensions,
  });
}

export function writeTextFile(path: string, content: string): Promise<void> {
  return tauriInvoke<void>('write_text_file', { path, content });
}

export function writeBinaryFile(path: string, bytes: Uint8Array): Promise<void> {
  return tauriInvoke<void>('write_binary_file', { path, bytes: Array.from(bytes) });
}

export function scanSchematicFolder(root: string): Promise<LibraryScan> {
  return tauriInvoke<LibraryScan>('scan_folder', { root, extensions: SUPPORTED_EXTENSIONS });
}

export function readSchematicPreview(path: string): Promise<SchematicPreview> {
  return tauriInvoke<SchematicPreview>('read_schematic_preview', { path });
}

export function getEmbeddedDeepslateInfo(): {
  available: boolean;
  exportsCount: number;
  version: string;
} {
  const keys = Object.keys(deepslate);
  return {
    available: keys.length > 0,
    exportsCount: keys.length,
    version: `${EMBEDDED_DEEPSLATE_VERSION} (embedded)`,
  };
}

function sanitizeSettings(parsed: unknown): ViewerSettings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  if (!parsed || typeof parsed !== 'object') return out as unknown as ViewerSettings;
  const stored = parsed as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof ViewerSettings>) {
    if (key === 'pinnedDeepslateVersion') continue;
    if (typeof stored[key] === typeof DEFAULT_SETTINGS[key]) out[key] = stored[key];
  }
  const amb = Number(out.ambientBrightness);
  out.ambientBrightness = Number.isFinite(amb) ? Math.max(0, Math.min(1, amb)) : DEFAULT_SETTINGS.ambientBrightness;
  return out as unknown as ViewerSettings;
}

export function loadPersistedSettings(): ViewerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function loadNativeSettings(): Promise<ViewerSettings | null> {
  if (!isTauriRuntime()) return null;
  try {
    const raw = await tauriInvoke<string | null>('load_settings');
    if (!raw) return null;
    return sanitizeSettings(JSON.parse(raw));
  } catch (err) {
    console.error('Failed to load settings from the config directory:', err);
    return null;
  }
}

const NATIVE_SAVE_DELAY_MS = 200;
let nativeSaveTimer: number | undefined;
let pendingNativeJson: string | null = null;
let nativeFlushHooked = false;

async function flushNativeSettings(): Promise<void> {
  window.clearTimeout(nativeSaveTimer);
  const json = pendingNativeJson;
  pendingNativeJson = null;
  if (json === null) return;
  try {
    await tauriInvoke<void>('save_settings', { json });
  } catch (err) {
    console.error('Failed to save settings to the config directory:', err);
  }
}

function scheduleNativeSettingsSave(json: string): void {
  pendingNativeJson = json;
  if (!nativeFlushHooked) {
    nativeFlushHooked = true;
    window.addEventListener('pagehide', () => void flushNativeSettings());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushNativeSettings();
    });
  }
  window.clearTimeout(nativeSaveTimer);
  nativeSaveTimer = window.setTimeout(() => void flushNativeSettings(), NATIVE_SAVE_DELAY_MS);
}

export function savePersistedSettings(settings: ViewerSettings): void {
  const json = JSON.stringify(settings, null, 2);
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, json);
  } catch {
    // Ignore storage quota errors
  }
  if (isTauriRuntime()) scheduleNativeSettingsSave(json);
}

export async function parseSchematicWithProgress(
  fileName: string,
  bytes: Uint8Array,
  onProgress: (percent: number, stage: string) => void,
): Promise<SchematicData> {
  onProgress(15, `Reading ${fileName}...`);
  await new Promise((r) => setTimeout(r, 24));
  onProgress(45, 'Decompressing and decoding NBT payload...');
  await new Promise((r) => setTimeout(r, 24));
  const data = parseSchematicBytes(fileName, bytes);
  onProgress(
    80,
    `Indexing ${data.totalBlocks.toLocaleString()} blocks across ${data.regions.length} region${data.regions.length === 1 ? '' : 's'}...`,
  );
  await new Promise((r) => setTimeout(r, 24));
  onProgress(100, 'Preparing 3D mesh...');
  return data;
}

export async function hashFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function tryParseJson(bytes: Uint8Array): unknown | null {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    return null;
  }
}

/** Extracts textures, blockstates, models, item definitions, and block tags from a zip archive. */
export function parseResourcePackZip(bytes: Uint8Array): ParsedResourcePackAssets {
  const entries = unzipSync(bytes);
  const textures: Record<string, Uint8Array> = {};
  const animatedTextures = new Set<string>();
  const blockstates: Record<string, unknown> = {};
  const models: Record<string, unknown> = {};
  const items: Record<string, unknown> = {};
  const blockTags: Record<string, RawTagDefinition> = {};

  for (const [rawPath, content] of Object.entries(entries)) {
    if (!content || content.byteLength === 0) continue;
    const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const stripped = norm.replace(/^[^/]+\/(?=(?:assets|data)\/)/i, '');
    const lower = stripped.toLowerCase();

    const texMatch = lower.match(/^assets\/([^/]+)\/textures\/(.+)\.png$/);
    if (texMatch) {
      textures[`${texMatch[1]}:${texMatch[2]}`] = content;
      continue;
    }

    const mcmetaMatch = lower.match(/^assets\/([^/]+)\/textures\/(.+)\.png\.mcmeta$/);
    if (mcmetaMatch) {
      animatedTextures.add(`${mcmetaMatch[1]}:${mcmetaMatch[2]}`);
      continue;
    }

    const bsMatch = lower.match(/^assets\/([^/]+)\/blockstates\/(.+)\.json$/);
    if (bsMatch) {
      const json = tryParseJson(content);
      if (json && typeof json === 'object') {
        blockstates[`${bsMatch[1]}:${bsMatch[2]}`] = json;
      }
      continue;
    }

    const modelMatch = lower.match(/^assets\/([^/]+)\/models\/(.+)\.json$/);
    if (modelMatch) {
      const json = tryParseJson(content);
      if (json && typeof json === 'object') {
        models[`${modelMatch[1]}:${modelMatch[2]}`] = json;
      }
      continue;
    }

    const itemMatch = lower.match(/^assets\/([^/]+)\/items\/(.+)\.json$/);
    if (itemMatch) {
      const json = tryParseJson(content);
      if (json && typeof json === 'object') {
        items[`${itemMatch[1]}:${itemMatch[2]}`] = json;
      }
      continue;
    }

    const tagMatch = lower.match(/^data\/([^/]+)\/tags\/blocks?\/(.+)\.json$/);
    if (tagMatch) {
      const json = tryParseJson(content) as { replace?: boolean; values?: unknown[] } | null;
      if (json && Array.isArray(json.values)) {
        const values: string[] = [];
        for (const v of json.values) {
          if (typeof v === 'string') {
            values.push(v);
          } else if (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string') {
            values.push((v as { id: string }).id);
          }
        }
        blockTags[`${tagMatch[1]}:${tagMatch[2]}`] = {
          replace: Boolean(json.replace),
          values,
        };
      }
    }
  }

  return { textures, animatedTextures, blockstates, models, items, blockTags };
}

export async function loadBundledResourcePack(url: string): Promise<ParsedResourcePackAssets | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return parseResourcePackZip(buf);
  } catch {
    return null;
  }
}

export async function loadResourcePackFromFile(file: File): Promise<LoadedResourcePackData> {
  const lower = file.name.toLowerCase();
  if (!RESOURCE_PACK_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new Error('Resource packs must be a .zip archive.');
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  const assets = parseResourcePackZip(buf);
  return {
    entry: {
      id: `pack-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      enabled: true,
      source: 'file',
      textureCount: Object.keys(assets.textures).length,
      modelCount: Object.keys(assets.models).length,
      tagCount: Object.keys(assets.blockTags).length,
    },
    assets,
  };
}

export type SaveFileOutcome =
  | { status: 'saved'; target: string }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

interface SavePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<{
    name: string;
    createWritable: () => Promise<{
      write: (data: string | Blob | Uint8Array) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export async function saveTextFileWithPicker(options: {
  title: string;
  defaultName: string;
  filterName: string;
  extension: string;
  mimeType: string;
  content: string;
}): Promise<SaveFileOutcome> {
  const ext = options.extension.replace(/^\./, '');

  if (isTauriRuntime()) {
    const picked = await pickSavePath(
      options.title,
      options.defaultName,
      options.filterName,
      [ext],
    );
    if (!picked) return { status: 'cancelled' };
    await writeTextFile(picked, options.content);
    return { status: 'saved', target: baseName(picked) };
  }

  const picker = (window as SavePickerWindow).showSaveFilePicker;
  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: options.defaultName,
        types: [
          {
            description: options.filterName,
            accept: { [options.mimeType]: [`.${ext}`] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(options.content);
      await writable.close();
      return { status: 'saved', target: handle.name || options.defaultName };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      if (err instanceof DOMException && (err.name === 'SecurityError' || err.name === 'NotAllowedError')) {
        return { status: 'unsupported' };
      }
      throw err;
    }
  }

  return { status: 'unsupported' };
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export async function saveDataUrlWithPicker(options: {
  title: string;
  defaultName: string;
  filterName: string;
  extension: string;
  mimeType: string;
  dataUrl: string;
}): Promise<SaveFileOutcome> {
  const ext = options.extension.replace(/^\./, '');
  const bytes = dataUrlToUint8Array(options.dataUrl);

  if (isTauriRuntime()) {
    const picked = await pickSavePath(
      options.title,
      options.defaultName,
      options.filterName,
      [ext],
    );
    if (!picked) return { status: 'cancelled' };
    await writeBinaryFile(picked, bytes);
    return { status: 'saved', target: baseName(picked) };
  }

  const picker = (window as SavePickerWindow).showSaveFilePicker;
  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName: options.defaultName,
        types: [
          {
            description: options.filterName,
            accept: { [options.mimeType]: [`.${ext}`] },
          },
        ],
      });
      const writable = await handle.createWritable();
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await writable.write(new Blob([copy.buffer], { type: options.mimeType }));
      await writable.close();
      return { status: 'saved', target: handle.name || options.defaultName };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { status: 'cancelled' };
      }
      if (err instanceof DOMException && (err.name === 'SecurityError' || err.name === 'NotAllowedError')) {
        return { status: 'unsupported' };
      }
      throw err;
    }
  }

  return { status: 'unsupported' };
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function triggerDataUrlDownload(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}

export async function copyImageDataUrlToClipboard(dataUrl: string): Promise<void> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
    return;
  }
  throw new Error('Clipboard image copy is not supported in this browser context. Use Save as instead.');
}
