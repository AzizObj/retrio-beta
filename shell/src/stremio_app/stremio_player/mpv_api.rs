//! Uses the mpv C API for playlist identities, command replies and cancellable commands.

use std::{
    ffi::{c_char, CStr, CString},
    ptr,
};

use libmpv2::{events::mpv_event_id as id, Mpv};
use libmpv2_sys as sys;
use sys::{
    mpv_format_MPV_FORMAT_DOUBLE as DOUBLE, mpv_format_MPV_FORMAT_FLAG as FLAG,
    mpv_format_MPV_FORMAT_INT64 as INT64, mpv_format_MPV_FORMAT_NODE_MAP as MAP,
    mpv_format_MPV_FORMAT_NONE as NONE, mpv_format_MPV_FORMAT_STRING as STRING,
};

use super::messages::{Change, Kind};

pub(super) fn load(mpv: &Mpv, address: &str, start: Option<f64>) -> Result<i64, i32> {
    let mut args = vec!["loadfile", address, "replace"];
    let start_arg;
    if let Some(seconds) = start {
        start_arg = format!("start=+{seconds}");
        args.extend(["-1", &start_arg]);
    }
    let args = arguments(&args)?;
    let mut pointers = pointers(&args);
    let mut result = sys::mpv_node {
        u: sys::mpv_node__bindgen_ty_1 { int64: 0 },
        format: NONE,
    };
    let code =
        unsafe { sys::mpv_command_ret(mpv.ctx.as_ptr(), pointers.as_mut_ptr(), &mut result) };
    if code < 0 {
        return Err(code);
    }
    let entry = entry_id(&result);
    unsafe { sys::mpv_free_node_contents(&mut result) };
    entry.ok_or(sys::mpv_error_MPV_ERROR_GENERIC)
}

pub(super) fn playing_entry(mpv: &Mpv) -> Option<i64> {
    let position = mpv.get_property::<i64>("playlist-playing-pos").ok()?;
    if position < 0 {
        return None;
    }
    mpv.get_property(&format!("playlist/{position}/id")).ok()
}

fn entry_id(node: &sys::mpv_node) -> Option<i64> {
    if node.format != MAP {
        return None;
    }
    let list = unsafe { node.u.list.as_ref() }?;
    for index in 0..list.num as usize {
        let key = unsafe { CStr::from_ptr(*list.keys.add(index)) };
        if key.to_bytes() == b"playlist_entry_id" {
            let value = unsafe { &*list.values.add(index) };
            if value.format == INT64 {
                return Some(unsafe { value.u.int64 });
            }
            return None;
        }
    }
    None
}

pub(super) fn command_async(mpv: &Mpv, id: u64, args: &[&str]) -> Result<(), i32> {
    let args = arguments(args)?;
    let mut pointers = pointers(&args);
    let code = unsafe { sys::mpv_command_async(mpv.ctx.as_ptr(), id, pointers.as_mut_ptr()) };
    (code >= 0).then_some(()).ok_or(code)
}

fn arguments(args: &[&str]) -> Result<Vec<CString>, i32> {
    args.iter()
        .map(|arg| CString::new(*arg).map_err(|_| sys::mpv_error_MPV_ERROR_INVALID_PARAMETER))
        .collect()
}

fn pointers(args: &[CString]) -> Vec<*const c_char> {
    args.iter()
        .map(|arg| arg.as_ptr())
        .chain([ptr::null()])
        .collect()
}

pub(super) fn abort(mpv: &Mpv, id: u64) {
    unsafe { sys::mpv_abort_async_command(mpv.ctx.as_ptr(), id) };
}

pub(super) fn observe(mpv: &Mpv, id: u64, name: &str, kind: Option<Kind>) -> Result<(), i32> {
    let name = CString::new(name).map_err(|_| sys::mpv_error_MPV_ERROR_INVALID_PARAMETER)?;
    let format = match kind {
        Some(Kind::Flag) => FLAG,
        Some(Kind::Whole) => INT64,
        Some(Kind::Number) => DOUBLE,
        Some(Kind::Text) => STRING,
        None => NONE,
    };
    let code = unsafe { sys::mpv_observe_property(mpv.ctx.as_ptr(), id, name.as_ptr(), format) };
    (code >= 0).then_some(()).ok_or(code)
}

pub(super) fn unobserve(mpv: &Mpv, id: u64) -> Result<i32, i32> {
    let code = unsafe { sys::mpv_unobserve_property(mpv.ctx.as_ptr(), id) };
    (code >= 0).then_some(code).ok_or(code)
}

pub(super) enum Property {
    Flag(bool),
    Whole(i64),
    Number(f64),
    Text(String),
}

impl Property {
    pub fn change(&self) -> Change<'_> {
        match self {
            Self::Flag(value) => Change::Flag(*value),
            Self::Whole(value) => Change::Whole(*value),
            Self::Number(value) => Change::Number(*value),
            Self::Text(value) => Change::Text(value),
        }
    }
}

pub(super) enum Event {
    None,
    Shutdown,
    Overflow,
    Start(i64),
    End(sys::mpv_event_end_file),
    Loaded,
    Restart,
    Property(u64, String, Option<Property>),
    Reply(u64, i32),
    Other,
}

// Each client has one event reader. Copy event data before its next wait invalidates it.
pub(super) fn wait(mpv: &Mpv, seconds: f64) -> Event {
    let event = unsafe { *sys::mpv_wait_event(mpv.ctx.as_ptr(), seconds) };
    match event.event_id {
        id::None => Event::None,
        id::Shutdown => Event::Shutdown,
        id::QueueOverflow => Event::Overflow,
        id::StartFile => Event::Start(unsafe {
            (*event.data.cast::<sys::mpv_event_start_file>()).playlist_entry_id
        }),
        id::EndFile => Event::End(unsafe { *event.data.cast::<sys::mpv_event_end_file>() }),
        id::FileLoaded => Event::Loaded,
        id::PlaybackRestart => Event::Restart,
        id::PropertyChange => {
            let property = unsafe { &*event.data.cast::<sys::mpv_event_property>() };
            let name = unsafe { CStr::from_ptr(property.name) }
                .to_string_lossy()
                .into_owned();
            Event::Property(event.reply_userdata, name, property_value(property))
        }
        id::CommandReply => Event::Reply(event.reply_userdata, event.error),
        _ => Event::Other,
    }
}

fn property_value(property: &sys::mpv_event_property) -> Option<Property> {
    let data = property.data;
    if data.is_null() {
        return None;
    }
    match property.format {
        FLAG => Some(Property::Flag(unsafe { *data.cast::<i32>() } != 0)),
        INT64 => Some(Property::Whole(unsafe { *data.cast::<i64>() })),
        DOUBLE => Some(Property::Number(unsafe { *data.cast::<f64>() })),
        STRING => {
            let text = unsafe { CStr::from_ptr(*data.cast::<*const c_char>()) };
            text.to_str()
                .ok()
                .map(|text| Property::Text(text.to_owned()))
        }
        _ => None,
    }
}

pub(super) fn wake(mpv: &Mpv) {
    unsafe { sys::mpv_wakeup(mpv.ctx.as_ptr()) };
}
