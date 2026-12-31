// Copyright (C) 2026 The Noir Authors

import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from '@stremio/stremio-icons/react';
import Button from 'stremio/components/Button';
import { Scores } from 'stremio/components/MetaPreview';
import { useName, useText } from 'stremio/common/Films';
import { withoutAddresses } from 'stremio/common/format';
import useCutText from 'stremio/common/useCutText';
import useAboutTitle from './useAboutTitle';
import styles from './TitleWindow.less';

type Props = {
    item: MetaItemPreviewCatalogsWithExtra,
};

// What a title is, and the two things to do with it from here.
const TitleDetails = ({ item }: Props) => {
    const { t } = useTranslation();
    const { years, length, genres, imdb, open, toggleLibrary } = useAboutTitle(item);
    const name = useName(item);
    const description = withoutAddresses(useText(item));
    const ref = useCutText<HTMLHeadingElement>(name);

    return (
        <div key={`${item.type}/${item.id}`} className={styles['details']}>
            <h1 ref={ref} className={styles['name']} dir={'auto'} title={name}>{name}</h1>
            <div className={styles['facts']}>
                {years !== null ? <span>{years}</span> : null}
                {length ? <span>{length}</span> : null}
                {genres.length > 0 ? <span>{genres}</span> : null}
            </div>
            <Scores className={styles['scores']} imdb={imdb} id={item.id} title={item.name} type={item.type} />
            <p className={styles['description']} dir={'auto'}>{description}</p>
            <div className={styles['keys']}>
                {open !== null ? <Button className={styles['main']} {...open}>{t('BOARD_OPEN')}</Button> : null}
                <Button className={styles['key']} activateOnSpace={true} title={item.inLibrary ? t('REMOVE_FROM_LIB') : undefined} aria-pressed={item.inLibrary} onClick={toggleLibrary}>
                    <Icon className={styles['icon']} name={item.inLibrary ? 'remove-from-library' : 'add'} />
                    {t(item.inLibrary ? 'BOARD_IN_LIBRARY' : 'ADD_TO_LIB')}
                </Button>
            </div>
        </div>
    );
};

export default TitleDetails;
