// Copyright (C) 2026 The Noir Authors

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from 'stremio/common';
import { askEngine, giveKey, useEngine } from 'stremio/common/Films';
import TextInput from 'stremio/components/TextInput';
import { Row, RowButton } from '../components';
import styles from './KeyInput.less';

// Where TMDB shows the key of a signed-in person.
const KEY_PAGE = 'https://www.themoviedb.org/settings/api';

const FilmsRow = () => {
    const { t } = useTranslation();
    const toast = useToast();
    const engine = useEngine();
    const [text, setText] = useState('');
    const [checking, setChecking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    // TMDB may have refused the key since the app started.
    const base = engine?.base ?? null;
    useEffect(() => {
        if (base !== null) askEngine(base);
    }, [base]);

    const give = useCallback(async (key: string) => {
        setChecking(true);
        setProblem(null);
        const failure = await giveKey(key);
        setChecking(false);
        if (failure !== null) {
            setProblem(t(failure === 'key' ? 'FILMS_KEY_REFUSED' : 'FILMS_OFFLINE'));
            return;
        }

        setText('');
        if (key !== '') toast.show({ type: 'success', title: t('FILMS_SAVED'), timeout: 4000 });
    }, [t, toast]);

    const onSave = useCallback(() => {
        const key = text.trim();
        if (key !== '' && !checking) give(key);
    }, [text, checking, give]);

    const onRemove = useCallback(() => {
        give('');
    }, [give]);

    const onChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
        setText(event.target.value);
        setProblem(null);
    }, []);

    // Our server answers, so there is nothing to do here.
    if (engine === null || engine.ready && !engine.own) return null;

    const description = problem ?? t(!engine.ready ? 'FILMS_DESC' : engine.refused ? 'FILMS_REFUSED' : 'FILMS_CONNECTED');

    return (
        <Row rowId={'films'} label={t('FILMS')} description={description} icon={'movies'} stackOnPhone={true}>
            {
                engine.ready ?
                    <RowButton label={t('RATINGS_REMOVE')} disabled={checking} onClick={onRemove} />
                    :
                    <React.Fragment>
                        <label className={styles['key']}>
                            <TextInput
                                className={styles['input']}
                                type={'password'}
                                value={text}
                                placeholder={t('FILMS_KEY')}
                                aria-label={t('FILMS_KEY')}
                                aria-invalid={problem !== null}
                                readOnly={checking}
                                onChange={onChange}
                                onSubmit={onSave}
                            />
                        </label>
                        {
                            text.trim().length > 0 ?
                                <RowButton label={checking ? t('RATINGS_CHECKING') : t('RATINGS_SAVE')} variant={'primary'} disabled={checking} onClick={onSave} />
                                :
                                <RowButton label={t('RATINGS_GET_KEY')} href={KEY_PAGE} external={true} />
                        }
                    </React.Fragment>
            }
        </Row>
    );
};

export default FilmsRow;
