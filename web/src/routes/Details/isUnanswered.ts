// Copyright (C) 2026 The Noir Authors

type Failure = { type?: string, content?: { message?: string } };

// Whether an add-on may still tell about a title when it is asked again. One that does not know it (404) will not.
const isUnanswered = (failure: unknown) => {
    const { type, content } = failure as Failure;
    return type === 'Env' && !content?.message?.endsWith('status code 404');
};

export default isUnanswered;
