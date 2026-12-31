// Copyright (C) 2026 The Noir Authors

// TMDB asks for the sentence about itself, word for word in English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        FILMS: 'Films and series from TMDB',
        FILMS_DESC: 'Lists, pictures and descriptions in your language. Paste your free TMDB key: it stays on this device.',
        FILMS_NEED_KEY: 'Films and series need a TMDB key',
        FILMS_NEED_KEY_TEXT: 'It is free. Paste it once in the settings, and they all show up.',
        FILMS_ADD_KEY: 'Add the key',
        FILMS_NOT_LOADED: 'Films could not be loaded',
        FILMS_NO_ANSWER: 'Films could not be searched',
        FILMS_NO_ANSWER_TEXT: 'TMDB may be busy, or your internet may be down.',
        FILMS_CLOCK: 'The clock of this computer is wrong',
        FILMS_CLOCK_TEXT: 'No site can be reached safely until it is right. Set the date and time in Windows, and try again.',
        FILMS_CONNECTED: 'On. This product uses the TMDB API but is not endorsed or certified by TMDB.',
        FILMS_KEY_STOPPED: 'TMDB refused your key',
        FILMS_REFUSED: 'TMDB refused this key. Remove it and paste the key again.',
        FILMS_KEY: 'TMDB key',
        FILMS_KEY_REFUSED: 'TMDB does not know this key. Copy it again from TMDB.',
        FILMS_OFFLINE: 'TMDB did not answer. Try again in a minute.',
        FILMS_SAVED: 'Films and series come from TMDB now',
        FILMS_OWN_NAMES: 'Film names in Arabic',
    },
    'ar-AR': {
        FILMS: 'الأفلام والمسلسلات من TMDB',
        FILMS_DESC: 'القوائم والصور والأوصاف بلغتك. ألصق مفتاحك المجاني من TMDB، ويبقى المفتاح على هذا الجهاز فقط.',
        FILMS_NEED_KEY: 'الأفلام والمسلسلات تحتاج مفتاح TMDB',
        FILMS_NEED_KEY_TEXT: 'المفتاح مجاني. ألصقه مرة واحدة في الإعدادات وتظهر كلها.',
        FILMS_ADD_KEY: 'إضافة المفتاح',
        FILMS_NOT_LOADED: 'تعذّر تحميل الأفلام',
        FILMS_NO_ANSWER: 'تعذّر البحث في الأفلام',
        FILMS_NO_ANSWER_TEXT: 'قد يكون TMDB مشغولًا، أو الإنترنت منقطعًا.',
        FILMS_CLOCK: 'ساعة هذا الجهاز غير صحيحة',
        FILMS_CLOCK_TEXT: 'لا يمكن الاتصال بأي موقع بأمان قبل ضبطها. اضبط التاريخ والوقت في Windows، ثم حاول مجددًا.',
        FILMS_CONNECTED: 'تعمل الآن. يستخدم هذا التطبيق بيانات TMDB، لكنه غير معتمد ولا مصدّق منها.',
        FILMS_KEY_STOPPED: 'رفض TMDB مفتاحك',
        FILMS_REFUSED: 'رفض TMDB هذا المفتاح. أزله ثم ألصق المفتاح من جديد.',
        FILMS_KEY: 'مفتاح TMDB',
        FILMS_KEY_REFUSED: 'لم يتعرّف TMDB على هذا المفتاح. انسخه من جديد من TMDB.',
        FILMS_OFFLINE: 'لم يستجب TMDB. حاول مرة أخرى بعد دقيقة.',
        FILMS_SAVED: 'صارت الأفلام والمسلسلات من TMDB',
        FILMS_OWN_NAMES: 'أسماء الأعمال بالعربية',
    },
};

export default translations;
