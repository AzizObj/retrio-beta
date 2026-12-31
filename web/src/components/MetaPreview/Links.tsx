// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import useTranslate from 'stremio/common/useTranslate';
import type { MetaLinkGroup } from 'stremio/common/useMetaLinks';
import styles from './Links.less';

type Props = {
    className?: string,
    groups: MetaLinkGroup[],
    // Only to read, where a press must not leave the screen.
    plain?: boolean,
};

const Links = ({ className, groups, plain = false }: Props) => {
    const { t } = useTranslation();
    const { stringWithPrefix } = useTranslate();

    return (
        <React.Fragment>
            {
                groups.map(({ category, links }) => (
                    <div key={category} className={classNames(className, styles['links'])}>
                        <div className={styles['label']}>{stringWithPrefix(category.toUpperCase(), 'LINKS_')}</div>
                        <div className={styles['keys']}>
                            {
                                links.map(({ label, href, target }, index) => plain ? (
                                    <div key={index} className={styles['plain']} dir={'auto'}>{t(label)}</div>
                                ) : (
                                    <Button key={index} className={styles['key']} dir={'auto'} title={t(label)} href={href} target={target}>
                                        {t(label)}
                                    </Button>
                                ))
                            }
                        </div>
                    </div>
                ))
            }
        </React.Fragment>
    );
};

export default Links;
