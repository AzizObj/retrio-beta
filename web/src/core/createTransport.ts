import Bridge from '@stremio/stremio-core-web/bridge';
import { room } from 'stremio/common/People/room';

const worker = new Worker(`${process.env.COMMIT_HASH}/scripts/worker.js`);
// What the core asks of the page. It keeps what it knows in the room of whoever is here.
const page = {
    location,
    localStorage: room,
    onCoreEvent: (event: NewStateEvent | CoreEventEvent) => window.onCoreEvent?.(event),
};
const bridge = new Bridge(page, worker);

const createTransport = (): CoreTransport => {
    const init = (args: object): Promise<void> => {
        return bridge.call(['init'], [args]);
    };

    const pendingStates = new Map<string, Promise<object>>();

    const getState = (model: string): Promise<object> => {
        const pending = pendingStates.get(model);
        if (pending) {
            return pending.catch(() => bridge.call(['getState'], [model]));
        }

        const request: Promise<object> = bridge.call(['getState'], [model]);
        pendingStates.set(model, request);
        const settle = () => {
            if (pendingStates.get(model) === request) {
                pendingStates.delete(model);
            }
        };
        request.then(settle, settle);
        return request;
    };

    const dispatch = (action: DispatchAction, model?: string): Promise<void> => {
        pendingStates.clear();
        return bridge.call(['dispatch'], [action, model, location.hash]);
    };

    const encodeStream = (stream: Stream): Promise<string | null> => {
        return bridge.call(['encodeStream'], [stream]);
    };

    const decodeStream = (stream: string): Promise<Stream> => {
        return bridge.call(['decodeStream'], [stream]);
    };

    // Where films come from, see common/Films. The ready-made core answers nothing to this.
    const setFilms = (address: string | null): Promise<boolean | undefined> => {
        return bridge.call(['setFilms'], [address]);
    };

    return {
        init,
        getState,
        dispatch,
        encodeStream,
        decodeStream,
        setFilms,
    };
};

export default createTransport;
