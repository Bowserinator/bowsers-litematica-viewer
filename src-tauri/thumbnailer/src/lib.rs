//! Windows Explorer thumbnail provider for `.litematic` files.

#![cfg(windows)]
#![allow(dead_code)]

#[path = "../../src/nbt.rs"]
mod nbt;
#[path = "../../src/thumbnail.rs"]
mod thumbnail;

use std::cell::RefCell;
use std::ffi::c_void;
use std::io::{self, Read};
use windows::core::{implement, Error, Interface, Result, GUID, HRESULT, IUnknown};
use windows::Win32::Foundation::{
    BOOL, CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_POINTER, E_UNEXPECTED,
    HANDLE, S_FALSE,
};
use windows::Win32::Graphics::Gdi::{
    CreateDIBSection, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC,
};
use windows::Win32::System::Com::{IClassFactory, IClassFactory_Impl, IStream};
use windows::Win32::UI::Shell::PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl};
use windows::Win32::UI::Shell::{IThumbnailProvider, IThumbnailProvider_Impl, WTSAT_ARGB, WTS_ALPHATYPE};

/// Class identifier the installer registers for the thumbnail provider.
const CLSID_THUMBNAIL_PROVIDER: GUID = GUID::from_u128(0x9c3b5c57_7d3a_4e0f_8b1e_6a5d2f1c4e91);

struct StreamReader(IStream);

impl Read for StreamReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let wanted = buf.len().min(u32::MAX as usize) as u32;
        let mut read = 0u32;
        let result = unsafe { self.0.Read(buf.as_mut_ptr() as *mut c_void, wanted, Some(&mut read)) };
        if result.is_err() {
            return Err(io::Error::new(io::ErrorKind::Other, "stream read failed"));
        }
        Ok(read as usize)
    }
}

/// Converts to BGRA, shrinking to fit `max_side` when it is smaller than the image.
fn to_bgra(image: &thumbnail::Thumbnail, max_side: u32) -> (u32, Vec<u8>) {
    let side = if max_side == 0 || max_side >= image.side {
        image.side
    } else {
        max_side
    };
    let mut out = Vec::with_capacity((side as usize) * (side as usize) * 4);
    for y in 0..side {
        let src_y = (y as u64 * image.side as u64 / side as u64) as usize;
        for x in 0..side {
            let src_x = (x as u64 * image.side as u64 / side as u64) as usize;
            let i = (src_y * image.side as usize + src_x) * 4;
            out.extend_from_slice(&[
                image.rgba[i + 2],
                image.rgba[i + 1],
                image.rgba[i],
                image.rgba[i + 3],
            ]);
        }
    }
    (side, out)
}

fn create_bitmap(side: u32, bgra: &[u8]) -> Result<HBITMAP> {
    let mut info = BITMAPINFO::default();
    info.bmiHeader = BITMAPINFOHEADER {
        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
        biWidth: side as i32,
        biHeight: -(side as i32),
        biPlanes: 1,
        biBitCount: 32,
        biCompression: BI_RGB.0,
        ..Default::default()
    };
    let mut bits: *mut c_void = std::ptr::null_mut();
    unsafe {
        let bitmap = CreateDIBSection(HDC::default(), &info, DIB_RGB_COLORS, &mut bits, HANDLE::default(), 0)?;
        if bits.is_null() {
            return Err(Error::from(E_FAIL));
        }
        std::ptr::copy_nonoverlapping(bgra.as_ptr(), bits as *mut u8, bgra.len());
        Ok(bitmap)
    }
}

#[implement(IInitializeWithStream, IThumbnailProvider)]
#[derive(Default)]
struct Provider {
    stream: RefCell<Option<IStream>>,
}

impl IInitializeWithStream_Impl for Provider_Impl {
    fn Initialize(&self, pstream: Option<&IStream>, _grfmode: u32) -> Result<()> {
        *self.stream.borrow_mut() = pstream.cloned();
        Ok(())
    }
}

impl IThumbnailProvider_Impl for Provider_Impl {
    fn GetThumbnail(&self, cx: u32, phbmp: *mut HBITMAP, pdwalpha: *mut WTS_ALPHATYPE) -> Result<()> {
        let stream = self
            .stream
            .borrow()
            .clone()
            .ok_or_else(|| Error::from(E_UNEXPECTED))?;
        let reader = nbt::wrap_maybe_gzip(StreamReader(stream)).map_err(|_| Error::from(E_FAIL))?;
        let image = thumbnail::read_embedded(reader).ok_or_else(|| Error::from(E_FAIL))?;
        let (side, bgra) = to_bgra(&image, cx);
        let bitmap = create_bitmap(side, &bgra)?;
        unsafe {
            *phbmp = bitmap;
            *pdwalpha = WTSAT_ARGB;
        }
        Ok(())
    }
}

#[implement(IClassFactory)]
struct Factory;

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(
        &self,
        punkouter: Option<&IUnknown>,
        riid: *const GUID,
        ppvobject: *mut *mut c_void,
    ) -> Result<()> {
        if punkouter.is_some() {
            return Err(Error::from(CLASS_E_NOAGGREGATION));
        }
        let provider: IUnknown = Provider::default().into();
        unsafe { provider.query(riid, ppvobject).ok() }
    }

    fn LockServer(&self, _flock: BOOL) -> Result<()> {
        Ok(())
    }
}

#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(
    rclsid: *const GUID,
    riid: *const GUID,
    ppv: *mut *mut c_void,
) -> HRESULT {
    if rclsid.is_null() || riid.is_null() || ppv.is_null() {
        return E_POINTER;
    }
    *ppv = std::ptr::null_mut();
    if *rclsid != CLSID_THUMBNAIL_PROVIDER {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory.into();
    factory.query(riid, ppv)
}

#[no_mangle]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    S_FALSE
}
