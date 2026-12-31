//! The same words in the languages that have no place beside the call. A row starts with the English, exactly as the
//! call writes it.

/// The language of every column.
pub const LANGUAGES: [&str; 10] = ["de", "el", "es", "fr", "it", "nl", "pl", "pt", "ru", "tr"];

type Row = (&'static str, [&'static str; LANGUAGES.len()]);

pub fn of(english: &str, column: usize) -> Option<&'static str> {
    WORDS
        .iter()
        .find(|(key, _)| *key == english)
        .map(|(_, words)| words[column])
}

const WORDS: [Row; 23] = [
    (
        "The new version could not be started. Another program, like an antivirus, may be holding it back.",
        [
            "Die neue Version konnte nicht gestartet werden. Vielleicht hält sie ein anderes Programm zurück, etwa ein Virenschutz.",
            "Δεν ήταν δυνατή η εκκίνηση της νέας έκδοσης. Ίσως την εμποδίζει άλλο πρόγραμμα, όπως ένα antivirus.",
            "No se pudo iniciar la nueva versión. Puede que otro programa la esté bloqueando, como un antivirus.",
            "Impossible de lancer la nouvelle version. Un autre programme la bloque peut-être, comme un antivirus.",
            "Impossibile avviare la nuova versione. Forse la blocca un altro programma, come un antivirus.",
            "De nieuwe versie kon niet worden gestart. Misschien houdt een ander programma haar tegen, zoals een virusscanner.",
            "Nie udało się uruchomić nowej wersji. Może ją blokować inny program, na przykład antywirus.",
            "Não foi possível iniciar a nova versão. Outro programa pode estar a bloqueá-la, como um antivírus.",
            "Не удалось запустить новую версию. Возможно, её блокирует другая программа, например антивирус.",
            "Yeni sürüm başlatılamadı. Antivirüs gibi başka bir program onu engelliyor olabilir.",
        ],
    ),
    (
        "&Show window",
        [
            "Fenster anzeigen",
            "Εμφάνιση παραθύρου",
            "Mostrar ventana",
            "Afficher la fenêtre",
            "Mostra finestra",
            "Venster tonen",
            "Pokaż okno",
            "Mostrar janela",
            "Показать окно",
            "Pencereyi göster",
        ],
    ),
    (
        "Always on &top",
        [
            "Immer im Vordergrund",
            "Πάντα σε πρώτο πλάνο",
            "Siempre visible",
            "Toujours au premier plan",
            "Sempre in primo piano",
            "Altijd op de voorgrond",
            "Zawsze na wierzchu",
            "Sempre visível",
            "Поверх всех окон",
            "Her zaman üstte",
        ],
    ),
    (
        "&Quit",
        [
            "Beenden",
            "Έξοδος",
            "Salir",
            "Quitter",
            "Esci",
            "Afsluiten",
            "Zakończ",
            "Sair",
            "Выход",
            "Çıkış",
        ],
    ),
    (
        "The window for choosing is already open.",
        [
            "Das Auswahlfenster ist bereits geöffnet.",
            "Το παράθυρο επιλογής είναι ήδη ανοιχτό.",
            "La ventana de selección ya está abierta.",
            "La fenêtre de sélection est déjà ouverte.",
            "La finestra di selezione è già aperta.",
            "Het keuzevenster is al geopend.",
            "Okno wyboru jest już otwarte.",
            "A janela de seleção já está aberta.",
            "Окно выбора уже открыто.",
            "Seçim penceresi zaten açık.",
        ],
    ),
    (
        "The name of this file or folder cannot be read.",
        [
            "Der Name dieser Datei oder dieses Ordners kann nicht gelesen werden.",
            "Δεν είναι δυνατή η ανάγνωση του ονόματος αυτού του αρχείου ή φακέλου.",
            "No se puede leer el nombre de este archivo o carpeta.",
            "Impossible de lire le nom de ce fichier ou de ce dossier.",
            "Impossibile leggere il nome di questo file o di questa cartella.",
            "De naam van dit bestand of deze map kan niet worden gelezen.",
            "Nie można odczytać nazwy tego pliku lub folderu.",
            "Não foi possível ler o nome deste arquivo ou pasta.",
            "Не удалось прочитать имя этого файла или папки.",
            "Bu dosyanın veya klasörün adı okunamıyor.",
        ],
    ),
    (
        "Only the folder of the server on this computer can be chosen here.",
        [
            "Hier kann nur der Ordner des Servers auf diesem Computer ausgewählt werden.",
            "Εδώ μπορείτε να επιλέξετε μόνο τον φάκελο του διακομιστή σε αυτόν τον υπολογιστή.",
            "Aquí solo se puede elegir la carpeta del servidor de este equipo.",
            "Seul le dossier du serveur de cet ordinateur peut être choisi ici.",
            "Qui puoi scegliere solo la cartella del server su questo computer.",
            "Hier kun je alleen de map van de server op deze computer kiezen.",
            "Tutaj można wybrać tylko folder serwera na tym komputerze.",
            "Aqui só é possível escolher a pasta do servidor deste computador.",
            "Здесь можно выбрать только папку сервера на этом компьютере.",
            "Burada yalnızca bu bilgisayardaki sunucunun klasörü seçilebilir.",
        ],
    ),
    (
        "Some files of the app are missing. Install it again.",
        [
            "Einige Dateien der App fehlen. Installieren Sie die App erneut.",
            "Λείπουν ορισμένα αρχεία της εφαρμογής. Εγκαταστήστε την ξανά.",
            "Faltan algunos archivos de la aplicación. Instálela de nuevo.",
            "Certains fichiers de l’application sont manquants. Réinstallez-la.",
            "Mancano alcuni file dell’app. Installala di nuovo.",
            "Sommige bestanden van de app ontbreken. Installeer de app opnieuw.",
            "Brakuje niektórych plików aplikacji. Należy zainstalować ją ponownie.",
            "Alguns arquivos do aplicativo estão faltando. Instale-o novamente.",
            "Некоторые файлы приложения отсутствуют. Установите его заново.",
            "Uygulamanın bazı dosyaları eksik. Uygulamayı yeniden yükleyin.",
        ],
    ),
    (
        "The app could not show its interface. Try again? If you cancel, the app closes.",
        [
            "Die App konnte ihre Oberfläche nicht anzeigen. Erneut versuchen? Wenn Sie abbrechen, wird die App geschlossen.",
            "Η εφαρμογή δεν μπόρεσε να εμφανίσει τη διεπαφή της. Να γίνει νέα προσπάθεια; Αν ακυρώσετε, η εφαρμογή θα κλείσει.",
            "La aplicación no pudo mostrar su interfaz. ¿Desea volver a intentarlo? Si cancela, la aplicación se cerrará.",
            "L’application n’a pas pu afficher son interface. Réessayer ? Si vous annulez, l’application se fermera.",
            "L’app non è riuscita a mostrare l’interfaccia. Vuoi riprovare? Se annulli, l’app si chiude.",
            "De app kon de interface niet weergeven. Opnieuw proberen? Als je annuleert, wordt de app gesloten.",
            "Aplikacja nie mogła wyświetlić interfejsu. Spróbować ponownie? Anulowanie zamknie aplikację.",
            "O aplicativo não conseguiu exibir a interface. Tentar novamente? Se você cancelar, o aplicativo será fechado.",
            "Приложению не удалось показать интерфейс. Повторить попытку? При отмене приложение закроется.",
            "Uygulama arayüzünü gösteremedi. Yeniden denensin mi? İptal ederseniz uygulama kapanır.",
        ],
    ),
    (
        "The streaming server does not work. Start it again? Without it, torrents and some other videos do not play.",
        [
            "Der Streaming-Server funktioniert nicht. Erneut starten? Ohne ihn werden Torrents und einige andere Videos nicht abgespielt.",
            "Ο διακομιστής ροής δεν λειτουργεί. Να γίνει επανεκκίνηση; Χωρίς αυτόν, τα torrent και ορισμένα άλλα βίντεο δεν αναπαράγονται.",
            "El servidor de transmisión no funciona. ¿Desea iniciarlo de nuevo? Sin él, los torrents y algunos otros vídeos no se reproducen.",
            "Le serveur de diffusion en continu ne fonctionne pas. Le redémarrer ? Sans lui, les torrents et certaines autres vidéos ne peuvent pas être lus.",
            "Il server di streaming non funziona. Vuoi riavviarlo? Senza il server, i torrent e alcuni altri video non vengono riprodotti.",
            "De streamingserver werkt niet. Opnieuw starten? Zonder de server worden torrents en sommige andere video’s niet afgespeeld.",
            "Serwer streamingowy nie działa. Uruchomić go ponownie? Bez niego torrenty i niektóre inne filmy nie będą odtwarzane.",
            "O servidor de streaming não está funcionando. Iniciar novamente? Sem ele, torrents e alguns outros vídeos não são reproduzidos.",
            "Стриминговый сервер не работает. Запустить его снова? Без него торренты и некоторые другие видео не воспроизводятся.",
            "Yayın akışı sunucusu çalışmıyor. Yeniden başlatılsın mı? Sunucu olmadan torrentler ve bazı diğer videolar oynatılamaz.",
        ],
    ),
    (
        "Choose a folder of your cloud",
        [
            "Einen Ordner Ihrer Cloud auswählen",
            "Επιλέξτε έναν φάκελο του cloud σας",
            "Elija una carpeta de su nube",
            "Choisissez un dossier de votre cloud",
            "Scegli una cartella del tuo cloud",
            "Kies een map van uw cloud",
            "Wybór folderu w chmurze",
            "Escolha uma pasta da sua nuvem",
            "Выберите папку в своём облаке",
            "Bulutunuzdaki bir klasörü seçin",
        ],
    ),
    (
        "Choose the cache folder",
        [
            "Cache-Ordner auswählen",
            "Επιλέξτε τον φάκελο της προσωρινής μνήμης",
            "Elija la carpeta de caché",
            "Choisissez le dossier du cache",
            "Scegli la cartella della cache",
            "Kies de cachemap",
            "Wybór folderu pamięci podręcznej",
            "Escolha a pasta de cache",
            "Выберите папку кеша",
            "Önbellek klasörünü seçin",
        ],
    ),
    (
        "Choose the mpv configuration file",
        [
            "mpv-Konfigurationsdatei auswählen",
            "Επιλέξτε το αρχείο ρυθμίσεων του mpv",
            "Elija el archivo de configuración de mpv",
            "Choisissez le fichier de configuration de mpv",
            "Scegli il file di configurazione di mpv",
            "Kies het mpv-configuratiebestand",
            "Wybór pliku konfiguracyjnego mpv",
            "Escolha o arquivo de configuração do mpv",
            "Выберите файл конфигурации mpv",
            "mpv yapılandırma dosyasını seçin",
        ],
    ),
    (
        "This link leaves the app. Open it in your browser?",
        [
            "Dieser Link führt aus der App heraus. Im Browser öffnen?",
            "Αυτός ο σύνδεσμος οδηγεί εκτός της εφαρμογής. Να ανοίξει στο πρόγραμμα περιήγησης;",
            "Este enlace lleva fuera de la aplicación. ¿Desea abrirlo en el navegador?",
            "Ce lien mène hors de l’application. L’ouvrir dans votre navigateur ?",
            "Questo link porta fuori dall’app. Vuoi aprirlo nel browser?",
            "Deze link leidt buiten de app. Openen in je browser?",
            "Ten link prowadzi poza aplikację. Otworzyć go w przeglądarce?",
            "Este link leva para fora do aplicativo. Abrir no navegador?",
            "Эта ссылка ведёт за пределы приложения. Открыть её в браузере?",
            "Bu bağlantı uygulamanın dışına yönlendiriyor. Tarayıcınızda açılsın mı?",
        ],
    ),
    (
        "{name} was not found on this computer. Install it and try again.",
        [
            "{name} wurde auf diesem Computer nicht gefunden. Installieren Sie das Programm und versuchen Sie es erneut.",
            "Το {name} δεν βρέθηκε σε αυτόν τον υπολογιστή. Εγκαταστήστε το και δοκιμάστε ξανά.",
            "No se encontró {name} en este equipo. Instálelo y vuelva a intentarlo.",
            "{name} est introuvable sur cet ordinateur. Installez-le, puis réessayez.",
            "{name} non è stato trovato su questo computer. Installalo e riprova.",
            "{name} is niet gevonden op deze computer. Installeer het programma en probeer het opnieuw.",
            "Nie znaleziono programu {name} na tym komputerze. Należy go zainstalować i spróbować ponownie.",
            "{name} não foi encontrado neste computador. Instale-o e tente novamente.",
            "{name} не найден на этом компьютере. Установите его и повторите попытку.",
            "{name} bu bilgisayarda bulunamadı. Yükleyip yeniden deneyin.",
        ],
    ),
    (
        "This link is not valid.",
        [
            "Dieser Link ist ungültig.",
            "Αυτός ο σύνδεσμος δεν είναι έγκυρος.",
            "Este enlace no es válido.",
            "Ce lien n’est pas valide.",
            "Questo link non è valido.",
            "Deze link is ongeldig.",
            "Ten link jest nieprawidłowy.",
            "Este link não é válido.",
            "Эта ссылка недействительна.",
            "Bu bağlantı geçerli değil.",
        ],
    ),
    (
        "The torrent file cannot be read.",
        [
            "Die Torrent-Datei kann nicht gelesen werden.",
            "Δεν είναι δυνατή η ανάγνωση του αρχείου torrent.",
            "No se puede leer el archivo torrent.",
            "Impossible de lire le fichier torrent.",
            "Impossibile leggere il file torrent.",
            "Het torrentbestand kan niet worden gelezen.",
            "Nie można odczytać pliku torrent.",
            "Não foi possível ler o arquivo torrent.",
            "Не удалось прочитать торрент-файл.",
            "Torrent dosyası okunamıyor.",
        ],
    ),
    (
        "A torrent file must be between 1 byte and 16 MiB.",
        [
            "Eine Torrent-Datei muss zwischen 1 Byte und 16 MiB groß sein.",
            "Ένα αρχείο torrent πρέπει να έχει μέγεθος από 1 byte έως 16 MiB.",
            "Un archivo torrent debe tener un tamaño de entre 1 byte y 16 MiB.",
            "Un fichier torrent doit faire entre 1 octet et 16 Mio.",
            "Un file torrent deve avere una dimensione compresa tra 1 byte e 16 MiB.",
            "Een torrentbestand moet tussen de 1 byte en 16 MiB groot zijn.",
            "Plik torrent musi mieć rozmiar od 1 bajta do 16 MiB.",
            "Um arquivo torrent deve ter entre 1 byte e 16 MiB.",
            "Размер торрент-файла должен быть от 1 байта до 16 МиБ.",
            "Torrent dosyasının boyutu 1 bayt ile 16 MiB arasında olmalıdır.",
        ],
    ),
    (
        "The app cannot open this kind of link.",
        [
            "Die App kann diese Art von Link nicht öffnen.",
            "Η εφαρμογή δεν μπορεί να ανοίξει αυτό το είδος συνδέσμου.",
            "La aplicación no puede abrir este tipo de enlace.",
            "L’application ne peut pas ouvrir ce type de lien.",
            "L’app non può aprire questo tipo di link.",
            "De app kan dit soort links niet openen.",
            "Aplikacja nie może otworzyć tego rodzaju linku.",
            "O aplicativo não consegue abrir esse tipo de link.",
            "Приложение не может открыть ссылку такого типа.",
            "Uygulama bu tür bağlantıları açamaz.",
        ],
    ),
    (
        "Only torrent files can be opened this way.",
        [
            "Auf diese Weise können nur Torrent-Dateien geöffnet werden.",
            "Με αυτόν τον τρόπο ανοίγουν μόνο αρχεία torrent.",
            "De esta forma solo se pueden abrir archivos torrent.",
            "Seuls les fichiers torrent peuvent être ouverts de cette façon.",
            "In questo modo si possono aprire solo file torrent.",
            "Op deze manier kunnen alleen torrentbestanden worden geopend.",
            "W ten sposób można otwierać tylko pliki torrent.",
            "Somente arquivos torrent podem ser abertos dessa forma.",
            "Таким способом можно открывать только торрент-файлы.",
            "Bu şekilde yalnızca torrent dosyaları açılabilir.",
        ],
    ),
    (
        "The app could not start. Install it again.",
        [
            "Die App konnte nicht starten. Installieren Sie sie erneut.",
            "Η εφαρμογή δεν μπόρεσε να ξεκινήσει. Εγκαταστήστε την ξανά.",
            "La aplicación no pudo iniciarse. Instálela de nuevo.",
            "L’application n’a pas pu démarrer. Réinstallez-la.",
            "L’app non è riuscita ad avviarsi. Installala di nuovo.",
            "De app kon niet starten. Installeer de app opnieuw.",
            "Nie udało się uruchomić aplikacji. Należy zainstalować ją ponownie.",
            "O aplicativo não conseguiu iniciar. Instale-o novamente.",
            "Не удалось запустить приложение. Установите его заново.",
            "Uygulama başlatılamadı. Yeniden yükleyin.",
        ],
    ),
    (
        "The app is open already, and it does not answer. Close it, then open it again.",
        [
            "Die App ist bereits geöffnet und reagiert nicht. Schließen Sie sie und öffnen Sie sie dann erneut.",
            "Η εφαρμογή είναι ήδη ανοιχτή και δεν ανταποκρίνεται. Κλείστε την και ανοίξτε την ξανά.",
            "La aplicación ya está abierta y no responde. Ciérrela y vuelva a abrirla.",
            "L’application est déjà ouverte et ne répond pas. Fermez-la, puis rouvrez-la.",
            "L’app è già aperta e non risponde. Chiudila, poi riaprila.",
            "De app is al geopend en reageert niet. Sluit de app en open deze opnieuw.",
            "Aplikacja jest już otwarta i nie odpowiada. Należy ją zamknąć i otworzyć ponownie.",
            "O aplicativo já está aberto e não responde. Feche-o e abra-o novamente.",
            "Приложение уже открыто и не отвечает. Закройте его и откройте снова.",
            "Uygulama zaten açık ve yanıt vermiyor. Kapatıp yeniden açın.",
        ],
    ),
    (
        "The app needs Microsoft Edge WebView2, and could not start it. Install \"WebView2 Runtime\" from Microsoft, then open the app again.",
        [
            "Die App benötigt Microsoft Edge WebView2 und konnte es nicht starten. Installieren Sie „WebView2 Runtime“ von Microsoft und öffnen Sie die App dann erneut.",
            "Η εφαρμογή χρειάζεται το Microsoft Edge WebView2 και δεν μπόρεσε να το εκκινήσει. Εγκαταστήστε το «WebView2 Runtime» από τη Microsoft και ανοίξτε ξανά την εφαρμογή.",
            "La aplicación necesita Microsoft Edge WebView2 y no pudo iniciarlo. Instale «WebView2 Runtime» de Microsoft y vuelva a abrir la aplicación.",
            "L’application a besoin de Microsoft Edge WebView2 et n’a pas pu le démarrer. Installez « WebView2 Runtime » de Microsoft, puis rouvrez l’application.",
            "L’app ha bisogno di Microsoft Edge WebView2 e non è riuscita ad avviarlo. Installa «WebView2 Runtime» di Microsoft, poi riapri l’app.",
            "De app heeft Microsoft Edge WebView2 nodig en kon het niet starten. Installeer ‘WebView2 Runtime’ van Microsoft en open de app daarna opnieuw.",
            "Aplikacja wymaga Microsoft Edge WebView2 i nie mogła go uruchomić. Należy zainstalować „WebView2 Runtime” firmy Microsoft, a następnie ponownie otworzyć aplikację.",
            "O aplicativo precisa do Microsoft Edge WebView2 e não conseguiu iniciá-lo. Instale o “WebView2 Runtime” da Microsoft e abra o aplicativo novamente.",
            "Приложению нужен Microsoft Edge WebView2, но запустить его не удалось. Установите «WebView2 Runtime» от Microsoft и снова откройте приложение.",
            "Uygulama için Microsoft Edge WebView2 gerekiyor ve başlatılamadı. Microsoft’tan “WebView2 Runtime” yükleyin, ardından uygulamayı yeniden açın.",
        ],
    ),
];

#[cfg(test)]
mod tests {
    use super::{LANGUAGES, WORDS};
    use std::{collections::BTreeSet, fs, path::Path};

    /// The English of every call of `text` in a source: the first words between its brackets.
    fn calls(source: &str) -> Vec<String> {
        source
            .match_indices("text(")
            .filter(|(at, _)| {
                // `set_text(` and the like are other functions.
                !source[..*at]
                    .chars()
                    .next_back()
                    .is_some_and(|before| before.is_alphanumeric() || before == '_')
            })
            .filter_map(|(at, call)| {
                let written = source[at + call.len()..].trim_start();
                // A call that this test cannot read would lose its words without anybody knowing.
                assert!(
                    !written.starts_with("r\"") && !written.starts_with("r#"),
                    "write the English of a call of text as a plain string"
                );
                let mut letters = written.strip_prefix('"')?.chars();
                let mut english = String::new();
                loop {
                    match letters.next()? {
                        '"' => return Some(english),
                        '\\' => match letters.next()? {
                            kept @ ('"' | '\\') => english.push(kept),
                            other => panic!("the test cannot read \\{} in a call of text", other),
                        },
                        letter => english.push(letter),
                    }
                }
            })
            .collect()
    }

    fn calls_under(folder: &Path, found: &mut BTreeSet<String>) {
        for entry in fs::read_dir(folder).expect("the folder of the source") {
            let path = entry.expect("a file of the source").path();
            // The words themselves, and the calls that their tests write.
            if path.file_stem().is_some_and(|name| name == "texts") {
                continue;
            }
            if path.is_dir() {
                calls_under(&path, found);
            } else if path.extension().is_some_and(|extension| extension == "rs") {
                found.extend(calls(&fs::read_to_string(&path).expect("a source file")));
            }
        }
    }

    #[test]
    fn reads_the_english_of_a_call() {
        let source = r#"
            rename(item, text("&Quit", "x"));
            let message = text(
                "Install \"this\" again.",
                "x",
            );
            window.set_text("Not ours");
            let lossy = text(&data);
        "#;
        assert_eq!(calls(source), ["&Quit", "Install \"this\" again."]);
    }

    #[test]
    fn has_a_row_for_every_call_and_no_other() {
        let mut found = BTreeSet::new();
        calls_under(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("src"),
            &mut found,
        );
        let rows: BTreeSet<String> = WORDS
            .iter()
            .map(|(english, _)| english.to_string())
            .collect();
        assert_eq!(rows.len(), WORDS.len(), "a row stands twice");
        assert_eq!(found, rows);
    }

    #[test]
    fn has_words_in_every_language() {
        for (english, words) in WORDS {
            for (language, translated) in LANGUAGES.iter().zip(words) {
                assert!(!translated.trim().is_empty(), "{}: {}", language, english);
                assert_ne!(translated, english, "{language}: {english}");
                assert_eq!(
                    translated.contains("{name}"),
                    english.contains("{name}"),
                    "{language}: {english}"
                );
                // A menu of Windows reads `&` as an order to underline the next letter.
                assert!(!translated.contains('&'), "{}: {}", language, english);
            }
        }
    }
}
