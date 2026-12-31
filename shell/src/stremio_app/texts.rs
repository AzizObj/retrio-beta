//! The few words that Windows shows and not the web UI, in the language that the person chose there.

mod words;

use crate::stremio_app::folders;
use std::{
    fs,
    sync::atomic::{AtomicUsize, Ordering},
};
use winapi::um::{
    winnls::GetUserDefaultUILanguage,
    winnt::{
        LANG_ARABIC, LANG_DUTCH, LANG_FRENCH, LANG_GERMAN, LANG_GREEK, LANG_ITALIAN, LANG_POLISH,
        LANG_PORTUGUESE, LANG_RUSSIAN, LANG_SPANISH, LANG_TURKISH,
    },
};

const LANGUAGE_FILE: &str = "language.txt";

// English and Arabic stand beside every call. The numbers after them are the columns of `words`.
const ENGLISH: usize = 0;
const ARABIC: usize = 1;
const OTHERS: usize = 2;

/// The number that Windows gives a language, and the code of that language.
const WINDOWS: [(u16, &str); 11] = [
    (LANG_ARABIC, "ar"),
    (LANG_GERMAN, "de"),
    (LANG_GREEK, "el"),
    (LANG_SPANISH, "es"),
    (LANG_FRENCH, "fr"),
    (LANG_ITALIAN, "it"),
    (LANG_DUTCH, "nl"),
    (LANG_POLISH, "pl"),
    (LANG_PORTUGUESE, "pt"),
    (LANG_RUSSIAN, "ru"),
    (LANG_TURKISH, "tr"),
];

static LANGUAGE: AtomicUsize = AtomicUsize::new(ENGLISH);

/// The language of the last time. The first time it is the language of Windows.
pub fn start() {
    let saved = folders::settings()
        .and_then(|folder| fs::read_to_string(folder.join(LANGUAGE_FILE)).ok())
        .filter(|language| !language.is_empty());
    let language = match saved {
        Some(language) => number(&language),
        // The lower ten bits are the language, and the others are the country.
        None => of_windows(unsafe { GetUserDefaultUILanguage() } & 0x3FF),
    };
    LANGUAGE.store(language, Ordering::Relaxed);
}

/// The web UI tells its language when it starts and when the person changes it.
pub fn set_language(language: &str) {
    let language = number(language);
    LANGUAGE.store(language, Ordering::Relaxed);
    let Some(path) = folders::settings().map(|folder| folder.join(LANGUAGE_FILE)) else {
        return;
    };
    let language = code(language);
    if fs::read_to_string(&path).ok().as_deref() != Some(language) {
        if let Err(error) = folders::save(&path, language) {
            eprintln!("Cannot remember the language: {error}");
        }
    }
}

/// A language that the app does not have is English.
fn number(language: &str) -> usize {
    // Only the start is read, however long a name the page sends.
    let code = language.trim().split(['-', '_']).next().unwrap_or_default();
    if code.eq_ignore_ascii_case("ar") {
        return ARABIC;
    }
    words::LANGUAGES
        .iter()
        .position(|known| known.eq_ignore_ascii_case(code))
        .map_or(ENGLISH, |column| OTHERS + column)
}

fn code(language: usize) -> &'static str {
    match language {
        ENGLISH => "en",
        ARABIC => "ar",
        other => words::LANGUAGES[other - OTHERS],
    }
}

fn of_windows(language: u16) -> usize {
    WINDOWS
        .iter()
        .find(|(windows, _)| *windows == language)
        .map_or(ENGLISH, |(_, code)| number(code))
}

pub fn arabic() -> bool {
    LANGUAGE.load(Ordering::Relaxed) == ARABIC
}

pub fn text(english: &'static str, arabic_text: &'static str) -> &'static str {
    match LANGUAGE.load(Ordering::Relaxed) {
        ENGLISH => english,
        ARABIC => arabic_text,
        other => words::of(english, other - OTHERS).unwrap_or(english),
    }
}

#[cfg(test)]
mod tests {
    use super::{code, number, of_windows, words, ARABIC, ENGLISH, OTHERS, WINDOWS};

    #[test]
    fn knows_arabic_by_its_code() {
        for language in ["ar", "ar-AR", "AR-sa", " ar\r\n"] {
            assert_eq!(number(language), ARABIC, "{}", language);
        }
        for language in ["", "en-US", "fa-IR", "arn-CL"] {
            assert_eq!(number(language), ENGLISH, "{}", language);
        }
    }

    #[test]
    fn knows_every_other_language_by_its_code() {
        for (column, known) in words::LANGUAGES.iter().enumerate() {
            for language in [
                known.to_string(),
                format!("{known}-XX"),
                format!(" {}_xx\r\n", known.to_uppercase()),
            ] {
                assert_eq!(number(&language), OTHERS + column, "{}", language);
            }
        }
        // Estonian starts like Spanish and is not Spanish.
        assert_eq!(number("et-EE"), ENGLISH);
    }

    #[test]
    fn remembers_a_language_by_a_code_that_it_reads_back() {
        for language in 0..OTHERS + words::LANGUAGES.len() {
            assert_eq!(number(code(language)), language);
        }
    }

    #[test]
    fn starts_in_the_language_of_windows_when_the_app_has_it() {
        for (windows, known) in WINDOWS {
            assert_eq!(code(of_windows(windows)), known);
        }
        assert_eq!(WINDOWS.len(), 1 + words::LANGUAGES.len());
        // Japanese, which the app does not have.
        assert_eq!(of_windows(0x11), ENGLISH);
    }
}
