//! Some videos name their parts.

use super::parts::{Kind, Part};
use serde::Deserialize;

/// The names as they are written in the videos, in small letters. A name can have a number or the name of a song
/// behind it.
const RECAPS: [&str; 14] = [
    "recap",
    "previously",
    "previously on",
    "last time",
    "last time on",
    "summary",
    "synopsis",
    "résumé",
    "resumen",
    "rückblick",
    "riassunto",
    "ملخص",
    "あらすじ",
    "前回のあらすじ",
];
const INTROS: [&str; 33] = [
    "intro",
    "op",
    "ncop",
    "opening",
    "opening credits",
    "opening song",
    "opening theme",
    "opening titles",
    "opening sequence",
    "credits opening",
    "credit opening",
    "main title",
    "main titles",
    "main title sequence",
    "main theme",
    "theme",
    "theme song",
    "title sequence",
    "title song",
    "title card",
    "titles",
    "générique",
    "générique de début",
    "vorspann",
    "sigla",
    "sigla iniziale",
    "abertura",
    "apertura",
    "cabecera",
    "заставка",
    "المقدمة",
    "オープニング",
    "片头",
];
const CREDITS: [&str; 34] = [
    "ed",
    "nced",
    "ending",
    "ending credits",
    "ending song",
    "ending theme",
    "credits",
    "credits ending",
    "credit ending",
    "closing",
    "closing credits",
    "closing theme",
    "closing titles",
    "end credits",
    "end credit",
    "end title",
    "end titles",
    "end theme",
    "outro",
    "final credits",
    "staff roll",
    "générique de fin",
    "abspann",
    "sigla finale",
    "titoli di coda",
    "encerramento",
    "créditos",
    "créditos finales",
    "титры",
    "شارة النهاية",
    "النهاية",
    "エンディング",
    "片尾",
    "片尾曲",
];
/// A last scene can have such a name too, but the song that ends an episode is short.
const VAGUE_CREDITS: [&str; 3] = ["ending", "closing", "النهاية"];
const LONGEST_VAGUE: f64 = 130.0;
const PREVIEWS: [&str; 15] = [
    "preview",
    "next",
    "next time",
    "next time on",
    "next episode",
    "next episode preview",
    "episode preview",
    "next on",
    "yokoku",
    "vorschau",
    "avance",
    "aperçu",
    "الحلقة القادمة",
    "予告",
    "次回予告",
];
const SHORTEST: f64 = 5.0;
/// An intro of more than three minutes is something else that has its name.
const LONGEST: f64 = 200.0;
const LARGEST: f64 = 0.4;
const LONGEST_CREDITS: f64 = 900.0;
/// Behind so much of the video nothing opens it, and before it nothing closes it.
const LAST_OPENING: f64 = 0.5;
const FIRST_ENDING: f64 = 0.6;

#[derive(Deserialize)]
struct Chapter {
    #[serde(default)]
    title: String,
    time: f64,
}

/// `list` is the `chapter-list` of mpv. The parts come in the order of the video. Only the credits can be there more than
/// once, with a last scene in between.
pub fn parts(list: &str, duration: f64) -> Vec<Part> {
    let mut chapters: Vec<Chapter> = serde_json::from_str(list).unwrap_or_default();
    chapters.retain(|chapter| (0.0..duration).contains(&chapter.time));
    chapters.sort_by(|a, b| a.time.total_cmp(&b.time));
    let mut parts: Vec<Part> = Vec::new();
    for (at, chapter) in chapters.iter().enumerate() {
        let to = chapters.get(at + 1).map_or(duration, |next| next.time);
        let is_vague = VAGUE_CREDITS.contains(&name(&chapter.title).as_str());
        if is_vague && to - chapter.time > LONGEST_VAGUE {
            continue;
        }
        let Some(kind) = kind(&chapter.title, chapter.time / duration) else {
            continue;
        };
        match parts.last_mut() {
            // One part can be cut in two, such as the credits and what stands behind them.
            Some(part) if part.kind == kind && chapter.time - part.to < 1.0 => part.to = to,
            _ => parts.push(Part::named(kind, chapter.time, to)),
        }
    }
    parts.retain(|part| {
        let longest = match part.kind {
            Kind::Credits => LONGEST_CREDITS,
            // In a very short episode it would be all of the story.
            _ => LONGEST.min(duration * LARGEST),
        };
        (SHORTEST..=longest).contains(&part.length())
    });
    let mut seen = Vec::new();
    parts.retain(|part| {
        let is_first = !seen.contains(&part.kind);
        seen.push(part.kind);
        is_first || part.kind == Kind::Credits
    });
    parts
}

/// `place` is where the chapter starts, from 0 to 1.
fn kind(title: &str, place: f64) -> Option<Kind> {
    let name = name(title);
    let is_one = |names: &[&str]| names.contains(&name.as_str());
    if place < LAST_OPENING {
        if is_one(&RECAPS) {
            return Some(Kind::Recap);
        }
        // "Credits" at the start of a video are the ones that open it.
        let opens = is_one(&INTROS) || place < 0.2 && is_one(&["credits"]);
        return opens.then_some(Kind::Intro);
    }
    if place < FIRST_ENDING {
        return None;
    }
    if is_one(&PREVIEWS) {
        return Some(Kind::Preview);
    }
    (is_one(&CREDITS) || is_one(&["titles", "générique", "sigla"])).then_some(Kind::Credits)
}

/// "Intro" of "Intro", "01 - Intro", "Intro 2" and "Intro: The Song", but "opening the door" stays as it is.
fn name(title: &str) -> String {
    let title = title.to_lowercase();
    let is_mark = |letter: char| !letter.is_alphabetic() && letter != ' ' && letter != '\'';
    // The name of a song stands behind a mark.
    let mut names = title
        .split(is_mark)
        .map(str::trim)
        .filter(|name| !name.is_empty());
    // A number of a chapter stands before it: "Chapter 1: Intro".
    let first = names.next().unwrap_or_default();
    let name = match first {
        "chapter" | "part" | "scene" => names.next().unwrap_or(first),
        _ => first,
    };
    name.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chapters(chapters: &[(&str, f64)]) -> String {
        let list: Vec<_> = chapters
            .iter()
            .map(|(title, time)| serde_json::json!({ "title": title, "time": time }))
            .collect();
        serde_json::to_string(&list).unwrap()
    }

    #[test]
    fn reads_every_part_from_the_names() {
        let list = chapters(&[
            ("Recap", 0.0),
            ("Opening", 93.5),
            ("Part A", 183.4),
            ("Part B", 700.0),
            ("Ending", 1290.0),
            ("Preview", 1380.0),
        ]);
        let expected = [
            Part::named(Kind::Recap, 0.0, 93.5),
            Part::named(Kind::Intro, 93.5, 183.4),
            Part::named(Kind::Credits, 1290.0, 1380.0),
            Part::named(Kind::Preview, 1380.0, 1410.0),
        ];
        assert_eq!(parts(&list, 1410.0), expected);
    }

    #[test]
    fn knows_the_usual_names_only() {
        for title in [
            "Intro",
            "OP 1",
            "OP2",
            "01 - Opening",
            "Opening Credits",
            "Credits Opening",
            "OP - Gurenge",
            "Opening: A Song (TV Size)",
            "Chapter 2: Intro",
            "[Intro]",
            "オープニング",
            "Générique de début",
        ] {
            assert_eq!(kind(title, 0.1), Some(Kind::Intro), "{title}");
        }
        for title in [
            "",
            "Introduction of the king",
            "Opening the door",
            "Chapter 1",
            "Ending",
            "Top",
            "Next",
        ] {
            assert_eq!(kind(title, 0.1), None, "{title}");
        }
        for title in [
            "ED",
            "ED 2",
            "End Credits",
            "Outro",
            "Credits",
            "エンディング",
            "Titles",
        ] {
            assert_eq!(kind(title, 0.9), Some(Kind::Credits), "{title}");
        }
        for title in ["The End of the World", "Edward", "Intro", "Part C"] {
            assert_eq!(kind(title, 0.9), None, "{title}");
        }
    }

    #[test]
    fn a_name_counts_only_where_such_a_part_can_be() {
        assert_eq!(kind("Credits", 0.02), Some(Kind::Intro));
        assert_eq!(kind("Credits", 0.55), None);
        assert_eq!(kind("Opening", 0.93), None);
    }

    #[test]
    fn does_not_believe_a_strange_length() {
        let list = chapters(&[("Intro", 0.0), ("Episode", 600.0)]);
        assert_eq!(parts(&list, 1400.0), []);
        for list in ["", "[]", "[{\"time\":-1,\"title\":\"Intro\"}]"] {
            assert_eq!(parts(list, 1400.0), []);
        }
    }

    #[test]
    fn a_short_title_does_not_hide_the_intro() {
        let list = chapters(&[
            ("Title Card", 0.0),
            ("Part A", 4.0),
            ("Opening", 60.0),
            ("Part B", 150.0),
        ]);
        assert_eq!(
            parts(&list, 1400.0),
            [Part::named(Kind::Intro, 60.0, 150.0)]
        );
    }

    #[test]
    fn a_scene_between_the_credits_stays() {
        let list = chapters(&[
            ("Ending", 1200.0),
            ("Epilogue", 1290.0),
            ("Credits", 1350.0),
        ]);
        let credits = |from, to| Part::named(Kind::Credits, from, to);
        assert_eq!(
            parts(&list, 1400.0),
            [credits(1200.0, 1290.0), credits(1350.0, 1400.0)]
        );
    }

    #[test]
    fn the_story_of_a_very_short_episode_is_not_the_intro() {
        let list = chapters(&[("Opening", 0.0), ("Ending", 160.0)]);
        assert_eq!(
            parts(&list, 180.0),
            [Part::named(Kind::Credits, 160.0, 180.0)]
        );
    }

    #[test]
    fn a_long_last_scene_is_not_the_credits() {
        let list = chapters(&[("Part A", 0.0), ("Ending: The Escape", 1100.0)]);
        assert_eq!(parts(&list, 1400.0), []);
        let list = chapters(&[("Part A", 0.0), ("End Credits", 1100.0)]);
        assert_eq!(parts(&list, 1400.0).len(), 1);
    }

    #[test]
    fn credits_that_are_cut_in_two_are_one_part() {
        let list = chapters(&[("Part A", 0.0), ("Credits", 1300.0), ("Credits 2", 1340.0)]);
        assert_eq!(
            parts(&list, 1400.0),
            [Part::named(Kind::Credits, 1300.0, 1400.0)]
        );
    }
}
