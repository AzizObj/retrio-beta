// Copyright (C) 2026 The Noir Authors

// Strings of this build that stremio-translations does not have. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        PLAYER_EXTRA_SYNC: 'Sync the subtitles automatically',
        PLAYER_EXTRA_SYNC_DESC: 'Listens to parts of the video and sets the timing of its subtitles. This uses extra data. The button in the player works either way.',
        PLAYER_EXTRA_PICTURES: 'Pictures on the seek bar',
        PLAYER_EXTRA_PICTURES_DESC: 'The app opens the video a second time to take them. This uses extra data.',
        PLAYER_EXTRA_SKIP: 'Skip intros and recaps automatically',
        PLAYER_EXTRA_SKIP_DESC: 'When the app knows where they are. A button takes you back.',
    },
    'ar-AR': {
        PLAYER_EXTRA_SYNC: 'ضبط توقيت الترجمة تلقائيًا',
        PLAYER_EXTRA_SYNC_DESC: 'يستمع إلى أجزاء من الفيديو ليضبط توقيت الترجمة، وهذا يستهلك بيانات إضافية. الزر في المشغل يعمل في الحالتين.',
        PLAYER_EXTRA_PICTURES: 'صور على شريط الوقت',
        PLAYER_EXTRA_PICTURES_DESC: 'يفتح التطبيق الفيديو مرة ثانية ليلتقطها، وهذا يستهلك بيانات إضافية.',
        PLAYER_EXTRA_SKIP: 'تخطي المقدمة والملخص تلقائيًا',
        PLAYER_EXTRA_SKIP_DESC: 'عندما يعرف التطبيق مكانهما. ويظهر زر للعودة إليهما.',
    },
};

export default translations;
