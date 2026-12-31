//! Caches the default D3D11 adapter's video and memory capabilities.

use std::{
    mem::size_of,
    ptr::{null, null_mut},
    sync::OnceLock,
};
use winapi::{
    shared::{dxgitype::DXGI_RATIONAL, guiddef::GUID, winerror::SUCCEEDED},
    um::{
        d3d11::{
            D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11VideoContext,
            ID3D11VideoDevice, ID3D11VideoProcessor, ID3D11VideoProcessorEnumerator,
            D3D11_CREATE_DEVICE_VIDEO_SUPPORT, D3D11_FEATURE_D3D11_OPTIONS2,
            D3D11_FEATURE_DATA_D3D11_OPTIONS2, D3D11_SDK_VERSION,
            D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE, D3D11_VIDEO_PROCESSOR_CONTENT_DESC,
            D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
        },
        d3dcommon::D3D_DRIVER_TYPE_HARDWARE,
        unknwnbase::IUnknown,
    },
    Interface,
};

const SUPER_RESOLUTION: GUID = GUID {
    Data1: 0xd43ce1b3,
    Data2: 0x1f4b,
    Data3: 0x48ac,
    Data4: [0xba, 0xee, 0xc3, 0xc2, 0x53, 0x75, 0xe6, 0xf7],
};

const HDR: GUID = GUID {
    Data1: 0xfdd62bb4,
    Data2: 0x620b,
    Data3: 0x4fd7,
    Data4: [0x9a, 0xb3, 0x1e, 0x59, 0xd0, 0xd5, 0x44, 0xb3],
};

pub fn is_supported() -> bool {
    static SUPPORTED: OnceLock<bool> = OnceLock::new();
    *SUPPORTED.get_or_init(|| video_support().unwrap_or(false))
}

pub fn has_shared_memory() -> bool {
    static SHARED: OnceLock<bool> = OnceLock::new();
    *SHARED.get_or_init(|| shared_memory().unwrap_or(false))
}

fn video_support() -> Option<bool> {
    let (device, context) = hardware_device()?;
    let video_device = device.query::<ID3D11VideoDevice>()?;
    let video_context = context.query::<ID3D11VideoContext>()?;
    let processor = video_processor(video_device.get()?)?;
    Some(supports_extension(video_context.get()?, processor.0))
}

fn video_processor(device: &ID3D11VideoDevice) -> Option<Com<ID3D11VideoProcessor>> {
    let rate = DXGI_RATIONAL {
        Numerator: 60,
        Denominator: 1,
    };
    let description = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
        InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
        InputFrameRate: rate,
        InputWidth: 1280,
        InputHeight: 720,
        OutputFrameRate: rate,
        OutputWidth: 1920,
        OutputHeight: 1080,
        Usage: D3D11_VIDEO_USAGE_PLAYBACK_NORMAL,
    };
    let mut enumerator = Com::<ID3D11VideoProcessorEnumerator>::empty();
    let result = unsafe { device.CreateVideoProcessorEnumerator(&description, &mut enumerator.0) };
    if !SUCCEEDED(result) || enumerator.0.is_null() {
        return None;
    }

    let mut processor = Com::<ID3D11VideoProcessor>::empty();
    let result = unsafe { device.CreateVideoProcessor(enumerator.0, 0, &mut processor.0) };
    (SUCCEEDED(result) && !processor.0.is_null()).then_some(processor)
}

fn supports_extension(context: &ID3D11VideoContext, processor: *mut ID3D11VideoProcessor) -> bool {
    let mut super_resolution = [1u32, 2, 1];
    let result = unsafe {
        context.VideoProcessorSetStreamExtension(
            processor,
            0,
            &SUPER_RESOLUTION,
            size_of::<[u32; 3]>() as u32,
            super_resolution.as_mut_ptr().cast(),
        )
    };
    if SUCCEEDED(result) {
        return true;
    }

    let mut hdr = 0u32;
    let result = unsafe {
        context.VideoProcessorGetStreamExtension(
            processor,
            0,
            &HDR,
            size_of::<u32>() as u32,
            (&mut hdr as *mut u32).cast(),
        )
    };
    SUCCEEDED(result) && hdr != 0
}

fn shared_memory() -> Option<bool> {
    let (device, _context) = hardware_device()?;
    let mut features: D3D11_FEATURE_DATA_D3D11_OPTIONS2 = unsafe { std::mem::zeroed() };
    let result = unsafe {
        device.get()?.CheckFeatureSupport(
            D3D11_FEATURE_D3D11_OPTIONS2,
            (&mut features as *mut D3D11_FEATURE_DATA_D3D11_OPTIONS2).cast(),
            size_of::<D3D11_FEATURE_DATA_D3D11_OPTIONS2>() as u32,
        )
    };
    Some(SUCCEEDED(result) && features.UnifiedMemoryArchitecture != 0)
}

fn hardware_device() -> Option<(Com<ID3D11Device>, Com<ID3D11DeviceContext>)> {
    let mut device = Com::empty();
    let mut context = Com::empty();
    let result = unsafe {
        D3D11CreateDevice(
            null_mut(),
            D3D_DRIVER_TYPE_HARDWARE,
            null_mut(),
            D3D11_CREATE_DEVICE_VIDEO_SUPPORT,
            null(),
            0,
            D3D11_SDK_VERSION,
            &mut device.0,
            null_mut(),
            &mut context.0,
        )
    };
    SUCCEEDED(result).then_some((device, context))
}

struct Com<T: Interface>(*mut T);

impl<T: Interface> Com<T> {
    fn empty() -> Self {
        Self(null_mut())
    }

    fn get(&self) -> Option<&T> {
        unsafe { self.0.as_ref() }
    }

    fn query<U: Interface>(&self) -> Option<Com<U>> {
        let unknown = unsafe { self.0.cast::<IUnknown>().as_ref() }?;
        let mut interface = Com::<U>::empty();
        let result = unsafe {
            unknown.QueryInterface(&U::uuidof(), (&mut interface.0 as *mut *mut U).cast())
        };
        SUCCEEDED(result).then_some(interface)
    }
}

impl<T: Interface> Drop for Com<T> {
    fn drop(&mut self) {
        // All D3D11 interfaces begin with the IUnknown vtable entries.
        if let Some(unknown) = unsafe { self.0.cast::<IUnknown>().as_ref() } {
            unsafe { unknown.Release() };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_support_is_repeatable() {
        assert_eq!(is_supported(), is_supported());
    }

    #[test]
    fn shared_memory_is_repeatable() {
        assert_eq!(has_shared_memory(), has_shared_memory());
    }
}
