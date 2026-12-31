// Copyright (C) 2026 The Noir Authors

export type AddonKey = 'configure' | 'install' | 'installed' | 'remove' | 'share';

type Hinted = Pick<Addon, 'installed' | 'flags'> & { manifest: Pick<Addon['manifest'], 'behaviorHints'> };

// What can be done with an add-on, the thing that a person most likely came for first. That one is the big key, when
// it is not only to remove or to share. "Mine" is the page of the installed ones.
const getKeys = (addon: Hinted, isMine: boolean): AddonKey[] => {
    const hints = addon.manifest.behaviorHints;
    const mustConfigure = hints?.configurationRequired === true;
    const canConfigure = mustConfigure || hints?.configurable === true;
    const keys: (AddonKey | false)[] = isMine ?
        [canConfigure && 'configure', !addon.flags.protected && 'remove', 'share']
        :
        addon.installed ?
            ['installed', !addon.flags.protected && 'remove', 'share']
            :
            mustConfigure ?
                ['configure', 'share']
                :
                ['install', canConfigure && 'configure', 'share'];

    return keys.filter((key): key is AddonKey => key !== false);
};

export default getKeys;
