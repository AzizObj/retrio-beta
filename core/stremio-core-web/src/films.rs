use wasm_bindgen::prelude::wasm_bindgen;

/// Start with the address that our engine had the last time, or with none. What isn't answered there waits for
/// [`set_films`], because the engine may still be starting.
#[wasm_bindgen]
pub fn expect_films(address: Option<String>) {
    stremio_core::addon_transport::expect_films(address.as_deref())
}

/// The address of the server of the app itself. Before `initialize_runtime`, because the first profile takes it.
#[wasm_bindgen]
pub fn set_own_server(address: Option<String>) -> bool {
    address.is_some_and(|address| stremio_core::constants::set_own_server(&address))
}

/// Take films from our engine, by an address like `http://127.0.0.1:11470/films/ar/manifest.json`, or tell that there is
/// no engine. It returns whether films come from the engine from now on.
#[wasm_bindgen]
pub fn set_films(address: Option<String>) -> bool {
    stremio_core::addon_transport::set_films(address.as_deref())
}
