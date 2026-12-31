// Copyright (C) 2026 The Noir Authors

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import getTint from 'stremio/common/getTint';
import useCutText from 'stremio/common/useCutText';
import useTypes from '../useTypes';
import Logo from '../Logo';
import styles from './Deck.less';

type Props = {
    addon: Addon,
    leaving?: boolean,
    // Why the core did not do what was asked.
    reason?: string | null,
};

// The paper label of the tape in the deck: whose tape it is, and its color.
const Label = ({ addon, leaving, reason }: Props) => {
    const { t } = useTranslation();
    const { manifest: { id, name, description, types, version }, flags } = addon;
    const title = name || id;
    const nameRef = useCutText<HTMLHeadingElement>(title);
    const facts = [
        useTypes(types),
        version ? t('ADDONS_VERSION', { version }) : null,
        t(flags.official ? 'ADDONS_OFFICIAL_ONES' : 'ADDONS_COMMUNITY_ONES'),
    ].filter(Boolean);

    return (
        <div className={classNames(styles['label'], { [styles['leaving']]: leaving })} style={{ '--tint': getTint(id) } as React.CSSProperties} aria-hidden={leaving}>
            <div className={styles['stripes']} />
            <div className={styles['about']}>
                <Logo className={styles['logo']} addon={addon} />
                <div className={styles['words']}>
                    <h2 ref={nameRef} className={styles['name']} dir={'auto'} title={title}>{title}</h2>
                    {description ? <p className={styles['description']} dir={'auto'}>{description}</p> : null}
                    <div className={styles['facts']}>
                        {facts.map((fact, index) => <span key={index} className={styles['fact']}>{fact}</span>)}
                    </div>
                    {reason ? <div className={styles['reason']} role={'alert'}>{reason}</div> : null}
                </div>
            </div>
        </div>
    );
};

export default Label;
