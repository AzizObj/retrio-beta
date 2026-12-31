// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        SOURCE_CHOICE: 'The play button',
        SOURCE_CHOICE_DESC: 'How it chooses a source for something new. What you have already started goes on with its own source.',
        SOURCE_ORDER: 'Choose first',
        SOURCE_ORDER_QUALITY: 'The best quality',
        SOURCE_ORDER_READY: 'What starts at once',
        SOURCE_ORDER_ADDONS: 'The order of my addons',
        SOURCE_QUALITY_LIMIT: 'Highest quality',
        SOURCE_SIZE_LIMIT: 'Largest file',
        SOURCE_NO_LIMIT: 'No limit',
    },
    'ar-AR': {
        SOURCE_CHOICE: 'زر التشغيل',
        SOURCE_CHOICE_DESC: 'كيف يختار مصدرًا لعمل جديد. ما بدأت مشاهدته يكمل من مصدره نفسه.',
        SOURCE_ORDER: 'يختار أولًا',
        SOURCE_ORDER_QUALITY: 'أفضل جودة',
        SOURCE_ORDER_READY: 'ما يبدأ فورًا',
        SOURCE_ORDER_ADDONS: 'ترتيب إضافاتي',
        SOURCE_QUALITY_LIMIT: 'أعلى جودة',
        SOURCE_SIZE_LIMIT: 'أكبر حجم للملف',
        SOURCE_NO_LIMIT: 'بلا حد',
    },
};

export default translations;
