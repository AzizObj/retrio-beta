// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useCore } = require('stremio/core');
const useModelState = require('stremio/common/useModelState');

const useAddonDetails = (transportUrl) => {
    const action = React.useMemo(() => {
        if (typeof transportUrl === 'string') {
            return {
                action: 'Load',
                args: {
                    model: 'AddonDetails',
                    args: {
                        transportUrl
                    }
                }
            };
        } else {
            return {
                action: 'Unload'
            };
        }
    }, [transportUrl]);
    const core = useCore();
    // The core keeps what the add-on said, an error too, until its page is left.
    const reload = React.useCallback(() => {
        core.transport.dispatch({ action: 'Unload' }, 'addon_details');
        core.transport.dispatch(action, 'addon_details');
    }, [core, action]);
    return [useModelState({ model: 'addon_details', action }), reload];
};

module.exports = useAddonDetails;
