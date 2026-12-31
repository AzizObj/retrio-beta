// Copyright (C) 2026 The Noir Authors

const COUNT = 10;

// The account keeps a number from 0 to 11, and there are ten cassettes: 10 is the first one again, and 11 the second.
const getCassetteNumber = (avatar?: number | null) => {
    return typeof avatar === 'number' && Number.isInteger(avatar) && avatar >= 0 && avatar <= 11 ? avatar % COUNT : 0;
};

export default getCassetteNumber;
