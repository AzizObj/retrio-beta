use super::*;
use std::{
    cell::Cell,
    io::{BufRead, BufReader},
    net::{TcpListener, TcpStream},
    thread,
};

// Made once with `setup/sign-update.js`, and the private halves were thrown away.
const KEY: &str = "6ba4b67f27dd0b7d8e0db450b9e658df513ead64f37e549230c4aeea6522b16210832543a17c30a859f66af2ed2fdc41f28d43aacdaa3be906cfae0abcd2566e";
const SPARE: &str = "4a1269ba9d993f1254441db88efb02b9b0d76fd0500eaa67174fe3273190d0f056fe0a012c623cf6f46355c5017906f1ab6e380440c1655b94a5ece01516e77f";
const SETUP: &[u8] = b"the setup";
const NEW: &str = r##"{"release":"{\"version\":\"999.0.0\",\"url\":\"setup.exe\",\"sha256\":\"d7760da4d6be5575e4c67c6c93c6ae8cb52125664c1d943ac8150f8a28b3d787\",\"share\":100,\"windows\":17763}","signature":"3f1fa88c33c218b60014f6305b12c09fee090a2c4595d298414884e0f73a8f105b55b44a13c92ec0e18ff14a40425586d4db703c154dc73e68d4b60a4f59e256"}"##;
const NEW_FOR_A_FEW: &str = r##"{"release":"{\"version\":\"999.0.0\",\"url\":\"setup.exe\",\"sha256\":\"d7760da4d6be5575e4c67c6c93c6ae8cb52125664c1d943ac8150f8a28b3d787\",\"share\":5,\"windows\":17763}","signature":"a66e7a718c41df3aec56f7ed2aa859d00fac4327dd6e18cf2e5eea278de39a6020b7388d479c924e054a222f92a2339ce8600b79130a4ead21fe3ddc52b00592"}"##;
/// Signed with the spare key, for nobody, and for a Windows that is not there yet.
const NEWER: &str = r##"{"release":"{\"version\":\"1000.0.0\",\"url\":\"other/setup.exe\",\"sha256\":\"d7760da4d6be5575e4c67c6c93c6ae8cb52125664c1d943ac8150f8a28b3d787\",\"share\":0,\"windows\":999999}","signature":"2e484e393520a86a19fd6f68728676aa3c54d5f0a4539779da05d83b6d6da67fa5b5e62a1e15edb85456f24e845c818e47b6d22163e0fcf633522116b1229a6d"}"##;

/// A server on this computer that gives the same answers for as long as the test runs.
fn server(answers: &[(&'static str, &'static [u8])]) -> Url {
    let answers = answers.to_vec();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/app/update.json", listener.local_addr().unwrap());
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            answer(stream, &answers);
        }
    });
    address.parse().unwrap()
}

fn answer(mut stream: TcpStream, answers: &[(&str, &[u8])]) {
    let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
    let first = lines.next().unwrap().unwrap();
    while lines
        .next()
        .is_some_and(|line| line.is_ok_and(|line| !line.is_empty()))
    {}
    let path = first.split(' ').nth(1).unwrap();
    let found = answers.iter().find(|(name, _)| *name == path);
    let (status, body) = found.map_or(("404 Not Found", &[][..]), |(_, body)| ("200 OK", *body));
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    )
    .unwrap();
    stream.write_all(body).ok();
}

fn source(endpoints: Vec<Url>) -> Source {
    Source {
        endpoints,
        keys: vec![KEY.to_owned(), SPARE.to_owned()],
        is_forced: false,
    }
}

fn folder(name: &str) -> PathBuf {
    let folder = env::temp_dir().join(format!("retrio-update-{}-{name}", std::process::id()));
    fs::remove_dir_all(&folder).ok();
    fs::create_dir_all(&folder).unwrap();
    folder
}

const GOOD: &[(&str, &[u8])] = &[
    ("/app/update.json", NEW.as_bytes()),
    ("/app/setup.exe", SETUP),
];

#[test]
fn a_new_version_comes_and_is_kept() {
    let source = source(vec![server(GOOD)]);
    let Found { release, address } = newest(&source).unwrap();
    assert_eq!(release.version, Version::new(999, 0, 0));
    assert!(is_for_this_computer(&release));

    let folder = folder("kept");
    fs::write(folder.join("setup-1.0.0.exe"), "an old one").unwrap();
    let pieces = Cell::new(0);
    let wait = || pieces.set(pieces.get() + 1);
    let file = keep(&folder, &release, &address, &wait).unwrap();
    assert_eq!(fs::read(&file).unwrap(), SETUP);
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
    assert!(pieces.get() > 0);

    // The next day it is there already, and nobody is asked for it.
    let nowhere = "http://127.0.0.1:1/setup.exe".parse().unwrap();
    pieces.set(0);
    assert_eq!(keep(&folder, &release, &nowhere, &wait).unwrap(), file);
    assert_eq!(pieces.get(), 0);

    // One that somebody changed on the disk is not used.
    fs::write(&file, "another setup").unwrap();
    assert!(keep(&folder, &release, &nowhere, &wait).is_err());
    assert_eq!(
        fs::read(&keep(&folder, &release, &address, &wait).unwrap()).unwrap(),
        SETUP
    );
    fs::remove_dir_all(folder).ok();
}

#[test]
fn a_setup_that_was_not_signed_is_not_used() {
    let bad = server(&[
        ("/app/update.json", NEW.as_bytes()),
        ("/app/setup.exe", b"another setup"),
    ]);
    let Found { release, address } = newest(&source(vec![bad])).unwrap();
    let folder = folder("unsigned");
    let error = keep(&folder, &release, &address, &|| ()).unwrap_err();
    assert!(error.to_string().contains("signed"), "{}", error);
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 0);
    fs::remove_dir_all(folder).ok();
}

#[test]
fn only_our_keys_are_believed() {
    let endpoint = server(GOOD);
    for (keys, is_ours) in [
        (vec![KEY], true),
        (vec![SPARE, KEY], true),
        (vec![SPARE], false),
        (vec![], false),
        (vec![""], false),
    ] {
        let keys: Vec<String> = keys.into_iter().map(str::to_owned).collect();
        assert_eq!(read(&endpoint, &keys).is_ok(), is_ours, "{keys:?}");
    }
    // One letter of the description is another one.
    let changed: &'static str = Box::leak(NEW.replace("999.0.0", "999.0.1").into_boxed_str());
    let endpoint = server(&[("/app/update.json", changed.as_bytes())]);
    assert!(newest(&source(vec![endpoint])).is_err());
}

#[test]
fn the_newest_of_all_servers_counts() {
    let good = server(GOOD);
    let newer = server(&[("/app/update.json", NEWER.as_bytes())]);
    let slow = server(&[("/app/update.json", NEW_FOR_A_FEW.as_bytes())]);
    let silent = server(&[]);
    let nobody: Url = "http://127.0.0.1:1/update.json".parse().unwrap();

    let find = |endpoints: &[&Url]| {
        let endpoints = endpoints.iter().map(|&endpoint| endpoint.clone()).collect();
        newest(&source(endpoints))
    };
    let found = find(&[&nobody, &silent, &good]).unwrap();
    assert_eq!(found.release.version, Version::new(999, 0, 0));
    for endpoints in [[&good, &newer], [&newer, &good]] {
        let found = find(&endpoints).unwrap();
        assert_eq!(found.release.version, Version::new(1000, 0, 0));
        assert!(found.address.path().ends_with("/app/other/setup.exe"));
    }
    // One server still says that a version is for a few.
    for endpoints in [[&good, &slow], [&slow, &good]] {
        assert_eq!(find(&endpoints).unwrap().release.share, 100);
    }
    assert!(find(&[&nobody, &silent]).is_err());
    assert!(find(&[]).is_err());
}

#[test]
fn a_version_may_be_for_others() {
    let mut release = Release {
        version: Version::new(999, 0, 0),
        url: "setup.exe".to_owned(),
        sha256: String::new(),
        share: 100,
        windows: 0,
    };
    assert!(is_for_this_computer(&release));
    release.windows = 999_999;
    assert!(!is_for_this_computer(&release));
    release.windows = 10_240;
    assert!(is_for_this_computer(&release));
    release.share = 0;
    assert!(!is_for_this_computer(&release));
    release.share = 100;
    release.version = env!("CARGO_PKG_VERSION").parse().unwrap();
    assert!(!is_for_this_computer(&release));
}

#[test]
fn a_share_is_about_so_many_computers_and_not_always_the_same() {
    let first = Version::new(1, 0, 0);
    let second = Version::new(1, 1, 0);
    let names: Vec<String> = (0..2000).map(|number| format!("PC-{number}\nme")).collect();
    let chosen = |version: &Version| -> Vec<&String> {
        names
            .iter()
            .filter(|name| place(name, version) < 10)
            .collect()
    };
    let (one, other) = (chosen(&first), chosen(&second));
    assert!((140..260).contains(&one.len()), "{}", one.len());
    assert_eq!(one, chosen(&first));
    let both = one.iter().filter(|name| other.contains(name)).count();
    assert!(both < one.len() / 3, "{both} of {}", one.len());
}

#[test]
fn an_older_description_needs_only_what_the_first_version_had() {
    let release: Release =
        serde_json::from_str(r#"{"version":"1.0.0","url":"a.exe","sha256":"00","later":[1]}"#)
            .unwrap();
    assert_eq!((release.share, release.windows), (100, 0));
}

#[test]
fn knows_a_newer_version() {
    assert!(is_newer(&Version::new(999, 0, 0)));
    assert!(!is_newer(&Version::new(0, 0, 1)));
    assert!(!is_newer(&env!("CARGO_PKG_VERSION").parse().unwrap()));
}
