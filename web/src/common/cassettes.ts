// Copyright (C) 2026 The Noir Authors

export type Cassette = {
    // The whole cassette, and its face alone for small round places.
    cassette: string,
    face: string,
    // The colors of its front from the top down, of its side, and of the edge under that. The cover of a picture has them too.
    front: [string, string, string],
    side: string,
    foot: string,
};

const CASSETTES: Cassette[] = [
    { cassette: require('/assets/images/profiles/cassette-0.svg'), face: require('/assets/images/profiles/face-0.svg'), front: ['#FFFBEE', '#F6EFD9', '#E3D8BA'], side: '#BC4B00', foot: '#8E3600' },
    { cassette: require('/assets/images/profiles/cassette-1.svg'), face: require('/assets/images/profiles/face-1.svg'), front: ['#DCE9EE', '#A9C6D2', '#7C9FAE'], side: '#2E4F63', foot: '#1D3441' },
    { cassette: require('/assets/images/profiles/cassette-2.svg'), face: require('/assets/images/profiles/face-2.svg'), front: ['#EADFF0', '#C5B1D1', '#9C86AA'], side: '#55425F', foot: '#382A40' },
    { cassette: require('/assets/images/profiles/cassette-3.svg'), face: require('/assets/images/profiles/face-3.svg'), front: ['#F6DDD8', '#E0AFA7', '#BC867E'], side: '#6A2F33', foot: '#471D20' },
    { cassette: require('/assets/images/profiles/cassette-4.svg'), face: require('/assets/images/profiles/face-4.svg'), front: ['#F7E8BE', '#E2C579', '#BD9A4B'], side: '#7A5F2B', foot: '#52401B' },
    { cassette: require('/assets/images/profiles/cassette-5.svg'), face: require('/assets/images/profiles/face-5.svg'), front: ['#D5ECE7', '#9ECBC2', '#70A299'], side: '#2D5B55', foot: '#1B3B37' },
    { cassette: require('/assets/images/profiles/cassette-6.svg'), face: require('/assets/images/profiles/face-6.svg'), front: ['#E1E5EA', '#B7BFC9', '#8B949F'], side: '#4B535E', foot: '#30363E' },
    { cassette: require('/assets/images/profiles/cassette-7.svg'), face: require('/assets/images/profiles/face-7.svg'), front: ['#F5D2C3', '#DF9E85', '#BA755B'], side: '#7C3420', foot: '#532012' },
    { cassette: require('/assets/images/profiles/cassette-8.svg'), face: require('/assets/images/profiles/face-8.svg'), front: ['#EEDDCB', '#D1B193', '#AB8869'], side: '#6B4A35', foot: '#472F20' },
    { cassette: require('/assets/images/profiles/cassette-9.svg'), face: require('/assets/images/profiles/face-9.svg'), front: ['#55504A', '#322E29', '#1F1C19'], side: '#BC4B00', foot: '#8E3600' },
];

export default CASSETTES;
