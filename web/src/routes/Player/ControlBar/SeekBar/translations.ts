// Copyright (C) 2026 The Noir Authors

// The names of the parts of a video that the seek bar marks. Other languages fall back to English.
const translations: Record<string, Record<string, string>> = {
    'en-US': {
        PLAYER_PART_INTRO: 'Intro',
        PLAYER_PART_CREDITS: 'Credits',
        PLAYER_PART_PREVIEW: 'Next time',
        PLAYER_PART_RECAP: 'Recap',
    },
    'ar-AR': {
        PLAYER_PART_INTRO: 'المقدمة',
        PLAYER_PART_CREDITS: 'شارة النهاية',
        PLAYER_PART_PREVIEW: 'لقطات الحلقة القادمة',
        PLAYER_PART_RECAP: 'ملخص ما سبق',
    },
};

export default translations;
