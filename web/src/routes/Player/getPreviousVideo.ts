// Copyright (C) 2026 The Noir Authors

// The episodes are in order, and the specials (season 0) come last. They are not connected with the seasons.
const getPreviousVideo = (videos: VideoPlayer[], videoId: string | undefined): VideoPlayer | null => {
    const index = videos.findIndex(({ id }) => id === videoId);
    const previous = index > 0 ? videos[index - 1] : null;
    return previous !== null && (videos[index].season === 0) === (previous.season === 0) ? previous : null;
};

export default getPreviousVideo;
