// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        SYNC: 'Sync between your devices',
        SYNC_DESC: 'Choose a folder in OneDrive, Google Drive or Dropbox. The places where you stopped, your profiles, themes and settings go there locked, and only your devices can read them.',
        SYNC_CHOOSE: 'Choose a folder…',
        SYNC_CHOOSE_AGAIN: 'Choose again…',
        SYNC_JOIN_DESC: 'Another device syncs in this folder. Type the code that it shows here in its settings.',
        SYNC_JOIN: 'Connect',
        SYNC_CODE: 'Code of the other device',
        SYNC_CODE_WRONG: 'This code does not open the folder. Look at it again on the other device.',
        SYNC_ON: 'On, in {{folder}}. Changes from your other devices come in when the app opens.',
        SYNC_CODE_IS: 'Your code is {{code}}. Type it on your other devices, and keep it somewhere safe.',
        SYNC_SHOW_CODE: 'Show the code',
        SYNC_COPY_CODE: 'Copy the code',
        SYNC_COPIED: 'The code was copied',
        SYNC_STOP: 'Turn off',
        SYNC_NO_FOLDER: 'The folder {{folder}} is not there now. Your changes wait on this device.',
        SYNC_NO_CODE: 'The code of this device does not open the folder {{folder}}. Choose it again and type the code.',
        SYNC_NO_SERVER: 'The sync server does not answer now. The app tries again by itself, and everything is saved on this device.',
        SYNC_ERROR: 'The sync could not be turned on.',
    },
    'ar-AR': {
        SYNC: 'المزامنة بين أجهزتك',
        SYNC_DESC: 'اختر مجلدًا في OneDrive أو Google Drive أو Dropbox. تُحفظ فيه الأماكن التي توقفت عندها وملفاتك الشخصية وثيماتك وإعداداتك مقفلة، ولا يقرؤها إلا أجهزتك.',
        SYNC_CHOOSE: 'اختر مجلدًا…',
        SYNC_CHOOSE_AGAIN: 'اختر من جديد…',
        SYNC_JOIN_DESC: 'جهاز آخر يستخدم هذا المجلد. اكتب الرمز الذي يظهر هنا في إعداداته.',
        SYNC_JOIN: 'ربط',
        SYNC_CODE: 'رمز الجهاز الآخر',
        SYNC_CODE_WRONG: 'هذا الرمز لا يفتح المجلد. تأكد منه في الجهاز الآخر.',
        SYNC_ON: 'تعمل في {{folder}}. تصل تغييرات أجهزتك الأخرى عند فتح التطبيق.',
        SYNC_CODE_IS: 'رمزك هو {{code}}. اكتبه في أجهزتك الأخرى، واحفظه في مكان آمن.',
        SYNC_SHOW_CODE: 'إظهار الرمز',
        SYNC_COPY_CODE: 'نسخ الرمز',
        SYNC_COPIED: 'تم نسخ الرمز',
        SYNC_STOP: 'إيقاف',
        SYNC_NO_FOLDER: 'المجلد {{folder}} غير موجود الآن. تبقى تغييراتك في هذا الجهاز حتى يعود.',
        SYNC_NO_CODE: 'رمز هذا الجهاز لا يفتح المجلد {{folder}}. اختره من جديد واكتب الرمز.',
        SYNC_NO_SERVER: 'لا يرد خادم المزامنة الآن. يحاول التطبيق مرة أخرى وحده، وكل شيء محفوظ على هذا الجهاز.',
        SYNC_ERROR: 'تعذّر تشغيل المزامنة.',
    },
};

export default translations;
