// Copyright (C) 2026 The Noir Authors

import React from 'react';
import Broken from './Broken';

type Props = {
    // Somebody who goes elsewhere sees that page, whatever went wrong on the one before.
    place?: string,
    // Everything is gone, not one page.
    isWhole?: boolean,
    children: React.ReactNode,
};

type State = { error: unknown, isBroken: boolean, place?: string, parts: string };

const WHOLE: State = { error: null, isBroken: false, parts: '' };

// Without it React takes the whole app away when one part of it fails, and an empty window is left.
class Crash extends React.Component<Props, State> {
    state: State = { ...WHOLE, place: this.props.place };

    static getDerivedStateFromError(error: unknown): Partial<State> {
        return { error, isBroken: true };
    }

    static getDerivedStateFromProps({ place }: Props, state: State): Partial<State> | null {
        return place === state.place ? null : { ...WHOLE, place };
    }

    componentDidCatch(_error: unknown, { componentStack }: React.ErrorInfo) {
        this.setState({ parts: componentStack ?? '' });
    }

    onRetry = () => this.setState(WHOLE);

    render() {
        const { isBroken, error, parts } = this.state;
        return isBroken ?
            <Broken error={error} parts={parts} isWhole={this.props.isWhole} onRetry={this.onRetry} />
            :
            this.props.children;
    }
}

export default Crash;
