//! Extraction of the preview image that Litematica embeds in `.litematic` files.

use crate::nbt::{self, Value};
use std::io::Read;
use std::path::Path;

/// Metadata entry holding the preview pixels.
pub const KEY: &str = "PreviewImageData";

/// A square, fully opaque RGBA image.
pub struct Thumbnail {
    pub side: u32,
    pub rgba: Vec<u8>,
}

/// Converts square ARGB pixel data into an image.
pub fn from_argb(pixels: &[i32]) -> Option<Thumbnail> {
    let side = (pixels.len() as f64).sqrt().round() as usize;
    if side == 0 || side * side != pixels.len() {
        return None;
    }
    let mut rgba = Vec::with_capacity(pixels.len() * 4);
    for &p in pixels {
        rgba.extend_from_slice(&[(p >> 16) as u8, (p >> 8) as u8, p as u8, 255]);
    }
    Some(Thumbnail {
        side: side as u32,
        rgba,
    })
}

/// Reads the preview from an uncompressed or gzip-compressed litematic stream.
pub fn read_embedded<R: Read>(reader: R) -> Option<Thumbnail> {
    let root = nbt::read_root(reader, &[KEY]).ok()?;
    match root.get("Metadata")?.as_compound()?.get(KEY)? {
        Value::Ints(pixels) => from_argb(pixels),
        _ => None,
    }
}

pub fn read_embedded_file(path: &Path) -> Option<Thumbnail> {
    read_embedded(nbt::open_maybe_gzip(path).ok()?)
}

pub fn encode_png(thumbnail: &Thumbnail) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, thumbnail.side, thumbnail.side);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&thumbnail.rgba).ok()?;
    }
    Some(bytes)
}
