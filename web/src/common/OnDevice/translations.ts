// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        LEAVE_ACCOUNT: 'Use this app without an account',
        LEAVE_ACCOUNT_DESC: 'Your library, add-ons, history and settings stay on this device, and Stremio signs out here. Your account stays as it is.',
        LEAVE_ACCOUNT_BUTTON: 'Keep it on this device',
        LEAVE_ACCOUNT_CONSEQUENCE: 'What you watch here will not reach your other devices or a Trakt link of your account. If you sign in again, the library of the account takes the place of this one.',
        LEAVE_ACCOUNT_PROFILE: 'Only the profile that is open now moves.',
    },
    'ar-AR': {
        LEAVE_ACCOUNT: 'استخدام التطبيق بدون حساب',
        LEAVE_ACCOUNT_DESC: 'تبقى مكتبتك وإضافاتك وسجلك وإعداداتك على هذا الجهاز، ويُسجَّل خروجك من Stremio هنا. ويبقى حسابك كما هو.',
        LEAVE_ACCOUNT_BUTTON: 'الاحتفاظ بها على هذا الجهاز',
        LEAVE_ACCOUNT_CONSEQUENCE: 'لن يصل ما تشاهده هنا إلى أجهزتك الأخرى ولا إلى حساب Trakt المرتبط بحسابك. وإذا سجّلت الدخول مرة أخرى، تحل مكتبة الحساب محل هذه المكتبة.',
        LEAVE_ACCOUNT_PROFILE: 'يُنقل الملف الشخصي المفتوح الآن فقط.',
    },
};

export default translations;
