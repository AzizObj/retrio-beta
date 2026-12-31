// Copyright (C) 2026 The Noir Authors

type Meta = {
    id?: string,
    type?: string,
    links?: { name: string, category: string }[],
};

// The type of some addons, and the ids of catalogs that only have anime.
const CATALOG = /^(anime|kitsu|mal|anilist|anidb)\b/i;
// Addons translate the names of the genres.
const GENRE = /anim|أنمي|انمي|رسوم متحركة|アニメ|애니|аниме|мульт|动画|動畫|动漫|動漫/i;

const isAnimation = (meta?: Meta | null): boolean => {
    if (!meta) return false;

    return CATALOG.test(meta.type ?? '') || CATALOG.test(meta.id ?? '') ||
        (meta.links ?? []).some(({ name, category }) => /genre/i.test(category) && GENRE.test(name));
};

export default isAnimation;
