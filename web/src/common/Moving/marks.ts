// Copyright (C) 2026 The Noir Authors

// The marks of a series, as the core writes them: the last episode that was watched, its place in the list, and a bit for
// every episode, packed. One that the core cannot read makes it refuse the whole library, so each is unpacked, and written anew when it is not whole.
// Which episodes they are says only the list of the series, and the core has it when somebody opens the series.
type Marks = {
    last: string,
    place: number,
    bits: Uint8Array,
    // It was unpacked to its end, and the core can read it as it is.
    isSound: boolean,
};

// More episodes than any series has. A few letters could be unpacked to more than the memory holds.
const MOST_BYTES = 1 << 16;

const pass = async (bytes: Uint8Array<ArrayBuffer>, { readable, writable }: CompressionStream | DecompressionStream): Promise<{ bytes: Uint8Array, isWhole: boolean } | null> => {
    const writer = writable.getWriter();
    writer.write(bytes).then(() => writer.close()).catch(() => undefined);
    const reader = readable.getReader();
    const all: number[] = [];
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return { bytes: Uint8Array.from(all), isWhole: true };
            if (all.length + value.length > MOST_BYTES) {
                reader.cancel().catch(() => undefined);
                return null;
            }
            value.forEach((byte: number) => all.push(byte));
        }
    } catch (_e) {
        // The core also takes what it gets out of one that ends too early.
        return all.length > 0 ? { bytes: Uint8Array.from(all), isWhole: false } : null;
    }
};

const readMarks = async (value: unknown): Promise<Marks | null> => {
    const parts = typeof value === 'string' ? /^([^]*):(\d{1,9}):([A-Za-z\d+/]+=*)$/.exec(value) : null;
    if (parts === null) return null;
    try {
        const packed = atob(parts[3]);
        const unpacked = await pass(Uint8Array.from(packed, (letter) => letter.charCodeAt(0)), new DecompressionStream('deflate'));
        if (unpacked === null) return null;
        // The core is stricter about how the letters end than the browser.
        const isSound = unpacked.isWhole && btoa(packed) === parts[3];
        return { last: parts[1], place: Number(parts[2]), bits: unpacked.bytes, isSound };
    } catch (_e) {
        return null;
    }
};

const writeMarks = async ({ last, place, bits }: Marks) => {
    const packed = await pass(Uint8Array.from(bits), new CompressionStream('deflate'));
    return packed === null ? null : `${last}:${place}:${btoa(Array.from(packed.bytes, (byte) => String.fromCharCode(byte)).join(''))}`;
};

// They are whole when they go as far as the last episode that was watched. Those that end too early still have the others.
// What is sound stays to the letter, so the same marks on both sides are the same.
const cleanMarks = async (value: unknown) => {
    const marks = await readMarks(value);
    const text = marks === null ? null : marks.isSound ? value as string : await writeMarks(marks);
    return { text, isWhole: marks !== null && text !== null && (marks.bits.length === 0 || marks.bits.length * 8 >= marks.place) };
};

export { cleanMarks, readMarks };
