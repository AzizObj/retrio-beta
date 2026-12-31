// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        UPSCALER: 'Anime upscaler',
        UPSCALER_OFF: 'Off',
        UPSCALER_NATURAL: 'Natural',
        UPSCALER_NATURAL_HINT: 'Sharper and true to the drawing',
        UPSCALER_BOLD: 'Bold lines',
        UPSCALER_BOLD_HINT: 'Darker and stronger outlines',
        UPSCALER_EVERY_ANIME: 'Your choice is used for every anime.',
        UPSCALER_THIS_VIDEO: 'Not an animation. A choice here is only for this video.',
        UPSCALER_PREPARING: 'Getting ready, only the first time',
        UPSCALER_ACTIVE: '{{from}}p to {{to}}p',
        UPSCALER_RESTORING: 'Lines restored at {{from}}p',
        UPSCALER_LIGHTER: '{{from}}p to {{to}}p, lighter to stay smooth',
        UPSCALER_FITS: 'The video is already as sharp as the window',
        UPSCALER_SLOW: 'The graphics card cannot keep up, so it is off',
        UPSCALER_FAILED: 'It could not start on this computer, so it is off',
        UPSCALER_COMPARE: 'Hold to see the original',
        UPSCALER_ORIGINAL: 'This is the original',
    },
    'ar-AR': {
        UPSCALER: 'تحسين جودة الأنمي',
        UPSCALER_OFF: 'إيقاف',
        UPSCALER_NATURAL: 'طبيعي',
        UPSCALER_NATURAL_HINT: 'أوضح وقريب من الرسم الأصلي',
        UPSCALER_BOLD: 'خطوط بارزة',
        UPSCALER_BOLD_HINT: 'حدود أغمق وأقوى',
        UPSCALER_EVERY_ANIME: 'اختيارك يُطبَّق على كل أنمي تشاهده.',
        UPSCALER_THIS_VIDEO: 'ليس رسومًا متحركة. الاختيار هنا لهذا الفيديو فقط.',
        UPSCALER_PREPARING: 'يجري التجهيز، لأول مرة فقط',
        UPSCALER_ACTIVE: 'من {{from}}p إلى {{to}}p',
        UPSCALER_RESTORING: 'تحسين الخطوط بجودة {{from}}p',
        UPSCALER_LIGHTER: 'من {{from}}p إلى {{to}}p، بوضع أخف حتى يبقى الفيديو سلسًا',
        UPSCALER_FITS: 'جودة الفيديو تكفي لحجم النافذة',
        UPSCALER_SLOW: 'بطاقة الرسومات لا تكفي لهذا الفيديو، فتوقف التحسين',
        UPSCALER_FAILED: 'تعذّر تشغيل التحسين على هذا الجهاز، فبقي متوقفًا',
        UPSCALER_COMPARE: 'اضغط مطولًا لرؤية الأصل',
        UPSCALER_ORIGINAL: 'هذا هو الأصل',
    },
};

export default translations;
