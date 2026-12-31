// Copyright (C) 2026 The Noir Authors

import React, { memo, useMemo } from 'react';
import type { Note } from '../Streams/rightEpisode';
import StreamRow from '../Streams/Stream';
import SourceWords from './SourceWords';

type Props = Omit<React.ComponentProps<typeof StreamRow>, 'content' | 'note'> & {
    // It stopped in the middle of a video not long ago.
    broken: boolean,
    // It is not the episode, or not all of it.
    note: Note | null,
};

// One source of the list. An answer of another add-on leaves the rows that are there already as they are.
const SourceRow = ({ broken, note, ...props }: Props) => {
    const { stream, addonName } = props;
    const content = useMemo(() => <SourceWords stream={stream} addonName={addonName} broken={broken} note={note} />, [stream, addonName, broken, note]);

    return <StreamRow {...props} content={content} />;
};

export default memo(SourceRow);
