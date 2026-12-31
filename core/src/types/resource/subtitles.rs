#[cfg(test)]
use derivative::Derivative;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use url::Url;

/// What an add-on can say about a subtitle beyond the fields of the protocol: the name of its release, how often it was
/// downloaded, whether a machine made it. So many of these are kept, and none that is longer than this.
const MOST_MARKS: usize = 32;
const LONGEST_KEY: usize = 40;
const LONGEST_MARK: usize = 400;

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize, Debug)]
#[cfg_attr(test, derive(Derivative))]
#[cfg_attr(test, derivative(Default))]
#[serde(rename_all = "camelCase", from = "Received")]
pub struct Subtitles {
    pub id: String,
    pub lang: String,
    #[cfg_attr(
        test,
        derivative(Default(value = "Url::parse(\"protocol://host\").unwrap()"))
    )]
    pub url: Url,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sub_group: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sub_group_offset: Option<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fonts: Vec<Url>,
    /// Every add-on has names and types of its own for these, so they are kept as texts and apart from the other fields.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub marks: BTreeMap<String, String>,
}

/// A subtitle as an add-on sends it.
#[derive(Deserialize)]
#[serde(rename = "Subtitles", rename_all = "camelCase")]
struct Received {
    id: String,
    lang: String,
    url: Url,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    sub_group: Option<u32>,
    #[serde(default)]
    sub_group_offset: Option<i64>,
    #[serde(default)]
    fonts: Vec<Url>,
    #[serde(flatten)]
    others: BTreeMap<String, Value>,
}

impl From<Received> for Subtitles {
    fn from(mut received: Received) -> Self {
        // The ones that were kept before come back under their own name.
        let kept = match received.others.remove("marks") {
            Some(Value::Object(kept)) => kept,
            _ => Default::default(),
        };
        let marks = received
            .others
            .into_iter()
            .chain(kept)
            .filter(|(key, _)| key.len() <= LONGEST_KEY)
            .filter_map(|(key, value)| Some((key, mark(value)?)))
            .take(MOST_MARKS)
            .collect();
        Self {
            id: received.id,
            lang: received.lang,
            url: received.url,
            label: received.label,
            sub_group: received.sub_group,
            sub_group_offset: received.sub_group_offset,
            fonts: received.fonts,
            marks,
        }
    }
}

/// A value as a text. An address says nothing about the subtitle, and it can have a key in it.
fn mark(value: Value) -> Option<String> {
    let text = match value {
        Value::String(text) => text,
        Value::Number(number) => number.to_string(),
        Value::Bool(is_so) => is_so.to_string(),
        Value::Array(values) => {
            let texts = values.into_iter().filter_map(|value| match value {
                Value::Array(_) | Value::Object(_) => None,
                value => mark(value),
            });
            texts.collect::<Vec<_>>().join(" | ")
        }
        Value::Null | Value::Object(_) => return None,
    };
    let is_worth = !text.trim().is_empty() && !text.contains("://");
    is_worth.then(|| text.chars().take(LONGEST_MARK).collect())
}
