// Copyright (C) 2017-2023 Smart code 203358507

const Addons = require('./Addons');
const Board = require('./Board');
const Discover = require('./Discover');
const Library = require('./Library');
const Calendar = require('./Calendar').default;
const { default: Details } = require('./Details');
const NotFound = require('./NotFound');
const Search = require('./Search');
const { default: Settings } = require('./Settings');
const Player = require('./Player');
const { default: Intro } = require('./Intro');
const { default: Move } = require('./Intro/Move');
const { default: FirstStart } = require('./FirstStart');
const { default: UserProfiles } = require('./UserProfiles');
const { default: ManageProfiles } = require('./ManageProfiles');
const { default: Downloads } = require('./Downloads');

module.exports = {
    Addons,
    Board,
    Discover,
    Library,
    Calendar,
    Details,
    NotFound,
    Search,
    Settings,
    Player,
    Intro,
    Move,
    FirstStart,
    UserProfiles,
    ManageProfiles,
    Downloads,
};
