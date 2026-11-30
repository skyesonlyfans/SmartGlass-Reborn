/* SmartGlass Reborn — catalogue + game companion data.
 * Library/apps launch by id over the protocol (`launch`). Game companion
 * modules are keyed by the running title's id in state.title.id; each module
 * declares panels the UI renders and actions it can send (`game.action`). */
(function (root) {
  'use strict';

  const GAMES = [
    { id: 'gta5', name: 'Grand Theft Auto V', kind: 'game', companion: 'gta' },
    { id: 'gta-online', name: 'GTA Online (Refi)', kind: 'game', companion: 'gta' },
    { id: 'minecraft', name: 'Minecraft: Xbox 360 Edition', kind: 'game', companion: 'minecraft' },
    { id: 'forza-horizon', name: 'Forza Horizon', kind: 'game', companion: 'forza' },
    { id: 'halo4', name: 'Halo 4', kind: 'game' },
    { id: 'skyrim', name: 'The Elder Scrolls V: Skyrim', kind: 'game' },
    { id: 'dashboard', name: 'Dashboard', kind: 'system' },
  ];

  const APPS = [
    { id: 'app-netflix', name: 'Netflix', kind: 'app' },
    { id: 'app-youtube', name: 'YouTube', kind: 'app' },
    { id: 'app-viu', name: 'Viu', kind: 'app' },
    { id: 'app-twitch', name: 'Twitch', kind: 'app' },
    { id: 'app-spotify', name: 'Spotify', kind: 'app' },
    { id: 'app-ie', name: 'Internet Explorer', kind: 'app' },
    { id: 'app-media', name: 'Media Player', kind: 'app' },
    { id: 'app-settings', name: 'Settings', kind: 'system' },
  ];

  /* GTA V / Online companion: Los Santos points of interest for the live map,
   * quick actions the original iFruit/SmartGlass era made standard, and the
   * stats block. Positions are normalised 0..1 over the map canvas. */
  const GTA_POIS = [
    { name: 'Ammu-Nation', x: 0.62, y: 0.58, kind: 'shop' },
    { name: 'Los Santos Customs', x: 0.55, y: 0.66, kind: 'shop' },
    { name: 'Safehouse', x: 0.48, y: 0.52, kind: 'home' },
    { name: 'Del Perro Pier', x: 0.18, y: 0.62, kind: 'fun' },
    { name: 'LSIA Airport', x: 0.38, y: 0.86, kind: 'travel' },
    { name: 'Maze Bank Tower', x: 0.52, y: 0.60, kind: 'work' },
    { name: 'Mount Chiliad', x: 0.46, y: 0.10, kind: 'fun' },
    { name: 'Sandy Shores Airfield', x: 0.66, y: 0.30, kind: 'travel' },
  ];
  const GTA_ACTIONS = [
    { action: 'setWaypoint', label: 'Set waypoint to tapped point' },
    { action: 'callContact', label: 'Call contact', data: { contact: 'Lester' } },
    { action: 'requestVehicle', label: 'Request personal vehicle' },
    { action: 'quickGps', label: 'Quick GPS: nearest spray shop', data: { target: 'paynspray' } },
  ];

  const COMPANIONS = {
    gta: { title: 'GTA Companion', games: ['gta5', 'gta-online'], actions: GTA_ACTIONS, pois: GTA_POIS },
    minecraft: {
      title: 'Minecraft Companion',
      games: ['minecraft'],
      actions: [
        { action: 'toggleMap', label: 'Toggle world map' },
        { action: 'dropPin', label: 'Drop a pin at player' },
        { action: 'timeSet', label: 'Set time: day', data: { time: 'day' } },
      ],
      pois: [
        { name: 'Spawn', x: 0.5, y: 0.5, kind: 'home' },
        { name: 'Village', x: 0.68, y: 0.4, kind: 'fun' },
        { name: 'Stronghold', x: 0.3, y: 0.72, kind: 'work' },
      ],
    },
    forza: {
      title: 'Forza Horizon Companion',
      games: ['forza-horizon'],
      actions: [
        { action: 'setRoute', label: 'Set route to festival' },
        { action: 'horn', label: 'Horn' },
        { action: 'photoMode', label: 'Photo mode' },
      ],
      pois: [
        { name: 'Horizon Festival', x: 0.5, y: 0.45, kind: 'home' },
        { name: 'Red Rock', x: 0.22, y: 0.3, kind: 'fun' },
        { name: 'Carson', x: 0.74, y: 0.62, kind: 'travel' },
      ],
    },
  };

  function companionForTitle(titleId) {
    for (const key of Object.keys(COMPANIONS)) {
      if (COMPANIONS[key].games.includes(titleId)) return Object.assign({ key }, COMPANIONS[key]);
    }
    return null;
  }

  const api = { GAMES, APPS, COMPANIONS, GTA_POIS, companionForTitle };
  root.SGRGames = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
