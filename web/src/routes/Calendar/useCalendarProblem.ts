// Copyright (C) 2026 The Noir Authors

import { useTranslation } from 'react-i18next';
import { useFilmsProblem } from 'stremio/common/Films';
import isEmptyAnswer from 'stremio/common/isEmptyAnswer';
import useSecondChance from 'stremio/common/useSecondChance';

// What to say in the place of a month that has no episodes because somebody did not answer. Null when it is only a quiet month.
const useCalendarProblem = ({ items, metaItems }: Calendar, reload: () => void) => {
    const { t } = useTranslation();
    const isQuiet = items.every(({ items }) => items.length === 0) && !metaItems.some(({ type }) => type === 'Loading');
    const failed = isQuiet && metaItems.some((answer) => answer.type === 'Err' && !isEmptyAnswer(answer.content));
    const filmsProblem = useFilmsProblem(failed);
    useSecondChance(failed && filmsProblem === null, reload, true);

    return filmsProblem ?? (failed ? {
        title: t('SEARCH_NO_ANSWER'),
        text: t('SEARCH_NO_ANSWER_TEXT'),
        action: { label: t('TRY_AGAIN'), onClick: reload, isMain: true },
    } : null);
};

export default useCalendarProblem;
