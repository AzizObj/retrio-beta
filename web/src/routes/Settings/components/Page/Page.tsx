// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import useCutText from 'stremio/common/useCutText';
import { Avatar, Button } from 'stremio/components';
import styles from './Page.less';

type Props = {
    title: string,
    scope?: string | null,
    scopeAvatar?: string | null,
    scopeIcon?: string,
    back?: {
        href: string,
        label: string,
    },
    onBack?: (event: React.MouseEvent<HTMLDivElement>) => void,
    children?: React.ReactNode,
};

const Page = ({ title, scope, scopeAvatar, scopeIcon, back, onBack, children }: Props) => {
    const { t } = useTranslation();
    const titleRef = useCutText<HTMLHeadingElement>(title);

    return (
        <div className={styles['page']}>
            {
                (onBack || back) &&
                    <Button className={styles['back']} href={back?.href ?? '#/settings'} title={back?.label ?? t('SETTINGS')} data-back={true} onClick={onBack}>
                        <Icon className={styles['icon']} name={'chevron-back'} />
                        <div className={styles['label']}>{back?.label ?? t('SETTINGS')}</div>
                    </Button>
            }
            <div className={styles['head']}>
                <h1 ref={titleRef} className={styles['title']}>{title}</h1>
                {
                    scope &&
                        <div className={styles['scope-line']}>
                            {scopeAvatar ? <Avatar className={styles['scope-avatar']} src={scopeAvatar} /> : null}
                            {scopeIcon && !scopeAvatar ? <Icon className={styles['scope-icon']} name={scopeIcon} /> : null}
                            <p className={styles['scope']}>{scope}</p>
                        </div>
                }
            </div>
            <div className={styles['body']} data-page-body={true}>
                <div className={styles['units']}>{children}</div>
            </div>
        </div>
    );
};

export default Page;
