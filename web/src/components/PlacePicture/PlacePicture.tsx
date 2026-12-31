// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import pickFiles from 'stremio/common/pickFiles';
import useCutText from 'stremio/common/useCutText';
import BackKey from 'stremio/components/BackKey';
import Button from 'stremio/components/Button';
import ProfilePicture from 'stremio/components/ProfilePicture';
import Slider from 'stremio/components/Slider';
import TapeLine from 'stremio/components/TapeLine';
import Modal from 'stremio/router/Modal';
import { cutPicture, loadPicture, type LoadedPicture } from './picture';
import { getFrame, getSides, keepInside, MOST, START, zoomTo, type Place } from './place';
import styles from './PlacePicture.less';

type Props = {
    file: File,
    // Whose picture it is.
    name: string,
    cassette: number,
    // Throws when there is no room for the picture.
    onUse: (picture: string) => void,
    onClose: () => void,
};

const STEP = 0.02;
const ZOOM_STEP = 0.1;
const MOVES: Record<string, [number, number]> = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] };

// The person drags the picture behind a square, and what is in the square becomes the cover.
const PlacePicture = ({ file: firstFile, name, cassette, onUse, onClose }: Props) => {
    const { t } = useTranslation();
    const [file, setFile] = useState(firstFile);
    const [picture, setPicture] = useState<LoadedPicture | null>(null);
    const [place, setPlace] = useState<Place>(START);
    const [error, setError] = useState<string | null>(null);
    const square = useRef<HTMLDivElement>(null);
    const held = useRef<{ x: number, y: number } | null>(null);
    const title = t('PLACE_TITLE');
    const titleRef = useCutText<HTMLHeadingElement>(title);
    const nameRef = useCutText<HTMLParagraphElement>(name);

    useEffect(() => {
        let isCurrent = true;
        let loaded: LoadedPicture | null = null;
        setError(null);
        loadPicture(file).then((picture) => {
            loaded = picture;
            if (!isCurrent) return picture.release();
            setPicture(picture);
            setPlace(START);
        }).catch((error) => {
            console.error('PlacePicture', error);
            if (!isCurrent) return;
            setPicture(null);
            setError(t('CUSTOM_AVATAR_ERROR'));
        });
        return () => {
            isCurrent = false;
            loaded?.release();
        };
    }, [file, t]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    const zoomBy = useCallback((getZoom: (zoom: number) => number) => {
        if (picture !== null) setPlace((place) => zoomTo(place, getZoom(place.zoom), picture));
    }, [picture]);

    const onZoom = (zoom: number) => zoomBy(() => zoom);

    const move = useCallback((x: number, y: number) => {
        if (picture !== null) setPlace((place) => keepInside({ ...place, x: place.x + x, y: place.y + y }, picture));
    }, [picture]);

    const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        held.current = { x: event.clientX, y: event.clientY };
    }, []);

    const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        const side = square.current?.clientWidth;
        if (held.current === null || !side) return;
        move((event.clientX - held.current.x) / side, (event.clientY - held.current.y) / side);
        held.current = { x: event.clientX, y: event.clientY };
    }, [move]);

    const onPointerUp = useCallback(() => {
        held.current = null;
    }, []);

    const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        const step = MOVES[event.key];
        if (step === undefined) return;
        event.preventDefault();
        move(...step);
    }, [move]);

    const onAnother = useCallback(async () => {
        const [another] = await pickFiles('image/*');
        if (another !== undefined) setFile(another);
    }, []);

    const onUseIt = useCallback(() => {
        if (picture === null) return;
        try {
            onUse(cutPicture(picture, place));
        } catch (error) {
            console.error('PlacePicture', error);
            setError(t('PLACE_NO_ROOM'));
            return;
        }
        onClose();
    }, [picture, place, onUse, onClose, t]);

    const sides = picture !== null ? getSides(picture) : null;
    const pictureStyle = {
        '--wide': sides?.width,
        '--high': sides?.height,
        'transform': `translate(calc(var(--side) * ${place.x}), calc(var(--side) * ${place.y})) scale(${place.zoom})`,
    } as React.CSSProperties;

    return (
        <Modal className={styles['page']} autoFocus={true} role={'dialog'} aria-label={title}>
            <BackKey onClick={onClose} />
            <div className={styles['work']}>
                <h1 ref={titleRef} className={styles['title']}>{title}</h1>
                <div className={styles['stage']} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={(event) => zoomBy((zoom) => zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08))}>
                    {picture !== null ? <img className={classNames(styles['picture'], styles['outside'])} style={pictureStyle} src={picture.url} alt={''} draggable={false} /> : null}
                    <div ref={square} className={styles['square']} style={{ backgroundColor: picture?.backing ?? undefined }} tabIndex={0} role={'group'} aria-label={t('PLACE_DRAG')} data-autofocus={true} onKeyDown={onKeyDown}>
                        {picture !== null ? <img className={styles['picture']} style={pictureStyle} src={picture.url} alt={''} draggable={false} /> : null}
                    </div>
                </div>
                <div className={styles['tools']}>
                    <p className={classNames(styles['text'], { [styles['wrong']]: error !== null })} role={'status'}>{error ?? (picture?.small ? t('PLACE_SMALL') : t('PLACE_DRAG'))}</p>
                    <Button className={styles['zoom']} aria-label={t('PLACE_FARTHER')} activateOnSpace={true} onClick={() => zoomBy((zoom) => zoom - ZOOM_STEP)}><Icon className={styles['icon']} name={'remove'} /></Button>
                    <Slider className={styles['slider']} label={t('PLACE_ZOOM')} value={place.zoom} minimumValue={1} maximumValue={MOST} stepValue={ZOOM_STEP} disabled={picture === null} onSlide={onZoom} onComplete={onZoom} />
                    <Button className={styles['zoom']} aria-label={t('PLACE_CLOSER')} activateOnSpace={true} onClick={() => zoomBy((zoom) => zoom + ZOOM_STEP)}><Icon className={styles['icon']} name={'add'} /></Button>
                </div>
            </div>
            <div className={styles['result']}>
                <TapeLine className={styles['tape']} viewBox={'0 0 640 480'} paths={['M8 2000V476C8 266 -40 0 110 0H4000']} />
                <ProfilePicture className={styles['cover']} cassette={cassette} picture={picture?.url} frame={picture !== null ? getFrame(place, picture) : undefined} />
                <p ref={nameRef} className={styles['name']} dir={'auto'}>{name}</p>
                <Button className={classNames(styles['key'], styles['main'])} disabled={picture === null} tabIndex={picture === null ? -1 : 0} activateOnSpace={true} onClick={onUseIt}>{t('PLACE_USE')}</Button>
                <Button className={styles['key']} activateOnSpace={true} onClick={onAnother}>{t('PROFILE_PICTURE_OTHER')}</Button>
            </div>
        </Modal>
    );
};

export default PlacePicture;
