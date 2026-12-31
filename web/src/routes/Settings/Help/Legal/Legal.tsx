// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import { CONTACT, getLegalText, UPDATED, type LegalId } from 'stremio/common/Legal';
import { formatDate } from 'stremio/common/format';
import { Page } from '../../components';
import { PAGES } from '../../constants';
import styles from './Legal.less';

type Props = {
    id: LegalId,
};

const Legal = ({ id }: Props) => {
    const { t, i18n } = useTranslation();
    const { title, short, parts } = getLegalText(id, i18n.language);

    return (
        <Page title={title} back={{ href: `#/settings/${PAGES.HELP}`, label: t('SETTINGS_NAV_HELP_AND_ABOUT') }}>
            <article className={styles['legal']}>
                <p className={styles['short']}>{short}</p>
                {
                    parts.map(({ title, text }) => (
                        <section key={title} className={styles['part']}>
                            <h2 className={styles['title']}>{title}</h2>
                            <div className={styles['text']}>
                                {text.map((line) => <p key={line} className={styles['line']}>{line}</p>)}
                            </div>
                        </section>
                    ))
                }
                <p className={styles['date']}>
                    {t('LEGAL_UPDATED', { date: formatDate(UPDATED, i18n.language) })}
                    {CONTACT ? ` ${t('LEGAL_CONTACT', { address: CONTACT })}` : null}
                </p>
            </article>
        </Page>
    );
};

export default Legal;
