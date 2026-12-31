// Copyright (C) 2017-2026 Smart code 203358507

/* global describe, expect, it, jest */

const mockWords = { TYPE_movie_PL: 'Films', TYPE_series_PL: 'Series', CATALOG_NAME_free_films: 'Free films' };
jest.mock('react', () => ({ useCallback: (callback) => callback }));
jest.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key, { defaultValue } = {}) => mockWords[key] ?? defaultValue ?? key, i18n: { language: 'en-US' } }),
}));

const useTranslate = require('../src/common/useTranslate');

const list = (name, type, id = 'x') => ({ addon: { manifest: { id: 'some.addon' } }, id, name, type });

describe('the title of a list', () => {
    const { catalogTitle } = useTranslate();

    it('says what the list holds', () => {
        expect(catalogTitle(list('Popular', 'movie'))).toBe('Popular - Films');
        expect(catalogTitle(list('Popular', 'series'))).toBe('Popular - Series');
        expect(catalogTitle(list('Popular', 'movie'), false)).toBe('Popular');
    });

    it('does not say it twice', () => {
        expect(catalogTitle(list('Free films', 'movie'))).toBe('Free films');
    });

    it('takes whole words only', () => {
        expect(catalogTitle(list('Filmsy', 'movie'))).toBe('Filmsy - Films');
    });
});
