// Copyright (C) 2026 The Noir Authors

const TIMEOUT = 2000;

// The address as another program can open it. Our streaming server refuses its own addresses without a key, and only
// the desktop app can make one. Every other address stays the same.
const getOpenAddress = ({ active, on, off, send }: Shell, address: string) => new Promise<string>((resolve) => {
    if (!active) {
        resolve(address);
        return;
    }
    const finish = (open: string) => {
        clearTimeout(timer);
        off('open-address', onAnswer);
        resolve(open);
    };
    const onAnswer = (answer: { address: string, open: string }) => {
        if (answer.address === address) finish(answer.open);
    };
    const timer = setTimeout(() => finish(address), TIMEOUT);
    on('open-address', onAnswer);
    send('read-open-address', address);
});

export default getOpenAddress;
