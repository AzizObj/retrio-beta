// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const { useCore } = require('stremio/core');
const { useModelState } = require('stremio/common');

const useBoard = () => {
    const core = useCore();
    const action = React.useMemo(() => ({
        action: 'Load',
        args: {
            model: 'CatalogsWithExtra',
            args: { extra: [] }
        }
    }), []);
    const loadRange = React.useCallback((range) => {
        core.transport.dispatch({
            action: 'CatalogsWithExtra',
            args: {
                action: 'LoadRange',
                args: range
            }
        }, 'board');
    }, []);
    // The core asks again only for the lists that did not come.
    const reload = React.useCallback(() => core.transport.dispatch(action, 'board'), []);
    const board = useModelState({ model: 'board', action, deps: ['ctx'] });

    return [board, loadRange, reload];
};

module.exports = useBoard;
