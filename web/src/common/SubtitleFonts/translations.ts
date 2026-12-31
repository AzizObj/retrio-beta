// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        SETTINGS_SUBTITLES_FONT: 'Subtitles font',
        SUBTITLES_FONT_IMPORT: 'Import font…',
        SUBTITLES_FONT_REMOVE: 'Remove “{{name}}”',
        SUBTITLES_FONT_IMPORTED: 'Font imported',
        SUBTITLES_FONT_REMOVED: 'Font removed',
        SUBTITLES_FONT_ERROR_UNSUPPORTED: 'This format is not supported. Choose a TTF or OTF file.',
        SUBTITLES_FONT_ERROR_TOOLARGE: 'The font is too large. The limit is 50 MB.',
        SUBTITLES_FONT_ERROR_INVALID: 'The font file is damaged or cannot be read.',
        SUBTITLES_FONT_ERROR_STORAGE: 'The change could not be saved. Check the free space on your device.',
    },
    'ar-AR': {
        SETTINGS_SUBTITLES_FONT: 'خط الترجمة',
        SUBTITLES_FONT_IMPORT: 'استيراد خط…',
        SUBTITLES_FONT_REMOVE: 'إزالة «{{name}}»',
        SUBTITLES_FONT_IMPORTED: 'تم استيراد الخط',
        SUBTITLES_FONT_REMOVED: 'تمت إزالة الخط',
        SUBTITLES_FONT_ERROR_UNSUPPORTED: 'هذه الصيغة غير مدعومة. اختر ملف TTF أو OTF.',
        SUBTITLES_FONT_ERROR_TOOLARGE: 'حجم الخط كبير. الحد الأقصى 50 ميجابايت.',
        SUBTITLES_FONT_ERROR_INVALID: 'ملف الخط تالف أو لا يمكن قراءته.',
        SUBTITLES_FONT_ERROR_STORAGE: 'تعذّر حفظ التغيير. تحقق من المساحة المتوفرة في جهازك.',
    },
};

export default translations;
