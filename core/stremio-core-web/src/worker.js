const Bridge = require('./bridge');

const bridge = new Bridge(self, self);

self.init = async ({ appVersion, shellVersion, films, server }) => {
    // TODO remove the document shim when this PR is merged
    // https://github.com/cfware/babel-plugin-bundled-import-meta/pull/26
    self.document = {
        baseURI: self.location.href
    };
    self.app_version = appVersion;
    self.shell_version = shellVersion;
    self.get_location_hash = async () => bridge.call(['location', 'hash'], []);
    self.local_storage_get_item = async (key) => bridge.call(['localStorage', 'getItem'], [key]);
    self.local_storage_set_item = async (key, value) => bridge.call(['localStorage', 'setItem'], [key, value]);
    self.local_storage_remove_item = async (key) => bridge.call(['localStorage', 'removeItem'], [key]);
    const { default: initialize_api, initialize_runtime, get_state, get_debug_state, dispatch, decode_stream, encode_stream, expect_films, set_films, set_own_server } = require('./stremio_core_web.js');
    self.getState = get_state;
    self.getDebugState = get_debug_state;
    self.dispatch = dispatch;
    self.decodeStream = decode_stream;
    self.encodeStream = encode_stream;
    self.setFilms = set_films;
    await initialize_api(require('./stremio_core_web_bg.wasm'));
    set_own_server(server);
    expect_films(films);
    await initialize_runtime((event) => bridge.call(['onCoreEvent'], [event]));
};
