use stremio_core::constants::{set_own_server, STREAMING_SERVER_URL};
use stremio_core::types::profile::Settings;

// A test of its own file runs in a process of its own: the address is told once and for all.
#[test]
fn the_server_of_the_app_is_where_the_app_says() {
    for other in [
        "",
        "no address",
        "http://192.168.0.10:11480/",
        "https://127.0.0.1:11480/",
        "http://127.0.0.1.example.org:11480/",
    ] {
        assert!(!set_own_server(other), "{other} is not on this device");
    }
    assert!(set_own_server("http://127.0.0.1:11480/"));
    assert_eq!(STREAMING_SERVER_URL.as_str(), "http://127.0.0.1:11480/");
    assert_eq!(
        Settings::default().streaming_server_url,
        *STREAMING_SERVER_URL
    );
    assert!(!set_own_server("http://127.0.0.1:1/"), "it stays");
}
