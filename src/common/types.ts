/** Shared schematic, viewer, resource pack, and settings types. */

import type { NbtCompound } from './nbtParser';

export const SUPPORTED_EXTENSIONS = [
  '.litematic',
  '.schem',
  '.schematic',
  '.nbt',
  '.mcstructure',
] as const;

export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

export const RESOURCE_PACK_EXTENSIONS = ['.zip'] as const;

export interface LibraryEntry {
  path: string;
  size: number;
  modified: number | null;
}

export interface LibraryScan {
  root: string;
  entries: LibraryEntry[];
  truncated: boolean;
}

export interface SchematicPreview {
  format: string;
  fileSize: number;
  name: string | null;
  author: string | null;
  description: string | null;
  size: [number, number, number] | null;
  totalBlocks: number | null;
  totalVolume: number | null;
  regionCount: number | null;
  regions: Array<{ name: string; size: [number, number, number] }>;
  dataVersion: number | null;
  timeCreated: number | null;
  timeModified: number | null;
  thumbnail: string | null;
  error: string | null;
}

export interface BlockState {
  name: string;
  properties?: Record<string, string>;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SchematicRegion {
  id: string;
  name: string;
  position: Vec3;
  size: Vec3;
  palette: BlockState[];
  blocks: Int32Array;
  nonAirCount: number;
  /** Region-local block entity NBT indexed by "x,y,z". */
  blockEntities?: Record<string, NbtCompound>;
}

export interface SchematicMetadata {
  name: string;
  author?: string;
  description?: string;
  format: 'litematic' | 'schem' | 'schematic' | 'nbt' | 'mcstructure';
  formatVersion?: number;
  mcDataVersion?: number;
  mcVersionLabel?: string;
  isExactVersion: boolean;
  versionNote?: string;
  versionWarning?: string;
  fileName: string;
  fileSizeBytes: number;
  timeCreated?: number;
  timeModified?: number;
  origin?: Vec3;
}

export interface SchematicData {
  id: string;
  metadata: SchematicMetadata;
  size: Vec3;
  minCoord: Vec3;
  regions: SchematicRegion[];
  totalBlocks: number;
  uniqueBlockIds: string[];
  blockCounts: Record<string, number>;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type NavMode = 'orbit' | 'first-person';
export type SliceAxis = 'x' | 'y' | 'z';
export type LayerMode = 'single' | 'range';

export interface LayerSliceState {
  enabled: boolean;
  axis: SliceAxis;
  mode: LayerMode;
  single: number;
  rangeMin: number;
  rangeMax: number;
  exploded: boolean;
  ghostOtherLayers: boolean;
}

export type BackgroundPresetId =
  | 'black'
  | 'white'
  | 'gray'
  | 'blue-gray'
  | 'greenscreen'
  | 'nether'
  | 'day-sky'
  | 'sunset-sky'
  | 'night-sky'
  | 'custom';

export interface DisplayState {
  gridFloor: boolean;
  orthographic: boolean;
  backgroundPreset: BackgroundPresetId;
  customBackgroundColor: string;
  biomeId: string;
}

export interface ResourcePackEntry {
  id: string;
  name: string;
  enabled: boolean;
  source: 'default' | 'file';
  textureCount: number;
  modelCount?: number;
  tagCount?: number;
}

export interface ViewerSettings {
  theme: ThemeMode;
  nonSearchOpacity: number;
  searchHighlightOpacity: number;
  ghostLayerOpacity: number;
  ambientOcclusionStrength: number;
  antialiasing: boolean;
  sunShadows: boolean;
  sunAngle: number;
  sunElevation: number;
  sunColor: string;
  ambientColor: string;
  ambientBrightness: number;
  libraryDir: string;
  folderPanelOpen: boolean;
  folderPanelWidth: number;
  deepslateUpdateUrl: string;
  pinnedDeepslateVersion: string;
}

export interface SelectedBlockInfo {
  x: number;
  y: number;
  z: number;
  regionName: string;
  state: BlockState;
  countInBuild: number;
  blockEntity?: NbtCompound;
}

export interface RulerPoint {
  x: number;
  y: number;
  z: number;
}

export interface RulerState {
  enabled: boolean;
  pointA: RulerPoint | null;
  pointB: RulerPoint | null;
}

export type ToastType = 'error' | 'info' | 'success' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
}

export interface MaterialEntry {
  blockId: string;
  displayName: string;
  count: number;
  stackSize: number;
  stackFormatted: string;
}

export interface BiomeDefinition {
  id: string;
  name: string;
  category: string;
  temperature: number;
  downfall: number;
  grassColor: string;
  foliageColor: string;
  waterColor: string;
}

export interface LoadProgress {
  active: boolean;
  percent: number;
  stage: string;
}

export interface RenderStudioSettings {
  timeOfDay: number;
  sunShadows: boolean;
  ambientLight: number;
  tiltShiftFocus: number;
  tiltShiftStrength: number;
  skybox: 'match-time' | 'realistic-day' | 'golden-hour' | 'starry-night' | 'overcast' | 'nether';
  glowingBlocks: boolean;
  glowIntensity: number;
  exposure: number;
  resolutionScale: 1 | 2;
  fov?: number;
}
