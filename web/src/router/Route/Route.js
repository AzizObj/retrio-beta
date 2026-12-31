// Copyright (C) 2017-2023 Smart code 203358507

const React = require('react');
const PropTypes = require('prop-types');
const { ModalsContainerProvider } = require('../ModalsContainerContext');
const { RouteFocusedProvider } = require('stremio/common/useRouteFocused');
const { PageBeneathProvider } = require('../useReturnTo');
const { default: useKeptFocus } = require('./useKeptFocus');

const Route = ({ component, focused, pageBeneath }) => {
    const keptFocus = useKeptFocus(focused === true);

    return (
        <div className={'route-container'}>
            <RouteFocusedProvider value={focused}>
                <PageBeneathProvider value={pageBeneath}>
                    <ModalsContainerProvider>
                        <div {...keptFocus} className={'route-content'}>
                            {component}
                        </div>
                    </ModalsContainerProvider>
                </PageBeneathProvider>
            </RouteFocusedProvider>
        </div>
    );
};

Route.propTypes = {
    component: PropTypes.node,
    focused: PropTypes.bool,
    pageBeneath: PropTypes.string,
};

module.exports = Route;
