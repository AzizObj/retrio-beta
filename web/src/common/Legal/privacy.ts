// Copyright (C) 2026 The Noir Authors

import type { LegalText } from './types';

// Every sentence is something that the code does. Whoever changes what leaves the device changes it here too.
const privacy: LegalText = {
    'en-US': {
        title: 'Privacy',
        short: 'Retrio has no ads and counts nothing about you. Your library and your history stay on your device. This page names everything that leaves it, and when.',
        parts: [
            {
                title: 'What stays on your device',
                text: [
                    'Your library, what you watched and where you stopped, your settings, your add-ons and the films you downloaded.',
                    'Keys and connected accounts are locked with the key store of the system, so that other people who use the computer cannot read them.',
                    'The app writes a log to help find faults. It leaves out the addresses of your sources, and nobody gets it unless you copy it and send it yourself.',
                ],
            },
            {
                title: 'Films and series',
                text: [
                    'Lists, descriptions and pictures come from TMDB. It gets the titles you open, the words you search for and your internet address.',
                    'Where our own server asks TMDB for you, TMDB sees our server and not you. Our server writes down neither your address nor what you asked for.',
                    'The free films play from the Internet Archive, which sees your address and the film.',
                    'A trailer opens on YouTube.',
                    'Scores come from MDBList, with the key of the app or with yours. It gets the titles that you open and your internet address.',
                ],
            },
            {
                title: 'Add-ons',
                text: [
                    'Add-ons belong to other people. When you open a title, the app asks each of your add-ons for it, so they learn which title it is and see your address. They have their own rules for what they keep.',
                    'You choose your add-ons and can remove each of them at any time.',
                ],
            },
            {
                title: 'Torrents',
                text: [
                    'Only when you play a torrent, your computer joins the people who share it. They and the trackers see your address and what you share, and parts of the film are sent from your computer to others.',
                ],
            },
            {
                title: 'Services that you connect yourself',
                text: [
                    'Nothing goes to these services before you connect them, and it ends when you disconnect them.',
                    'Trakt gets what you watch, how far you are and when you finish.',
                    'Discord shows what you watch to the people who can see your profile there.',
                ],
            },
            {
                title: 'Bringing your library from another app',
                text: [
                    'Only when you ask for it, the app signs in to Stremio or Nuvio with what you type, reads your library and your add-ons, and signs out again. It keeps no password and changes nothing there.',
                    'To complete your library here, it asks TMDB or the list of Stremio about some of the titles, and each add-on about itself.',
                ],
            },
            {
                title: 'The same library on all your devices',
                text: [
                    'Only when you connect your devices, your library travels between them through a folder that you choose, such as one in OneDrive, or through our server where the app offers it. It is locked on your device before it leaves, and only your devices can read it.',
                    'Our server knows how big it is and when it was saved. It forgets a library that nobody opened for 400 days, and yours as soon as you delete it.',
                ],
            },
            {
                title: 'New versions',
                text: [
                    'The app asks our server whether there is a new version. It sends nothing about you or about what you watch.',
                ],
            },
            {
                title: 'Removing everything',
                text: [
                    'When you uninstall the app, it asks whether to remove everything it kept on the computer too.',
                    'What you sent to Trakt or to another service is in your account there, and you remove it there.',
                ],
            },
        ],
    },
    'ar-AR': {
        title: 'الخصوصية',
        short: 'لا إعلانات في Retrio، ولا يجمع أي إحصاءات عنك. مكتبتك وسجل مشاهدتك يبقيان على جهازك. وتذكر هذه الصفحة كل ما يخرج منه ومتى.',
        parts: [
            {
                title: 'ما يبقى على جهازك',
                text: [
                    'مكتبتك، وما شاهدته وأين توقفت، وإعداداتك وإضافاتك، والأفلام التي نزّلتها.',
                    'المفاتيح والحسابات المرتبطة مقفلة بمخزن المفاتيح في النظام، فلا يقرؤها غيرك ممن يستخدم الجهاز.',
                    'يكتب التطبيق سجلًا يساعد على اكتشاف الأعطال. لا يضم السجل عناوين مصادرك، ولا يصل إلى أحد إلا إذا نسخته وأرسلته بنفسك.',
                ],
            },
            {
                title: 'الأفلام والمسلسلات',
                text: [
                    'القوائم والأوصاف والصور من TMDB. تصله الأعمال التي تفتحها والكلمات التي تبحث عنها وعنوانك على الإنترنت.',
                    'حين يسأل خادمنا TMDB بدلًا منك، يرى TMDB خادمنا ولا يراك. ولا يسجّل خادمنا عنوانك ولا ما طلبته.',
                    'تعمل الأفلام المجانية من Internet Archive، ويرى عنوانك والفيلم.',
                    'تُفتح الإعلانات الدعائية في YouTube.',
                    'التقييمات من MDBList، بمفتاح التطبيق أو بمفتاحك. تصله الأعمال التي تفتحها وعنوانك على الإنترنت.',
                ],
            },
            {
                title: 'الإضافات',
                text: [
                    'الإضافات يملكها آخرون. عندما تفتح عملًا يسأل التطبيق كل إضافة لديك عنه، فتعرف العمل وترى عنوانك. ولكل إضافة قواعدها فيما تحتفظ به.',
                    'أنت من يختار الإضافات، ويمكنك إزالة أي منها في أي وقت.',
                ],
            },
            {
                title: 'التورنت',
                text: [
                    'عند تشغيل تورنت فقط، ينضم جهازك إلى من يتشاركونه. يرون هم وخوادم التتبع عنوانك وما تشاركه، وتُرسل أجزاء من الفيلم من جهازك إلى غيرك.',
                ],
            },
            {
                title: 'خدمات تربطها بنفسك',
                text: [
                    'لا يصل شيء إلى هذه الخدمات قبل أن تربطها، ويتوقف ذلك عندما تفك الربط.',
                    'يصل إلى Trakt ما تشاهده وأين وصلت ومتى انتهيت.',
                    'يعرض Discord ما تشاهده لمن يمكنه رؤية ملفك هناك.',
                ],
            },
            {
                title: 'نقل مكتبتك من تطبيق آخر',
                text: [
                    'عندما تطلب ذلك فقط، يدخل التطبيق إلى Stremio أو Nuvio بما تكتبه، ويقرأ مكتبتك وإضافاتك، ثم يخرج. لا يحتفظ بكلمة المرور، ولا يغيّر شيئًا هناك.',
                    'ولإكمال مكتبتك هنا، يسأل TMDB أو قائمة Stremio عن بعض الأعمال، ويسأل كل إضافة عن نفسها.',
                ],
            },
            {
                title: 'مكتبة واحدة على كل أجهزتك',
                text: [
                    'عندما تربط أجهزتك فقط، تنتقل مكتبتك بينها عبر مجلد تختاره، مثل مجلد في OneDrive، أو عبر خادمنا إن أتاحه التطبيق. تُقفل على جهازك قبل أن تخرج منه، ولا يقرؤها إلا أجهزتك.',
                    'يعرف خادمنا حجمها ووقت حفظها فقط. وينسى أي مكتبة لم يفتحها أحد مدة 400 يوم، وينسى مكتبتك فور حذفها.',
                ],
            },
            {
                title: 'الإصدارات الجديدة',
                text: [
                    'يسأل التطبيق خادمنا عن وجود إصدار جديد، ولا يرسل شيئًا عنك أو عما تشاهده.',
                ],
            },
            {
                title: 'حذف كل شيء',
                text: [
                    'عند إزالة التطبيق يسألك إن كنت تريد حذف كل ما حفظه على الجهاز أيضًا.',
                    'ما أُرسل إلى Trakt أو غيره موجود في حسابك هناك، وتحذفه من هناك.',
                ],
            },
        ],
    },
};

export default privacy;
