// Copyright (C) 2017-2026 Smart code 203358507

import React, { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Page } from '../components';
import ImportAccount from './ImportAccount';
import ProfileList from './ProfileList';

type Props = {
    profileId?: string,
    section?: string,
    onBack?: (event: React.MouseEvent<HTMLDivElement>) => void,
};

const ManageProfiles = ({ profileId, section, onBack }: Props) => {
    const { t } = useTranslation();
    const page = (children?: React.ReactNode) => (
        <Page title={t('USER_PROFILES_MANAGE_PROFILES')} scope={null} onBack={onBack}>{children}</Page>
    );

    return (
        <Suspense fallback={page()}>
            {profileId === 'import' ? <ImportAccount target={section} /> : page(<ProfileList />)}
        </Suspense>
    );
};

export default ManageProfiles;
