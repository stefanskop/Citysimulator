'use strict';
// Game constants and definitions.
const MAP_SIZE = 128;
const TW = 64, TH = 32, HW = 32, HH = 16; // tile width/height in pixels (isometric)
const HZ = 8;                              // pixels per height level (hills)
const MAX_HEIGHT = 30;
const START_YEAR = 2000;
const FIRE_DAYS = 25;
const SAVE_VERSION = 5;
const ADMIN_PIN = '1156';

// Tile kinds
const K = { EMPTY: 0, ROAD: 1, POWER: 2, ROADPOWER: 3, ZONE: 4, BUILDING: 5, HIGHWAY: 6, MOTORWAY: 7, RAIL: 8, RAILROAD: 9 }; // RAILROAD = level crossing
// Zone types
const Z = { NONE: 0, R: 1, C: 2, I: 3, PORT: 4, AIR: 5 };
const ZONE_NAMES = ['', 'Residential', 'Commercial', 'Industrial', 'Seaport', 'Airport'];
// [light, dense] colors
const ZONE_COLORS = [null, ['#86e07a', '#2f8f3c'], ['#86bdf2', '#2b62bf'], ['#f4d67c', '#c78717'], ['#4fc3b8', '#4fc3b8'], ['#b39ddb', '#b39ddb']];
const zoneColor = (z, dense) => ZONE_COLORS[z][dense ? 1 : 0];

// Residents (R) or jobs (all others) per tile for each development level
const POP = [null, [0, 10, 30, 80, 200], [0, 5, 15, 40, 100], [0, 8, 20, 45, 80], [0, 12, 30, 60, 110], [0, 10, 25, 50, 90]];
const LEVEL_NAMES = [null,
  ['Empty lot', 'Small houses', 'Family homes', 'Apartments', 'High-rise apartments'],
  ['Empty lot', 'Small shops', 'Stores', 'Office building', 'Office tower'],
  ['Empty lot', 'Workshop', 'Factory', 'Large factory', 'Heavy industry'],
  ['Empty quay', 'Small quay', 'Warehouses', 'Container terminal', 'Large container port'],
  ['Empty field', 'Airfield', 'Regional airport', 'Airport', 'International airport']];

const COST = { road: 10, bridge: 60, highway: 40, hwBridge: 150, motorway: 100, mwBridge: 300, power: 5, powerWater: 25, bulldoze: 5,
  trees: 3, rubble: 2, plant: 6, terra: 15, water: 40, rail: 30, railBridge: 120, subway: 60, subwayWater: 120,
  tunnel: { road: 80, highway: 220, motorway: 450, rail: 160 } };
const UPKEEP = { road: 0.1, bridge: 0.5, highway: 0.4, hwBridge: 1.2, motorway: 0.8, mwBridge: 2, power: 0.05, rail: 0.3, railBridge: 1, subway: 0.5, tunnel: 1.2 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// cat = budget category. unlock = needed to build it. reward = free gift, only one allowed.
// park = park value per tile, landmark = attraction value, income = money per month.
// IMPORTANT: never change the order of this list - saved games store the position.
const BUILDINGS = [
  { key: 'coal', name: 'Coal Power Plant', size: 3, cost: 4000, upkeep: 30, power: 600, pollution: 255, ground: 'concrete', cat: 'power',
    desc: 'Produces a lot of electricity (600 units), but it pollutes the air.' },
  { key: 'wind', name: 'Wind Turbine', size: 1, cost: 400, upkeep: 3, power: 25, ground: 'grass', cat: 'power',
    desc: 'Clean energy from the wind. Produces a little electricity (25 units). Works best on hills.' },
  { key: 'solar', name: 'Solar Farm', size: 2, cost: 2200, upkeep: 12, power: 140, ground: 'grass', cat: 'power',
    desc: 'Clean energy from the sun (140 units). It does not pollute.' },
  { key: 'wtower', name: 'Water Tower', size: 1, cost: 350, upkeep: 4, water: 7, ground: 'grass', cat: 'water',
    desc: 'Supplies water to buildings within 7 tiles. Needs power.' },
  { key: 'pump', name: 'Water Pump', size: 2, cost: 1200, upkeep: 12, water: 15, needsWater: true, ground: 'concrete', cat: 'water',
    desc: 'Pumps fresh water for buildings within 15 tiles. Must be built next to a lake or river. Needs power.' },
  { key: 'police', name: 'Police Station', size: 2, cost: 900, upkeep: 25, radius: 15, cover: 'covPolice', ground: 'concrete', cat: 'police',
    desc: 'Police officers fight crime in the neighborhood.' },
  { key: 'fire', name: 'Fire Station', size: 2, cost: 900, upkeep: 25, radius: 15, cover: 'covFire', ground: 'concrete', cat: 'fire',
    desc: 'Firefighters put out fires quickly. Fires also start less often nearby.' },
  { key: 'school', name: 'School', size: 2, cost: 1100, upkeep: 30, radius: 16, cover: 'covEdu', ground: 'yard', cat: 'education',
    desc: 'Children learn to read and write here. High-rise homes need good education nearby.' },
  { key: 'hospital', name: 'Hospital', size: 2, cost: 1300, upkeep: 35, radius: 18, cover: 'covHealth', ground: 'concrete', cat: 'health',
    desc: 'Doctors keep your citizens healthy. People like to live near a hospital. Has a helicopter pad.' },
  { key: 'park', name: 'Small Park', size: 1, cost: 80, upkeep: 1, ground: 'park', cat: 'parks', park: 1,
    desc: 'A green place to relax. It raises the land value around it.' },
  { key: 'university', name: 'University', size: 3, cost: 6000, upkeep: 80, radius: 30, cover: 'covUni', ground: 'grass', cat: 'education',
    unlock: { pop: 4000 },
    desc: 'Students become engineers and managers. Office towers need a university or an airport. It also makes factories cleaner (high tech).' },
  { key: 'marina', name: 'Marina', size: 2, cost: 1500, upkeep: 8, needsWater: true, ground: 'grass', cat: 'parks', landmark: 2.5,
    unlock: { pop: 1000 },
    desc: 'A small harbor for sailing boats. Must be built next to water. People love to live near it.' },
  { key: 'seaport', name: 'Old Seaport', size: 3, cost: 8000, upkeep: 60, needsWater: true, pollution: 110, ground: 'concrete', cat: 'transport', hidden: true,
    desc: 'An old seaport from an earlier version of the game.' },
  { key: 'airport', name: 'Old Airport', size: 4, cost: 15000, upkeep: 120, pollution: 150, ground: 'grass', cat: 'transport', hidden: true,
    desc: 'An old airport from an earlier version of the game.' },
  // Rewards (first set)
  { key: 'fountain', name: 'Town Fountain', size: 1, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 2,
    unlock: { pop: 500 }, desc: 'A gift for your first 500 citizens. A pretty square with a fountain.' },
  { key: 'cityhall', name: 'City Hall', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 3,
    unlock: { pop: 2000 }, desc: 'Your town has 2,000 residents. Now you need a real city hall!' },
  { key: 'mansion', name: "Mayor's Mansion", size: 2, cost: 0, upkeep: 0, ground: 'garden', cat: 'reward', reward: true, landmark: 3,
    unlock: { pop: 10000 }, desc: 'A beautiful home for the mayor of a city with 10,000 residents.' },
  { key: 'stadium', name: 'Olympic Stadium', size: 3, cost: 0, upkeep: 0, ground: 'concrete', cat: 'reward', reward: true, landmark: 3, income: 200,
    unlock: { pop: 25000 }, desc: 'Your city could host the Olympic Games! Brings tourists and money.' },
  { key: 'goldtower', name: 'Golden Tower', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4,
    unlock: { funds: 1000000 }, desc: 'You saved one million dollars! This golden skyscraper shows everybody how rich your city is.' },
  { key: 'monument', name: 'Grand Monument', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4,
    unlock: { pop: 50000 }, desc: 'A monument for a great city of 50,000 people.' },
  // ---- new in version 3 ----
  { key: 'library', name: 'Library', size: 2, cost: 700, upkeep: 15, radius: 14, cover: 'covLib', ground: 'plaza', cat: 'education',
    unlock: { pop: 1000 }, desc: 'Books for everybody! Improves education and raises the land value a little.' },
  { key: 'playground', name: 'Playground', size: 1, cost: 120, upkeep: 1, ground: 'park', cat: 'parks', park: 1.1,
    desc: 'Swings and slides for the children. Families love it.' },
  { key: 'plaza', name: 'Town Square', size: 1, cost: 150, upkeep: 1, ground: 'plaza', cat: 'parks', park: 0.9,
    desc: 'A paved square with benches and trees. Nice between shops.' },
  { key: 'garden', name: 'Rose Garden', size: 2, cost: 450, upkeep: 4, ground: 'park', cat: 'parks', park: 1.3,
    desc: 'A garden full of flowers, hedges and a little pavilion.' },
  { key: 'citypark', name: 'City Park', size: 3, cost: 1000, upkeep: 8, ground: 'park', cat: 'parks', park: 1.5,
    unlock: { pop: 1500 }, desc: 'A big park with a pond, paths and many trees.' },
  { key: 'bigpark', name: 'Central Park', size: 4, cost: 1800, upkeep: 14, ground: 'park', cat: 'parks', park: 1.7, landmark: 1,
    unlock: { pop: 6000 }, desc: 'A huge park with a lake, a boat house and a band stand. The heart of a big city.' },
  { key: 'tennis', name: 'Tennis Arena', size: 2, cost: 2500, upkeep: 12, ground: 'park', cat: 'leisure', landmark: 1.5, income: 40,
    unlock: { pop: 3000 }, desc: 'Tennis courts and a small arena. Raises the land value and sells tickets.' },
  { key: 'basketball', name: 'Basketball Hall', hidden: true, size: 2, cost: 3000, upkeep: 15, ground: 'concrete', cat: 'leisure', landmark: 1.5, income: 60,
    unlock: { pop: 4000 }, desc: 'An indoor hall for basketball games. Fans spend money in the city.' },
  { key: 'mall', name: 'Shopping Mall', hidden: true, size: 3, cost: 9000, upkeep: 40, ground: 'concrete', cat: 'leisure', landmark: 1, income: 150, shopping: 250,
    unlock: { pop: 5000 }, desc: 'A big shopping center. People come from far away, so shops all over the city do better business.' },
  { key: 'football', name: 'Football Stadium', hidden: true, size: 4, cost: 12000, upkeep: 60, ground: 'concrete', cat: 'leisure', landmark: 2, income: 250, shopping: 200,
    unlock: { pop: 8000 }, desc: 'A big football stadium for 40,000 fans. Match days bring a lot of money to the city.' },
  // Rewards (second set)
  { key: 'clocktower', name: 'Clock Tower', size: 1, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 2,
    unlock: { pop: 1000 }, desc: 'A gift for 1,000 citizens. Now everybody is on time.' },
  { key: 'ferriswheel', name: 'Ferris Wheel', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 3, income: 50,
    unlock: { pop: 5000 }, desc: 'A big wheel with a great view over your city of 5,000 people.' },
  { key: 'zoo', name: 'City Zoo', size: 3, cost: 0, upkeep: 0, ground: 'garden', cat: 'reward', reward: true, landmark: 3, income: 100,
    unlock: { pop: 12000 }, desc: 'Elephants, giraffes and penguins for a city of 12,000.' },
  { key: 'opera', name: 'Opera House', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4,
    unlock: { pop: 15000 }, desc: 'Music and culture for 15,000 citizens.' },
  { key: 'tvtower', name: 'TV Tower', size: 1, cost: 0, upkeep: 0, ground: 'concrete', cat: 'reward', reward: true, landmark: 3,
    unlock: { pop: 20000 }, desc: 'A tall tower with a restaurant at the top. You can see it from everywhere.' },
  { key: 'cathedral', name: 'Cathedral', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4,
    unlock: { pop: 30000 }, desc: 'A great cathedral for a city of 30,000 people.' },
  { key: 'castle', name: 'Castle', size: 3, cost: 0, upkeep: 0, ground: 'garden', cat: 'reward', reward: true, landmark: 4, income: 80,
    unlock: { funds: 500000 }, desc: 'You saved half a million dollars. Time for a castle! Looks best on a hill.' },
  { key: 'lighthouse', name: 'Lighthouse', size: 1, cost: 0, upkeep: 0, ground: 'concrete', cat: 'reward', reward: true, landmark: 2, needsWater: true,
    unlock: { portJobs: 150 }, desc: 'Your seaport is doing well! A lighthouse shows ships the way. Must be built next to water.' },
  { key: 'observatory', name: 'Observatory', size: 2, cost: 0, upkeep: 0, ground: 'grass', cat: 'reward', reward: true, landmark: 2,
    unlock: { pop: 8000, uni: 1 }, desc: 'A gift for a city with a university. Scientists look at the stars. Looks best on a hill.' },
  { key: 'spacecenter', name: 'Space Center', size: 3, cost: 0, upkeep: 0, ground: 'concrete', cat: 'reward', reward: true, landmark: 4, income: 150,
    unlock: { pop: 75000 }, desc: 'Your city is so great that it sends rockets into space!' },
  // ---- new in version 5: garbage, public transport, bigger leisure buildings ----
  { key: 'garbage', name: 'Garbage Depot', size: 1, cost: 500, upkeep: 12, radius: 22, cover: 'covGarbage', ground: 'concrete', cat: 'garbage',
    desc: 'Garbage trucks collect the trash in a big area (22 tiles). They need a landfill, a recycling center or a waste-to-energy plant for the trash.' },
  { key: 'landfill', name: 'Landfill', size: 3, cost: 1200, upkeep: 10, pollution: 150, garbageCap: 6000, ground: 'dirt', cat: 'garbage',
    desc: "A big place for the city's trash – enough for about 6,000 people. It smells, so build it far away from homes." },
  { key: 'recycling', name: 'Recycling Center', size: 2, cost: 3500, upkeep: 25, pollution: 40, garbageCap: 9000, ground: 'concrete', cat: 'garbage',
    unlock: { pop: 4000 }, desc: 'Paper, glass and plastic get a second life. Takes the trash of 9,000 people and pollutes much less than a landfill.' },
  { key: 'incinerator', name: 'Waste-to-Energy Plant', size: 2, cost: 7000, upkeep: 40, power: 150, pollution: 170, garbageCap: 15000, ground: 'concrete', cat: 'garbage',
    unlock: { pop: 9000 }, desc: 'Burns the trash of 15,000 people and makes electricity from it (150 units). It pollutes the air.' },
  { key: 'busstop', name: 'Bus Stop', size: 1, cost: 150, upkeep: 4, radius: 7, cover: 'covTransit', needsRoad: true, ground: 'plaza', cat: 'transit',
    desc: 'Buses take people to work and to the shops, so there is less traffic on the roads nearby. Must be built next to a road.' },
  { key: 'trainstation', name: 'Train Station', size: 2, cost: 3000, upkeep: 30, radius: 14, cover: 'covTransit', needsRail: true, ground: 'plaza', cat: 'transit', income: 30,
    unlock: { pop: 1500 }, desc: 'Passengers and goods travel by train. Less traffic, more business. Must be built next to a railway. A railway to the edge of the map connects the station with the whole country.' },
  { key: 'subwaystation', name: 'Subway Station', size: 1, cost: 1500, upkeep: 20, radius: 10, cover: 'covTransit', needsSubway: true, ground: 'plaza', cat: 'transit', income: 20,
    unlock: { pop: 6000 }, desc: 'Build it on top of a subway tunnel. Stations that are connected by tunnels take a lot of traffic away and raise the land value.' },
  { key: 'megamall', name: 'Shopping Mall', size: 4, cost: 12000, upkeep: 50, ground: 'concrete', cat: 'leisure', landmark: 1.5, income: 200, shopping: 300,
    unlock: { pop: 5000 }, desc: 'A huge shopping center with a glass dome, a department store and a big car park. People come from far away, so shops all over the city do better business.' },
  { key: 'arena', name: 'Basketball Arena', size: 3, cost: 5000, upkeep: 20, ground: 'plaza', cat: 'leisure', landmark: 2, income: 90, shopping: 60,
    unlock: { pop: 4000 }, desc: 'A round arena for 15,000 basketball fans. Game nights bring money to the city.' },
  { key: 'bigstadium', name: 'Football Stadium', size: 5, cost: 16000, upkeep: 70, ground: 'concrete', cat: 'leisure', landmark: 2.5, income: 320, shopping: 220,
    unlock: { pop: 8000 }, desc: 'A big football stadium for 50,000 fans with a roof, floodlights and a car park. Match days bring a lot of money to the city.' },
  // more power plants (version 5)
  { key: 'gas', name: 'Gas Power Plant', size: 2, cost: 2500, upkeep: 20, power: 350, pollution: 130, ground: 'concrete', cat: 'power',
    unlock: { pop: 1000 }, desc: 'Burns natural gas. Produces 350 units of electricity and pollutes less than coal.' },
  { key: 'hydro', name: 'Hydroelectric Plant', size: 2, cost: 5000, upkeep: 15, power: 220, needsWater: true, ground: 'concrete', cat: 'power',
    unlock: { pop: 2500 }, desc: 'Clean energy from flowing water (220 units). Must be built next to a river or a lake.' },
  { key: 'nuclear', name: 'Nuclear Power Plant', size: 4, cost: 18000, upkeep: 120, power: 2000, pollution: 30, ground: 'concrete', cat: 'power',
    unlock: { pop: 12000 }, desc: 'A lot of electricity (2,000 units) with very little air pollution. It is expensive to build and to run.' },
  { key: 'fusion', name: 'Fusion Power Plant', size: 4, cost: 50000, upkeep: 200, power: 6000, ground: 'concrete', cat: 'power',
    unlock: { pop: 60000, uni: 1 }, desc: 'The energy of the future: it works like the sun. Huge amounts of clean electricity (6,000 units).' },
  // Rewards (third set)
  { key: 'bandstand', name: 'Music Pavilion', size: 1, cost: 0, upkeep: 0, ground: 'park', cat: 'reward', reward: true, landmark: 1.5,
    unlock: { pop: 250 }, desc: 'Your first 250 citizens love music! A little pavilion for concerts in the park.' },
  { key: 'windmill', name: 'Old Windmill', size: 1, cost: 0, upkeep: 0, ground: 'grass', cat: 'reward', reward: true, landmark: 2,
    unlock: { years: 3 }, desc: 'Your city is 3 years old. Celebrate with a historic windmill!' },
  { key: 'arch', name: 'Triumphal Arch', size: 1, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 3,
    unlock: { years: 10 }, desc: 'Ten years of good work! A great arch for the city anniversary.' },
  { key: 'museum', name: 'Science Museum', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 3, income: 60,
    unlock: { pop: 9000, lib: 1 }, desc: 'A gift for a city that loves books. Dinosaurs, robots and experiments for everybody.' },
  { key: 'botanic', name: 'Botanical Garden', size: 3, cost: 0, upkeep: 0, ground: 'garden', cat: 'reward', reward: true, landmark: 3, park: 2,
    unlock: { parks: 12 }, desc: 'You built 12 parks! A garden with glass houses full of plants from all over the world.' },
  { key: 'balloon', name: 'Balloon Field', size: 2, cost: 0, upkeep: 0, ground: 'grass', cat: 'reward', reward: true, landmark: 2, income: 40,
    unlock: { airJobs: 100 }, desc: 'Your airport is busy! Hot-air balloons fly over the city from this field.' },
  { key: 'aquarium', name: 'Aquarium', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 3, income: 80, needsWater: true,
    unlock: { pop: 18000 }, desc: 'Sharks, turtles and colorful fish for a city of 18,000. Must be built next to water.' },
  { key: 'racetrack', name: 'Race Track', size: 4, cost: 0, upkeep: 0, ground: 'grass', cat: 'reward', reward: true, landmark: 2, income: 150,
    unlock: { pop: 20000, regional: 1 }, desc: 'Your city is connected to the motorway network. Race cars come to the big race!' },
  { key: 'concert', name: 'Concert Hall', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4,
    unlock: { pop: 22000, uni: 1 }, desc: 'A modern concert hall with a wavy roof for a city of 22,000 and a university.' },
  { key: 'grandstation', name: 'Grand Central Station', size: 3, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4, cover: 'covTransit', radius: 16,
    unlock: { stations: 3 }, desc: 'You built 3 train stations! A beautiful old main station with a glass hall.' },
  { key: 'ecotower', name: 'Eco Tower', size: 1, cost: 0, upkeep: 0, ground: 'garden', cat: 'reward', reward: true, landmark: 3,
    unlock: { pop: 15000, recycling: 1 }, desc: 'A green skyscraper full of plants – a gift for a city that recycles its trash.' },
  { key: 'waterpark', name: 'Water Park', size: 3, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 3, income: 120,
    unlock: { pop: 35000 }, desc: 'Slides, wave pools and sun for 35,000 citizens.' },
  { key: 'amusement', name: 'Amusement Park', size: 4, cost: 0, upkeep: 0, ground: 'park', cat: 'reward', reward: true, landmark: 4, income: 220,
    unlock: { pop: 45000 }, desc: 'A roller coaster, a carousel and a big castle. Fun for 45,000 citizens and their visitors!' },
  { key: 'palace', name: 'Royal Palace', size: 3, cost: 0, upkeep: 0, ground: 'garden', cat: 'reward', reward: true, landmark: 4, income: 60,
    unlock: { funds: 250000 }, desc: 'You saved $250,000. A palace with a garden and golden roofs!' },
  { key: 'glasspyramid', name: 'Glass Pyramid', size: 2, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 4, income: 100,
    unlock: { funds: 2000000 }, desc: 'Two million dollars! A shining glass pyramid – a museum of modern art.' },
  { key: 'skytower', name: 'Sky Needle', size: 1, cost: 0, upkeep: 0, ground: 'plaza', cat: 'reward', reward: true, landmark: 5,
    unlock: { pop: 100000 }, desc: 'A metropolis of 100,000 people deserves the tallest tower in the country.' },
];
BUILDINGS.forEach((b, i) => { b.id = i + 1; });
const BLD = [null, ...BUILDINGS];
const BLD_BY_KEY = {};
BUILDINGS.forEach(b => { BLD_BY_KEY[b.key] = b; });
const BUDGET_CATS = ['power', 'water', 'police', 'fire', 'health', 'garbage', 'education', 'parks', 'leisure', 'transport', 'transit', 'reward'];

const ZONE_TOOL = (id, zone, dense, name, key, cost, desc, extra = {}) => ({ id, type: 'rect', zone, dense, name, key, cost, desc, ...extra });
const TOOLS = [
  { id: 'query', type: 'query', name: 'Inspect', emoji: '🔍', key: 'q',
    desc: 'Click on a tile to get information about it. Drag the map to move around.' },
  { id: 'bulldoze', type: 'rect', name: 'Bulldozer', emoji: '🚜', key: 'b', cost: COST.bulldoze,
    desc: 'Demolish buildings, roads and zones. It also clears trees and rubble. Drag to select an area.' },
  { id: 'raise', type: 'terra', name: 'Raise Land', emoji: '⛰️', cost: COST.terra,
    desc: 'Drag over an area to raise the land by one level. Raising water fills it with earth. The area must be free.' },
  { id: 'lower', type: 'terra', name: 'Lower Land', emoji: '🕳️', cost: COST.terra,
    desc: 'Drag over an area to lower the land by one level. If the land is already at the bottom, water comes up – you can dig rivers and lakes!' },
  { id: 'level', type: 'terra', name: 'Level Land', emoji: '📏', cost: COST.terra,
    desc: 'Drag from a tile to make the whole area as high as that first tile. Good for building on hills.' },
  { id: 'trees', type: 'rect', name: 'Plant Trees', emoji: '🌲', cost: COST.plant,
    desc: 'Plant a forest. Trees make the air cleaner and the land more valuable.' },
  { id: 'road', type: 'line', name: 'Road', key: 'r', cost: COST.road,
    desc: 'Drag to build a road. Every zone needs a road within 3 tiles. A road over water becomes a bridge ($60). Drag straight through a mountain to build a tunnel.' },
  { id: 'highway', type: 'line', name: 'Highway', key: 'h', cost: COST.highway,
    desc: 'A fast road with four lanes. It takes traffic away from the streets. Zones cannot use it directly – connect it to normal roads. Bridge: $150.' },
  { id: 'motorway', type: 'line', name: 'Motorway', key: 'm', cost: COST.motorway,
    desc: 'The biggest road with six lanes (in Germany: Autobahn). It only connects to highways. Build it to the edge of the map to connect your city with the whole country – that brings people and companies! Bridge: $300.' },
  { id: 'rail', type: 'line', name: 'Railway', key: 't', cost: COST.rail,
    desc: 'Drag to build train tracks. Trains need a train station. A railway to the edge of the map connects your city with the whole country. It can cross roads, but not highways. Bridge: $120.' },
  { id: 'subway', type: 'line', name: 'Subway Tunnel', emoji: '🚇', key: 'u', cost: COST.subway, unlock: { pop: 6000 }, ukey: 'subway',
    desc: 'Drag to dig a subway tunnel under the city. You can see the tunnels while this tool is selected. Build subway stations on top of the tunnels.' },
  { id: 'power', type: 'line', name: 'Power Line', key: 'p', cost: COST.power,
    desc: 'Drag to bring electricity across empty land. Roads, zones and buildings that touch each other carry electricity, too.' },
  ZONE_TOOL('zoneR', 1, 0, 'Residential – low density', '1', 10, 'Light green: houses and small apartment blocks. They need jobs, electricity and a road.'),
  ZONE_TOOL('zoneRD', 1, 1, 'Residential – high density', '2', 20, 'Dark green: big apartment blocks and residential towers. They need water and a good land value.'),
  ZONE_TOOL('zoneC', 2, 0, 'Commercial – low density', '3', 15, 'Light blue: small shops, cafés and stores. They need customers, so build them near homes.'),
  ZONE_TOOL('zoneCD', 2, 1, 'Commercial – high density', '4', 25, 'Dark blue: office buildings and skyscrapers. They need water and a good land value.'),
  ZONE_TOOL('zoneI', 3, 0, 'Industrial – low density', '5', 15, 'Light yellow: workshops and small factories. They pollute less than heavy industry.'),
  ZONE_TOOL('zoneID', 3, 1, 'Industrial – high density', '6', 25, 'Dark yellow: heavy industry with many jobs, but a lot of pollution. Needs water.'),
  ZONE_TOOL('zonePort', 4, 0, 'Seaport Zone', '7', 30, 'Zone land at the water. A seaport grows step by step: quays, warehouses, cranes and container ships. Ships bring work for the industry and money for the city.',
    { key2: 'zonePort', unlock: { pop: 2000 }, ukey: 'zonePort' }),
  ZONE_TOOL('zoneAir', 5, 0, 'Airport Zone', '8', 40, 'Zone a big area (at least 3 x 6 tiles) for an airport. It grows step by step: runway, hangars, terminals. Planes bring tourists and help commerce. It is loud!',
    { unlock: { pop: 5000 }, ukey: 'zoneAir' }),
  ...BUILDINGS.filter(b => !b.hidden).map(b => ({ id: 'b_' + b.key, type: 'building', building: b, name: b.name, cost: b.cost, desc: b.desc })),
];
// everything that can be locked: buildings and the two special zones
const UNLOCKABLES = [...BUILDINGS.filter(b => b.unlock), ...TOOLS.filter(t => t.ukey).map(t => ({ key: t.ukey, name: t.name, unlock: t.unlock }))];

// The toolbar: single tools or groups that open a menu.
const TOOL_GROUPS = [
  { id: 'g_query', name: 'Inspect', tools: ['query'] },
  { id: 'g_bulldoze', name: 'Bulldozer', tools: ['bulldoze'] },
  { id: 'g_land', name: 'Landscape', tools: ['raise', 'lower', 'level', 'trees'] },
  { id: 'g_roads', name: 'Roads', tools: ['road', 'highway', 'motorway'] },
  { id: 'g_transit', name: 'Public Transport', tools: ['b_busstop', 'rail', 'b_trainstation', 'subway', 'b_subwaystation'] },
  { id: 'g_power', name: 'Electricity', tools: ['power', 'b_coal', 'b_gas', 'b_wind', 'b_solar', 'b_hydro', 'b_nuclear', 'b_fusion'] },
  { id: 'g_water', name: 'Water', tools: ['b_wtower', 'b_pump'] },
  { id: 'g_zoneR', name: 'Residential', tools: ['zoneR', 'zoneRD'] },
  { id: 'g_zoneC', name: 'Commercial', tools: ['zoneC', 'zoneCD'] },
  { id: 'g_zoneI', name: 'Industrial', tools: ['zoneI', 'zoneID'] },
  { id: 'g_ports', name: 'Seaport & Airport', tools: ['zonePort', 'zoneAir'] },
  { id: 'g_safety', name: 'Safety, Health & Garbage', tools: ['b_police', 'b_fire', 'b_hospital', 'b_garbage', 'b_landfill', 'b_recycling', 'b_incinerator'] },
  { id: 'g_edu', name: 'Education', tools: ['b_school', 'b_library', 'b_university'] },
  { id: 'g_parks', name: 'Parks', tools: ['b_park', 'b_playground', 'b_plaza', 'b_garden', 'b_citypark', 'b_bigpark', 'b_marina'] },
  { id: 'g_leisure', name: 'Sports & Leisure', tools: ['b_tennis', 'b_arena', 'b_megamall', 'b_bigstadium'] },
  { id: 'g_rewards', name: 'Rewards', tools: BUILDINGS.filter(b => b.reward).map(b => 'b_' + b.key) },
];

const OVERLAYS = [
  { id: 'none', name: 'No overlay' },
  { id: 'power', name: 'Electricity' },
  { id: 'water', name: 'Water supply' },
  { id: 'landvalue', name: 'Land value' },
  { id: 'pollution', name: 'Pollution' },
  { id: 'crime', name: 'Crime' },
  { id: 'traffic', name: 'Traffic' },
  { id: 'police', name: 'Police coverage' },
  { id: 'fire', name: 'Fire coverage' },
  { id: 'education', name: 'Education' },
  { id: 'university', name: 'University' },
  { id: 'health', name: 'Health care' },
  { id: 'garbage', name: 'Garbage collection' },
  { id: 'transit', name: 'Public transport' },
  { id: 'height', name: 'Height (hills)' },
];

const MILESTONES = [
  [100, 'Your settlement has 100 residents. A good start!'],
  [500, 'Congratulations! Your settlement is now a village.'],
  [2000, 'Your village has grown into a town!'],
  [10000, 'Amazing! Your town is now a real city.'],
  [50000, 'Your city is now a capital! People from everywhere want to live here.'],
  [100000, 'Incredible! You have built a metropolis!'],
  [200000, 'Your metropolis has 200,000 residents. It is famous all over the world!'],
  [500000, 'Half a million people! Your city is one of the greatest cities on earth.'],
];
