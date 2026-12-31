// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const classnames = require('classnames');
const { default: useRouteFocused } = require('stremio/common/useRouteFocused');
const useAnimationFrame = require('stremio/common/useAnimationFrame');
const useLiveRef = require('stremio/common/useLiveRef');
const { default: isTurned } = require('stremio/common/isTurned');
const { default: Tape } = require('stremio/components/Tape');
const styles = require('./styles');

// Of the whole bar.
const SAME_EDGE = 0.002;

const Slider = ({ className, value, pointed, buffered, minimumValue, maximumValue, disabled, onSlide, onComplete, tape, leavesArrows, hideHandle, parts, stepValue, label, valueText }) => {
    const minimum = minimumValue !== null && !isNaN(minimumValue) ? minimumValue : 0;
    const maximum = maximumValue !== null && !isNaN(maximumValue) ? maximumValue : 100;
    const currentValue = value !== null && !isNaN(value) ? Math.min(maximum, Math.max(minimum, value)) : 0;
    const bufferedValue = buffered !== null && !isNaN(buffered) ? Math.min(maximum, Math.max(minimum, buffered)) : 0;
    const minimumValueRef = useLiveRef(minimum);
    const maximumValueRef = useLiveRef(maximum);
    const stepValueRef = useLiveRef(stepValue !== null && !isNaN(stepValue) ? stepValue : null);
    const valueRef = useLiveRef(currentValue);
    const onSlideRef = useLiveRef(onSlide);
    const onCompleteRef = useLiveRef(onComplete);
    const sliderContainerRef = React.useRef(null);
    const routeFocused = useRouteFocused();
    const [requestThumbAnimation, cancelThumbAnimation] = useAnimationFrame();
    const calculateValueForMouseX = React.useCallback((mouseX) => {
        if (sliderContainerRef.current === null) {
            return 0;
        }

        const { x: sliderX, width: sliderWidth } = sliderContainerRef.current.getBoundingClientRect();
        const fromStart = isTurned(sliderContainerRef.current) ? sliderX + sliderWidth - mouseX : mouseX - sliderX;
        const thumbStart = Math.min(Math.max(fromStart, 0), sliderWidth);
        const value = (thumbStart / sliderWidth) * (maximumValueRef.current - minimumValueRef.current) + minimumValueRef.current;
        const normalizedValue = stepValueRef.current ? parseFloat((Math.round(value / stepValueRef.current) * stepValueRef.current).toFixed(2)) : value;
        return normalizedValue;
    }, []);
    const thumbWindowRef = React.useRef(window);
    const retainThumb = React.useCallback(() => {
        const thumbWindow = sliderContainerRef.current?.ownerDocument.defaultView ?? window;
        thumbWindowRef.current = thumbWindow;
        thumbWindow.addEventListener('blur', onBlur);
        thumbWindow.addEventListener('mouseup', onMouseUp);
        thumbWindow.addEventListener('touchend', onTouchEnd);
        thumbWindow.addEventListener('mousemove', onMouseMove);
        thumbWindow.addEventListener('touchmove', onTouchMove);
        const rootElement = thumbWindow.document.documentElement;
        rootElement.className = classnames(rootElement.className, styles['active-slider-within']);
    }, []);
    const releaseThumb = React.useCallback(() => {
        cancelThumbAnimation();
        const thumbWindow = thumbWindowRef.current;
        thumbWindow.removeEventListener('blur', onBlur);
        thumbWindow.removeEventListener('mouseup', onMouseUp);
        thumbWindow.removeEventListener('touchend', onTouchEnd);
        thumbWindow.removeEventListener('mousemove', onMouseMove);
        thumbWindow.removeEventListener('touchmove', onTouchMove);
        const rootElement = thumbWindow.document.documentElement;
        const classList = rootElement.className.split(' ');
        const classIndex = classList.indexOf(styles['active-slider-within']);
        if (classIndex !== -1) {
            classList.splice(classIndex, 1);
            rootElement.className = classnames(classList);
        }
    }, []);
    const onBlur = React.useCallback(() => {
        if (typeof onSlideRef.current === 'function') {
            onSlideRef.current(valueRef.current);
        }

        if (typeof onCompleteRef.current === 'function') {
            onCompleteRef.current(valueRef.current);
        }

        releaseThumb();
    }, []);
    const onMouseUp = React.useCallback((event) => {
        const value = calculateValueForMouseX(event.clientX);
        if (typeof onCompleteRef.current === 'function') {
            onCompleteRef.current(value);
        }

        releaseThumb();
    }, []);
    const onMouseMove = React.useCallback((event) => {
        requestThumbAnimation(() => {
            const value = calculateValueForMouseX(event.clientX);
            if (typeof onSlideRef.current === 'function') {
                onSlideRef.current(value);
            }
        });
    }, []);
    const onMouseDown = React.useCallback((event) => {
        if (event.button !== 0) {
            return;
        }

        const value = calculateValueForMouseX(event.clientX);
        if (typeof onSlideRef.current === 'function') {
            onSlideRef.current(value);
        }

        retainThumb();
    }, []);
    const onTouchStart = React.useCallback((event) => {
        const touch = event.touches[0];
        const value = calculateValueForMouseX(touch.clientX);
        if (typeof onSlideRef.current === 'function') {
            onSlideRef.current(value);
        }

        retainThumb();
        event.preventDefault();
    }, []);
    const onTouchMove = React.useCallback((event) => {
        requestThumbAnimation(() => {
            const touch = event.touches[0];
            const value = calculateValueForMouseX(touch.clientX);
            if (typeof onSlideRef.current === 'function') {
                onSlideRef.current(value);
            }
        });

        event.preventDefault();
    }, []);
    const onTouchEnd = React.useCallback((event) => {
        const touch = event.changedTouches[0];
        const value = calculateValueForMouseX(touch.clientX);
        if (typeof onCompleteRef.current === 'function') {
            onCompleteRef.current(value);
        }

        releaseThumb();
    }, []);
    React.useLayoutEffect(() => {
        if (!routeFocused || disabled) {
            releaseThumb();
        }
    }, [routeFocused, disabled]);
    React.useLayoutEffect(() => {
        return () => {
            releaseThumb();
        };
    }, []);
    const clampToUnitInterval = (value) => Math.max(0, Math.min(1, value));
    const range = (maximum - minimum) || 1;
    const toPosition = (absValue) => clampToUnitInterval((absValue - minimum) / range);

    const thumbPosition = toPosition(currentValue);
    const bufferedPosition = toPosition(bufferedValue);

    // Where the parts of the video start and end. Two that touch share one gap.
    const edges = (parts ?? []).flatMap(({ from, to }) => [toPosition(from), toPosition(to)]);
    const gaps = edges.filter((edge, at) => edge > 0 && edge < 1 && (at === 0 || edge - edges[at - 1] > SAME_EDGE));

    // The player's shortcuts already handle both arrows on its own bar, including hold and Shift.
    const onKeyDown = (event) => {
        if (leavesArrows || disabled || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.stopPropagation();
        event.preventDefault();
        const back = isTurned(event.currentTarget) ? 'ArrowRight' : 'ArrowLeft';
        const delta = (stepValue || 1) * (event.key === back ? -1 : 1);
        onComplete?.(Math.min(maximum, Math.max(minimum, Number((currentValue + delta).toFixed(2)))));
    };

    return (
        <div
            ref={sliderContainerRef}
            className={classnames(className, styles['slider-container'], { 'disabled': disabled })}
            role={'slider'}
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled}
            aria-label={label}
            aria-valuemin={minimum}
            aria-valuemax={maximum}
            aria-valuenow={currentValue}
            aria-valuetext={valueText}
            onKeyDown={onKeyDown}
            onMouseDown={disabled ? undefined : onMouseDown}
            onTouchStart={disabled ? undefined : onTouchStart}
        >
            {tape ?
                <Tape className={styles['tape']} progress={thumbPosition} buffered={bufferedPosition} gaps={gaps} handle={!hideHandle} pointed={Number.isFinite(pointed) ? toPosition(pointed) : null} />
                :
                <div className={styles['track']}>
                    <div className={styles['fill']} style={{ width: thumbPosition * 100 + '%' }} />
                    <div className={styles['thumb']} style={{ insetInlineStart: thumbPosition * 100 + '%' }} />
                </div>
            }
        </div>
    );
};

Slider.propTypes = {
    className: PropTypes.string,
    label: PropTypes.string,
    valueText: PropTypes.string,
    tape: PropTypes.bool,
    leavesArrows: PropTypes.bool,
    hideHandle: PropTypes.bool,
    value: PropTypes.number,
    pointed: PropTypes.number,
    buffered: PropTypes.number,
    minimumValue: PropTypes.number,
    maximumValue: PropTypes.number,
    stepValue: PropTypes.number,
    disabled: PropTypes.bool,
    onSlide: PropTypes.func,
    onComplete: PropTypes.func,
    parts: PropTypes.array,
};

module.exports = Slider;
