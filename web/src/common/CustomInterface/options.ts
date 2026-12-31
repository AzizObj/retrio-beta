// Copyright (C) 2026 The Noir Authors

// Every choice, from the least to the most. The styles read them as "data-ui-*" attributes of the page.
const OPTIONS = {
    posters: ['small', 'medium', 'large'],
    names: ['always', 'hover'],
    font: ['jakarta', 'classic'],
    weight: ['regular', 'bold'],
    scene: ['subtle', 'balanced', 'vivid'],
    motion: ['off', 'full'],
} as const;

type Option = keyof typeof OPTIONS;
type Options = { [Key in Option]: typeof OPTIONS[Key][number] };

const LAYOUTS = ['cinema', 'dock'] as const;

type Layout = typeof LAYOUTS[number];

const SHARED = { font: 'jakarta', weight: 'regular', scene: 'balanced', motion: 'full' } as const;

// How each layout looks before the person changes anything.
const DEFAULTS: Record<Layout, Options> = {
    cinema: { ...SHARED, posters: 'large', names: 'hover' },
    dock: { ...SHARED, posters: 'medium', names: 'always' },
};

const OPTION_KEYS = Object.keys(OPTIONS) as Option[];
// This one belongs to the picture behind the pages, and the theme of the identity has none.
const PICTURE_KEYS: Option[] = ['scene'];

const getOptionKeys = (hasPicture: boolean): Option[] => OPTION_KEYS.filter((key) => hasPicture || !PICTURE_KEYS.includes(key));

// What takes the place of a choice that is not there any more.
const REPLACED: Partial<Record<Option, Record<string, string>>> = {
    posters: { huge: 'large' },
    names: { hidden: 'hover' },
    weight: { medium: 'bold' },
    scene: { off: 'subtle' },
    motion: { calm: 'off' },
};

const isLayout = (value: unknown): value is Layout => LAYOUTS.includes(value as Layout);

// Drops whatever this version does not know.
const cleanOptions = (value: unknown): Partial<Options> => {
    if (typeof value !== 'object' || value === null) return {};
    return Object.fromEntries(
        OPTION_KEYS
            .map((key) => [key, (value as Record<string, string>)[key]] as const)
            .map(([key, choice]) => [key, REPLACED[key]?.[choice] ?? choice] as const)
            .filter(([key, choice]) => (OPTIONS[key] as readonly unknown[]).includes(choice))
    );
};

export { DEFAULTS, LAYOUTS, OPTIONS, OPTION_KEYS, cleanOptions, getOptionKeys, isLayout };
export type { Layout, Option, Options };
