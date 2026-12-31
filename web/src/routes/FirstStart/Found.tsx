// Copyright (C) 2026 The Noir Authors

import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCore } from 'stremio/core';
import { getAddonHost, hideLinks, readAddonLink } from 'stremio/common/addonUrl';
import CASSETTES from 'stremio/common/cassettes';
import { inOnePiece } from 'stremio/common/format';
import { Button } from 'stremio/components';
import TapeLine from 'stremio/components/TapeLine';
import { PAGE, drawTape } from './tape';
import styles from './FirstStart.less';

const AddonDetailsModal = require('stremio/components/AddonDetailsModal');
const useAddonDetails = require('stremio/components/AddonDetailsModal/useAddonDetails');
const receivesWatchActivity = require('stremio/components/AddonDetailsModal/receivesWatchActivity');

const TAPE = [drawTape(590, [])];
const NOTHING: Pick<ReturnType<typeof useAddonDetails>[0], 'localAddon' | 'remoteAddon'> = { localAddon: null, remoteAddon: null };

type Props = {
    link: string,
    onFail: () => void,
    onOther: () => void,
    onDone: () => void,
};

// What the link brings, before anything is added.
const Found = ({ link, onFail, onOther, onDone }: Props) => {
    const { t } = useTranslation();
    const core = useCore();
    const [isAsked, setIsAsked] = useState(false);
    const [isAdding, setIsAdding] = useState(false);
    // The window of the add-on asks the core the same, and the core forgets the answer when it closes. So this page lets go
    // meanwhile, asks again after it, and shows what it knew.
    const [details] = useAddonDetails(isAsked ? null : link);
    const known = useRef(NOTHING);
    // Until the core turns to this link, it still tells about the one before.
    if (details.selected !== null && readAddonLink(details.selected.transportUrl) === link) known.current = details;
    const { localAddon, remoteAddon } = known.current;
    const answer = remoteAddon?.content.type;
    const addon = answer === 'Ready' ? remoteAddon.content.content : null;
    const isHere = localAddon !== null && localAddon !== undefined;
    const isUnfinished = addon?.manifest.behaviorHints.configurationRequired === true;
    const page = isHere ? 'HAS_IT' : answer === 'Err' ? 'BAD' : addon === null ? 'READING' : isUnfinished ? 'UNFINISHED' : 'FOUND';

    const isGood = page === 'FOUND' || page === 'HAS_IT';
    const isFailed = page === 'BAD' || page === 'UNFINISHED';

    useEffect(() => {
        if (isFailed) onFail();
    }, [isFailed, onFail]);

    // It is over when the add-on is really here, and not when somebody asked for it.
    useEffect(() => {
        if (isAdding && isHere) onDone();
    }, [isAdding, isHere, onDone]);

    const onAdd = () => {
        // It would learn what this person watches. The window of the add-on explains that, and adds it.
        if (receivesWatchActivity(addon.manifest)) {
            setIsAsked(true);
            return;
        }
        core.transport.dispatch({ action: 'Ctx', args: { action: 'InstallAddon', args: addon } });
        setIsAdding(true);
    };

    const onAnswered = (event?: { type?: string }) => {
        setIsAsked(false);
        if (event?.type === 'install') setIsAdding(true);
    };

    const shown = isHere ? localAddon : addon;
    const text = page === 'READING' ? null : t(`START_${page}_TEXT`);
    return (
        <div className={styles['scene']}>
            <TapeLine className={styles['tape']} viewBox={PAGE} paths={TAPE} />
            <div className={styles['head']} role={'status'}>
                <h1 className={styles['title']}>{t(`START_${page}`)}</h1>
                {text !== null && <p className={styles['text']}>{text}</p>}
            </div>
            <img className={styles['one']} src={CASSETTES[isGood ? 7 : 0].cassette} alt={''} draggable={false} />
            <div className={styles['what']}>
                {shown !== null && <span className={styles['name']}><bdi>{hideLinks(shown.manifest.name).trim() || shown.manifest.id}</bdi></span>}
                <span className={styles['about']}>{t('START_FROM', { host: inOnePiece(getAddonHost(link) ?? '') })}</span>
            </div>
            <div className={styles['foot']}>
                <div className={styles['keys']}>
                    {page === 'FOUND' && <Button className={styles['main']} activateOnSpace={true} onClick={onAdd} data-gamepad-first={''}>{t('START_ADD')}</Button>}
                    {page === 'HAS_IT' && <Button className={styles['main']} activateOnSpace={true} onClick={onDone} data-gamepad-first={''}>{t('START_WATCH')}</Button>}
                    <Button key={'other'} className={isGood || page === 'READING' ? styles['quiet'] : styles['main']} activateOnSpace={true} onClick={onOther} {...(isGood ? {} : { 'data-gamepad-first': '' })}>{t(isGood || page === 'READING' ? 'START_OTHER' : 'START_TRY_AGAIN')}</Button>
                </div>
            </div>
            {isAsked && <AddonDetailsModal transportUrl={link} onCloseRequest={onAnswered} />}
        </div>
    );
};

export default Found;
