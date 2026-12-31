// Copyright (C) 2026 The Noir Authors

// The scene only moves in the window that the person is using. A minimized window of the app still counts as
// visible, so the focus is what tells.
const isWindowInUse = () => !document.hidden && document.hasFocus();

const watchWindowInUse = (onChange: () => void) => {
    window.addEventListener('focus', onChange);
    window.addEventListener('blur', onChange);
    document.addEventListener('visibilitychange', onChange);

    return () => {
        window.removeEventListener('focus', onChange);
        window.removeEventListener('blur', onChange);
        document.removeEventListener('visibilitychange', onChange);
    };
};

export {
    isWindowInUse,
    watchWindowInUse,
};
