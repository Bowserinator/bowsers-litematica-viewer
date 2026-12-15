//! Folder scanning and lightweight schematic metadata extraction.

use crate::nbt::{self, Value};
use crate::thumbnail;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

const MAX_ENTRIES: usize = 200_000;
const MAX_SCAN_DEPTH: usize = 32;
const MAX_REGIONS: usize = 16;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntry {
    /// Path relative to the scanned root, using `/` separators
    pub path: String,
    pub size: u64,
    /// Modification time in milliseconds since the Unix epoch
    pub modified: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryScan {
    pub root: String,
    pub entries: Vec<LibraryEntry>,
    pub truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionSummary {
    pub name: String,
    pub size: [i64; 3],
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SchematicPreview {
    pub format: String,
    pub file_size: u64,
    pub name: Option<String>,
    pub author: Option<String>,
    pub description: Option<String>,
    pub size: Option<[i64; 3]>,
    pub total_blocks: Option<i64>,
    pub total_volume: Option<i64>,
    pub region_count: Option<usize>,
    pub regions: Vec<RegionSummary>,
    pub data_version: Option<i64>,
    pub time_created: Option<i64>,
    pub time_modified: Option<i64>,
    /// PNG thumbnail as a data URL
    pub thumbnail: Option<String>,
    pub error: Option<String>,
}

fn is_hidden(name: &str) -> bool {
    name.starts_with('.')
}

/// Lists files below `root` whose extension is one of `extensions` (case-insensitive,
/// with or without a leading dot). Hidden files and folders are skipped.
pub fn scan_folder(root: &Path, extensions: &[String]) -> Result<LibraryScan, String> {
    if !root.is_dir() {
        return Err(format!("'{}' is not a folder", root.display()));
    }
    let wanted: Vec<String> = extensions
        .iter()
        .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
        .collect();

    let mut entries = Vec::new();
    let mut truncated = false;

    let walker = WalkDir::new(root)
        .follow_links(false)
        .max_depth(MAX_SCAN_DEPTH)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !is_hidden(&e.file_name().to_string_lossy()));

    for entry in walker.filter_map(Result::ok) {
        if !entry.file_type().is_file() {
            continue;
        }
        let matches = entry
            .path()
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| wanted.iter().any(|w| w.eq_ignore_ascii_case(e)))
            .unwrap_or(false);
        if !matches {
            continue;
        }
        if entries.len() >= MAX_ENTRIES {
            truncated = true;
            break;
        }
        let Ok(relative) = entry.path().strip_prefix(root) else {
            continue;
        };
        let meta = entry.metadata().ok();
        entries.push(LibraryEntry {
            path: relative.to_string_lossy().replace('\\', "/"),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            modified: meta
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64),
        });
    }

    Ok(LibraryScan {
        root: root.to_string_lossy().into_owned(),
        entries,
        truncated,
    })
}

type Compound = HashMap<String, Value>;

fn int(map: &Compound, key: &str) -> Option<i64> {
    map.get(key).and_then(Value::as_i64)
}

fn text(map: &Compound, key: &str) -> Option<String> {
    map.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn xyz(map: &Compound) -> Option<[i64; 3]> {
    Some([int(map, "x")?, int(map, "y")?, int(map, "z")?])
}

fn abs3(v: [i64; 3]) -> [i64; 3] {
    [v[0].abs(), v[1].abs(), v[2].abs()]
}

const BASE64_TABLE: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64(data: &[u8]) -> String {
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = ((chunk[0] as u32) << 16) | (b1 << 8) | b2;
        out.push(BASE64_TABLE[((n >> 18) & 63) as usize] as char);
        out.push(BASE64_TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            BASE64_TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            BASE64_TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn thumbnail_data_url(pixels: &[i32]) -> Option<String> {
    let png = thumbnail::encode_png(&thumbnail::from_argb(pixels)?)?;
    Some(format!("data:image/png;base64,{}", base64(&png)))
}

fn fill_litematic(preview: &mut SchematicPreview, root: &Compound) {
    preview.data_version = int(root, "MinecraftDataVersion");

    if let Some(meta) = root.get("Metadata").and_then(Value::as_compound) {
        preview.name = text(meta, "Name");
        preview.author = text(meta, "Author");
        preview.description = text(meta, "Description");
        preview.total_blocks = int(meta, "TotalBlocks");
        preview.total_volume = int(meta, "TotalVolume");
        preview.region_count = int(meta, "RegionCount").map(|n| n.max(0) as usize);
        preview.size = meta
            .get("EnclosingSize")
            .and_then(Value::as_compound)
            .and_then(xyz)
            .map(abs3);
        preview.time_created = int(meta, "TimeCreated");
        preview.time_modified = int(meta, "TimeModified");
        if let Some(Value::Ints(pixels)) = meta.get(thumbnail::KEY) {
            preview.thumbnail = thumbnail_data_url(pixels);
        }
    }

    if let Some(regions) = root.get("Regions").and_then(Value::as_compound) {
        let mut list: Vec<RegionSummary> = regions
            .iter()
            .filter_map(|(name, value)| {
                let region = value.as_compound()?;
                let size = region
                    .get("Size")
                    .and_then(Value::as_compound)
                    .and_then(xyz)
                    .map(abs3)
                    .unwrap_or([0; 3]);
                Some(RegionSummary {
                    name: name.clone(),
                    size,
                })
            })
            .collect();
        list.sort_by(|a, b| a.name.cmp(&b.name));
        preview.region_count.get_or_insert(list.len());
        list.truncate(MAX_REGIONS);
        preview.regions = list;
    }
}

fn fill_sponge(preview: &mut SchematicPreview, root: &Compound) {
    let schematic = match root.get("Schematic") {
        Some(Value::Compound(inner)) => inner,
        _ => root,
    };
    preview.data_version = int(schematic, "DataVersion");
    if let (Some(w), Some(h), Some(l)) = (
        int(schematic, "Width"),
        int(schematic, "Height"),
        int(schematic, "Length"),
    ) {
        preview.size = Some([w, h, l]);
        preview.total_volume = Some(w * h * l);
    }
    if let Some(meta) = schematic.get("Metadata").and_then(Value::as_compound) {
        preview.name = text(meta, "Name");
        preview.author = text(meta, "Author");
        preview.time_created = int(meta, "Date");
    }
}

fn fill_structure(preview: &mut SchematicPreview, root: &Compound) {
    preview.data_version = int(root, "DataVersion");
    preview.author = text(root, "author");
    if let Some(Value::Numbers(dims)) = root.get("size") {
        if let [x, y, z] = dims[..] {
            preview.size = Some([x, y, z]);
            preview.total_volume = Some(x * y * z);
        }
    }
}

/// Reads display metadata for a schematic file without decoding its block data.
pub fn read_preview(path: &Path) -> Result<SchematicPreview, String> {
    let file_meta = fs::metadata(path)
        .map_err(|e| format!("Could not read '{}': {}", path.display(), e))?;
    let format = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let mut preview = SchematicPreview {
        format: format.clone(),
        file_size: file_meta.len(),
        ..Default::default()
    };

    if format == "mcstructure" {
        return Ok(preview);
    }

    let parsed = nbt::open_maybe_gzip(path)
        .and_then(|reader| nbt::read_root(reader, &[thumbnail::KEY]));
    match parsed {
        Ok(root) => match format.as_str() {
            "litematic" => fill_litematic(&mut preview, &root),
            "schem" | "schematic" => fill_sponge(&mut preview, &root),
            "nbt" => fill_structure(&mut preview, &root),
            _ => {}
        },
        Err(e) => preview.error = Some(format!("Unreadable file: {}", e)),
    }
    Ok(preview)
}
