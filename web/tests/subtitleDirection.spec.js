const { isForOldPlayers, withDirection } = require('@stremio/stremio-video/src/withHTMLSubtitles/textDirection');

const TO_THE_RIGHT = '\u200E';
const TO_THE_LEFT = '\u200F';

describe('the direction of a subtitle line', () => {
    it('starts Arabic and Hebrew lines from the right', () => {
        expect(withDirection(['كيف حالك؟', 'מה שלומך?'])).toEqual([`${TO_THE_LEFT}كيف حالك؟`, `${TO_THE_LEFT}מה שלומך?`]);
    });

    it('starts every line of a talk from the right', () => {
        expect(withDirection(['- من هناك؟\n- أنا.'])).toEqual([`${TO_THE_LEFT}- من هناك؟\n${TO_THE_LEFT}- أنا.`]);
    });

    it('starts an Arabic line from the right when it begins with a foreign name', () => {
        expect(withDirection(['FBI في الطريق.'])).toEqual([`${TO_THE_LEFT}FBI في الطريق.`]);
    });

    it('leaves the other languages alone, also next to Arabic', () => {
        expect(withDirection(['Who is there?', 'مرحبا.\nHello.'])).toEqual(['Who is there?', `${TO_THE_LEFT}مرحبا.\nHello.`]);
        const lines = ['He said مرحبا to me.', '- She wrote שלום!', 'Nobody knew why.'];
        expect(withDirection(lines)).toEqual(lines);
    });

    it('starts a line of an Arabic subtitle from the right, also with more foreign names than words', () => {
        const lines = ['John Smith من New York.', 'كنا ننتظره هنا منذ الصباح', 'لكنه لم يصل'];
        expect(withDirection(lines)).toEqual(lines.map((line) => TO_THE_LEFT + line));
    });
});

describe('subtitles that were made for old players', () => {
    // The way they are really written: the question mark has a direction of its own, so it stays at the end.
    const OLD = ['.لا أعرف أين ذهب', 'كيف حالك ؟', 'وأنت ؟', 'نعم'];

    it('knows them by the marks in front of the words', () => {
        expect(isForOldPlayers(OLD)).toBe(true);
        expect(isForOldPlayers(['<i>.لا أعرف</i>'])).toBe(true);
        expect(isForOldPlayers(['لا أعرف أين ذهب.', 'كيف حالك؟', 'نعم'])).toBe(false);
    });

    it('is not fooled by lines that go on after three dots', () => {
        expect(isForOldPlayers(['...لا أعرف', 'أين ذهب.', 'كيف حالك؟'])).toBe(false);
        expect(isForOldPlayers(['...لا أعرف', '…أين ذهب', 'نعم'])).toBe(false);
        // In an old one, the last mark is in front of the words here too.
        expect(isForOldPlayers(['.لا أعرف أين ذهب...', 'نعم'])).toBe(true);
    });

    it('does not look at the marks of other languages', () => {
        expect(isForOldPlayers(['.hidden', '...and so on', 'نعم'])).toBe(false);
    });

    it('keeps the order in which they were written', () => {
        expect(withDirection(OLD)).toEqual(OLD.map((line) => TO_THE_RIGHT + line));
    });
});
