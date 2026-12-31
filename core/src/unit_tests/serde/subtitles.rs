use crate::types::resource::Subtitles;
use serde_test::{assert_tokens, Token};
use url::Url;

#[test]
fn subtitles() {
    assert_tokens(
        &Subtitles {
            id: "id".into(),
            lang: "lang".to_owned(),
            url: Url::parse("https://url").unwrap(),
            label: None,
            sub_group: None,
            sub_group_offset: None,
            fonts: vec![],
            marks: Default::default(),
        },
        &[
            Token::Struct {
                name: "Subtitles",
                len: 3,
            },
            Token::Str("id"),
            Token::Str("id"),
            Token::Str("lang"),
            Token::Str("lang"),
            Token::Str("url"),
            Token::Str("https://url/"),
            Token::StructEnd,
        ],
    );
}

#[test]
fn subtitles_with_label() {
    assert_tokens(
        &Subtitles {
            id: "id".into(),
            lang: "eng".to_owned(),
            url: Url::parse("https://url").unwrap(),
            label: Some("eng #1 [opensubtitles] 1080p.BluRay".to_owned()),
            sub_group: None,
            sub_group_offset: None,
            fonts: vec![],
            marks: Default::default(),
        },
        &[
            Token::Struct {
                name: "Subtitles",
                len: 4,
            },
            Token::Str("id"),
            Token::Str("id"),
            Token::Str("lang"),
            Token::Str("eng"),
            Token::Str("url"),
            Token::Str("https://url/"),
            Token::Str("label"),
            Token::Some,
            Token::Str("eng #1 [opensubtitles] 1080p.BluRay"),
            Token::StructEnd,
        ],
    );
}

#[test]
fn subtitles_with_fonts() {
    assert_tokens(
        &Subtitles {
            id: "id".into(),
            lang: "eng".to_owned(),
            url: Url::parse("https://url").unwrap(),
            label: None,
            sub_group: None,
            sub_group_offset: None,
            fonts: vec![
                Url::parse("https://example.com/font.ttf").unwrap(),
                Url::parse("https://example.com/font.otf").unwrap(),
            ],
            marks: Default::default(),
        },
        &[
            Token::Struct {
                name: "Subtitles",
                len: 4,
            },
            Token::Str("id"),
            Token::Str("id"),
            Token::Str("lang"),
            Token::Str("eng"),
            Token::Str("url"),
            Token::Str("https://url/"),
            Token::Str("fonts"),
            Token::Seq { len: Some(2) },
            Token::Str("https://example.com/font.ttf"),
            Token::Str("https://example.com/font.otf"),
            Token::SeqEnd,
            Token::StructEnd,
        ],
    );
}

#[test]
fn subtitles_keep_what_the_add_on_says_as_texts() {
    let received: Subtitles = serde_json::from_value(serde_json::json!({
        "id": "1", "lang": "ara", "url": "https://url/", "m": "i", "g": 7, "fpsMilli": "23976", "ai": true,
        "releases": ["Film.2019.BluRay-A", null, "Film.2019.BluRay-B", { "deep": 1 }],
        "nothing": null, "empty": " ", "object": { "a": 1 }, "page": "https://site/?key=secret",
        "origin": "not the add-on",
    }))
    .unwrap();
    let marks: Vec<_> = received
        .marks
        .iter()
        .map(|(key, mark)| (key.as_str(), mark.as_str()))
        .collect();
    assert_eq!(
        marks,
        [
            ("ai", "true"),
            ("fpsMilli", "23976"),
            ("g", "7"),
            ("m", "i"),
            ("origin", "not the add-on"),
            ("releases", "Film.2019.BluRay-A | Film.2019.BluRay-B"),
        ]
    );
    // They stay apart from the fields of the app, and come back the same.
    let sent = serde_json::to_value(&received).unwrap();
    assert!(sent.get("origin").is_none());
    assert_eq!(serde_json::from_value::<Subtitles>(sent).unwrap(), received);
}

#[test]
fn a_strange_mark_takes_no_subtitle_away() {
    let mut subtitle =
        serde_json::json!({ "id": "1", "lang": "ara", "url": "https://url/", "marks": 5 });
    for number in 0..200 {
        subtitle[format!("key{number}")] = "x".repeat(5000).into();
    }
    let received: Subtitles = serde_json::from_value(subtitle).unwrap();
    assert_eq!(received.marks.len(), 32);
    assert!(received.marks.values().all(|mark| mark.len() == 400));
}
