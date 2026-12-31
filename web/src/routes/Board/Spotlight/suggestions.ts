// Copyright (C) 2026 The Noir Authors

type Item = Pick<MetaItemPreviewCatalogsWithExtra, 'id' | 'type' | 'background' | 'watched'>;

export const MOST = 6;

// The same title comes from many add-ons, and its id is the same in all of them.
export const keyOf = ({ type, id }: Pick<Item, 'id' | 'type'>) => `${type}/${id}`;

// One of each list in turn, so the first list does not take all the places.
const inTurn = <T>(lists: T[][]): T[] => {
    const longest = Math.max(0, ...lists.map(({ length }) => length));
    return Array.from({ length: longest }, (_, place) => lists.flatMap((list) => list.slice(place, place + 1))).flat();
};

const pick = <T extends Item>(items: T[], started: ReadonlySet<string>, withPicture: boolean): T[] => {
    const taken = new Set<string>();
    return items
        .filter((item) => {
            if (item.watched || started.has(item.id) || taken.has(item.id) || (withPicture && !item.background)) return false;
            taken.add(item.id);
            return true;
        })
        .slice(0, MOST);
};

// What the top of Home suggests: from the lists that the person chose for it, or from the first lists of the page. Never
// what they already started or watched, and only titles with a wide picture while the same lists have any.
export const getSuggestions = <T extends Item>(chosen: T[], lists: T[][], started: ReadonlySet<string>): T[] => {
    const all = inTurn(lists);
    return [[chosen, true], [chosen, false], [all, true], [all, false]]
        .map(([items, withPicture]) => pick(items as T[], started, withPicture as boolean))
        .find(({ length }) => length > 0) ?? [];
};
