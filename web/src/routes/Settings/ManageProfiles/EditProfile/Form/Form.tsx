// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { useProfile } from 'stremio/common';
import CASSETTES from 'stremio/common/cassettes';
import pickFiles from 'stremio/common/pickFiles';
import { Button } from 'stremio/components';
import ClosedMark from 'stremio/components/ClosedMark';
import AskToRemove from 'stremio/components/AskToRemove';
import BackKey from 'stremio/components/BackKey';
import PlacePicture from 'stremio/components/PlacePicture';
import { ACCOUNT_SETTINGS_URL } from '../../../Account/Account';
import type { Fields } from '../fields';
import GravatarDialog from './GravatarDialog';
import Line from './Line';
import PinDialog from './PinDialog';
import Scene from './Scene';
import styles from './Form.less';

type Props = {
    // Nothing for a new one.
    profile?: UserProfile,
    fields: Fields,
    cassette: number,
    picture: string | null,
    hasOwnPicture: boolean,
    // What the page behind this one has. Nothing when it has nothing.
    more: string | null,
    // The plan of the account does not hold this one.
    locked: boolean,
    saving: boolean,
    onChange: (changes: Partial<Fields>) => void,
    onPicture: (picture: string) => void,
    onPictureRemove: () => void,
    // An empty one takes it away.
    onPin: (pin: string) => void,
    onOpen: (section: string) => void,
    onSave: () => void,
    onDelete: () => void,
    onLeave: () => void,
};

const Form = ({ profile, fields, cassette, picture, hasOwnPicture, more, locked, saving, onChange, onPicture, onPictureRemove, onPin, onOpen, onSave, onDelete, onLeave }: Props) => {
    const { t } = useTranslation();
    const account = useProfile();
    const [dialog, setDialog] = useState<'pin' | 'gravatar' | 'delete' | null>(null);
    const [file, setFile] = useState<File | null>(null);
    const closeDialog = useCallback(() => setDialog(null), []);
    const closePicture = useCallback(() => setFile(null), []);
    const isNew = profile === undefined;
    const hasPin = isNew ? fields.pin !== '' : profile.hasPin;
    const canSave = fields.name.trim() !== '' && !saving;
    const name = fields.name.trim() || profile?.name || '';

    const onChoosePicture = useCallback(async () => {
        const [file] = await pickFiles('image/*');
        if (file !== undefined) setFile(file);
    }, []);

    const onSaveKey = () => {
        if (canSave) onSave();
    };

    return (
        <div className={classNames(styles['page'], 'animation-fade-in')}>
            <BackKey onClick={onLeave} />
            <Scene
                name={fields.name}
                oldName={profile?.name ?? ''}
                cassette={cassette}
                picture={picture}
                readOnly={locked}
                autoFocus={isNew && !locked}
                onName={(name) => onChange({ name })}
                onSubmit={isNew ? onSaveKey : undefined}
            />
            <div className={styles['side']}>
                {
                    locked ?
                        <Line title={t(isNew ? 'PROFILES_ADD' : 'PROFILE_CLOSED')} text={t('PROFILE_SUPPORTERS')} badge={<ClosedMark />}>
                            <Button className={styles['small-key']} href={ACCOUNT_SETTINGS_URL} target={'_blank'}>{t('SETTINGS_ACCOUNT_SETTINGS')}</Button>
                        </Line>
                        :
                        <React.Fragment>
                            <h2 className={styles['heading']}>{t('PROFILE_CASSETTE')}</h2>
                            <div className={styles['cassettes']} role={'group'} aria-label={t('PROFILE_CASSETTE')}>
                                {CASSETTES.map(({ cassette: src }, number) => (
                                    <Button
                                        key={number}
                                        className={classNames(styles['tile'], { [styles['chosen']]: number === cassette })}
                                        aria-label={t('PROFILE_CASSETTE_NUMBER', { number: number + 1 })}
                                        aria-pressed={number === cassette}
                                        activateOnSpace={true}
                                        onClick={() => onChange({ avatar: number, gravatarHash: null })}
                                    >
                                        <img className={styles['cassette']} src={src} alt={''} draggable={false} />
                                    </Button>
                                ))}
                            </div>
                            <Line title={t('PROFILE_PICTURE')} text={t('PROFILE_PICTURE_TEXT')}>
                                {hasOwnPicture ? <Button className={styles['small-key']} activateOnSpace={true} onClick={onPictureRemove}>{t('REMOVE_IT')}</Button> : null}
                                <Button className={styles['small-key']} activateOnSpace={true} onClick={onChoosePicture}>{t(hasOwnPicture ? 'PROFILE_PICTURE_OTHER' : 'PROFILE_PICTURE_CHOOSE')}</Button>
                            </Line>
                            <Line title={'Gravatar'} text={t('PROFILE_GRAVATAR_TEXT')}>
                                {fields.gravatarHash !== null ? <Button className={styles['small-key']} activateOnSpace={true} onClick={() => onChange({ gravatarHash: null })}>{t('REMOVE_IT')}</Button> : null}
                                <Button className={styles['small-key']} activateOnSpace={true} onClick={() => setDialog('gravatar')}>{t(fields.gravatarHash !== null ? 'PROFILE_PICTURE_OTHER' : 'PROFILE_GRAVATAR_SET')}</Button>
                            </Line>
                            <Line title={t('PROFILE_PIN')} text={t('PROFILE_PIN_TEXT')}>
                                <Button className={styles['small-key']} activateOnSpace={true} onClick={() => setDialog('pin')}>{t(hasPin ? 'USER_PROFILES_CHANGE_PIN' : 'USER_PROFILES_SET_PIN')}</Button>
                            </Line>
                            {
                                more !== null ?
                                    <Line title={t('PROFILE_MORE')} text={more}>
                                        <Button className={styles['small-key']} activateOnSpace={true} onClick={() => onOpen('more')}>{t('PROFILE_OPEN')}</Button>
                                    </Line>
                                    :
                                    null
                            }
                        </React.Fragment>
                }
                <div className={styles['keys']}>
                    {
                        isNew && !locked ?
                            <Button className={classNames(styles['key'], styles['main'])} disabled={!canSave} tabIndex={canSave ? 0 : -1} aria-disabled={!canSave} activateOnSpace={true} onClick={onSaveKey}>{t('BUTTON_SAVE')}</Button>
                            :
                            null
                    }
                    <Button className={classNames(styles['key'], { [styles['main']]: !isNew && !locked })} activateOnSpace={true} onClick={onLeave}>{t(isNew ? 'BUTTON_CANCEL' : 'DONE')}</Button>
                    {
                        profile !== undefined && !profile.isMaster ?
                            <Button className={classNames(styles['key'], styles['end'])} activateOnSpace={true} onClick={() => setDialog('delete')}>{t('PROFILE_DELETE')}</Button>
                            :
                            null
                    }
                </div>
            </div>
            {file !== null ? <PlacePicture file={file} name={name} cassette={cassette} onUse={onPicture} onClose={closePicture} /> : null}
            {dialog === 'pin' ? <PinDialog hasPin={hasPin} onPin={onPin} onClose={closeDialog} /> : null}
            {dialog === 'gravatar' ? <GravatarDialog email={profile?.isMaster ? account.auth?.user?.email : undefined} onChoose={(gravatarHash) => onChange({ gravatarHash })} onClose={closeDialog} /> : null}
            {dialog === 'delete' ? <AskToRemove title={t('USER_PROFILES_DELETE_CONFIRMATION')} text={t('SETTINGS_PROFILE_DELETE_CONSEQUENCE', { name: profile?.name })} onRemove={onDelete} onClose={closeDialog} /> : null}
        </div>
    );
};

export default Form;
