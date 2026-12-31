// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        BACKUP: 'Backup of this device',
        BACKUP_DESC: 'Your library, settings, themes, fonts, subtitle timings and the places where you stopped, in one file. It does not have your sign-in, your keys or your add-ons.',
        BACKUP_SAVE: 'Save a copy',
        BACKUP_RESTORE: 'Restore…',
        BACKUP_SAVED: 'Backup saved',
        BACKUP_SAVED_DESC: 'It is in your downloads folder.',
        BACKUP_RESTORED: 'Backup restored',
        BACKUP_RESTORED_DESC: 'The app opens again with it.',
        BACKUP_WRONG_FILE: 'This file is not a backup of this app.',
        BACKUP_SAVE_ERROR: 'The backup could not be saved.',
        BACKUP_RESTORE_ERROR: 'The backup could not be restored. Check the free space on your device.',
        BACKUP_NOT_RESTORED: 'The library was not restored',
        BACKUP_NOT_RESTORED_DESC: 'The app could not take in the library of the backup. The one you had is as it was.',
        BACKUP_OF_ACCOUNT: 'You are signed in, and the library of your account stays as it is. The rest of the backup is here.',
        CLEAR_DATA_COPY: 'A copy of your data goes to your downloads folder first.',
    },
    'ar-AR': {
        BACKUP: 'نسخة احتياطية من هذا الجهاز',
        BACKUP_DESC: 'مكتبتك وإعداداتك وثيماتك وخطوطك وتوقيتات الترجمة والأماكن التي توقفت عندها، في ملف واحد. لا يحتوي الملف على تسجيل دخولك ولا مفاتيحك ولا إضافاتك.',
        BACKUP_SAVE: 'حفظ نسخة',
        BACKUP_RESTORE: 'استعادة…',
        BACKUP_SAVED: 'تم حفظ النسخة الاحتياطية',
        BACKUP_SAVED_DESC: 'تجدها في مجلد التنزيلات.',
        BACKUP_RESTORED: 'تمت استعادة النسخة الاحتياطية',
        BACKUP_RESTORED_DESC: 'سيُفتح التطبيق بها من جديد.',
        BACKUP_WRONG_FILE: 'هذا الملف ليس نسخة احتياطية من هذا التطبيق.',
        BACKUP_SAVE_ERROR: 'تعذّر حفظ النسخة الاحتياطية.',
        BACKUP_RESTORE_ERROR: 'تعذّرت استعادة النسخة الاحتياطية. تحقق من المساحة المتوفرة في جهازك.',
        BACKUP_NOT_RESTORED: 'لم تُستعد المكتبة',
        BACKUP_NOT_RESTORED_DESC: 'لم يتمكن التطبيق من أخذ المكتبة من النسخة الاحتياطية. وبقيت مكتبتك كما كانت.',
        BACKUP_OF_ACCOUNT: 'أنت مسجّل الدخول، ومكتبة حسابك تبقى كما هي. واستُعيد باقي النسخة.',
        CLEAR_DATA_COPY: 'تُحفظ نسخة من بياناتك في مجلد التنزيلات أولًا.',
    },
};

export default translations;
