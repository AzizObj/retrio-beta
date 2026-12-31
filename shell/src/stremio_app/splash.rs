//! Paints the centered startup picture over the playback and WebView surfaces.

use std::{cell::Cell, mem, ptr};

use native_windows_gui as nwg;
use winapi::{
    shared::windef::{HDC, HWND, RECT},
    um::{
        wingdi::{
            CreateCompatibleDC, DeleteDC, GetStockObject, SelectObject, SetBrushOrgEx,
            SetStretchBltMode, StretchBlt, BLACK_BRUSH, HALFTONE, SRCCOPY,
        },
        winuser::{
            BeginPaint, EndPaint, FillRect, GetClientRect, GetDpiForWindow, GetWindowLongW,
            SetWindowLongW, SetWindowPos, ShowWindow, GWL_STYLE, HWND_TOP, PAINTSTRUCT,
            SWP_NOACTIVATE, SW_SHOWNOACTIVATE, WM_ERASEBKGND, WM_PAINT, WS_CLIPSIBLINGS,
        },
    },
};

const WIDTH: i32 = 520;
const HEIGHT: i32 = 424;

#[derive(Default)]
pub(super) struct SplashImage {
    paint: Option<nwg::RawEventHandler>,
    cover: nwg::Frame,
    on: Cell<bool>,
}

impl nwg::PartialUi for SplashImage {
    fn build_partial<W: Into<nwg::ControlHandle>>(
        data: &mut Self,
        parent: Option<W>,
    ) -> Result<(), nwg::NwgError> {
        let parent = parent.ok_or_else(|| nwg::NwgError::no_parent("SplashImage"))?;
        let bitmap = nwg::EmbedResource::load(None)?
            .image_str("SPLASHIMAGE", None)
            .ok_or_else(|| nwg::NwgError::resource_create("Could not load SPLASHIMAGE"))?;
        nwg::Frame::builder()
            .parent(parent)
            .flags(nwg::FrameFlags::NONE)
            .build(&mut data.cover)?;
        if let Some(window) = data.cover.handle.hwnd() {
            let style = unsafe { GetWindowLongW(window, GWL_STYLE) };
            unsafe { SetWindowLongW(window, GWL_STYLE, style | WS_CLIPSIBLINGS as i32) };
        }
        data.paint = Some(nwg::bind_raw_event_handler(
            &data.cover.handle,
            0x1_5100,
            move |window, msg, _, _| match msg {
                WM_ERASEBKGND => Some(1),
                WM_PAINT => {
                    draw(window, &bitmap);
                    Some(0)
                }
                _ => None,
            },
        )?);
        Ok(())
    }
}

impl SplashImage {
    pub fn visible(&self) -> bool {
        self.on.get()
    }

    pub fn show(&self, parent: nwg::ControlHandle) {
        self.on.set(true);
        self.fit(parent);
        if let Some(cover) = self.cover.handle.hwnd() {
            unsafe { ShowWindow(cover, SW_SHOWNOACTIVATE) };
        }
    }

    pub fn hide(&self) {
        if self.on.replace(false) {
            self.cover.set_visible(false);
        }
    }

    pub fn fit(&self, parent: nwg::ControlHandle) {
        let (Some(window), Some(cover)) = (parent.hwnd(), self.cover.handle.hwnd()) else {
            return;
        };
        if let Some(rect) = client(window) {
            unsafe {
                SetWindowPos(
                    cover,
                    HWND_TOP,
                    0,
                    0,
                    rect.right,
                    rect.bottom,
                    SWP_NOACTIVATE,
                )
            };
        }
    }
}

impl Drop for SplashImage {
    fn drop(&mut self) {
        if let Some(paint) = &self.paint {
            nwg::unbind_raw_event_handler(paint).ok();
        }
    }
}

fn client(window: HWND) -> Option<RECT> {
    let mut rect = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    (unsafe { GetClientRect(window, &mut rect) } != 0).then_some(rect)
}

fn draw(window: HWND, bitmap: &nwg::Bitmap) {
    let paint = Paint::begin(window);
    let Some(rect) = client(window) else { return };
    if paint.dc.is_null() {
        return;
    }
    unsafe { FillRect(paint.dc, &rect, GetStockObject(BLACK_BRUSH as i32).cast()) };
    let source = MemoryDc(unsafe { CreateCompatibleDC(paint.dc) });
    if source.0.is_null() {
        return;
    }
    let previous = unsafe { SelectObject(source.0, bitmap.handle.cast()) };
    if previous.is_null() {
        return;
    }
    let (x, y, width, height) =
        picture(rect.right, rect.bottom, unsafe { GetDpiForWindow(window) });
    unsafe {
        SetStretchBltMode(paint.dc, HALFTONE);
        // Windows asks for this after each change to HALFTONE.
        SetBrushOrgEx(paint.dc, 0, 0, ptr::null_mut());
        StretchBlt(
            paint.dc, x, y, width, height, source.0, 0, 0, WIDTH, HEIGHT, SRCCOPY,
        );
        SelectObject(source.0, previous);
    }
}

fn picture(client_width: i32, client_height: i32, dpi: u32) -> (i32, i32, i32, i32) {
    let dpi = if dpi == 0 { 96 } else { dpi as i32 };
    let width = (WIDTH * dpi + 48) / 96;
    let height = (HEIGHT * dpi + 48) / 96;
    (
        (client_width - width) / 2,
        (client_height - height) / 2,
        width,
        height,
    )
}

struct Paint {
    window: HWND,
    data: PAINTSTRUCT,
    dc: HDC,
}

impl Paint {
    fn begin(window: HWND) -> Self {
        let mut data = unsafe { mem::zeroed() };
        let dc = unsafe { BeginPaint(window, &mut data) };
        Self { window, data, dc }
    }
}

impl Drop for Paint {
    fn drop(&mut self) {
        if !self.dc.is_null() {
            unsafe { EndPaint(self.window, &self.data) };
        }
    }
}

struct MemoryDc(HDC);

impl Drop for MemoryDc {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { DeleteDC(self.0) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn centers_the_picture_at_window_dpi_and_clips_when_small() {
        assert_eq!(picture(1000, 600, 96), (240, 88, 520, 424));
        assert_eq!(picture(1500, 900, 144), (360, 132, 780, 636));
        assert_eq!(picture(400, 300, 0), (-60, -62, 520, 424));
    }
}
