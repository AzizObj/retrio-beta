// Copyright (C) 2026 The Noir Authors

import type { LegalText } from './types';

const terms: LegalText = {
    'en-US': {
        title: 'Terms of use',
        short: 'Retrio is a player and a library, free for everybody. Apart from a small shelf of free old films, it holds none of its own. What you play with it is your choice, and your responsibility.',
        parts: [
            {
                title: 'What the app is',
                text: [
                    'Retrio shows information about films and series, and plays what you open. We do not host or sell films, and we offer none apart from the free ones named below.',
                    'It is free software. Everybody may use, study, share and change it under the licenses of its parts, which stand under Licenses in the settings.',
                ],
            },
            {
                title: 'Add-ons and sources',
                text: [
                    'Add-ons are made by other people. We do not check them, we have no say in them, and we do not know what they bring you.',
                    'Only play what you are allowed to watch where you live. This also holds for torrents, where your computer passes parts of the film on to others while it plays.',
                ],
            },
            {
                title: 'The free films',
                text: [
                    'The free films in the app are old films that, as far as we could find out, are in the public domain in the United States. They play from the Internet Archive. In your country the rules may be different.',
                    'If a film of yours is among them by mistake, tell us and we will take it out.',
                ],
            },
            {
                title: 'Services of others',
                text: [
                    'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.',
                    'It uses Trakt, and is not endorsed or certified by Trakt. The scores come from MDBList.',
                    'These services have their own terms, and can change or end without us.',
                ],
            },
            {
                title: 'No warranty',
                text: [
                    'We work hard on the app, but it comes as it is and without any warranty. As far as the law allows, we are not liable for damage from using it.',
                ],
            },
            {
                title: 'Changes',
                text: [
                    'When these terms change, the new ones come with a new version of the app, with their date.',
                ],
            },
        ],
    },
    'ar-AR': {
        title: 'شروط الاستخدام',
        short: 'Retrio مشغّل ومكتبة، ومجاني للجميع. لا يضم من عنده إلا رفًّا صغيرًا من الأفلام القديمة المجانية. وما تشغّله به اختيارك أنت ومسؤوليتك.',
        parts: [
            {
                title: 'ما هو التطبيق',
                text: [
                    'يعرض Retrio معلومات عن الأفلام والمسلسلات، ويشغّل ما تفتحه. نحن لا نستضيف الأفلام ولا نبيعها، ولا نقدّم منها إلا المجانية المذكورة أدناه.',
                    'وهو برنامج حر، يمكن للجميع استخدامه ودراسته ومشاركته وتعديله وفق رخص أجزائه، وتجدها في التراخيص ضمن الإعدادات.',
                ],
            },
            {
                title: 'الإضافات والمصادر',
                text: [
                    'الإضافات من صنع آخرين. لا نفحصها ولا نتحكم فيها، ولا نعرف ما تأتيك به.',
                    'شغّل فقط ما يحق لك مشاهدته حيث تعيش. وينطبق ذلك على التورنت أيضًا، إذ يمرّر جهازك أجزاء من الفيلم إلى غيرك أثناء التشغيل.',
                ],
            },
            {
                title: 'الأفلام المجانية',
                text: [
                    'الأفلام المجانية في التطبيق أفلام قديمة، وهي بحسب ما توصلنا إليه ملك عام في الولايات المتحدة. وتعمل من Internet Archive. وقد تختلف القواعد في بلدك.',
                    'إذا كان بينها فيلم لك وُضع خطأً فأخبرنا، وسنزيله.',
                ],
            },
            {
                title: 'خدمات الآخرين',
                text: [
                    'يستخدم هذا المنتج TMDB وواجهاته البرمجية، لكنه غير معتمد أو مصدّق أو موافق عليه من TMDB.',
                    'ويستخدم Trakt، وهو غير معتمد أو مصدّق من Trakt. والتقييمات من MDBList.',
                    'لهذه الخدمات شروطها، وقد تتغير أو تتوقف دون تدخل منا.',
                ],
            },
            {
                title: 'لا ضمان',
                text: [
                    'نجتهد كثيرًا في التطبيق، لكنه يُقدَّم كما هو ودون أي ضمان. وفي حدود ما يسمح به القانون، لا نتحمل مسؤولية أي ضرر ينتج عن استخدامه.',
                ],
            },
            {
                title: 'التغييرات',
                text: [
                    'إذا تغيّرت هذه الشروط فستصل الجديدة مع إصدار جديد من التطبيق، ومعها تاريخها.',
                ],
            },
        ],
    },
};

export default terms;
