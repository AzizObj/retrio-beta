// Copyright (C) 2026 The Noir Authors

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettings, useToast } from 'stremio/common';
import { room } from 'stremio/common/People';
import { chooseFolder, getCode, joinSync, showCode, startSync, stopSync, useSync, type Files } from 'stremio/common/Sync';
import TextInput from 'stremio/components/TextInput';
import { Row, RowButton } from '../components';
import styles from './SyncRow.less';

const KEEP_TIME = 2000;
const PROBLEMS = { folder: 'SYNC_NO_FOLDER', server: 'SYNC_NO_SERVER', code: 'SYNC_NO_CODE', gone: 'SYNC_NO_CODE' };

const SyncRow = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const sync = useSync();
    const [settings, updateSettings] = useSettings();
    const [busy, setBusy] = useState(false);
    // The folder of other devices, until their code opens it.
    const [joining, setJoining] = useState<Files | null>(null);
    const [text, setText] = useState('');
    const [wrong, setWrong] = useState(false);
    const [shown, setShown] = useState(false);

    const run = async (work: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await work();
        } catch (error) {
            console.error('Sync', error);
            toast.show({ type: 'error', title: t('SYNC_ERROR'), timeout: 6000 });
        }
        setBusy(false);
    };

    const onChoose = () => run(async () => {
        const answer = await chooseFolder();
        if (answer?.error) throw new Error(answer.error);
        if (answer === null || answer.folder === null) return;

        // The same devices in a folder that moved, or that was not there for a while: their code is here already.
        const code = getCode();
        if (code !== null && await joinSync(answer, code, keepProfile)) return;

        if (answer.files.length > 0) {
            setText('');
            setWrong(false);
            setJoining(answer);
        } else {
            await startSync(answer.folder);
            setJoining(null);
            setShown(true);
        }
    });

    const keepProfile = async () => {
        updateSettings({ ...settings, profileLockLastActivity: new Date().toISOString() });
        for (let time = 0; time < KEEP_TIME && room.getItem('profile') === null; time += 50) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
    };

    const onJoin = () => run(async () => {
        if (joining !== null) setWrong(!await joinSync(joining, text, keepProfile));
    });

    const onStop = () => run(async () => {
        setShown(false);
        await stopSync();
    });

    const onCopy = async () => {
        await navigator.clipboard.writeText(showCode(getCode() ?? ''));
        toast.show({ type: 'success', title: t('SYNC_COPIED'), timeout: 4000 });
    };

    const onChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        setText(event.target.value);
        setWrong(false);
    };

    if (joining !== null) {
        return (
            <Row rowId={'sync'} label={t('SYNC')} description={t(wrong ? 'SYNC_CODE_WRONG' : 'SYNC_JOIN_DESC')} stackOnPhone={true}>
                <label className={styles['code']}>
                    <TextInput
                        className={styles['input']}
                        type={'text'}
                        dir={'ltr'}
                        autoFocus={true}
                        spellCheck={false}
                        value={text}
                        placeholder={'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX'}
                        aria-label={t('SYNC_CODE')}
                        aria-invalid={wrong}
                        disabled={busy}
                        onChange={onChange}
                        onSubmit={onJoin}
                    />
                </label>
                <RowButton label={t('BUTTON_CANCEL')} disabled={busy} onClick={() => setJoining(null)} />
                <RowButton variant={'primary'} label={t('SYNC_JOIN')} disabled={busy || text.trim() === ''} onClick={onJoin} />
            </Row>
        );
    }

    if (sync === null) {
        return (
            <Row rowId={'sync'} label={t('SYNC')} description={t('SYNC_DESC')} stackOnPhone={true}>
                <RowButton label={t('SYNC_CHOOSE')} disabled={busy} onClick={onChoose} />
            </Row>
        );
    }

    const { folder, problem } = sync;
    const description = problem !== null ?
        t(PROBLEMS[problem], { folder })
        :
        shown ? t('SYNC_CODE_IS', { code: showCode(getCode() ?? '') }) : t('SYNC_ON', { folder });

    return (
        <Row rowId={'sync'} label={t('SYNC')} description={description} stackOnPhone={true}>
            <RowButton label={t('SYNC_STOP')} disabled={busy} onClick={onStop} />
            {problem === 'folder' ? <RowButton label={t('TRY_AGAIN')} disabled={busy} onClick={() => window.location.reload()} /> : null}
            {
                problem === 'server' ? null : problem !== null ?
                    <RowButton label={t('SYNC_CHOOSE_AGAIN')} disabled={busy} onClick={onChoose} />
                    :
                    shown ?
                        <RowButton label={t('SYNC_COPY_CODE')} onClick={onCopy} />
                        :
                        <RowButton label={t('SYNC_SHOW_CODE')} disabled={busy} onClick={() => setShown(true)} />
            }
        </Row>
    );
};

export default SyncRow;
