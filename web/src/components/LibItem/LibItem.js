// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const { default: getMetaDetailsHref } = require('stremio/common/getMetaDetailsHref');
const { useName, usePosters } = require('stremio/common/Films');
const { default: usePreparedFilm } = require('stremio/common/usePreparedFilm');
const { default: MetaItem } = require('stremio/components/MetaItem');
const { default: toPreview } = require('./toPreview');
const { default: useLibItemMenu } = require('./useLibItemMenu');
const { default: useWatchCard } = require('./useWatchCard');

const LibItem = ({ _id, removable, notifications, watched, started, detailsVideosFirst, peek, ...props }) => {
    const name = useName({ id: _id, type: props.type, name: props.name });
    // A channel brings its picture with something of its own over it.
    const isPlain = props.poster === null || typeof props.poster !== 'object';
    const posters = usePosters(isPlain ? { id: _id, type: props.type } : {}, isPlain ? props.poster : null);
    const newEpisodes = notifications.items?.[_id];
    const newVideos = Math.min(newEpisodes?.length ?? 0, 99);
    const { caption, percent, place, playerHref, newEpisodeHref } = useWatchCard(props, _id, newEpisodes);
    // The mouse is on a play button, so the film gets ready while the person presses it.
    const [playPointed, setPlayPointed] = React.useState(false);
    usePreparedFilm(playPointed ? place : null);
    // What goes on with the title opens the sources page, which plays by itself: the saved place with a new link, or the best
    // source. A new episode comes first. The reel, the menu and the bigger card all lead to the same one.
    // The poster only opens the page, for whoever wants to read about the episode.
    const isStarted = started || percent > 0 || newEpisodeHref !== null;
    const playPage = newEpisodeHref ?? props.deepLinks?.metaDetailsStreams;
    const playHref = isStarted || typeof playerHref === 'string' ? playPage ? `${playPage}?play=1` : playerHref : null;
    const detailsHref = React.useMemo(() => {
        return (detailsVideosFirst ? null : newEpisodeHref) ?? getMetaDetailsHref(props.deepLinks, detailsVideosFirst);
    }, [props.deepLinks, detailsVideosFirst, newEpisodeHref]);

    // A library item knows only its name and poster; the card asks the addons for the rest.
    const peekItem = React.useMemo(() => {
        if (!peek) return undefined;
        const { type, name, poster, posterShape, behaviorHints, removed, temp, deepLinks } = props;
        return {
            ...toPreview({ _id, type, name, poster: poster ?? null, posterShape, behaviorHints: behaviorHints ?? {}, watched, deepLinks }),
            inLibrary: !removed && !temp,
            deepLinks: {
                metaDetailsVideos: deepLinks?.metaDetailsVideos ?? null,
                metaDetailsStreams: deepLinks?.metaDetailsStreams ?? null,
                // The link that played last can be an old one.
                player: playHref ?? deepLinks?.player ?? null,
            },
        };
    }, [peek, _id, props.type, props.name, props.poster, props.posterShape, props.behaviorHints, props.removed, props.temp, props.deepLinks, watched, playHref]);

    const { options, onSelect } = useLibItemMenu({
        id: _id,
        watched,
        removable,
        started: started || props.progress > 0,
        playHref,
        detailsHref,
    });

    return (
        <MetaItem
            className={props.className}
            name={name}
            poster={props.poster}
            posters={isPlain ? posters : undefined}
            posterShape={props.posterShape}
            progress={percent}
            caption={caption}
            href={detailsHref}
            watched={watched}
            newVideos={newVideos}
            options={options}
            onOption={onSelect}
            playHref={isStarted ? playHref : null}
            onPlayPoint={setPlayPointed}
            peek={peekItem}
        />
    );
};

LibItem.propTypes = {
    _id: PropTypes.string,
    type: PropTypes.string,
    name: PropTypes.string,
    poster: PropTypes.oneOfType([PropTypes.string, PropTypes.object]),
    posterShape: PropTypes.string,
    behaviorHints: PropTypes.object,
    removed: PropTypes.bool,
    temp: PropTypes.bool,
    removable: PropTypes.bool,
    progress: PropTypes.number,
    notifications: PropTypes.object,
    watched: PropTypes.bool,
    detailsVideosFirst: PropTypes.bool,
    peek: PropTypes.object,
    // It is in what the person is watching, even when the film is still at its beginning.
    started: PropTypes.bool,
    className: PropTypes.string,
    chosen: PropTypes.bool,
    itemKey: PropTypes.string,
    onPoint: PropTypes.func,
    onPointLeave: PropTypes.func,
    deepLinks: PropTypes.shape({
        metaDetailsVideos: PropTypes.string,
        metaDetailsStreams: PropTypes.string,
        player: PropTypes.string
    })
};

module.exports = React.memo(LibItem);
