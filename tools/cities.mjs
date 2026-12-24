// Every city world baked from open data: projection origin, height of y = 0, box that holds mapped buildings, look of the ground.
// `box` is given in kilometres around the origin; its size must be a multiple of 4.096 km (one ground image).
const km = 1024;
export const CITIES = {
  paris: {
    lat: 48.862, lon: 2.385, level: 27, src: ['idf'], look: 'temperate', win: 20800, hscale: 20, minArea: 45, bank: 0.12, water: 'osm',
    box: { x0: -16 * km, z0: -8 * km, w: 7, h: 4 }, extra: [[11600, 16300, 3000], [-1500, -15100, 2600]],
    apt: { LFPG: [49.0097, 2.5479], LFPO: [48.7262, 2.3652] }, tall: [[48.8915, 2.239, 1000, 9, 26]], levels: [8, 9],
  },
  addis: {
    lat: 9.005, lon: 38.775, level: 1800, src: ['eth'], look: 'highland', win: 24000, hscale: 10, minArea: 20, infill: 9000,
    box: { x0: -8 * km, z0: -8 * km, w: 4, h: 4 }, apt: { HAAB: [8.9779, 38.7993] }, tall: [[9.0125, 38.754, 1700, 4, 15], [8.997, 38.786, 2000, 4, 13], [9.02, 38.8, 2600, 2, 8]], levels: [8, 9],
  },
  kigali: {
    lat: -1.955, lon: 30.1, level: 1340, src: ['rwa'], look: 'green', hscale: 10, minArea: 14,
    box: { x0: -8 * km, z0: -8 * km, w: 4, h: 4 }, apt: { HRYR: [-1.9686, 30.1395] }, tall: [[-1.9465, 30.0605, 900, 3, 11], [-1.951, 30.093, 1100, 2, 7], [-1.9536, 30.114, 900, 2, 6]], levels: [6, 7, 8],
  },
  nairobi: {
    lat: -1.3, lon: 36.855, level: 1400, src: ['ken'], look: 'savanna', win: 24000, hscale: 10, minArea: 24,
    box: { x0: -12 * km, z0: -8 * km, w: 5, h: 4 }, extra: [[8100, -2100, 3400]], apt: { HKJK: [-1.3192, 36.9278], HKNW: [-1.3217, 36.8148] },
    tall: [[-1.2855, 36.8225, 1000, 6, 18], [-1.299, 36.8145, 900, 5, 16], [-1.266, 36.805, 900, 4, 13], [-1.2905, 36.785, 1500, 3, 11]], levels: [8, 9, 10],
  },
  lubumbashi: {
    lat: -11.64, lon: 27.49, level: 1120, src: ['drc'], look: 'laterite', hscale: 20, minArea: 14, infill: 6500,
    box: { x0: -8 * km, z0: -8 * km, w: 4, h: 4 }, apt: { FZQA: [-11.5913, 27.5309] }, tall: [[-11.664, 27.481, 800, 1, 5]], levels: [7, 8, 9],
  },
  goma: {
    lat: -1.655, lon: 29.22, level: 1460, src: ['drc', 'rwa'], look: 'lava', hscale: 10, minArea: 12, bank: 0.16, water: 'dem', lake: 2.5, seed: [-1.75, 29.18],
    box: { x0: -8 * km, z0: -8 * km, w: 4, h: 4 }, apt: { FZNA: [-1.6708, 29.2385] }, tall: [[-1.682, 29.227, 900, 1, 4]], levels: [7, 8, 9],
  },
  mbujimayi: {
    lat: -6.13, lon: 23.585, level: 440, src: ['drc'], look: 'laterite', hscale: 20, minArea: 12, infill: 7500,
    box: { x0: -8 * km, z0: -8 * km, w: 4, h: 4 }, apt: { FZWA: [-6.1212, 23.569] }, tall: [[-6.136, 23.59, 700, 1, 4]], levels: [7, 8, 9],
  },
  matadi: {
    lat: -5.815, lon: 13.455, level: 6, src: ['drc'], look: 'green', hscale: 20, minArea: 12, bank: 0.7, water: 'dem', lake: 9, seed: [-5.822, 13.44], infill: 4500,
    box: { x0: -8 * km, z0: -8 * km, w: 4, h: 4 }, apt: { FZAM: [-5.7996, 13.4404] }, tall: [[-5.822, 13.462, 700, 1, 5]], levels: [7, 8, 9],
  },
};export const PBF = { idf: 'europe/france/ile-de-france', eth: 'africa/ethiopia', rwa: 'africa/rwanda', ken: 'africa/kenya', drc: 'africa/congo-democratic-republic', brz: 'africa/congo-brazzaville' };
export const projection = (lat0, lon0) => {
  const MX = 111319.5 * Math.cos((lat0 * Math.PI) / 180), MZ = 110574;
  return { MX, MZ, toX: (lon) => (lon - lon0) * MX, toZ: (lat) => (lat - lat0) * MZ, lonAt: (x) => x / MX + lon0, latAt: (z) => z / MZ + lat0 };
};
/** Geographic box that covers the 65.5 km terrain of a city, with a margin. */
export const bounds = (c, r = 33600) => { const p = projection(c.lat, c.lon); return { w: p.lonAt(-r), e: p.lonAt(r), s: p.latAt(-r), n: p.latAt(r) }; };
