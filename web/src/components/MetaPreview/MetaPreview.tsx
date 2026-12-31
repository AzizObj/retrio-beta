// Copyright (C) 2017-2026 Smart code 203358507

import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Image from 'stremio/components/Image';
import ContentRating from 'stremio/components/ContentRating';
import useMetaLinks from 'stremio/common/useMetaLinks';
import { formatRuntime, formatYears, withoutAddresses } from 'stremio/common/format';
import Facts from './Facts';
import Links from './Links';
import Actions from './Actions';
import type { ShowAction } from './Actions';
import styles from './MetaPreview.less';

type Props = {
    className?: string,
    // Tells whose scores these are when there is no link to IMDb.
    id?: string,
    name: string,
    // The Stremio type of the title: movie, series...
    type?: string | null,
    title?: string | null,
    logo?: string | null,
    background?: string | null,
    runtime?: string | null,
    // Stands in the place of the running time: a show has seasons.
    length?: string | null,
    releaseInfo?: string | null,
    released?: Date | string | null,
    description?: string | null,
    links?: Link[] | null,
    // The people and the genres are only to read. The scores still open their pages, in the browser.
    plainLinks?: boolean,
    ratings?: ContentRating[] | null,
    trailerHref?: string | null,
    show?: ShowAction | null,
    inLibrary?: boolean,
    watched?: boolean,
    onToggleLibrary?: () => void,
    onToggleWatched?: () => void,
    metadata?: React.ReactNode,
    children?: React.ReactNode,
};

const renderNothing = () => null;

const MetaPreview = ({
    className,
    id,
    name,
    type = null,
    title = null,
    logo = null,
    background = null,
    runtime = null,
    length = null,
    releaseInfo = null,
    released = null,
    description = null,
    links = null,
    plainLinks = false,
    ratings = null,
    trailerHref = null,
    show = null,
    inLibrary = false,
    watched = false,
    onToggleLibrary,
    onToggleWatched,
    metadata,
    children,
}: Props) => {
    const { t } = useTranslation();
    const { groups, imdb } = useMetaLinks(links);
    const words = withoutAddresses(description);
    const contentRatings = ratings?.filter((rating) => rating.value.trim().length > 0) ?? [];
    const toggles = typeof onToggleLibrary === 'function' && typeof onToggleWatched === 'function';

    return (
        <div className={classNames(className, styles['meta-preview'])}>
            {
                typeof background === 'string' && background.length > 0 ?
                    <div className={styles['art']} aria-hidden={'true'}>
                        <Image className={styles['image']} src={background} alt={''} renderFallback={renderNothing} />
                    </div>
                    :
                    null
            }
            <div className={styles['body']}>
                <Image
                    className={styles['logo']}
                    src={logo ?? undefined}
                    alt={name}
                    title={name}
                    renderFallback={() => <div className={styles['name']} dir={'auto'}>{name}</div>}
                />
                {
                    typeof title === 'string' && title.length > 0 ?
                        <h1 className={styles['title']} dir={'auto'}>{title}</h1>
                        :
                        null
                }
                <Facts className={styles['facts']} items={[formatYears(releaseInfo, released), length ?? formatRuntime(runtime, t)]} imdb={imdb} id={id} title={name} type={type}>
                    {
                        contentRatings.length > 0 ?
                            contentRatings.map((rating, index) => <ContentRating key={`${rating.system}:${rating.value}:${index}`} rating={rating} />)
                            :
                            null
                    }
                </Facts>
                {metadata}
                {
                    words !== null ?
                        <p className={styles['description']} dir={'auto'}>{words}</p>
                        :
                        null
                }
                <Links className={styles['links']} groups={groups} plain={plainLinks} />
                {children}
            </div>
            {
                trailerHref !== null || show !== null || toggles ?
                    <div className={styles['actions']}>
                        <Actions
                            trailerHref={trailerHref}
                            show={show}
                            inLibrary={inLibrary}
                            watched={watched}
                            onToggleLibrary={onToggleLibrary}
                            onToggleWatched={onToggleWatched}
                        />
                    </div>
                    :
                    null
            }
        </div>
    );
};

export default MetaPreview;
