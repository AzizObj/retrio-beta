// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useCore } = require('stremio/core');
const { useModelState } = require('stremio/common');

const useSearch = (queryParams) => {
    const core = useCore();
    const [reloads, reload] = React.useReducer((count) => count + 1, 0);
    const action = React.useMemo(() => {
        const query = queryParams.get('search') ?? queryParams.get('query');
        if (query?.length > 0) {
            return {
                action: 'Load',
                args: {
                    model: 'CatalogsWithExtra',
                    args: {
                        extra: [
                            ['search', query]
                        ]
                    }
                }
            };
        } else {
            return {
                action: 'Unload'
            };
        }
    }, [queryParams]);
    const loadRange = React.useCallback((range) => {
        core.transport.dispatch({
            action: 'CatalogsWithExtra',
            args: {
                action: 'LoadRange',
                args: range
            }
        }, 'search');
    }, []);
    // The core keeps the answers to the same word, the failed ones too, until the word is left.
    React.useEffect(() => {
        if (reloads === 0) return;
        core.transport.dispatch({ action: 'Unload' }, 'search');
        core.transport.dispatch(action, 'search');
    }, [reloads]);
    const search = useModelState({ model: 'search', action });
    return [search, loadRange, reload];
};

module.exports = useSearch;
