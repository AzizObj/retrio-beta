// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        CUSTOM_AVATAR: 'Profile picture',
        CUSTOM_AVATAR_DESC: 'Shown on this device only',
        CUSTOM_AVATAR_CHOOSE: 'Choose picture…',
        CUSTOM_AVATAR_REMOVE: 'Remove',
        CUSTOM_AVATAR_ERROR: 'This picture cannot be used. Try a JPG, PNG or WebP file.',
    },
    'ar-AR': {
        CUSTOM_AVATAR: 'صورة الملف الشخصي',
        CUSTOM_AVATAR_DESC: 'تظهر على هذا الجهاز فقط',
        CUSTOM_AVATAR_CHOOSE: 'اختيار صورة…',
        CUSTOM_AVATAR_REMOVE: 'إزالة',
        CUSTOM_AVATAR_ERROR: 'تعذّر استخدام هذه الصورة. جرّب ملف JPG أو PNG أو WebP.',
    },
};

export default translations;
