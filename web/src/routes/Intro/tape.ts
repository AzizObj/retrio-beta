// Copyright (C) 2026 The Noir Authors

// The tape comes out of the stamp and makes the line to write on. Drawn on a page of 1920 by 1040, under the window bar.
export const PAGE = '0 40 1920 1040';

const START = 'M470 520C420 640 300 700 330 780c26 66 130 40 120-30-10-64-110-44-96 40 14 84 ';
const TO_LINE = `${START}130 56 330 6 40-10 70-12 116-12`;

export const LINE = [`${TO_LINE}H1640`];
// The answer was no, so it is cut.
export const CUT = [`${TO_LINE}H1330c34 0 50 12 58 40`, 'M1430 806c14-16 32-22 62-22H1640'];
// It turns back, so a second answer has its own line.
export const TWO_LINES = [`${START}160 70 250-20 70-70 110-126 230-126H1560c108 0 108 160 0 160H806`];
