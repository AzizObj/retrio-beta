// Copyright (C) 2017-2026 Smart code 203358507

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import classNames from 'classnames';
import Button from 'stremio/components/Button';
import { useProfile } from 'stremio/common';
import { formatDate, formatRuntime, formatTimeLeft, formatYears, getEpisodeName, hidesSpoiler } from 'stremio/common/format';
import { useNameplate, useText } from 'stremio/common/Films';
import useMetaLinks from 'stremio/common/useMetaLinks';
import Logo from 'stremio/components/Logo';
import Still from './Still';
import Facts from 'stremio/components/MetaPreview/Facts';
import Description from './Description';
import Links from 'stremio/components/Links';
import styles from './Hero.less';

type Props = {
    className?: string,
    metaItem: MetaItemMetaDetails,
    video: Video | null,
    // In the episode, for somebody who is in the middle of it.
    minutesLeft: number | null,
    compact?: boolean,
    children?: React.ReactNode,
};

const Hero = ({ className, metaItem, video, minutesLeft, compact = false, children }: Props) => {
    const { t, i18n } = useTranslation();
    const profile = useProfile();
    const { groups, imdb } = useMetaLinks(metaItem.links);
    const { name, logo } = useNameplate(metaItem);
    const text = useText(metaItem);

    const [expanded, setExpanded] = useState(false);
    const collapsible = compact && groups.length > 0;

    return (
        <div className={classNames(className, styles['hero'], { [styles['compact']]: compact })}>
            {
                video === null ?
                    <React.Fragment>
                        {
                            !compact ?
                                <Logo className={styles['logo']} logo={logo} name={name} />
                                :
                                null
                        }
                        <Facts
                            className={styles['facts']}
                            items={[
                                formatYears(metaItem.releaseInfo, metaItem.released),
                                formatRuntime(metaItem.runtime, t),
                            ]}
                            imdb={imdb}
                            id={metaItem.id}
                            title={metaItem.name}
                            type={metaItem.type}
                        />
                        <Description className={classNames(styles['description'], { [styles['expanded']]: collapsible && expanded })} text={text} />
                        {
                            collapsible ?
                                <Button className={styles['more']} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                                    {t(expanded ? 'SHOW_LESS' : 'SHOW_MORE')}
                                </Button>
                                :
                                null
                        }
                        {
                            !collapsible || expanded ?
                                <Links className={styles['links']} groups={groups} centered={compact} />
                                :
                                null
                        }
                    </React.Fragment>
                    :
                    <React.Fragment>
                        {
                            !compact ?
                                <React.Fragment>
                                    <Logo className={styles['logo']} logo={logo} name={name} />
                                    {/* Under the logo of the series, so they read as its scores, not as the scores of this episode. */}
                                    <Facts
                                        className={styles['series-scores']}
                                        items={[]}
                                        imdb={imdb}
                                        id={metaItem.id}
                                        title={metaItem.name}
                                        type={metaItem.type}
                                        ofSeries={typeof video.season === 'number'}
                                    />
                                    <Still className={styles['still']} thumbnail={video.thumbnail} blurred={hidesSpoiler(video, profile.settings.hideSpoilers)} />
                                    <h1 className={styles['title']} dir={'auto'}>{getEpisodeName(video, t)}</h1>
                                </React.Fragment>
                                :
                                null
                        }
                        <Facts
                            className={styles['facts']}
                            items={[
                                formatDate(video.released, i18n.language),
                                formatRuntime(metaItem.runtime, t),
                                minutesLeft !== null ? formatTimeLeft(minutesLeft, t) : null,
                            ]}
                            imdb={null}
                        />
                        <Description className={styles['description']} text={video.overview || text} />
                    </React.Fragment>
            }
            <div className={styles['spacer']} />
            {children}
        </div>
    );
};

export default Hero;
