// Copyright (C) 2017-2026 Smart code 203358507

import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlatform, useToast } from 'stremio/common';
import { SOURCE } from 'stremio/common/Legal';
import { Cell, Group, LinkRow, Row, RowButton } from '../components';
import { PAGES } from '../constants';
import readLog from './readLog';
import styles from './Help.less';

type Props = {
    streamingServer: StreamingServer,
};

const Help = ({ streamingServer }: Props) => {
    const { t } = useTranslation();
    const { shell } = usePlatform();
    const toast = useToast();

    const versions = useMemo(() => {
        const settings = streamingServer?.settings?.type === 'Ready' ?
            streamingServer.settings.content as StreamingServerSettings : null;

        return [
            { id: 'vApp', label: t('SETTINGS_APP_VERSION'), value: process.env.VERSION, display: process.env.VERSION },
            { id: 'vBuild', label: t('SETTINGS_BUILD_VERSION'), value: process.env.COMMIT_HASH, display: process.env.COMMIT_HASH?.slice(0, 13) },
            ...(settings?.serverVersion ? [{ id: 'vServer', label: t('SETTINGS_SERVER_VERSION'), value: settings.serverVersion, display: settings.serverVersion }] : []),
            ...(typeof shell.state.version === 'string' ? [{ id: 'vShell', label: t('SETTINGS_SHELL_VERSION'), value: shell.state.version, display: shell.state.version }] : []),
        ];
    }, [t, streamingServer?.settings, shell.state.version]);

    const onCopyDetails = useCallback(async () => {
        const lines = versions.map(({ label, value }) => `${label}: ${value}`);
        const log = await readLog(shell);
        try {
            await navigator.clipboard.writeText(lines.concat(log ? ['', log] : []).join('\n'));
            toast.show({
                type: 'success',
                title: t('DETAILS_COPIED'),
                ...(log ? { message: t('DETAILS_COPIED_LOG'), timeout: 6000 } : { timeout: 2500 }),
            });
        } catch (error) {
            toast.show({ type: 'error', title: t('CORE_ERROR'), timeout: 4000 });
            console.error('Help', error);
        }
    }, [versions, shell, t, toast]);

    const onOpenLicenses = useCallback(() => shell.send('open-licenses'), [shell]);

    return (
        <React.Fragment>
            <Group small={true} title={t('SETTINGS_ABOUT_RETRIO')}>
                {
                    versions.map(({ id, label, value, display }) => (
                        <Cell key={id} rowId={id} label={label}>
                            <div className={styles['value']} title={value}>{display}</div>
                        </Cell>
                    ))
                }
                <Row rowId={'copyDetails'} variant={'end'}>
                    <RowButton label={t('SETTINGS_COPY_DETAILS')} onClick={onCopyDetails} />
                </Row>
            </Group>
            <Group small={true} title={t('SETTINGS_GROUP_LEGAL')}>
                <LinkRow label={t('TERMS_OF_SERVICE')} href={`#/settings/${PAGES.HELP}/terms`} />
                <LinkRow label={t('PRIVACY_POLICY')} href={`#/settings/${PAGES.HELP}/privacy`} />
                { SOURCE && <LinkRow label={t('SETTINGS_SOURCE_CODE')} href={SOURCE} /> }
                { shell.active && <LinkRow label={t('LICENSES')} onClick={onOpenLicenses} /> }
                <LinkRow label={'Big Buck Bunny © 2008 Blender Foundation · CC BY 3.0'} href={'https://peach.blender.org/about/'} />
            </Group>
        </React.Fragment>
    );
};

export default Help;
