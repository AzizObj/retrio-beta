// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        TRAKT_DESC: 'What you watch goes onto the list of your Trakt account by itself.',
        TRAKT_ON: 'Connected as {{name}}. What you watch goes there by itself.',
        TRAKT_ON_PLAIN: 'Connected. What you watch goes there by itself.',
        TRAKT_WAITING: 'Connected. Still to be sent: {{number}}',
        TRAKT_AGAIN: 'Trakt wants you to connect again. What you watched since then is kept, and goes there after that.',
        TRAKT_OLD: 'Connected through your Stremio account. Disconnect it to connect Trakt directly.',
        TRAKT_TYPE: 'Type this code on Trakt’s page. This screen goes on by itself.',
        TRAKT_OPEN: 'Copy the code and open Trakt',
        TRAKT_OFFLINE: 'Trakt did not answer. Try again in a minute.',
        TRAKT_CONNECTED: 'Trakt is connected',
    },
    'ar-AR': {
        TRAKT_DESC: 'يُسجَّل ما تشاهده في حسابك على Trakt تلقائيًا.',
        TRAKT_ON: 'مرتبط بحساب {{name}}، ويُسجَّل فيه ما تشاهده تلقائيًا.',
        TRAKT_ON_PLAIN: 'الحساب مرتبط، ويُسجَّل فيه ما تشاهده تلقائيًا.',
        TRAKT_WAITING: 'الحساب مرتبط. بانتظار الإرسال: {{number}}',
        TRAKT_AGAIN: 'يطلب Trakt ربط الحساب من جديد. ما شاهدته بعد ذلك محفوظ، وسيُرسل بعد الربط.',
        TRAKT_OLD: 'مرتبط عن طريق حساب Stremio. افصله لتربط Trakt مباشرة.',
        TRAKT_TYPE: 'اكتب هذا الرمز في صفحة Trakt، وستكمل هذه الشاشة وحدها.',
        TRAKT_OPEN: 'نسخ الرمز وفتح Trakt',
        TRAKT_OFFLINE: 'لم يستجب Trakt. حاول مرة أخرى بعد دقيقة.',
        TRAKT_CONNECTED: 'تم ربط Trakt',
    },
};

export default translations;
