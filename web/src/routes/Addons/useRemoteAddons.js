// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useCore } = require('stremio/core');
const { useModelState } = require('stremio/common');

const useRemoteAddons = (urlParams) => {
    const core = useCore();
    const action = React.useMemo(() => {
        if (typeof urlParams.type === 'string' && typeof urlParams.transportUrl === 'string' && typeof urlParams.catalogId === 'string') {
            return {
                action: 'Load',
                args: {
                    model: 'CatalogWithFilters',
                    args: {
                        request: {
                            base: urlParams.transportUrl,
                            path: {
                                resource: 'addon_catalog',
                                type: urlParams.type,
                                id: urlParams.catalogId,
                                extra: []
                            }
                        }
                    }
                }
            };
        } else {
            return {
                action: 'Unload'
            };
        }
    }, [urlParams]);
    // The core keeps the answer of the same list, a failed one too, until the list is left.
    const reload = React.useCallback(() => {
        core.transport.dispatch({ action: 'Unload' }, 'remote_addons');
        core.transport.dispatch(action, 'remote_addons');
    }, [core, action]);
    return [useModelState({ model: 'remote_addons', action, deps: ['ctx'] }), reload];
};

module.exports = useRemoteAddons;
