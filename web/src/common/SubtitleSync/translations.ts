// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        SUBTITLE_SYNC: 'Auto Sync',
        SUBTITLE_SYNC_HINT: 'Match the subtitles to the video',
        SUBTITLE_SYNC_RUNNING: 'Syncing',
        SUBTITLE_SYNC_SYNCED: 'Synced',
        SUBTITLE_SYNC_IN_SYNC: 'In sync',
        SUBTITLE_SYNC_NONE: 'No match',
        SUBTITLE_SYNC_CANCEL: 'Cancel syncing',
        SUBTITLE_SYNC_UNDO: 'Go back to the original timing',
        SUBTITLE_SYNC_DONE: 'Subtitles synced',
        SUBTITLE_SYNC_DONE_OFFSET: 'Timing moved by {{offset}}',
        SUBTITLE_SYNC_DONE_PARTS: 'Timing corrected in {{count}} parts of the video',
        SUBTITLE_SYNC_SWITCHED: 'This subtitle fits the video better',
        SUBTITLE_SYNC_ALREADY: 'The timing is already right',
        SUBTITLE_SYNC_NO_MATCH: 'This subtitle seems to be for another version. Try a different one.',
        SUBTITLE_SYNC_FAILED: 'The video or the subtitle could not be read. Try again.',
    },
    'ar-AR': {
        SUBTITLE_SYNC: 'ضبط تلقائي',
        SUBTITLE_SYNC_HINT: 'مطابقة توقيت الترجمة مع الفيديو',
        SUBTITLE_SYNC_RUNNING: 'يجري الضبط',
        SUBTITLE_SYNC_SYNCED: 'تم الضبط',
        SUBTITLE_SYNC_IN_SYNC: 'مضبوطة',
        SUBTITLE_SYNC_NONE: 'غير مناسبة',
        SUBTITLE_SYNC_CANCEL: 'إلغاء الضبط',
        SUBTITLE_SYNC_UNDO: 'الرجوع إلى التوقيت الأصلي',
        SUBTITLE_SYNC_DONE: 'تم ضبط الترجمة',
        SUBTITLE_SYNC_DONE_OFFSET: 'تغيّر التوقيت بمقدار {{offset}}',
        SUBTITLE_SYNC_DONE_PARTS: 'تم تصحيح التوقيت في أجزاء من الفيديو ({{count}})',
        SUBTITLE_SYNC_SWITCHED: 'هذه الترجمة أنسب للفيديو',
        SUBTITLE_SYNC_ALREADY: 'التوقيت مضبوط من الأساس',
        SUBTITLE_SYNC_NO_MATCH: 'يبدو أن هذه الترجمة لنسخة أخرى. جرّب ترجمة غيرها.',
        SUBTITLE_SYNC_FAILED: 'تعذّرت قراءة الفيديو أو الترجمة. حاول مرة أخرى.',
    },
};

export default translations;
