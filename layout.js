// layout.js, version 2: the estate as an underground town for about 2,000 people.
// The single source of truth for geometry and for the room key. The viewer
// imports it; Blender reads the same data from blender/layout.json, written by
// `node tools/layout-json.mjs`.
//
// Units are metres. World axes: +x right, +y up, +z toward the viewer.
// The default view is a section: everything in front of z = SECTION_Z is cut
// away, which shows the middle band of rooms the way the GM's picture does.
//
// origin 'picture': the room is in the GM's cross-section picture.
// origin 'added':   the picture does not show it; it is here because a base
//                   for 2,000 people needs it. Every added room is a proposal
//                   for the GM to keep or strike.
// status 'seen': plain in the picture. 'guess': in the picture, purpose is a
// reading. 'added': not in the picture.

export const VERSION = 2;

/** Footprint of every underground tier, and of the surface storey under the dome. */
export const FOOT = { x0: -55, x1: 55, z0: -38, z1: 34 };
export const ROCK = 6;                 // rock shown beyond the footprint
export const WALL = 0.8;               // wall thickness, centred on the shared edge of two rooms
export const SECTION_Z = -0.5;         // default cut: just inside the middle band's front wall

/** Bands along z, front (toward the viewer) to back. */
export const BANDS = {
  front:        { z0: 4,   z1: 34 },
  southGallery: { z0: 0,   z1: 4 },
  middle:       { z0: -14, z1: 0 },   // the rooms of the picture, left and right of the atrium
  northGallery: { z0: -18, z1: -14 },
  back:         { z0: -38, z1: -18 },
};

/** The lift tree stands in a well that runs from the conservatory down to the ceiling of level -4. */
export const ATRIUM = { x0: -8, x1: 8, z0: -14, z1: 0, well: { x0: -5.5, x1: 5.5, z0: -12.5, z1: -1.5 }, shaft: { x: 0, z: -7, radius: 2.6 } };

export const LEVELS = [
  { id: 'L0', label: '0',  name: 'Surface',   blurb: 'Locks, hangars, gardens and the guard, under the dome.' },
  { id: 'L1', label: '−1', name: 'Household', blurb: 'The family, the council and the specialists above; kitchens, mess and dormitories below.' },
  { id: 'L2', label: '−2', name: 'Workshops', blurb: 'Implant work, the green crystal, laboratories, stores and the workers who run them.' },
  { id: 'L3', label: '−3', name: 'Surgery',   blurb: 'Operating theatre and wards, the convict block, air and water.' },
  { id: 'L4', label: '−4', name: 'Arms',      blurb: 'Armoury, duelling floor, the Einherjar, the reactor and one unlit hall.' },
];

// Top to bottom. The slab under a tier reaches down to the ceiling of the next one.
export const TIERS = [
  { id: 'T0',  level: 'L0', name: 'Surface',         floorY:   0, height: 12, surface: true },
  { id: 'T1a', level: 'L1', name: 'Upper household', floorY: -10, height: 7 },
  { id: 'T1b', level: 'L1', name: 'Lower household', floorY: -19, height: 7 },
  { id: 'T2a', level: 'L2', name: 'Upper workshops', floorY: -31, height: 9 },
  { id: 'T2b', level: 'L2', name: 'Lower workshops', floorY: -40, height: 7 },
  { id: 'T3',  level: 'L3', name: 'Surgery',         floorY: -52, height: 9 },
  { id: 'T4',  level: 'L4', name: 'Arms',            floorY: -66, height: 11 },
];
export const FOUNDATION = 4;

/** Holes through floor slabs. `tiers` lists the tiers whose FLOOR is pierced. */
export const VOIDS = [
  { id: 'well',    x0: -5.5, x1: 5.5, z0: -12.5, z1: -1.5, tiers: ['T0', 'T1a', 'T1b', 'T2a', 'T2b', 'T3'], note: 'the lift tree' },
  { id: 'stair',   x0: -5,   x1: 5,   z0: 16,    z1: 30,   tiers: ['T0', 'T1a', 'T1b', 'T2a', 'T2b', 'T3'], note: 'grand stair in the concourse' },
  { id: 'freight', x0: -5,   x1: 5,   z0: -34,   z1: -23,  tiers: ['T0', 'T1a', 'T1b', 'T2a', 'T2b', 'T3'], note: 'freight lift' },
];

/** How the 2,000 are split. The total is from the campaign notes; the split is an assumption of this model. */
export const POPULATION = {
  total: 2000,
  groups: [
    { id: 'family',      name: 'Family and court', count: 30,  housed: 'Level −1, upper: family suites' },
    { id: 'specialists', name: 'Specialists',      count: 220, housed: 'Level −1, upper: two blocks of private cells' },
    { id: 'military',    name: 'Military',         count: 300, housed: 'Level −4 barracks, with the watch on level 0' },
    { id: 'workers',     name: 'Workers',          count: 700, housed: 'Three dormitory blocks on levels −1 and −2' },
    { id: 'servants',    name: 'Servants',         count: 350, housed: 'Level −1, lower' },
    { id: 'convicts',    name: 'Convicts',         count: 400, housed: 'Level −3 cell block' },
  ],
};

const M = BANDS.middle, F = BANDS.front, B = BANDS.back;
const mid = (x0, x1) => ({ x0, x1, z0: M.z0, z1: M.z1 });
const front = (x0, x1) => ({ x0, x1, z0: F.z0, z1: F.z1 });
const back = (x0, x1) => ({ x0, x1, z0: B.z0, z1: B.z1 });

// light: [colour, strength] is the mood of the room for the lighting bake.
// look: the modelling brief. cap: people the room is built for.
export const ROOMS = [
  // ------------------------------------------------------------------ Level 0, surface (12 m high, under the dome)
  { id: 'suit-room', tier: 'T0', ...mid(-55, -36), name: 'Suit hall', origin: 'picture', status: 'seen', cap: 60, light: [0xffd9a0, 0.8],
    shows: 'Vacuum suits standing on racks beside two tall gas cylinders with pipes.',
    reading: 'Nobody walks the surface of Callisto-1 without a suit and air, so everything that leaves on foot starts here.',
    model: 'Built as a hall with racks for about sixty suits and a bank of air cylinders: enough for a guard watch and a work crew.',
    look: 'Long bare hall. Rigid vacuum suits standing on frames in two ranks along the side walls, a bank of eight tall air cylinders with heavy pipes on the back wall, low benches down the middle, helmet shelves. Warm slot lights high up.' },
  { id: 'airlock', tier: 'T0', ...mid(-36, -16), name: 'Airlock', origin: 'picture', status: 'seen', cap: 20, light: [0xffe2a8, 0.9],
    shows: 'A round vault-style door at the top of a few steps, with one guard in front of it.',
    reading: 'The only door to the outside that the picture shows.',
    model: 'A vault door eight metres across in the back wall, with a small hatch for people set into it and a broad flight of steps below.',
    look: 'The hero is a round vault door 8 m across in the back wall: a deep stepped circular reveal in raw stone, a dark metal leaf with concentric rings and radial bars, a small personnel hatch in it. A broad monumental flight of five steps the width of the room. One guard, tiny against it. Two dim warning lamps.' },
  { id: 'conservatory', tier: 'T0', ...mid(-16, 16), name: 'Conservatory', origin: 'picture', status: 'seen', cap: 40, light: [0xd8ffd0, 1.0],
    shows: 'Trees and shrubs under a glass vault, directly above the lift shaft.',
    reading: 'The crown of the tree that the whole building is shaped as.',
    model: 'A garden court around the crown of the lift tree, under a glass vault that rises into the dome.',
    look: 'Garden court around the lift well (the well and the tree are built by the atrium module: keep x -6.5..6.5, z -13..-1 clear). Raised stone planters with a dozen trees, some 7 m tall, ferns, a narrow water channel, stone benches. A glass vault on gilt ribs springs from 9 m and rises to 20 m above the floor.' },
  { id: 'hangar', tier: 'T0', ...mid(16, 40), name: "Lord's hangar", origin: 'picture', status: 'seen', cap: 10, light: [0xffd08a, 0.8],
    shows: 'One ornithopter with its wings raised, among drums and crates.',
    reading: 'A single aircraft. How it leaves the dome is not shown.',
    model: 'Sized for one large ornithopter, read here as the ruling family\'s own craft. The rest of the fleet is on the flight deck.',
    look: 'One ornithopter about 15 m long, an original dragonfly-like design: long tapered hull, glazed nose, two pairs of long blade wings raised steeply, splayed landing legs. It stands on a marked pad, nose toward the viewer and a little right. Fuel drums, a few crates, a tool cart, two ground crew.' },
  { id: 'barracks', tier: 'T0', ...mid(40, 55), name: 'Guard barracks', origin: 'picture', status: 'seen', cap: 40, light: [0xffc070, 0.7],
    shows: 'Triple bunks under House banners, with one soldier on his feet.',
    reading: 'The guard sleeps next to the hangar and one room away from the airlock.',
    model: 'The duty watch: bunks for about forty on two decks, under three House banners.',
    look: 'Tall narrow room with a mezzanine deck: triple bunks in rows on both decks, footlockers, a weapon rack, three tall banners on the back wall (green with the gilt tree, a dark one with a blade, green with the tree), one soldier standing.' },
  { id: 'vehicle-lock', tier: 'T0', ...front(-55, -16), name: 'Vehicle lock and garage', origin: 'added', status: 'added', cap: 30, light: [0xffd9a0, 0.7],
    why: 'A base on an airless moon needs a way in for cargo crawlers and work vehicles, not only for people on foot.',
    model: 'A lock chamber big enough for a crawler, and a garage for six surface vehicles.',
    look: 'A vast garage. At the far left a lock chamber with two huge slab doors (outer and inner). Six blocky tracked or wheeled surface crawlers parked in a row, one on a service pit, fuel and air lines from the ceiling, a few mechanics.' },
  { id: 'gardens', tier: 'T0', ...front(-16, 16), name: 'Hydroponic gardens', origin: 'added', status: 'added', cap: 20, light: [0xc8ffc0, 1.0],
    why: 'Fresh food and a share of the air. This much floor would feed only a fraction of two thousand people, so the House must import the rest.',
    model: 'Terraced growing beds under the glass vault, around the head of the grand stair.',
    look: 'Long terraced growing troughs in rows with low green crops, glowing grow-light bars above them, water tanks, a few gardeners. The grand stair descends through a hole in the floor at x -5..5, z 16..30: keep it clear and ring it with a stone parapet.' },
  { id: 'flight-deck', tier: 'T0', ...front(16, 55), name: 'Flight deck', origin: 'added', status: 'added', cap: 40, light: [0xffd08a, 0.8],
    why: 'One aircraft cannot serve a House of two thousand. Six more bays for patrol and transport craft, and a launch door through the drum wall.',
    model: 'Six ornithopters in two ranks, facing a launch door in the outer wall.',
    look: 'Six ornithopters of the same original design as the one in the lord\'s hangar (wings folded up), in two ranks of three on marked pads. A giant slab launch door in the right-hand (east) wall. Crates, fuel carts, ground crew, pilots walking out.' },
  { id: 'cargo-dock', tier: 'T0', ...back(-55, -16), name: 'Cargo dock', origin: 'added', status: 'added', cap: 30, light: [0xffd9a0, 0.6],
    why: 'Everything the House sells and most of what it eats passes through one place. It sits beside the freight lift.',
    model: 'Stacked containers, a gantry crane, and a customs desk for what the Guild delivers.',
    look: 'Stacks of large plain cargo containers and crates in tidy blocks, an overhead gantry crane on rails, pallet lifters, a raised customs desk with a clerk, dock workers.' },
  { id: 'traffic-control', tier: 'T0', ...back(-16, 16), name: 'Traffic control', origin: 'added', status: 'added', cap: 15, light: [0x9fd8e0, 0.6],
    why: 'Someone has to talk to the Guild heighliner and to Callisto North. It stands under the comms mast.',
    model: 'A dark operations room: a ring of consoles around a table chart, and the freight lift head behind it.',
    look: 'Dark operations room. A ring of low consoles with dim lit panels around a large circular table chart, operators seated, an officer standing. The freight lift comes up through the floor at x -5..5, z -34..-23: a caged platform with a hoist frame above it.' },
  { id: 'guard-hall', tier: 'T0', ...back(16, 55), name: 'Guard hall', origin: 'added', status: 'added', cap: 100, light: [0xffc070, 0.7],
    why: 'The barracks in the picture sleeps a dozen. A watch for the surface level needs about a hundred.',
    model: 'Bunks for a hundred on two decks, a ready room and weapon racks.',
    look: 'A regimented hall: ranks of bunks on a ground deck and a mezzanine, a ready room with benches and racks of blades and shields at one end, a few soldiers.' },

  // ------------------------------------------------------------------ Level -1, upper tier (7 m high)
  { id: 'bedchamber', tier: 'T1a', ...mid(-55, -32), name: "Lord's bedchamber", origin: 'picture', status: 'guess', cap: 4, light: [0xffb060, 0.8],
    shows: 'A canopy bed with red drapes, a chandelier, oval portraits, and two robed figures in talk.',
    reading: 'The only bedchamber in the picture. Whose it is now that Ragnar is dead is a question for the GM.',
    model: 'A lord\'s apartment: the bed on a stone dais, and room to receive people standing.',
    look: 'Austere and huge. A great bed on a stepped stone dais against the back wall with tall red drapes hanging from the ceiling, three oval portraits in a row, a ring chandelier, a long table, two robed figures talking near the front right. Very little else.' },
  { id: 'council-hall', tier: 'T1a', ...mid(-32, -8), name: 'Council hall', origin: 'picture', status: 'guess', cap: 30, light: [0xffc070, 0.9],
    shows: 'A long table with about eight people seated, under a great round emblem on the wall.',
    reading: 'There is no throne room. The House is run from a table.',
    model: 'A long stone table for sixteen under the House device, five metres across.',
    look: 'A monolithic stone table about 12 m long with sixteen high-backed seats, eight of them occupied. On the back wall the House device as a great round relief 5 m across: concentric rings and the tree with two eyes in gilt. Tall slot lights either side. Nothing else.' },
  { id: 'library', tier: 'T1a', ...mid(8, 34), name: 'Library', origin: 'picture', status: 'seen', cap: 20, light: [0xffb868, 0.8],
    shows: 'Shelves from floor to ceiling, two ladders, and a robed figure at a cluttered desk.',
    reading: 'Three and a half centuries of records on Ranveig-13 would be kept somewhere like this.',
    model: 'Shelf walls the full height of the room, with a gallery halfway up.',
    look: 'Book walls 7 m high on the back and side walls with a narrow gallery halfway up and two tall ladders, rows of reading desks with lamps, a large desk at the front left crowded with a globe and instruments and a robed figure standing at it.' },
  { id: 'study', tier: 'T1a', ...mid(34, 55), name: 'Study', origin: 'picture', status: 'guess', cap: 6, light: [0xffb060, 0.7],
    shows: 'Two people at a desk under framed reliefs, with a single lamp.',
    reading: 'A private room for the conversations that do not belong in the council hall.',
    model: 'One desk and one lamp in a room far too large for them.',
    look: 'A single heavy desk with one seated figure and one standing before it, one lamp, two rows of framed stone reliefs on the back wall, a bookcase on the right wall. The emptiness is the point.' },
  { id: 'family-suites', tier: 'T1a', ...front(-55, -8), name: 'Family suites', origin: 'added', status: 'added', cap: 30, light: [0xffb060, 0.7],
    why: 'The picture shows one bedchamber. A ruling family has kin, wards and guests: about thirty people.',
    model: 'Twelve suites along an inner court.',
    look: 'Twelve suites as open-topped cells in two rows either side of a paved inner court with a long reflecting pool: each suite has a bed, a table and a screen wall. A few robed figures in the court.' },
  { id: 'specialists-south', tier: 'T1a', ...front(8, 55), name: "Specialists' quarters, south", origin: 'added', status: 'added', cap: 130, light: [0xffb868, 0.6],
    why: 'Specialists stand at the top of the House, so they live on the family\'s level: about 220 of them in private cells, in two blocks.',
    model: 'About 130 private cells on two decks around a common room.',
    look: 'A grid of small private cells (each with a bed, a desk, a lamp) on a ground deck and a mezzanine gallery, around a central common room with tables. Open-topped so the grid reads from above.' },
  { id: 'chancery', tier: 'T1a', ...back(-55, -8), name: 'Chancery', origin: 'added', status: 'added', cap: 40, light: [0xffb868, 0.7],
    why: 'Contracts, CHOAM accounts, the House records and its treasury. The House\'s Guild agent would keep an office here.',
    model: 'Rows of clerks\' desks, a records stack, and a strongroom door.',
    look: 'Rows of identical clerks\' desks with lamps and seated clerks, a dense stack of record shelving at the left, a heavy strongroom door in the back wall, one enclosed office with a glass front.' },
  { id: 'specialists-north', tier: 'T1a', ...back(8, 55), name: "Specialists' quarters, north", origin: 'added', status: 'added', cap: 90, light: [0xffb868, 0.6],
    why: 'The second block of the specialists\' private cells.',
    model: 'About 90 private cells on two decks.',
    look: 'Same language as the south quarters: a grid of small private cells on two decks along a central aisle.' },

  // ------------------------------------------------------------------ Level -1, lower tier (7 m high)
  { id: 'kitchen', tier: 'T1b', ...mid(-55, -32), name: 'Kitchen', origin: 'picture', status: 'seen', cap: 40, light: [0xffd080, 1.1],
    shows: 'Cooks at counters under hooded lamps, with a bright serving hatch behind them.',
    reading: 'The brightest room in the house.',
    model: 'A kitchen that cooks for five hundred at a sitting.',
    look: 'Three long preparation islands under rows of hooded lamps, a wall of ranges with great pots and hoods, a bright serving hatch 8 m long in the back wall, a dozen cooks in caps, sacks and barrels.' },
  { id: 'laundry', tier: 'T1b', ...mid(-32, -8), name: 'Laundry', origin: 'picture', status: 'seen', cap: 25, light: [0xe8e4d0, 0.7],
    shows: 'Linen on a line, tubs and presses, three or four workers.',
    reading: 'Servants see every room. This is where they talk.',
    model: 'Six great tubs, a pressing line, and linen hung the height of the room.',
    look: 'Six big banded tubs in a row with pipes, long drying lines with sheets hung 5 m high in ranks, a pressing table line, baskets, eight workers.' },
  { id: 'dormitory', tier: 'T1b', ...mid(8, 36), name: 'Staff dormitory', origin: 'picture', status: 'seen', cap: 60, light: [0xffb060, 0.5],
    shows: 'Four bays of triple bunks, about twelve beds.',
    reading: 'The household staff on duty sleep here, a floor below the people they serve.',
    model: 'Bays of triple bunks for about sixty.',
    look: 'A row of ten alcove bays along the back wall, each with two triple bunks and a small amber lamp, footlockers, a long table with benches at the front, a few sleepers and two people at the table.' },
  { id: 'office', tier: 'T1b', ...mid(36, 55), name: 'Office', origin: 'picture', status: 'guess', cap: 8, light: [0xffb868, 0.7],
    shows: 'Two people across a desk, framed pictures, a cabinet.',
    reading: 'A steward or a head of security. The picture does not say which.',
    model: 'One desk, a wall of ledgers, and a safe.',
    look: 'One desk with two seated figures facing each other, three framed panels behind, a wall of ledger shelves, a tall safe, a lamp.' },
  { id: 'mess-hall', tier: 'T1b', ...front(-55, -8), name: 'Mess hall', origin: 'added', status: 'added', cap: 500, light: [0xffc878, 0.8],
    why: 'Two thousand people in four sittings need five hundred seats.',
    model: 'Twelve long tables with benches, a serving line, and the House banner at the far end.',
    look: 'Twelve long tables with benches in two ranks, about 80 seated figures scattered along them, a serving counter along the back (north) wall, one great green banner with the gilt tree on the left end wall, slot lights overhead.' },
  { id: 'workers-south', tier: 'T1b', ...front(8, 55), name: "Workers' dormitory, south", origin: 'added', status: 'added', cap: 250, light: [0xffb060, 0.5],
    why: 'About 700 workers sleep in three blocks on two levels. This one holds about 250.',
    model: 'Ranks of triple bunks on two decks.',
    look: 'Dense ranks of triple bunks in long rows on a ground deck and a mezzanine deck reached by two stairs, lockers along the walls, small amber lamps, a few figures.' },
  { id: 'food-stores', tier: 'T1b', ...back(-55, -8), name: 'Food stores', origin: 'added', status: 'added', cap: 15, light: [0xd8e0d0, 0.6],
    why: 'Every shipment depends on the Guild, so the House keeps about a month of food: cold rooms, dry stores and a bakery.',
    model: 'Racked dry stores, three cold rooms and a bakery.',
    look: 'Tall storage racks loaded with sacks, drums and crates in long aisles, three boxy cold rooms with heavy doors on the left, a bakery corner with ovens glowing, a few store hands with a cart.' },
  { id: 'servants-dormitory', tier: 'T1b', ...back(8, 55), name: "Servants' dormitory", origin: 'added', status: 'added', cap: 350, light: [0xffb060, 0.5],
    why: 'About 350 servants, bunked two decks high.',
    model: 'Triple bunks on two decks, the densest room in the house.',
    look: 'The densest room: tight ranks of triple bunks on two decks with narrow aisles, lockers, a washing trough along one wall, amber lamps.' },

  // ------------------------------------------------------------------ Level -2, upper tier (9 m high)
  { id: 'workshop', tier: 'T2a', ...mid(-55, -8), name: 'Implant workshop', origin: 'picture', status: 'guess', cap: 40, light: [0x9fe8e0, 0.9],
    shows: 'A large machine with several jointed arms over a dais, two robed figures at benches, and three glass tubes each holding an armoured figure.',
    reading: 'The room an enemy would most want to see. What counts as a thinking machine is settled by politics and belief as much as by law (pp p.36), and House Sarnak hunts exactly this.',
    model: 'One long hall: the machine on its dais at the left, and a gallery of twelve glass tubes at the right.',
    look: 'Left third: the machine, 7 m tall, on a broad octagonal dais: a central column with a spherical hub and four long jointed arms, two raised in a V ending in cold lamps, two reaching down with tools; cables to the ceiling. Two dark-robed figures at benches. Right two thirds: a gallery of twelve glass tubes 4 m tall on plinths in a row along the back wall, each with an armoured figure, lit from inside in cold teal; a long low bench of parts in front.' },
  { id: 'crystal-chamber', tier: 'T2a', ...mid(8, 34), name: 'Crystal chamber', origin: 'picture', status: 'guess', cap: 10, light: [0x58f0a8, 1.5],
    shows: 'A cluster of glowing green crystal behind a cage of struts and scaffolding.',
    reading: 'Probably Ranveig-13: the only thing in the picture that glows, and it is caged, not displayed. Whether the estate stands on the deposit is a question for the GM.',
    model: 'The crystal stands six metres tall in raw rock, and the room is built around it.',
    look: 'The hero of the whole model. The back half of the room is raw unworked rock. Out of it a cluster of about a dozen green crystals, the tallest 6 m, six-sided with pointed tips, leaning outward, glowing from inside. Around it a cage of thin dark struts and a scaffold with two platforms and ladders. Two small figures looking up. The crystal is the only light in the room.' },
  { id: 'analysis-room', tier: 'T2a', ...mid(34, 55), name: 'Analysis room', origin: 'picture', status: 'guess', cap: 12, light: [0xd8e8c0, 0.7],
    shows: 'Benches of instruments under a hanging glass case.',
    reading: 'Next door to the crystal, so most likely where samples of it are studied.',
    model: 'Instrument benches under a hanging glass case that holds one shard.',
    look: 'Three instrument benches with scopes and flasks, a glass case 2 m across hanging from the ceiling on four rods with one small glowing green shard inside, wall cabinets, two analysts.' },
  { id: 'assembly-hall', tier: 'T2a', ...front(-55, -8), name: 'Assembly hall', origin: 'added', status: 'added', cap: 150, light: [0xa8e0e8, 0.8],
    why: 'The House lives by selling implants. The workshop in the picture builds one at a time; this hall builds them in series.',
    model: 'Four assembly lines with about a hundred and fifty work places.',
    look: 'Four long assembly lines the length of the hall, each a bench with task lamps and seated or standing workers every few metres, overhead rails with hanging tool arms, racks of half-built limbs and frames at the ends, two overseers on a raised walkway.' },
  { id: 'ranveig-works', tier: 'T2a', ...front(8, 55), name: 'Ranveig-13 works', origin: 'added', status: 'added', cap: 80, light: [0xffa860, 0.8],
    why: 'Ranveig-13 has to be worked into implant parts somewhere: furnaces, presses and drawing benches.',
    model: 'Three furnaces, a press line and cooling racks.',
    look: 'Three massive furnaces with glowing orange mouths against the far wall, a line of heavy presses, cooling racks with faintly green-tinged ingots and rods, crucible carts on rails, workers in heavy aprons. Hot orange light against cold stone.' },
  { id: 'machine-shops', tier: 'T2a', ...back(-55, -8), name: 'Machine shops', origin: 'added', status: 'added', cap: 80, light: [0xd8e0d8, 0.7],
    why: 'Tools, casings and prosthetic frames, and the repairs that keep the base itself running.',
    model: 'Lathes, mills and benches in ranks.',
    look: 'Ranks of blocky lathes and mills, workbenches with vices, racks of bar stock, an overhead crane rail, machinists at work.' },
  { id: 'vault', tier: 'T2a', ...back(8, 55), name: 'Vault', origin: 'added', status: 'added', cap: 6, light: [0xb8c8c0, 0.4],
    why: 'Finished implants and the stock of Ranveig-13 are the House\'s wealth. They need a strongroom.',
    model: 'A strongroom behind a slab door, with caged racks.',
    look: 'A great slab door, half a metre thick, standing ajar in a thick inner wall. Behind it rows of caged racks holding small sealed cases, a few with a faint green glow. Two guards at the door. Dim.' },

  // ------------------------------------------------------------------ Level -2, lower tier (7 m high)
  { id: 'lab-west', tier: 'T2b', ...mid(-55, -32), name: 'Laboratory, west', origin: 'picture', status: 'seen', cap: 30, light: [0xa8e8f0, 0.9],
    shows: 'Technicians around a long bench under lit screens.',
    reading: 'Lit screens are lawful. A machine that thinks is not.',
    model: 'Three long benches under a wall of lit panels.',
    look: 'Three long benches with stools and a dozen technicians, a wall of nine dim lit panels on the back wall, side counters with glassware.' },
  { id: 'lab-east', tier: 'T2b', ...mid(-32, -8), name: 'Laboratory, east', origin: 'picture', status: 'seen', cap: 30, light: [0xa8e8f0, 0.9],
    shows: 'Staff in white at two benches, with a screen on the wall.',
    reading: 'The specialists stand at the top of the House. These rooms are theirs.',
    model: 'Four benches, staff in white, test rigs with limbs on stands.',
    look: 'Four benches with staff in white, a lit panel on the wall, test rigs holding prosthetic arms and legs on stands, shelves of equipment.' },
  { id: 'store', tier: 'T2b', ...mid(8, 28), name: 'Store', origin: 'picture', status: 'seen', cap: 8, light: [0xffc080, 0.5],
    shows: 'Crates and chests, with one worker seated at a bench.',
    reading: 'Parts and materials for the laboratories on this floor.',
    model: 'Racking to the ceiling and one storeman.',
    look: 'Storage racking to the ceiling filled with crates and cases, stacks of chests on the floor, a lifter, one worker seated at a small bench on the left.' },
  { id: 'fitting-bay', tier: 'T2b', ...mid(28, 36), name: 'Fitting bay', origin: 'picture', status: 'guess', cap: 4, light: [0xe8f0e0, 0.7],
    shows: 'A narrow bay with a single reclining chair.',
    reading: 'A chair for measuring or adjusting an implant on a waking patient.',
    model: 'One chair under one lamp.',
    look: 'One reclining chair on a pedestal alone in the middle of the room under a single lamp on a long arm, an instrument tray, nothing else. Unsettling.' },
  { id: 'clean-room', tier: 'T2b', ...mid(36, 55), name: 'Clean room', origin: 'picture', status: 'guess', cap: 10, light: [0xb8f0f0, 1.0],
    shows: 'Two people in white at a long table with something laid out on it.',
    reading: 'The last check before the surgeons take over on the level below.',
    model: 'A pale room inside the room, with one table.',
    look: 'A pale glass-walled enclosure inside the stone room, one long white table with a covered form on it, two figures in white, lit cabinets on the back wall.' },
  { id: 'workers-west', tier: 'T2b', ...front(-55, -8), name: "Workers' dormitory, west", origin: 'added', status: 'added', cap: 250, light: [0xffb060, 0.5],
    why: 'The second of three workers\' blocks, about 250 beds, on the level where they work.',
    model: 'Ranks of triple bunks on two decks.',
    look: 'Dense ranks of triple bunks on two decks, lockers, amber lamps, a few figures. Same language as the south dormitory.' },
  { id: 'warehouse', tier: 'T2b', ...front(8, 55), name: 'Warehouse', origin: 'added', status: 'added', cap: 20, light: [0xffc080, 0.5],
    why: 'Packed goods wait here for the freight lift and the next Guild shipment.',
    model: 'High racking in aisles, with a packing line.',
    look: 'High-bay racking in six aisles full of uniform cases, a packing line with a conveyor, sealed crates marked with the tree device stacked for dispatch, lifters, a few workers.' },
  { id: 'workers-north', tier: 'T2b', ...back(-55, -8), name: "Workers' dormitory, north", origin: 'added', status: 'added', cap: 200, light: [0xffb060, 0.5],
    why: 'The third workers\' block, about 200 beds.',
    model: 'Ranks of triple bunks on two decks.',
    look: 'Dense ranks of triple bunks on two decks, lockers, amber lamps.' },
  { id: 'baths', tier: 'T2b', ...back(8, 55), name: 'Baths and canteen', origin: 'added', status: 'added', cap: 150, light: [0xc8e8e8, 0.7],
    why: 'With water this scarce, washing is communal. A second canteen saves the workers the climb.',
    model: 'A steam bath hall with two pools, and a canteen.',
    look: 'Left half: a bath hall with two long shallow stone pools, steam (a few pale translucent volumes), rows of wash basins, benches, a few bathers. Right half: a canteen with eight tables and a counter.' },

  // ------------------------------------------------------------------ Level -3 (9 m high)
  { id: 'theatre', tier: 'T3', ...mid(-55, -8), name: 'Operating theatre', origin: 'picture', status: 'seen', cap: 50, light: [0xc8f4f0, 1.1],
    shows: 'Two operating tables with patients under surgical lamps, and about nine medics.',
    reading: 'Two tables at once in the picture: the House implants at volume.',
    model: 'Six operating tables in a row, each under its own great lamp, with an observation gallery behind.',
    look: 'Six operating tables in a row along the hall, each with a patient under a sheet, a huge round surgical lamp on a ceiling arm over each, three medics in pale gowns at each of the middle four, instrument trolleys. Along the back wall a raised observation gallery behind glass with a few watching figures. Cold pale light in pools, dark between.' },
  { id: 'ward', tier: 'T3', ...mid(8, 36), name: 'Recovery ward', origin: 'picture', status: 'seen', cap: 24, light: [0x9fe8b8, 0.7],
    shows: 'Three beds with patients under green lamps, behind drapes and tubes.',
    reading: 'Those who have just come from the tables next door wake here.',
    model: 'Twelve beds in two rows, each under its own green lamp.',
    look: 'Twelve beds in two rows with their heads to the walls, each with a patient, a green lamp above, a drip stand and a monitor box; tall drapes between beds; two nurses.' },
  { id: 'slab-room', tier: 'T3', ...mid(36, 55), name: 'Slab room', origin: 'picture', status: 'guess', cap: 6, light: [0xd0d8c8, 0.6],
    shows: 'One covered body on a slab, a dark-robed figure and a pale one beside it.',
    reading: 'Either a morgue or a preparation room. Either way, not every patient walks out.',
    model: 'One slab, two figures, and a wall of drawers.',
    look: 'One stone slab with a covered body in the middle, a black hooded robed figure at its left and a pale figure in white behind it, a wall of forty drawer fronts on the right wall, a single lamp above the slab. Leave it ambiguous whether this is a morgue.' },
  { id: 'convict-block', tier: 'T3', ...front(-55, -8), name: 'Convict block', origin: 'added', status: 'added', cap: 400, light: [0xd8c8a8, 0.5],
    why: 'Convicts are sent to the House, also for experiments. About 400 of them, one level away from the surgeons.',
    model: 'Cells on three galleries either side of a yard, with a guard post at the gate.',
    look: 'A prison hall: three stacked galleries of barred cells along both long walls with walkways and rails, an open yard between with a few convicts in a line, a guard post and a heavy gate at the right (east) end toward the concourse, guards on the galleries.' },
  { id: 'infirmary', tier: 'T3', ...front(8, 55), name: 'Infirmary', origin: 'added', status: 'added', cap: 70, light: [0xd8f0e8, 0.8],
    why: 'The ward in the picture has three beds. Two thousand people need about sixty.',
    model: 'Sixty beds in four rows, a dispensary and two treatment rooms.',
    look: 'Sixty plain beds in four long rows with low screens between, about half occupied, a dispensary counter with shelves of jars, two small treatment rooms with glass fronts, medics walking the rows.' },
  { id: 'air-plant', tier: 'T3', ...back(-55, -8), name: 'Air plant', origin: 'added', status: 'added', cap: 20, light: [0xb8d8e0, 0.6],
    why: 'The air outside is too thin to breathe, so every breath for two thousand people is made here.',
    model: 'Scrubber towers, tanks and great fans.',
    look: 'Six tall cylindrical scrubber towers in two rows, a bank of spherical tanks, two great fans 5 m across set in the back wall behind grilles, fat ducts rising into the ceiling, catwalks, a few engineers.' },
  { id: 'water-works', tier: 'T3', ...back(8, 55), name: 'Water works', origin: 'added', status: 'added', cap: 15, light: [0x9fc8e0, 0.6],
    why: 'Cisterns and recyclers for the whole House. Water is the one thing nobody can ship in fast enough.',
    model: 'Three open cisterns, filter beds and pump houses.',
    look: 'Three long open cisterns of dark still water sunk in the floor with walkways between, a row of filter drums, pump housings with pipes as thick as a person, one figure on a walkway for scale.' },

  // ------------------------------------------------------------------ Level -4 (11 m high)
  { id: 'armoury', tier: 'T4', ...mid(-55, -22), name: 'Armoury', origin: 'picture', status: 'seen', cap: 30, light: [0xffb060, 0.7],
    shows: 'Sword racks on the wall, two suits of armour on stands, weapon chests, and a double door at the back.',
    reading: 'It opens straight onto the duelling floor.',
    model: 'Blades and shields for three hundred, racked the height of the wall.',
    look: 'Racks of swords in long rows on the back and left walls, three tiers high, ranks of shield belts and polearms, six suits of armour on stands, rows of weapon chests in the foreground (kept low), a heavy double door in the back wall, a quartermaster. The right-hand side is open to the duelling hall.' },
  { id: 'arena', tier: 'T4', x0: -22, x1: 22, z0: -26, z1: 12, name: 'Duelling floor', origin: 'picture', status: 'seen', cap: 300, light: [0xffc070, 1.2],
    shows: 'A round stone floor with two swordsmen, a dozen watchers around the rim, braziers, and the House banner at the foot of the shaft.',
    reading: 'The roots of the tree. The House keeps the blade at its foundation.',
    model: 'A hall forty metres across with a round floor twelve metres in radius, directly under the foot of the lift tree. The default section cuts through it.',
    look: 'A great hall. A raised round stone floor of radius 12 m centred at x 0, z -7 (directly under the foot of the lift tree, which another module hangs from the ceiling there: keep a cylinder of radius 4 above y 7 clear), two steps high, inlaid with concentric gilt rings and radial lines. Two duellists at the centre with long thin blades, animated. About forty watchers standing around the rim behind and beside (not in front of z -1). Eight braziers with flames. The House banner, 5 x 8 m, green with the gilt tree, high on the back wall. Stepped stone benches along the back wall.' },
  { id: 'dark-hall', tier: 'T4', ...mid(22, 55), name: 'Dark hall', origin: 'picture', status: 'guess', cap: 0, light: [0xff4030, 0.08],
    shows: 'The only unlit room. Red banners where every other banner is green, and steps up to a closed door with a single light.',
    reading: 'A crypt, a shrine or a sealed vault. The one real mystery on the map: ask the GM what is behind the door.',
    model: 'Left unlit and empty. Nothing is excavated behind its closed door in this model: what lies there is the GM\'s.',
    look: 'UNLIT on purpose. A processional hall: a dark red runner down the middle to a flight of nine steps rising to a closed door 4 m wide and 7 m tall in the back wall, one small amber lamp above it as the only light. Two tall red banners with a blade device either side of the door. Six low dark stone blocks along each side wall, which could be benches, plinths or tombs. No figures. Nothing that settles what the room is.' },
  { id: 'einherjar-barracks', tier: 'T4', ...front(-55, -22), name: 'Einherjar barracks', origin: 'added', status: 'added', cap: 300, light: [0xffb060, 0.6],
    why: 'The House\'s Einherjar infantry, taken here as about 300 soldiers, bunked beside their drill hall and armoury.',
    model: 'Bunks for three hundred on two decks, in ranks.',
    look: 'Strictly regimented ranks of bunks on a ground deck and a mezzanine deck, a footlocker at each bunk, weapon stands at the aisle ends, a file of soldiers marching down the centre aisle.' },
  { id: 'soldiers-mess', tier: 'T4', x0: -22, x1: 22, z0: 12, z1: 34, name: "Soldiers' mess", origin: 'added', status: 'added', cap: 150, light: [0xffc878, 0.7],
    why: 'The soldiers eat apart from the workers, beside the duelling floor. The grand stair ends here.',
    model: 'Eight long tables, and the foot of the grand stair.',
    look: 'Eight long tables with benches and about thirty seated soldiers, a serving counter on the right wall, the foot of the grand stair arriving from the ceiling at x -5..5, z 16..30 (the stair itself is built by the atrium module: keep that strip clear).' },
  { id: 'drill-hall', tier: 'T4', ...front(22, 55), name: 'Drill hall', origin: 'added', status: 'added', cap: 120, light: [0xffc070, 0.8],
    why: 'Formation drill and shield practice need more room than a duelling circle.',
    model: 'An open floor for a company at drill, with practice posts along one wall.',
    look: 'A bare hall. A block of thirty-six soldiers in a six by six formation at drill, an instructor facing them, a row of practice posts and weapon racks along the back wall, floor markings.' },
  { id: 'power-plant', tier: 'T4', ...back(-55, -22), name: 'Power plant', origin: 'added', status: 'added', cap: 15, light: [0x9fd0ff, 0.6],
    why: 'The deepest and best shielded corner, for the reactor that runs everything above it.',
    model: 'A reactor vessel in a pit, with its generators.',
    look: 'A reactor vessel: a massive dark squat cylinder 8 m across in a railed pit, a faint cold blue glow at its base, four generator housings in a row, thick conduits running to the ceiling, a control desk with two engineers.' },
  { id: 'magazine', tier: 'T4', x0: -22, x1: 22, z0: -38, z1: -26, name: 'Magazine', origin: 'added', status: 'added', cap: 6, light: [0xffb060, 0.4],
    why: 'Munitions and shield generators, at the foot of the freight lift.',
    model: 'Caged bays of crates, and the freight lift landing.',
    look: 'Caged storage bays with stacked crates and drums behind mesh, the freight lift landing at x -5..5, z -34..-26 (a caged platform), one guard.' },
];

/** Passages. They are not in the room list of the viewer, but the shell builder needs them to cut doorways. */
export const PASSAGES = [];
for (const t of TIERS) {
  if (t.id === 'T4') {
    PASSAGES.push({ id: 'T4-south-gallery-w', tier: 'T4', x0: -55, x1: -22, z0: 0, z1: 4, name: 'South gallery' });
    PASSAGES.push({ id: 'T4-south-gallery-e', tier: 'T4', x0: 22, x1: 55, z0: 0, z1: 4, name: 'South gallery' });
    PASSAGES.push({ id: 'T4-north-gallery-w', tier: 'T4', x0: -55, x1: -22, z0: -18, z1: -14, name: 'North gallery' });
    continue;                             // nothing is cut behind the dark hall
  }
  PASSAGES.push({ id: `${t.id}-south-gallery`, tier: t.id, x0: -55, x1: 55, z0: 0, z1: 4, name: 'South gallery' });
  PASSAGES.push({ id: `${t.id}-north-gallery`, tier: t.id, x0: -55, x1: 55, z0: -18, z1: -14, name: 'North gallery' });
  if (t.id === 'T0') continue;            // on the surface the conservatory, gardens and traffic control fill the centre
  PASSAGES.push({ id: `${t.id}-atrium`, tier: t.id, ...ATRIUM, well: undefined, shaft: undefined, name: 'Atrium', kind: 'atrium' });
  PASSAGES.push({ id: `${t.id}-concourse`, tier: t.id, x0: -8, x1: 8, z0: 4, z1: 34, name: 'Concourse', kind: 'stair' });
  PASSAGES.push({ id: `${t.id}-service-core`, tier: t.id, x0: -8, x1: 8, z0: -38, z1: -18, name: 'Service core', kind: 'freight' });
}

const tierById = Object.fromEntries(TIERS.map(t => [t.id, t]));
for (const r of [...ROOMS, ...PASSAGES]) {
  const t = tierById[r.tier];
  r.level = t.level;
  r.floorY = t.floorY;
  r.h = t.height;            // floor to ceiling
  r.w = r.x1 - r.x0;         // size along x
  r.d = r.z1 - r.z0;         // size along z
  r.cx = (r.x0 + r.x1) / 2;  // world position of the centre of the floor
  r.cz = (r.z0 + r.z1) / 2;
  r.area = Math.round(r.w * r.d);
}
TIERS.forEach((t, i) => {
  const below = TIERS[i + 1];
  t.ceilY = t.floorY + t.height;
  t.slabBottom = below ? below.floorY + below.height : t.floorY - FOUNDATION;
});

export const tier = id => tierById[id];
export const room = id => ROOMS.find(r => r.id === id);
export const roomsOnLevel = id => ROOMS.filter(r => r.level === id);
export const roomsOnTier = id => ROOMS.filter(r => r.tier === id);
export const BOTTOM = TIERS[TIERS.length - 1].floorY - FOUNDATION;
