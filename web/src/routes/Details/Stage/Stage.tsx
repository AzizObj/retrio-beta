// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import Message from 'stremio/components/Message';
import PageArt from 'stremio/components/PageArt';
import Scene from 'stremio/components/Scene';
import Words from './Words';
import styles from './Stage.less';

type Props = {
    className?: string,
    contentRef: React.RefObject<HTMLDivElement>,
    navBar: React.ReactNode,
    onBack: () => void,
    // Null while it is on its way, and when there is a problem.
    metaItem: MetaItemMetaDetails | null,
    // Why there is no title to show, in words. What can be played without it is still there.
    problem: string | null,
    // Stands in the place of everything, with a way out. Null when the words alone are enough.
    notice: React.ReactNode | null,
    video: Video | null,
    deck: React.ReactNode | null,
    // The list of all the sources, over the end of the bar. Null while it is closed.
    sources: React.ReactNode | null,
    // The row under the bar. A film has none.
    episodes: React.ReactNode,
    // The list of all the episodes, beside everything else.
    panel: React.ReactNode,
    withPanel: boolean,
};

// The page of a title on a wide window: its picture stands beside the words, and one bar over the foot of it plays.
const Stage = ({ className, contentRef, navBar, onBack, metaItem, problem, notice, video, deck, sources, episodes, panel, withPanel }: Props) => {
    const { t } = useTranslation();

    return (
        <div className={classNames(className, styles['stage'], { [styles['with-panel']]: withPanel, [styles['with-episodes']]: Boolean(episodes) })}>
            <PageArt>
                <div className={classNames(styles['scene'], { [styles['of-series']]: Boolean(episodes) })} aria-hidden={'true'}>
                    {
                        metaItem?.background ?
                            <Scene className={styles['picture']} background={metaItem.background} />
                            :
                            null
                    }
                    <div className={styles['shade']} />
                </div>
            </PageArt>
            {navBar}
            <div ref={contentRef} className={styles['content']}>
                <div className={styles['page']}>
                    <Button className={styles['back']} onClick={onBack}>
                        <Icon className={styles['icon']} name={'chevron-back'} />
                        {t('BACK')}
                    </Button>
                    {
                        problem !== null && deck === null ?
                            notice !== null ?
                                <div className={styles['notice']}>{notice}</div>
                                :
                                <Message className={styles['problem']} label={problem} />
                            :
                            <React.Fragment>
                                <div className={classNames(styles['first'], { [styles['with-sources']]: sources !== null })}>
                                    {problem !== null ? <Message label={problem} /> : <Words metaItem={metaItem} video={video} />}
                                    {sources}
                                </div>
                                <div className={styles['foot']}>
                                    {deck}
                                    {episodes}
                                </div>
                            </React.Fragment>
                    }
                </div>
                {panel}
            </div>
        </div>
    );
};

export default Stage;
