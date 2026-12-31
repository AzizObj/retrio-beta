// Copyright (C) 2026 The Noir Authors

import useSecondChance from 'stremio/common/useSecondChance';

type List = { content?: { type: string, content?: unknown } | null };

// A search without any answer is made again by itself. Not when one of the add-ons did answer: the results would go away
// while somebody looks at them.
const useSearchAgain = (lists: List[], reload: () => void, isWaitingForKey: boolean) => {
    const isOver = !lists.some(({ content }) => content?.type === 'Ready' || content?.type === 'Loading');
    const didNotAnswer = lists.some(({ content }) => content?.type === 'Err' && content.content !== 'EmptyContent');
    useSecondChance(isOver && didNotAnswer && !isWaitingForKey, reload, true);
};

export default useSearchAgain;
