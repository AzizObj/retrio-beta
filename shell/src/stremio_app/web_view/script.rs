//! Receives the HRESULT from WebView2's asynchronous script calls.

use std::{
    cell::Cell,
    ptr, slice,
    sync::atomic::{AtomicU32, Ordering},
};

use webview2::{check_hresult, Result, WebView};
use webview2_sys::ICoreWebView2;
use winapi::{
    ctypes::c_void,
    shared::{
        guiddef::{IsEqualGUID, GUID, REFIID},
        winerror::{E_NOINTERFACE, E_POINTER, S_OK},
    },
    um::{
        unknwnbase::{IUnknown, IUnknownVtbl},
        winbase::lstrlenW,
        winnt::{HRESULT, LPCWSTR},
    },
    Interface,
};

const DOCUMENT_CREATED: GUID = GUID {
    Data1: 0xb99369f3,
    Data2: 0x9b11,
    Data3: 0x47b5,
    Data4: [0xbc, 0x6f, 0x8e, 0x78, 0x95, 0xfc, 0xea, 0x17],
};

const EXECUTED: GUID = GUID {
    Data1: 0x49511172,
    Data2: 0xcc67,
    Data3: 0x4bca,
    Data4: [0x99, 0x23, 0x13, 0x71, 0x12, 0xf4, 0xc4, 0xcc],
};

pub(super) fn on_document_created(
    view: &WebView,
    script: &str,
    completed: impl FnOnce(Result<String>) + 'static,
) -> Result<()> {
    let text = wide(script);
    let handler = Handler::new(DOCUMENT_CREATED, completed);
    check_hresult(unsafe {
        view.as_inner()
            .add_script_to_execute_on_document_created(text.as_ptr(), handler.0.cast())
    })
}

pub(super) fn execute(
    view: &WebView,
    script: &str,
    completed: impl FnOnce(Result<String>) + 'static,
) -> Result<()> {
    let text = wide(script);
    let handler = Handler::new(EXECUTED, completed);
    check_hresult(unsafe {
        view.as_inner()
            .execute_script(text.as_ptr(), handler.0.cast())
    })
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

struct Handler(*mut Callback);

type Completed = Box<dyn FnOnce(Result<String>)>;

// These two WebView2 completion interfaces have the same IUnknown and Invoke layout.
#[repr(C)]
struct Vtable {
    base: IUnknownVtbl,
    invoke: unsafe extern "system" fn(*mut Callback, HRESULT, LPCWSTR) -> HRESULT,
}

static VTABLE: Vtable = Vtable {
    base: IUnknownVtbl {
        QueryInterface: query_interface,
        AddRef: add_ref,
        Release: release,
    },
    invoke,
};

#[repr(C)]
struct Callback {
    vtable: &'static Vtable,
    interface: GUID,
    refs: AtomicU32,
    completed: Cell<Option<Completed>>,
}

impl Handler {
    fn new(interface: GUID, completed: impl FnOnce(Result<String>) + 'static) -> Self {
        Self(Box::into_raw(Box::new(Callback {
            vtable: &VTABLE,
            interface,
            refs: AtomicU32::new(1),
            completed: Cell::new(Some(Box::new(completed))),
        })))
    }
}

impl Drop for Handler {
    fn drop(&mut self) {
        unsafe { release(self.0.cast()) };
    }
}

unsafe extern "system" fn query_interface(
    this: *mut IUnknown,
    id: REFIID,
    output: *mut *mut c_void,
) -> HRESULT {
    if output.is_null() {
        return E_POINTER;
    }
    unsafe { output.write(ptr::null_mut()) };
    if id.is_null() {
        return E_POINTER;
    }
    let callback = unsafe { &*this.cast::<Callback>() };
    let id = unsafe { &*id };
    if IsEqualGUID(id, &callback.interface) || IsEqualGUID(id, &IUnknown::uuidof()) {
        unsafe {
            add_ref(this);
            output.write(this.cast());
        }
        S_OK
    } else {
        E_NOINTERFACE
    }
}

unsafe extern "system" fn add_ref(this: *mut IUnknown) -> u32 {
    let callback = unsafe { &*this.cast::<Callback>() };
    callback.refs.fetch_add(1, Ordering::Relaxed) + 1
}

unsafe extern "system" fn release(this: *mut IUnknown) -> u32 {
    let this = this.cast::<Callback>();
    let remaining = unsafe { &*this }.refs.fetch_sub(1, Ordering::AcqRel) - 1;
    if remaining == 0 {
        drop(unsafe { Box::from_raw(this) });
    }
    remaining
}

unsafe extern "system" fn invoke(this: *mut Callback, status: HRESULT, text: LPCWSTR) -> HRESULT {
    let callback = unsafe { &*this };
    // WebView2 invokes completions on the window's COM apartment.
    if let Some(completed) = callback.completed.take() {
        let result = check_hresult(status).map(|()| {
            if text.is_null() {
                return String::new();
            }
            let len = unsafe { lstrlenW(text) } as usize;
            String::from_utf16_lossy(unsafe { slice::from_raw_parts(text, len) })
        });
        completed(result);
    }
    S_OK
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use super::*;
    use winapi::shared::winerror::E_FAIL;

    #[test]
    fn retains_the_handler_after_registration_and_delivers_failure_once() {
        let received = Rc::new(Cell::new(None));
        let result = Rc::clone(&received);
        let handler = Handler::new(DOCUMENT_CREATED, move |outcome| {
            result.set(Some(outcome.unwrap_err().hresult()));
        });
        let raw = handler.0;
        let mut output = ptr::null_mut();
        assert_eq!(
            unsafe { query_interface(raw.cast(), &EXECUTED, &mut output) },
            E_NOINTERFACE
        );
        assert!(output.is_null());
        assert_eq!(
            unsafe { query_interface(raw.cast(), &DOCUMENT_CREATED, &mut output) },
            S_OK
        );
        assert_eq!(output, raw.cast());
        drop(handler);
        assert_eq!(unsafe { invoke(raw, E_FAIL, ptr::null()) }, S_OK);
        assert_eq!(unsafe { invoke(raw, S_OK, ptr::null()) }, S_OK);
        assert_eq!(received.get(), Some(E_FAIL));
        assert_eq!(unsafe { release(raw.cast()) }, 0);
    }
}
