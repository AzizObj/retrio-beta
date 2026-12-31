// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        ACCOUNT_CONNECT: 'Connect',
        ACCOUNT_CONNECTING: 'Connecting…',
        ACCOUNT_CODE: 'Your code: {{code}}',
        ACCOUNT_CANCEL: 'Cancel',
        ACCOUNT_LEAVE: 'Disconnect',
    },
    'ar-AR': {
        ACCOUNT_CONNECT: 'ربط الحساب',
        ACCOUNT_CONNECTING: 'يجري الربط…',
        ACCOUNT_CODE: 'رمزك: {{code}}',
        ACCOUNT_CANCEL: 'إلغاء',
        ACCOUNT_LEAVE: 'فك الربط',
    },
};

export default translations;
