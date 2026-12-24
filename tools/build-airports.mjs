// Playable airports: runway geometry from the baked cities (OpenStreetMap) and published elevations (OurAirports). Writes src/nav/airports.json.
import fs from 'node:fs';
const LEVEL = { kinshasa: [-4.345, 15.33, 266.5] };
const P = (lat0, lon0) => { const MX = 111319.5 * Math.cos((lat0 * Math.PI) / 180), MZ = 110574; return (q) => [+(q[1] / MZ + lat0).toFixed(6), +(q[0] / MX + lon0).toFixed(6)]; };
const INFO = {
  FZAA: ['FIH', "N'Djili", 'Kinshasa', 'RD Congo', 313, "Aéroport international de N'Djili"], FZAB: ['NLO', 'Ndolo', 'Kinshasa', 'RD Congo', 279, 'Aéroport de Ndolo'], FCBB: ['BZV', 'Maya-Maya', 'Brazzaville', 'Congo', 319, 'Aéroport international Maya-Maya'],
  LFPG: ['CDG', 'Charles de Gaulle', 'Paris', 'France', 119, 'Aéroport Paris-Charles de Gaulle'], LFPO: ['ORY', 'Orly', 'Paris', 'France', 89, 'Aéroport de Paris-Orly'], HAAB: ['ADD', 'Bole', 'Addis-Abeba', 'Éthiopie', 2326, 'Bole International Airport'],
  HRYR: ['KGL', 'Kanombe', 'Kigali', 'Rwanda', 1481, 'Kigali International Airport'], HKJK: ['NBO', 'Jomo Kenyatta', 'Nairobi', 'Kenya', 1624, 'Jomo Kenyatta International Airport'], HKNW: ['WIL', 'Wilson', 'Nairobi', 'Kenya', 1687, 'Wilson Airport'],
  FZQA: ['FBM', 'Luano', 'Lubumbashi', 'RD Congo', 1309, 'Aéroport international de la Luano'], FZNA: ['GOM', 'Goma', 'Goma', 'RD Congo', 1551, 'Aéroport international de Goma'], FZWA: ['MJM', 'Mbuji-Mayi', 'Mbuji-Mayi', 'RD Congo', 677, 'Aéroport de Mbuji-Mayi'], FZAM: ['MAT', 'Tshimpi', 'Matadi', 'RD Congo', 340, 'Aéroport de Tshimpi'],
};
const out = [], add = (icao, world, rwys, stands) => { const [iata, name, city, country, elev, sign] = INFO[icao], all = rwys.flatMap((r) => [r.a, r.b]); out.push({ icao, iata, name, city, country, elev, sign, world, lat: +(all.reduce((s, q) => s + q[0], 0) / all.length).toFixed(5), lon: +(all.reduce((s, q) => s + q[1], 0) / all.length).toFixed(5), runways: rwys, stands }); };
const k = JSON.parse(fs.readFileSync('public/data/kinshasa/meta.json', 'utf8')), kp = P(LEVEL.kinshasa[0], LEVEL.kinshasa[1]);
const [nd, no] = k.airports;
add('FZAA', 'kinshasa', [{ n: '06/24', a: kp([nd.ax, nd.az]), b: kp([nd.bx, nd.bz]), len: 4000, width: 60, surface: 'asphalt' }], true);
add('FZAB', 'kinshasa', [{ n: '08/26', a: kp([no.ax, no.az]), b: kp([no.bx, no.bz]), len: 1684, width: 30, surface: 'asphalt' }], true);
add('FCBB', 'kinshasa', [{ n: '05/23', a: [-4.25882, 15.24168], b: [-4.23964, 15.26446], len: 3300, width: 45, surface: 'asphalt' }], true);
const frames = { kinshasa: { lat: LEVEL.kinshasa[0], lon: LEVEL.kinshasa[1], level: LEVEL.kinshasa[2] } };
for (const c of ['paris', 'addis', 'kigali', 'nairobi', 'lubumbashi', 'goma', 'mbujimayi', 'matadi']) {
  const m = JSON.parse(fs.readFileSync(`public/data/${c}/meta.json`, 'utf8')), pr = P(m.lat, m.lon); frames[c] = { lat: m.lat, lon: m.lon, level: m.level };
  for (const a of m.airports) add(a.icao, c, a.runways.map((r) => ({ n: r.n, a: pr(r.a), b: pr(r.b), len: Math.round(r.len ?? Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1])), width: r.width, surface: /dirt|gravel/.test(r.surface) ? 'dirt' : 'asphalt' })), a.stands.length > 0);
}
fs.mkdirSync('src/nav', { recursive: true });
fs.writeFileSync('src/nav/airports.json', '{\n"frames": ' + JSON.stringify(frames) + ',\n"airports": [\n' + out.map((a) => JSON.stringify(a)).join(',\n') + '\n]\n}\n');
console.log(out.map((a) => `${a.icao} ${a.lat} ${a.lon} ${a.runways.map((r) => r.n + ' ' + r.len).join(', ')}`).join('\n'), fs.statSync('src/nav/airports.json').size);