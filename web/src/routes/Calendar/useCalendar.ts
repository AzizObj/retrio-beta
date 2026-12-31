// Copyright (C) 2017-2024 Smart code 203358507

import React from 'react';
import { Params } from 'react-router';
import { useCore } from 'stremio/core';
import { useModelState } from 'stremio/common';

const MINUTE = 60 * 1000;

const useCalendar = (urlParams: Readonly<Params<string>>): [Calendar, () => void] => {
    const core = useCore();
    const action = React.useMemo(() => {
        const args = urlParams.year && urlParams.month ? {
            year: parseInt(urlParams.year),
            month: parseInt(urlParams.month),
            day: urlParams.day ? parseInt(urlParams.day) : null,
        } : null;

        return {
            action: 'Load',
            args: {
                model: 'Calendar',
                args,
            },
        };
    }, [urlParams]);

    const calendar = useModelState({ model: 'calendar', action }) as Calendar;
    // The core keeps what an add-on said, an error too, until the calendar is left.
    const reload = React.useCallback(() => {
        core.transport.dispatch({ action: 'Unload' }, 'calendar');
        core.transport.dispatch(action, 'calendar');
    }, [core, action]);

    // The page may stand there all night, and in the morning it is another day.
    const day = React.useRef(new Date().toDateString());
    React.useEffect(() => {
        const interval = setInterval(() => {
            const today = new Date().toDateString();
            if (today === day.current) return;
            day.current = today;
            core.transport.dispatch(action, 'calendar');
        }, MINUTE);
        return () => clearInterval(interval);
    }, [core, action]);

    return [calendar, reload];
};

export default useCalendar;
