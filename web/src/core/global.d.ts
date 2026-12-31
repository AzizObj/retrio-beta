interface Window {
    core: CoreTransport | null | undefined,
    // From index.html: takes the startup screen away.
    finishBoot?: (now?: boolean) => void,
    onCoreEvent: ((event: NewStateEvent | CoreEventEvent) => void) | null;
}

interface FocusOptions {
    focusVisible?: boolean,
}

interface Bridge {
    call(action: string[], args: any[]): Promise<any>,
}
