//! Streaming NBT reader that keeps only a compact, size-bounded view of a document.
//!
//! Large arrays and lists are skipped without being buffered, so reading the header
//! information of a very large file stays cheap.

use flate2::read::GzDecoder;
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read};
use std::path::Path;

const MAX_DEPTH: usize = 48;
const MAX_NUMBER_LIST: usize = 16;
const MAX_KEPT_ARRAY_LEN: usize = 1 << 20;
const IO_BUFFER: usize = 64 * 1024;

#[derive(Debug, Clone)]
pub enum Value {
    Int(i64),
    #[allow(dead_code)]
    Float(f64),
    Str(String),
    Compound(HashMap<String, Value>),
    /// Short list of integer-like values
    Numbers(Vec<i64>),
    /// Integer array explicitly requested by name
    Ints(Vec<i32>),
    /// Element count of a list or array whose contents were dropped
    #[allow(dead_code)]
    Len(usize),
}

impl Value {
    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Value::Int(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_compound(&self) -> Option<&HashMap<String, Value>> {
        match self {
            Value::Compound(m) => Some(m),
            _ => None,
        }
    }
}

fn invalid(msg: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, msg.to_string())
}

fn fixed_size(tag: u8) -> Option<u64> {
    match tag {
        1 => Some(1),
        2 => Some(2),
        3 | 5 => Some(4),
        4 | 6 => Some(8),
        _ => None,
    }
}

struct Parser<'a, R: Read> {
    r: R,
    keep_arrays: &'a [&'a str],
}

impl<R: Read> Parser<'_, R> {
    fn bytes<const N: usize>(&mut self) -> io::Result<[u8; N]> {
        let mut buf = [0u8; N];
        self.r.read_exact(&mut buf)?;
        Ok(buf)
    }

    fn u8(&mut self) -> io::Result<u8> {
        Ok(self.bytes::<1>()?[0])
    }

    fn u16(&mut self) -> io::Result<u16> {
        Ok(u16::from_be_bytes(self.bytes()?))
    }

    fn i16(&mut self) -> io::Result<i16> {
        Ok(i16::from_be_bytes(self.bytes()?))
    }

    fn i32(&mut self) -> io::Result<i32> {
        Ok(i32::from_be_bytes(self.bytes()?))
    }

    fn i64(&mut self) -> io::Result<i64> {
        Ok(i64::from_be_bytes(self.bytes()?))
    }

    fn len(&mut self) -> io::Result<usize> {
        Ok(self.i32()?.max(0) as usize)
    }

    fn string(&mut self) -> io::Result<String> {
        let n = self.u16()? as usize;
        let mut buf = vec![0u8; n];
        self.r.read_exact(&mut buf)?;
        Ok(String::from_utf8_lossy(&buf).into_owned())
    }

    fn skip(&mut self, n: u64) -> io::Result<()> {
        let copied = io::copy(&mut (&mut self.r).take(n), &mut io::sink())?;
        if copied < n {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        Ok(())
    }

    fn integer(&mut self, tag: u8) -> io::Result<i64> {
        Ok(match tag {
            1 => self.u8()? as i8 as i64,
            2 => self.i16()? as i64,
            3 => self.i32()? as i64,
            _ => self.i64()?,
        })
    }

    fn skip_list_items(&mut self, tag: u8, count: usize, depth: usize) -> io::Result<()> {
        if let Some(size) = fixed_size(tag) {
            return self.skip(size * count as u64);
        }
        for _ in 0..count {
            self.skip_payload(tag, depth + 1)?;
        }
        Ok(())
    }

    fn skip_payload(&mut self, tag: u8, depth: usize) -> io::Result<()> {
        if depth > MAX_DEPTH {
            return Err(invalid("NBT nesting is too deep"));
        }
        match tag {
            1..=6 => self.skip(fixed_size(tag).unwrap_or(0)),
            7 => {
                let n = self.len()?;
                self.skip(n as u64)
            }
            8 => {
                let n = self.u16()?;
                self.skip(n as u64)
            }
            9 => {
                let element = self.u8()?;
                let n = self.len()?;
                self.skip_list_items(element, n, depth)
            }
            10 => loop {
                let child = self.u8()?;
                if child == 0 {
                    return Ok(());
                }
                let name_len = self.u16()?;
                self.skip(name_len as u64)?;
                self.skip_payload(child, depth + 1)?;
            },
            11 => {
                let n = self.len()?;
                self.skip(n as u64 * 4)
            }
            12 => {
                let n = self.len()?;
                self.skip(n as u64 * 8)
            }
            _ => Err(invalid("unknown NBT tag")),
        }
    }

    fn value(&mut self, tag: u8, key: &str, depth: usize) -> io::Result<Value> {
        if depth > MAX_DEPTH {
            return Err(invalid("NBT nesting is too deep"));
        }
        Ok(match tag {
            1..=4 => Value::Int(self.integer(tag)?),
            5 => Value::Float(f32::from_bits(self.i32()? as u32) as f64),
            6 => Value::Float(f64::from_bits(self.i64()? as u64)),
            7 => {
                let n = self.len()?;
                self.skip(n as u64)?;
                Value::Len(n)
            }
            8 => Value::Str(self.string()?),
            9 => {
                let element = self.u8()?;
                let n = self.len()?;
                if (1..=4).contains(&element) && n <= MAX_NUMBER_LIST {
                    let mut items = Vec::with_capacity(n);
                    for _ in 0..n {
                        items.push(self.integer(element)?);
                    }
                    Value::Numbers(items)
                } else {
                    self.skip_list_items(element, n, depth)?;
                    Value::Len(n)
                }
            }
            10 => {
                let mut map = HashMap::new();
                loop {
                    let child = self.u8()?;
                    if child == 0 {
                        break;
                    }
                    let name = self.string()?;
                    let value = self.value(child, &name, depth + 1)?;
                    map.insert(name, value);
                }
                Value::Compound(map)
            }
            11 => {
                let n = self.len()?;
                if n <= MAX_KEPT_ARRAY_LEN && self.keep_arrays.contains(&key) {
                    let mut raw = vec![0u8; n * 4];
                    self.r.read_exact(&mut raw)?;
                    Value::Ints(
                        raw.chunks_exact(4)
                            .map(|c| i32::from_be_bytes([c[0], c[1], c[2], c[3]]))
                            .collect(),
                    )
                } else {
                    self.skip(n as u64 * 4)?;
                    Value::Len(n)
                }
            }
            12 => {
                let n = self.len()?;
                self.skip(n as u64 * 8)?;
                Value::Len(n)
            }
            _ => return Err(invalid("unknown NBT tag")),
        })
    }
}

/// Reads the root compound of an NBT stream. Integer arrays named in `keep_arrays` are
/// retained; every other array, and every list that is not a short list of integers,
/// is reduced to its length.
pub fn read_root<R: Read>(
    reader: R,
    keep_arrays: &[&str],
) -> io::Result<HashMap<String, Value>> {
    let mut parser = Parser {
        r: reader,
        keep_arrays,
    };
    if parser.u8()? != 10 {
        return Err(invalid("root tag is not a compound"));
    }
    parser.string()?;
    match parser.value(10, "", 0)? {
        Value::Compound(map) => Ok(map),
        _ => Err(invalid("root tag is not a compound")),
    }
}

/// Wraps a reader, transparently decompressing gzip data.
pub fn wrap_maybe_gzip<R: Read + 'static>(reader: R) -> io::Result<Box<dyn Read>> {
    let mut buffered = BufReader::with_capacity(IO_BUFFER, reader);
    let is_gzip = buffered.fill_buf()?.starts_with(&[0x1f, 0x8b]);
    if is_gzip {
        Ok(Box::new(BufReader::with_capacity(
            IO_BUFFER,
            GzDecoder::new(buffered),
        )))
    } else {
        Ok(Box::new(buffered))
    }
}

/// Opens a file for reading, transparently decompressing gzip data.
pub fn open_maybe_gzip(path: &Path) -> io::Result<Box<dyn Read>> {
    wrap_maybe_gzip(File::open(path)?)
}
