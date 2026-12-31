// Copyright (C) 2026 The Noir Authors

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { useSearchParams } from 'react-router-dom';
import isLink from 'stremio/common/isLink';
import usePlayUrl from 'stremio/common/usePlayUrl';
import { useRouteActive } from 'stremio/common/useRouteFocused';

// The add-ons are asked when the typing rests, not for each letter.
const REST = 350;
const SHORTEST = 2;

const addressOf = (word: string) => word === '' ? '/search' : `/search?search=${encodeURIComponent(word)}`;

// What is written in the field, and the search of the page that follows it.
const useField = () => {
    const navigate = useNavigate();
    // The address and not the answers, which come later and could write over what was typed since.
    const [params] = useSearchParams();
    const address = params.get('search') ?? params.get('query') ?? '';
    const routeActive = useRouteActive();
    const { handlePlayUrl } = usePlayUrl();
    const inputRef = useRef<HTMLInputElement>(null);
    const [text, setText] = useState(address);
    // The word that the page was last sent to. Another one in the address came from a link or from going back.
    const sent = useRef(address);
    const timer = useRef<ReturnType<typeof setTimeout>>();

    const search = useCallback((word: string, replace: boolean) => {
        clearTimeout(timer.current);
        if (word === sent.current) return;
        sent.current = word;
        navigate(addressOf(word), { replace });
    }, [navigate]);

    useEffect(() => {
        if (address === sent.current) return;
        sent.current = address;
        setText(address);
    }, [address]);

    useEffect(() => () => clearTimeout(timer.current), []);

    // Whoever went to a title meanwhile is not brought back by a search that was still on its way.
    useEffect(() => {
        if (routeActive) return;
        clearTimeout(timer.current);
        setText(sent.current);
    }, [routeActive]);

    // Ready for typing when the page opens. Whoever comes back to one of its cards stays there.
    useEffect(() => {
        const input = inputRef.current;
        if (!routeActive || input === null || input.closest('.route-container')?.contains(document.activeElement)) return;
        input.focus();
    }, [routeActive]);

    const write = useCallback((value: string) => {
        setText(value);
        clearTimeout(timer.current);
        const word = value.trim();
        if (isLink(word)) return;
        if (word === '') search('', true);
        else if (word.length >= SHORTEST) timer.current = setTimeout(() => search(word, true), REST);
    }, [search]);

    const onChange = useCallback((event: ChangeEvent<HTMLInputElement>) => write(event.currentTarget.value), [write]);

    const onPaste = useCallback((event: ClipboardEvent<HTMLInputElement>) => {
        const pasted = event.clipboardData.getData('text');
        if (isLink(pasted)) handlePlayUrl(pasted);
    }, [handlePlayUrl]);

    const onClear = useCallback(() => {
        write('');
        inputRef.current?.focus();
    }, [write]);

    const onChoose = useCallback((word: string) => {
        setText(word);
        search(word, true);
        inputRef.current?.focus();
    }, [search]);

    // What Enter does with the field alone: a link plays, and a word is searched at once.
    const submit = useCallback(() => {
        const word = text.trim();
        if (isLink(word)) handlePlayUrl(word);
        else if (word !== '') search(word, true);
    }, [text, search, handlePlayUrl]);

    return { inputRef, text, onChange, onPaste, onClear, onChoose, submit };
};

export default useField;
