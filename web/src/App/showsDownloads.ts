// Copyright (C) 2026 The Noir Authors

// Whether the lock lets anyone see the films that are kept here. What stands behind a PIN stays there. Only the account
// knows the PINs of its profiles, though, and without the internet nobody can ask it: then these films are all there is.
const showsDownloads = (current: UserProfile | undefined, ofAccount: UserProfile[], isOnline: boolean): boolean => {
    return current?.hasPin !== true || !isOnline && ofAccount.some(({ _id }) => _id === current._id);
};

export default showsDownloads;
