// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { useTranslation } = require('react-i18next');
const { languages, usePlatform } = require('stremio/common');
const { SUBTITLES_SIZES, DEFAULT_SUBTITLES_LANGUAGE, LOCAL_SUBTITLES_LANGUAGE } = require('stremio/common/CONSTANTS');
const { Button, Toggle } = require('stremio/components');
const { default: Icon } = require('@stremio/stremio-icons/react');
const styles = require('./styles');
const { default: AutoSync } = require('./AutoSync');
const { default: Stepper } = require('./Stepper');
const { default: FontPicker } = require('./FontPicker');
const { default: SubtitleVariant } = require('./SubtitleVariant');
const { default: splitBest } = require('./splitBest');
const { snapSubtitleDelay, SUBTITLES_DELAY_STEP_MS } = require('../subtitleDelay');

const OFF_LANGUAGE = 'off';

const NOTHING_KNOWN = new Map();

const normalizeTracksLang = (tracks) => tracks.map((track) => ({
    ...track,
    lang: languages.toCode(track.lang ?? ''),
}));

const sortByValues = (items, values, getValue = (item) => item) => items.sort((a, b) => {
    const left = values.indexOf(getValue(a));
    const right = values.indexOf(getValue(b));
    if (left === -1 && right === -1) return 0;
    if (left === -1) return 1;
    if (right === -1) return -1;
    return left - right;
});

const SubtitlesMenu = React.memo(React.forwardRef((props, ref) => {
    const { t } = useTranslation();
    const getLanguageLabel = (lang) => lang === 'local' ? t('LOCAL') : languages.label(lang.trim() || 'und');
    const { shell } = usePlatform();
    const offset = React.useSyncExternalStore(props.clock.subscribeTime, () => props.offsetAt(props.clock.time()));
    const extraSubtitlesDelay = props.extraSubtitlesDelay === null ? null : props.manualDelay + offset;
    // mpv can move styled subtitles, the browser renderer cannot.
    const offsetLocked = props.assSubtitlesStylingActive && !shell.active;
    const subtitlesTracks = React.useMemo(() => {
        return normalizeTracksLang(Array.isArray(props.subtitlesTracks) ? props.subtitlesTracks : []);
    }, [props.subtitlesTracks]);

    const extraSubtitlesTracks = React.useMemo(() => {
        return normalizeTracksLang(Array.isArray(props.extraSubtitlesTracks) ? props.extraSubtitlesTracks : []);
    }, [props.extraSubtitlesTracks]);

    const allSubtitles = React.useMemo(() => {
        return subtitlesTracks.concat(extraSubtitlesTracks);
    }, [subtitlesTracks, extraSubtitlesTracks]);

    const selectedSubtitlesLanguage = React.useMemo(() => {
        return typeof props.selectedSubtitlesTrackId === 'string' ?
            subtitlesTracks
                .reduce((selectedSubtitlesLanguage, { id, lang }) => {
                    if (id === props.selectedSubtitlesTrackId) {
                        return lang;
                    }

                    return selectedSubtitlesLanguage;
                }, null)
            :
            typeof props.selectedExtraSubtitlesTrackId === 'string' ?
                extraSubtitlesTracks
                    .reduce((selectedSubtitlesLanguage, { id, lang }) => {
                        if (id === props.selectedExtraSubtitlesTrackId) {
                            return lang;
                        }

                        return selectedSubtitlesLanguage;
                    }, null)
                :
                null;
    }, [subtitlesTracks, extraSubtitlesTracks, props.selectedSubtitlesTrackId, props.selectedExtraSubtitlesTrackId]);

    const subtitlesLanguages = React.useMemo(() => {
        const userLanguage = languages.toCode(props.subtitlesLanguage) ?? DEFAULT_SUBTITLES_LANGUAGE;
        const interfaceLanguage = languages.toCode(props.interfaceLanguage) ?? DEFAULT_SUBTITLES_LANGUAGE;
        const priorities = [selectedSubtitlesLanguage, userLanguage, languages.toCode(props.secondarySubtitlesLanguage), LOCAL_SUBTITLES_LANGUAGE, interfaceLanguage];
        const langs = [...new Set(allSubtitles.map(({ lang }) => lang))]
            .sort((a, b) => a.localeCompare(b));
        return sortByValues(langs, priorities);
    }, [allSubtitles, props.subtitlesLanguage, props.secondarySubtitlesLanguage, selectedSubtitlesLanguage, props.interfaceLanguage]);

    // What somebody looks at stays where it is, until another language is chosen.
    const seen = React.useRef({ language: null, ids: [] });
    const { best, others } = React.useMemo(() => {
        const tracks = allSubtitles.filter(({ lang }) => lang === selectedSubtitlesLanguage);
        const kept = seen.current.language === selectedSubtitlesLanguage ? seen.current.ids : [];
        const split = splitBest(tracks, props.subtitlesAbout ?? NOTHING_KNOWN, kept);
        seen.current = { language: selectedSubtitlesLanguage, ids: split.best.map(({ track }) => track.id) };
        return split;
    }, [allSubtitles, selectedSubtitlesLanguage, props.subtitlesAbout]);
    const subtitlesTracksForLanguage = React.useMemo(() => best.concat(others).map(({ track }) => track), [best, others]);
    const onMouseDown = React.useCallback((event) => {
        event.nativeEvent.subtitlesMenuClosePrevented = true;
    }, []);
    const subtitlesLanguageOnSelect = React.useCallback((selectedLang) => {
        const { best, others } = splitBest(allSubtitles.filter(({ lang }) => lang === selectedLang), props.subtitlesAbout ?? NOTHING_KNOWN);
        const track = best.concat(others)[0]?.track;

        if (!track) {
            if (typeof props.onSubtitlesTrackSelected === 'function') {
                props.onSubtitlesTrackSelected(null);
            }
            if (typeof props.onExtraSubtitlesTrackSelected === 'function') {
                props.onExtraSubtitlesTrackSelected(null);
            }
        } else if (track.embedded) {
            if (typeof props.onSubtitlesTrackSelected === 'function') {
                props.onSubtitlesTrackSelected(track);
            }
        } else {
            if (typeof props.onExtraSubtitlesTrackSelected === 'function') {
                props.onExtraSubtitlesTrackSelected(track);
            }
        }
    }, [allSubtitles, props.subtitlesAbout, props.onSubtitlesTrackSelected, props.onExtraSubtitlesTrackSelected]);
    const subtitlesLanguageOnClick = React.useCallback((event) => {
        subtitlesLanguageOnSelect(event.currentTarget.dataset.lang);
    }, [subtitlesLanguageOnSelect]);
    const subtitlesTrackOnSelect = React.useCallback((track) => {
        if (track.embedded) {
            if (typeof props.onSubtitlesTrackSelected === 'function') {
                props.onSubtitlesTrackSelected(track);
            }
        } else {
            if (typeof props.onExtraSubtitlesTrackSelected === 'function') {
                props.onExtraSubtitlesTrackSelected(track);
            }
        }
    }, [props.onSubtitlesTrackSelected, props.onExtraSubtitlesTrackSelected]);
    const [fontListOpen, setFontListOpen] = React.useState(false);
    // A click without a pointer comes from the keyboard, which needs the focus to follow the view.
    const [fontFocus, setFontFocus] = React.useState(false);
    const openFontList = React.useCallback((event) => {
        setFontFocus(event.detail === 0);
        setFontListOpen(true);
    }, []);
    const closeFontList = React.useCallback((event) => {
        setFontFocus(event.detail === 0);
        setFontListOpen(false);
    }, []);
    const [more, setMore] = React.useState(false);
    // Most people never need the list, so it stays closed until somebody asks for it in this language.
    const [listLanguage, setListLanguage] = React.useState(null);
    const isListOpen = selectedSubtitlesLanguage !== null && listLanguage === selectedSubtitlesLanguage;
    // The best ones come into view by themselves, so nobody has to look for the end of them.
    const bestEndRef = React.useRef(null);
    React.useEffect(() => {
        if (isListOpen) bestEndRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [isListOpen]);
    // They open by themselves when the one on the screen is among them, until somebody closes them. The next one chosen
    // among them opens them again.
    const [othersOpen, setOthersOpen] = React.useState(null);
    React.useEffect(() => {
        setOthersOpen((open) => open || null);
    }, [selectedSubtitlesLanguage, props.selectedSubtitlesTrackId, props.selectedExtraSubtitlesTrackId]);
    const enabled = selectedSubtitlesLanguage !== null;
    const selected = subtitlesTracksForLanguage.findIndex(({ id }) =>
        id === props.selectedSubtitlesTrackId || id === props.selectedExtraSubtitlesTrackId);
    const count = subtitlesTracksForLanguage.length;
    const shownTitle = best.concat(others)[selected]?.title ?? null;
    // From here on nothing is known about them, so one line says what they are for.
    const next = best.findIndex(({ title }) => title === null);
    const isOthersOpen = othersOpen ?? selected >= best.length;
    const step = (delta) => subtitlesTrackOnSelect(subtitlesTracksForLanguage[(selected + delta + count) % count]);
    const sync = () => {
        props.autoSync.onClick();
        props.onClose();
    };
    const onSubtitlesDelayChanged = React.useCallback((value) => {
        if (typeof props.selectedExtraSubtitlesTrackId === 'string') {
            if (extraSubtitlesDelay !== null && !isNaN(extraSubtitlesDelay)) {
                if (typeof props.onExtraSubtitlesDelayChanged === 'function') {
                    const delay = Math.round(value * 1000);
                    props.onExtraSubtitlesDelayChanged(snapSubtitleDelay(delay, delay - extraSubtitlesDelay));
                }
            }
        }
    }, [props.selectedExtraSubtitlesTrackId, extraSubtitlesDelay, props.onExtraSubtitlesDelayChanged]);
    const onSubtitlesSizeChanged = React.useCallback((value) => {
        if (typeof props.selectedSubtitlesTrackId === 'string') {
            if (props.subtitlesSize !== null && !isNaN(props.subtitlesSize)) {
                if (typeof props.onSubtitlesSizeChanged === 'function') {
                    props.onSubtitlesSizeChanged(value);
                }
            }
        } else if (typeof props.selectedExtraSubtitlesTrackId === 'string') {
            if (props.extraSubtitlesSize !== null && !isNaN(props.extraSubtitlesSize)) {
                if (typeof props.onExtraSubtitlesSizeChanged === 'function') {
                    props.onExtraSubtitlesSizeChanged(value);
                }
            }
        }
    }, [props.selectedSubtitlesTrackId, props.selectedExtraSubtitlesTrackId, props.subtitlesSize, props.extraSubtitlesSize, props.onSubtitlesSizeChanged, props.onExtraSubtitlesSizeChanged]);
    const onSubtitlesOffsetChanged = React.useCallback((value) => {
        if (typeof props.selectedSubtitlesTrackId === 'string') {
            if (props.subtitlesOffset !== null && !isNaN(props.subtitlesOffset)) {
                if (typeof props.onSubtitlesOffsetChanged === 'function') {
                    props.onSubtitlesOffsetChanged(value);
                }
            }
        } else if (typeof props.selectedExtraSubtitlesTrackId === 'string') {
            if (props.extraSubtitlesOffset !== null && !isNaN(props.extraSubtitlesOffset)) {
                if (typeof props.onExtraSubtitlesOffsetChanged === 'function') {
                    props.onExtraSubtitlesOffsetChanged(value);
                }
            }
        }
    }, [props.selectedSubtitlesTrackId, props.selectedExtraSubtitlesTrackId, props.subtitlesOffset, props.extraSubtitlesOffset, props.onSubtitlesOffsetChanged, props.onExtraSubtitlesOffsetChanged]);
    const delayStepper = props.liveSync === 'ready' ?
        null
        :
        <Stepper
            accelerate
            className={styles['setting']}
            label={'DELAY'}
            value={extraSubtitlesDelay / 1000}
            unit={t('SECONDS_UNIT')}
            step={SUBTITLES_DELAY_STEP_MS / 1000}
            disabled={extraSubtitlesDelay === null}
            onChange={onSubtitlesDelayChanged}
        />;
    const sizeStepper = (
        <Stepper
            className={styles['setting']}
            label={'FILM_SIZE'}
            value={props.selectedSubtitlesTrackId ? props.subtitlesSize : props.selectedExtraSubtitlesTrackId ? props.extraSubtitlesSize : null}
            unit={'%'}
            step={25}
            min={SUBTITLES_SIZES[0]}
            max={SUBTITLES_SIZES[SUBTITLES_SIZES.length - 1]}
            disabled={props.assSubtitlesStylingActive || (props.selectedSubtitlesTrackId && props.subtitlesSize === null) || (props.selectedExtraSubtitlesTrackId && props.extraSubtitlesSize === null)}
            onChange={onSubtitlesSizeChanged}
        />
    );
    const offsetStepper = (
        <Stepper
            className={styles['setting']}
            label={'PLAYER_SUBTITLES_VERTICAL_POSITION'}
            value={props.selectedSubtitlesTrackId ? props.subtitlesOffset : props.selectedExtraSubtitlesTrackId ? props.extraSubtitlesOffset : null}
            unit={'%'}
            step={1}
            min={0}
            max={100}
            disabled={offsetLocked || (props.selectedSubtitlesTrackId && props.subtitlesOffset === null) || (props.selectedExtraSubtitlesTrackId && props.extraSubtitlesOffset === null)}
            onChange={onSubtitlesOffsetChanged}
        />
    );
    const fontButton = (
        <FontPicker.Button
            disabled={props.assSubtitlesStylingActive}
            focusOnMount={fontFocus}
            onClick={openFontList}
        />
    );
    if (fontListOpen) return <FontPicker.List focusOnMount={fontFocus} onClose={closeFontList} />;
    return (
        <div ref={ref} className={styles['subtitles']} onMouseDown={onMouseDown}>
            <h2>
                {t('SUBTITLES')}
                <Toggle
                    aria-label={t('SUBTITLES')}
                    className={styles['switch']}
                    checked={enabled}
                    disabled={subtitlesLanguages.length === 0}
                    onClick={() => subtitlesLanguageOnSelect(enabled ? OFF_LANGUAGE : subtitlesLanguages[0])}
                />
            </h2>
            {props.autoSync && <AutoSync {...props.autoSync} enabled={enabled && props.autoSync.enabled} onClick={sync} />}
            {subtitlesLanguages.length === 0 && <p className={styles['none']}>{t('FILM_NO_SUBTITLES')}</p>}
            {subtitlesLanguages.map((lang) => lang === selectedSubtitlesLanguage ?
                <React.Fragment key={lang}>
                    <div className={styles['chosen']}>
                        <div className={styles['chosen-language']}>{getLanguageLabel(lang)}</div>
                        {count > 1 && <div className={styles['variants']}>
                            <Button aria-label={t('FILM_PREVIOUS_VERSION')} onClick={() => step(-1)}><Icon name={'chevron-back'} /></Button>
                            <span>{t('FILM_VERSION', { number: selected + 1, total: count })}</span>
                            <Button aria-label={t('FILM_NEXT_VERSION')} onClick={() => step(1)}><Icon name={'chevron-forward'} /></Button>
                        </div>}
                    </div>
                    {count === 1 && <SubtitleVariant subtitle={best.concat(others)[0]} selected={selected === 0} onSelect={subtitlesTrackOnSelect} />}
                    {count > 1 && <Button className={classnames(styles['row'], styles['fold'])} aria-expanded={isListOpen} onClick={() => setListLanguage(isListOpen ? null : lang)}>
                        {t('FILM_SUB_CHANGE')}
                        {!isListOpen && shownTitle !== null && <small>{t(shownTitle)}</small>}
                        <Icon name={isListOpen ? 'chevron-up' : 'chevron-forward'} />
                    </Button>}
                    {isListOpen && count > 1 && best.length > 0 && <h3 className={styles['heading']}>{t('FILM_SUB_BEST')}</h3>}
                    {isListOpen && count > 1 && best.map((subtitle, index) => (
                        <React.Fragment key={subtitle.track.id}>
                            {index > 0 && index === next && <h3 className={styles['heading']}>{t('FILM_SUB_NEXT')}</h3>}
                            <SubtitleVariant subtitle={subtitle} number={index + 1} selected={index === selected} onSelect={subtitlesTrackOnSelect} />
                        </React.Fragment>
                    ))}
                    {isListOpen && count > 1 && others.length > 0 && <Button className={classnames(styles['row'], styles['others'])} aria-expanded={isOthersOpen} onClick={() => setOthersOpen(!isOthersOpen)}>
                        {t('FILM_SUB_OTHERS')}
                        <small>{others.length}</small>
                        <Icon name={isOthersOpen ? 'chevron-up' : 'chevron-forward'} />
                    </Button>}
                    {isListOpen && <div ref={bestEndRef} />}
                    {isListOpen && count > 1 && isOthersOpen && others.map((subtitle, index) => (
                        <SubtitleVariant key={subtitle.track.id} subtitle={subtitle} selected={best.length + index === selected} onSelect={subtitlesTrackOnSelect} />
                    ))}
                </React.Fragment>
                :
                <Button key={lang} className={styles['row']} data-lang={lang} onClick={subtitlesLanguageOnClick}>
                    {getLanguageLabel(lang)}
                </Button>
            )}
            <hr />
            {sizeStepper}
            <Button className={classnames(styles['row'], styles['fold'], styles['more'])} aria-expanded={more} onClick={() => setMore(!more)}>
                {t('MORE')}
                <small>{t('FILM_SUB_SETTINGS')}</small>
                <Icon name={more ? 'chevron-up' : 'chevron-forward'} />
            </Button>
            {more && <>
                {delayStepper}
                {offsetStepper}
                {fontButton}
                {props.liveSync && <Button
                    className={styles['row']}
                    disabled={props.liveSync !== 'ready'}
                    aria-busy={props.liveSync === 'preparing'}
                    tabIndex={props.liveSync === 'ready' ? 0 : -1}
                    onClick={props.liveSync === 'ready' ? props.onOpenLiveSync : undefined}
                >
                    {t('SUBTITLES_LIVE_SYNC_SHORT')}
                    <Icon name={'chevron-forward'} />
                </Button>}
            </>}
        </div>
    );
}));

SubtitlesMenu.displayName = 'SubtitlesMenu';

SubtitlesMenu.propTypes = {
    subtitlesLanguage: PropTypes.string,
    secondarySubtitlesLanguage: PropTypes.string,
    interfaceLanguage: PropTypes.string,
    subtitlesTracks: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        lang: PropTypes.string.isRequired,
        origin: PropTypes.string.isRequired,
        ass: PropTypes.bool
    })),
    selectedSubtitlesTrackId: PropTypes.string,
    subtitlesOffset: PropTypes.number,
    subtitlesSize: PropTypes.number,
    extraSubtitlesTracks: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string.isRequired,
        lang: PropTypes.string.isRequired,
        origin: PropTypes.string.isRequired,
        label: PropTypes.string,
        url: PropTypes.string,
        embedded: PropTypes.bool,
        local: PropTypes.bool,
        exclusive: PropTypes.bool,
        ass: PropTypes.bool
    })),
    subtitlesAbout: PropTypes.instanceOf(Map),
    selectedExtraSubtitlesTrackId: PropTypes.string,
    extraSubtitlesOffset: PropTypes.number,
    clock: PropTypes.object.isRequired,
    offsetAt: PropTypes.func.isRequired,
    manualDelay: PropTypes.number.isRequired,
    extraSubtitlesDelay: PropTypes.number,
    extraSubtitlesSize: PropTypes.number,
    assSubtitlesStylingActive: PropTypes.bool,
    liveSync: PropTypes.oneOf(['ready', 'preparing', 'disabled']),
    onSubtitlesTrackSelected: PropTypes.func,
    onExtraSubtitlesTrackSelected: PropTypes.func,
    onSubtitlesOffsetChanged: PropTypes.func,
    onSubtitlesSizeChanged: PropTypes.func,
    onExtraSubtitlesOffsetChanged: PropTypes.func,
    onExtraSubtitlesDelayChanged: PropTypes.func,
    onExtraSubtitlesSizeChanged: PropTypes.func,
    onOpenLiveSync: PropTypes.func,
    onClose: PropTypes.func,
    autoSync: PropTypes.shape({
        state: PropTypes.oneOf(['preparing', 'idle', 'syncing', 'synced', 'in-sync', 'no-match', 'error']).isRequired,
        progress: PropTypes.number,
        enabled: PropTypes.bool.isRequired,
        onClick: PropTypes.func.isRequired,
    }),
};

module.exports = SubtitlesMenu;
