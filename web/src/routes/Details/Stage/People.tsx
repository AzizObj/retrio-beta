// Copyright (C) 2026 The Noir Authors

import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import Button from 'stremio/components/Button';
import type { MetaLinkGroup } from 'stremio/common/useMetaLinks';
import useTranslate from 'stremio/common/useTranslate';
import useSidewaysWheel from './useSidewaysWheel';
import styles from './People.less';

type Props = {
    groups: MetaLinkGroup[],
};

// Who made the title and who plays in it, on one quiet line. Each name leads to everything else of that person.
const People = ({ groups }: Props) => {
    const { t } = useTranslation();
    const { stringWithPrefix } = useTranslate();

    const rowRef = useRef<HTMLDivElement>(null);
    useSidewaysWheel(rowRef, groups.length > 0);

    if (groups.length === 0) return null;

    return (
        <div ref={rowRef} className={styles['people']}>
            {
                groups.map(({ category, links }) => (
                    <div key={category} className={styles['group']}>
                        <span className={styles['label']}>{stringWithPrefix(category.toUpperCase(), 'LINKS_')}</span>
                        {
                            links.map(({ label, href, target }, index) => (
                                <Button key={index} className={styles['person']} dir={'auto'} title={t(label)} href={href} target={target}>
                                    {t(label)}
                                </Button>
                            ))
                        }
                    </div>
                ))
            }
        </div>
    );
};

export default People;
