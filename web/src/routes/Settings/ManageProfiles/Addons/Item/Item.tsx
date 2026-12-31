import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Item.less';
import Icon from '@stremio/stremio-icons/react';
import { Button } from 'stremio/components';
import { withoutOldPicture } from 'stremio/common/Films/oldPictures';
import Image from 'stremio/components/Image';

type Props = Addon & {
    handleUninstall: (addon: Addon) => void;
};

const Item = ({ handleUninstall, ...addon }: Props) => {
    const { t } = useTranslation();
    const logo = withoutOldPicture(addon.manifest.logo);

    return (
        <div key={addon.transportUrl} className={styles['item']}>
            <div className={styles['content']}>
                {
                    logo ?
                        <Image
                            className={styles['icon']}
                            src={logo}
                            alt={addon.manifest.name}
                        />
                        :
                        <Icon className={styles['icon']} name={'addons'} />
                }
                <div className={styles['title']} dir={'auto'}>{addon.manifest.name}</div>
            </div>
            {!addon.flags?.protected && (
                <Button
                    className={styles['action']}
                    aria-label={t('ADDON_UNINSTALL')}
                    onClick={() => handleUninstall(addon)}
                >
                    <Icon className={styles['icon']} name={'bin'} />
                </Button>
            )}
        </div>
    );
};

export default Item;
