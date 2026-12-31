// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { Scores } from 'stremio/components/MetaPreview';
import Scene from 'stremio/components/Scene';
import { useAboutTitle, usePreparedNeighbours, useTitle } from 'stremio/components/TitleWindow';
import { useName, useText } from 'stremio/common/Films';
import { withoutAddresses } from 'stremio/common/format';
import useCutText from 'stremio/common/useCutText';
import { keyOf } from './suggestions';
import useTurns from './useTurns';
import styles from './Spotlight.less';

type Props = {
    items: MetaItemPreviewCatalogsWithExtra[],
    visible: boolean,
    sentinelRef: React.Ref<HTMLDivElement>,
};

type ShownProps = {
    item: MetaItemPreviewCatalogsWithExtra,
    visible: boolean,
    // The keys that go to the other suggestions.
    children: React.ReactNode,
};

type ChannelProps = {
    item: MetaItemPreviewCatalogsWithExtra,
    place: number,
    isCurrent: boolean,
    onClick: () => void,
};

const Channel = ({ item, place, isCurrent, onClick }: ChannelProps) => {
    const name = useName(item);
    return (
        <Button
            className={styles['channel']}
            title={name}
            aria-label={name}
            aria-current={isCurrent}
            activateOnSpace={true}
            onClick={onClick}
        >
            {place + 1}
        </Button>
    );
};

const Shown = ({ item, visible, children }: ShownProps) => {
    const { t } = useTranslation();
    const full = useTitle(item);
    const { years, length, genres, imdb, open, trailer, toggleLibrary } = useAboutTitle(full);
    const name = useName(full);
    const description = withoutAddresses(useText(full));
    const titleRef = useCutText<HTMLHeadingElement>(name);

    return (
        <>
            <Scene className={styles['picture']} shadeClassName={styles['shade']} background={full.background} poster={full.poster} visible={visible} />
            <div className={styles['stage']}>
                <div key={keyOf(item)} className={styles['words']}>
                    <h1 ref={titleRef} className={styles['title']} dir={'auto'} title={name}>{name}</h1>
                    <div className={styles['facts']}>
                        {[years, length, genres].filter(Boolean).map((fact) => <span key={fact}>{fact}</span>)}
                    </div>
                    <Scores className={styles['scores']} imdb={imdb} id={full.id} title={full.name} type={full.type} />
                    <p className={styles['description']} dir={'auto'}>{description}</p>
                </div>
                <div className={styles['deck']}>
                    {open !== null ? <Button className={styles['primary']} {...open}>{t('BOARD_OPEN')}</Button> : null}
                    <Button className={styles['secondary']} activateOnSpace={true} title={full.inLibrary ? t('REMOVE_FROM_LIB') : undefined} aria-pressed={full.inLibrary} onClick={toggleLibrary}>
                        <Icon className={styles['icon']} name={full.inLibrary ? 'remove-from-library' : 'add'} />
                        {t(full.inLibrary ? 'BOARD_IN_LIBRARY' : 'ADD_TO_LIB')}
                    </Button>
                    {
                        trailer !== null ?
                            <Button className={styles['secondary']} {...trailer}>
                                <Icon className={styles['icon']} name={'trailer'} />
                                {t('TRAILER')}
                            </Button>
                            :
                            null
                    }
                    {children}
                </div>
            </div>
        </>
    );
};

// The top of Home suggests something new to watch, over the whole width of the page. What was started has its own row under it.
const Spotlight = ({ items, visible, sentinelRef }: Props) => {
    const { t } = useTranslation();
    const ref = useRef<HTMLElement>(null);
    // The turns wait for a pointer that is here and for a person who came here with the keyboard, each for itself. A press
    // of the mouse leaves the focus behind, and that alone holds nothing.
    const [pointed, setPointed] = useState(false);
    const [focused, setFocused] = useState(false);
    const keys = useMemo(() => items.map(keyOf), [items]);
    const { index, show } = useTurns(keys, visible && !pointed && !focused);
    const item = items[index];
    usePreparedNeighbours(visible ? items : null, index);

    // A button that is taken away with the focus on it says nothing about it.
    useEffect(() => {
        if (focused && !ref.current?.contains(document.activeElement)) setFocused(false);
    }, [focused, items, index]);

    return (
        <section
            ref={ref}
            className={styles['spotlight']}
            aria-label={t('BOARD_SPOTLIGHT')}
            onMouseEnter={() => setPointed(true)}
            onMouseLeave={() => setPointed(false)}
            onFocus={({ target }) => setFocused(target.matches(':focus-visible'))}
            onBlur={({ currentTarget, relatedTarget }) => {
                if (!currentTarget.contains(relatedTarget)) setFocused(false);
            }}
        >
            {
                item !== undefined ?
                    <Shown item={item} visible={visible}>
                        {
                            items.length > 1 ?
                                <div className={styles['channels']}>
                                    {items.map((item, place) => (
                                        <Channel
                                            key={keys[place]}
                                            item={item}
                                            place={place}
                                            isCurrent={place === index}
                                            onClick={() => show(keys[place])}
                                        />
                                    ))}
                                </div>
                                :
                                null
                        }
                    </Shown>
                    :
                    <div className={styles['stage']} aria-hidden={true}>
                        <div className={styles['waiting']}>
                            <div className={styles['waiting-title']} />
                            <div className={styles['waiting-line']} />
                            <div className={styles['waiting-line']} />
                        </div>
                    </div>
            }
            <div ref={sentinelRef} className={styles['sentinel']} aria-hidden={true} />
        </section>
    );
};

export default Spotlight;
