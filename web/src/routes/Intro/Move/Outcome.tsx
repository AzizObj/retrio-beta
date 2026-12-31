// Copyright (C) 2026 The Noir Authors

import React, { useMemo } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { useProfile } from 'stremio/common';
import { FROM, findMissing } from 'stremio/common/Moving';
import type { Result } from 'stremio/common/Moving';
import { readLibrary } from 'stremio/common/OnDevice';
import Moment from 'stremio/components/Moment';
import introStyles from '../Intro.less';
import sayLost from './sayLost';
import sayNames from './sayNames';

type Props = {
    result: Result,
    onAgain: () => void,
};

// What is here now is counted against what had to come, so nobody has to take our word for it.
const Outcome = ({ result, onAgain }: Props) => {
    const { t: translate, i18n } = useTranslation();
    const t = (key: string, words: object = {}) => translate(key, { from: FROM[result.from], ...words });
    const { addons } = useProfile();
    const missing = useMemo(() => findMissing(result, readLibrary(), addons), [result]);
    const lost = sayLost(t, i18n.language, missing);
    const { came, left } = result;
    const isWhole = lost === null && left.length === 0 && result.source !== 'nothing';
    // Somebody who was signed in keeps what is here, also when the account had nothing for it.
    const hadNothing = result.titles.length === 0 && result.addons.length === 0;

    const [title, text] = !result.isDone ? ['MOVE_FAILED', t('MOVE_FAILED_TEXT')] :
        result.source === 'nothing' ? ['MOVE_KEPT', t('MOVE_KEPT_TEXT')] :
            hadNothing && lost === null && came.length > 0 ? ['MOVE_WHO_ONLY', t('MOVE_WHO_ONLY_TEXT')] :
                hadNothing && (lost === null || came.length === 0) ? ['MOVE_KEPT', lost === null ? t('MOVE_KEPT_ALONE_TEXT') : t('MOVE_PART_TEXT', { lost })] :
                    lost !== null ? ['MOVE_PART', t('MOVE_PART_TEXT', { lost })] :
                        left.length > 0 ? ['MOVE_PART', t('MOVE_WHO_PART_TEXT')] :
                            ['MOVE_DONE', t('MOVE_DONE_TEXT')];
    const others = !result.isDone ? [] : [
        came.length > 0 ? t('MOVE_WHO_HERE', { names: sayNames(i18n.language, came) }) : null,
        left.length > 0 ? t('MOVE_WHO_LEFT', { names: sayNames(i18n.language, left) }) : null,
        result.isOpen ? t('MOVE_WHO_PIN_LOST') : null,
        result.source === 'profile' && came.length + left.length === 0 ? t('MOVE_OTHER_PROFILES') : null,
    ];
    const open = { label: t('MOVE_OPEN'), href: '#/library', isMain: result.isDone };
    const again = { label: t('SIGN_IN_TRY_AGAIN'), onClick: onAgain, isMain: !result.isDone };

    return (
        <div className={classNames(introStyles['intro'], introStyles['browser'])}>
            <Moment
                face={result.isDone ? undefined : require('stremio/components/Moment/art/waiting.svg')}
                title={t(title)}
                text={[text, ...others].filter((sentence) => sentence !== null).join(' ')}
                isLarge={true}
                action={result.isDone ? open : again}
                other={!result.isDone ? open : isWhole ? { label: t('MOVE_HOME'), href: '#/' } : again}
            />
        </div>
    );
};

export default Outcome;
