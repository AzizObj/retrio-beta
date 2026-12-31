import { useCallback } from 'react';
import { withPlainDigits } from 'stremio/common/format';
import { toInterfaceLanguage } from 'stremio/common/offeredLanguages';

const useCalendarDate = (profile: Profile) => {
    // The dates speak the language of the page around them.
    const language = withPlainDigits(toInterfaceLanguage(profile.settings.interfaceLanguage));
    const toMonth = useCallback((calendarDate: CalendarDate | CalendarSelectableDate | null, format: 'short' | 'long'): string => {
        if (!calendarDate) return '';

        const date = new Date();
        date.setDate(1);
        date.setMonth(calendarDate.month - 1);

        return date.toLocaleString(language, {
            month: format,
        });
    }, [language]);

    const toMonthYear = useCallback((calendarDate: CalendarDate | null): string => {
        if (!calendarDate) return '';

        const date = new Date();
        date.setDate(1);
        date.setMonth(calendarDate.month - 1);
        date.setFullYear(calendarDate.year);

        return date.toLocaleString(language, {
            month: 'long',
            year: 'numeric',
        });
    }, [language]);

    const toDayMonth = useCallback((calendarDate: CalendarDate | null): string => {
        if (!calendarDate) return '';

        const date = new Date(calendarDate.year, calendarDate.month - 1, calendarDate.day);

        const weekday = date.toLocaleString(language, { weekday: 'long' });
        return `${weekday} ${calendarDate.day} ${toMonth(calendarDate, 'long')}`;
    }, [language]);

    return {
        toMonth,
        toMonthYear,
        toDayMonth,
    };
};

export default useCalendarDate;
