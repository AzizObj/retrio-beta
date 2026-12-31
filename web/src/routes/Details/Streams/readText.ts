// Copyright (C) 2026 The Noir Authors

// Some addons write with letters that only look like small capitals.
const SMALL_CAPITALS = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ';
const DECORATED = new RegExp(`[${SMALL_CAPITALS.replace('x', '')}]`, 'g');

// Plain letters, also for addons that decorate their words.
const readText = (text: string | null | undefined) => (text ?? '')
    .normalize('NFKC')
    .replace(DECORATED, (letter) => String.fromCharCode(97 + SMALL_CAPITALS.indexOf(letter)));

export default readText;
