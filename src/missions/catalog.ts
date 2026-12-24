import { T } from '@/core/i18n';
import type { AircraftClass, StartKind, TimeOfDay, WeatherKind } from '@/core/types';
import { airportBy, flightProblem } from '@/nav/airports';
import { isFighter, VEHICLES, type VehicleDef } from '@/vehicles/catalog';

export type MissionGroup = 'river' | 'africa' | 'domestic' | 'long' | 'craft';
export interface MissionDef {
  id: string;
  group: MissionGroup;
  title: string;
  brief: string;
  goals: string[];
  /** ICAO codes. */
  from: string;
  to: string;
  start: StartKind;
  time: TimeOfDay;
  weather: WeatherKind;
  /** Weather found on arrival when it differs from the departure. */
  arrival?: WeatherKind;
  /** Suggested aircraft and the classes that make sense for this service. */
  vehicle: string;
  classes: AircraftClass[];
  difficulty: 1 | 2 | 3 | 4 | 5;
  /** Fuel on board matters: the reserve is scored. */
  fuel?: boolean;
}
export const GROUP_LABEL: Record<MissionGroup, string> = { river: T('Across the river'), africa: T('African capitals'), domestic: T('Inside the Congo'), long: T('Long haul'), craft: T('Airmanship') };

const LINE: AircraftClass[] = ['turboprop', 'business', 'regional', 'narrow', 'wide'], JETS: AircraftClass[] = ['business', 'regional', 'narrow', 'wide', 'cargo'];

export const MISSIONS: MissionDef[] = [
  {
    id: 'brazza', group: 'river', title: T('Kinshasa to Brazzaville'), from: 'FZAA', to: 'FCBB', start: 'stand', time: 'afternoon', weather: 'clear', vehicle: 'atr', classes: [...LINE, 'light', 'cargo'], difficulty: 1,
    brief: T("The shortest hop between two capitals: a few minutes over the Congo River. Leave N'Djili, follow the route and land at Maya-Maya."),
    goals: [T("Taxi and take off from N'Djili"), T('Follow the route over the river'), T('Land at Maya-Maya and taxi to the stand')],
  },
  {
    id: 'retour', group: 'river', title: T('Home by night'), from: 'FCBB', to: 'FZAA', start: 'stand', time: 'night', weather: 'clear', vehicle: 'n800', classes: [...LINE, 'light', 'cargo'], difficulty: 2,
    brief: T('The lights of Kinshasa wait across the water. A short night flight with an instrument approach.'),
    goals: [T('Leave Brazzaville after dark'), T('Fly the instrument approach'), T("Land at N'Djili and taxi to the stand")],
  },
  {
    id: 'kigali', group: 'africa', title: T('Kinshasa to Kigali'), from: 'FZAA', to: 'HRYR', start: 'stand', time: 'morning', weather: 'cloudy', vehicle: 'regional', classes: JETS, difficulty: 3,
    brief: T('Across the whole of the Congo to the land of a thousand hills. The runway stands at 1,480 metres: speeds over the ground are higher.'),
    goals: [T('Climb to cruise altitude'), T('Descend between the hills'), T('Land at Kigali')],
  },
  {
    id: 'nairobi', group: 'africa', title: T('Kinshasa to Nairobi'), from: 'FZAA', to: 'HKJK', start: 'stand', time: 'morning', weather: 'clear', arrival: 'rain', vehicle: 'narrow', classes: JETS, difficulty: 3,
    brief: T('Over the forest, the great lakes and the Rift. The sky is clear in Kinshasa, but showers are building over the Kenyan highlands.'),
    goals: [T('Climb to cruise altitude'), T('Watch the weather change'), T('Land in the rain at Jomo Kenyatta')],
  },
  {
    id: 'addis', group: 'africa', title: T('Kinshasa to Addis Ababa'), from: 'FZAA', to: 'HAAB', start: 'stand', time: 'sunrise', weather: 'clear', arrival: 'cloudy', vehicle: 'd9', classes: JETS, difficulty: 4,
    brief: T('One of the highest major airports in Africa, at 2,330 metres, under the Entoto mountains. Plan the descent early.'),
    goals: [T('Climb to cruise altitude'), T('Plan an early descent'), T('Land at Bole')],
  },
  {
    id: 'paris', group: 'long', title: T('Kinshasa to Paris'), from: 'FZAA', to: 'LFPG', start: 'stand', time: 'night', weather: 'clear', arrival: 'cloudy', vehicle: 'x900', classes: ['wide', 'cargo', 'business'], difficulty: 4, fuel: true,
    brief: T('Six thousand kilometres by night, over the forest, the Sahara and the Mediterranean, to land at dawn. Watch the fuel and speed up time in cruise.'),
    goals: [T('Take off heavy with the fuel for the whole flight'), T('Watch fuel and weather in cruise'), T('Land at Charles de Gaulle with the reserve on board')],
  },
  {
    id: 'parisback', group: 'long', title: T('Paris to Kinshasa'), from: 'LFPO', to: 'FZAA', start: 'stand', time: 'morning', weather: 'cloudy', arrival: 'storm', vehicle: 'wide', classes: ['wide', 'cargo', 'business'], difficulty: 5, fuel: true,
    brief: T('The way home, from Orly. The rainy season is waiting: thunderstorms are forecast over the river for the arrival.'),
    goals: [T('Leave Orly'), T('Keep the reserve for the arrival'), T("Land at N'Djili in the storm")],
  },
  {
    id: 'matadi', group: 'domestic', title: T('The port of Matadi'), from: 'FZAB', to: 'FZAM', start: 'stand', time: 'afternoon', weather: 'clear', vehicle: 'utility', classes: ['light', 'turboprop'], difficulty: 4,
    brief: T("From Ndolo, in the heart of the city, down the river to the great port. Tshimpi's runway is short, unpaved and surrounded by hills."),
    goals: [T('Take off from Ndolo'), T('Follow the river downstream'), T('Land on the dirt runway')],
  },
  {
    id: 'mbujimayi', group: 'domestic', title: T('Diamond city'), from: 'FZAA', to: 'FZWA', start: 'stand', time: 'morning', weather: 'cloudy', vehicle: 'atr', classes: ['turboprop', 'regional', 'narrow', 'business'], difficulty: 2,
    brief: T('East over Kasaï, to the capital of diamonds. The runway is 2,300 metres long: land in the first third.'),
    goals: [T('Climb to cruise altitude'), T('Follow the beacons'), T('Land at Mbuji-Mayi')],
  },
  {
    id: 'goma', group: 'domestic', title: T('Under the volcano'), from: 'FZAA', to: 'FZNA', start: 'stand', time: 'morning', weather: 'clear', vehicle: 'narrow', classes: ['regional', 'narrow', 'business'], difficulty: 4,
    brief: T('Goma lies between Lake Kivu and Nyiragongo, 1,550 metres up. The approach comes in over the lake, towards the volcano.'),
    goals: [T('Climb to cruise altitude'), T('Approach over Lake Kivu'), T('Land at Goma')],
  },
  {
    id: 'lubumbashi', group: 'domestic', title: T('The copper capital'), from: 'FZAA', to: 'FZQA', start: 'stand', time: 'afternoon', weather: 'clear', vehicle: 'n800', classes: JETS, difficulty: 3,
    brief: T('The busiest domestic route: Kinshasa to Lubumbashi, across the savannas of Katanga.'),
    goals: [T('Climb to cruise altitude'), T('Manage the descent'), T('Land at Lubumbashi')],
  },
  {
    id: 'ndolo', group: 'craft', title: T('Hop to Ndolo'), from: 'FZAA', to: 'FZAB', start: 'runway', time: 'sunset', weather: 'clear', vehicle: 'twin', classes: ['light', 'turboprop'], difficulty: 2,
    brief: T("From the international airport to the small one in the middle of the city. Ndolo's runway is 1,680 metres long, between the houses."),
    goals: [T("Take off from N'Djili"), T('Find Ndolo among the houses'), T('Land softly in the first third')],
  },
  {
    id: 'finale', group: 'craft', title: T('Final approach'), from: 'FCBB', to: 'FZAA', start: 'final', time: 'afternoon', weather: 'clear', vehicle: 'narrow', classes: [...LINE, 'light', 'cargo'], difficulty: 2,
    brief: T("You are lined up with N'Djili, gear up. Configure the aircraft, hold the glide path and land softly."),
    goals: [T('Gear and flaps on time'), T('Hold the glide path'), T('Touch down softly')],
  },
  {
    id: 'orage', group: 'craft', title: T('Storm over the river'), from: 'FCBB', to: 'FZAA', start: 'final', time: 'night', weather: 'storm', vehicle: 'wide', classes: ['regional', 'narrow', 'wide', 'cargo'], difficulty: 5,
    brief: T('Night, wind and lightning over Kinshasa. Trust the instruments all the way to the runway.'),
    goals: [T('Hold the glide path in the turbulence'), T('Land on a wet runway'), T('Stop in time')],
  },
  {
    id: 'fret', group: 'craft', title: T('Night freight'), from: 'HKJK', to: 'FZAA', start: 'stand', time: 'night', weather: 'cloudy', vehicle: 'cargo', classes: ['cargo'], difficulty: 4, fuel: true,
    brief: T('A full load from Nairobi for the markets of Kinshasa. Four engines, a high runway and a heavy take-off.'),
    goals: [T('Take off heavy from 1,620 metres'), T('Cross the continent'), T("Land at N'Djili")],
  },
];
export const missionById = (id: string | null | undefined) => MISSIONS.find((m) => m.id === id);
/** Aircraft that may fly a mission: the right classes, enough runway and range at both ends. */
export function fleetFor(m: MissionDef): VehicleDef[] {
  const a = airportBy(m.from), b = airportBy(m.to);
  return VEHICLES.filter((v) => !isFighter(v) && (v.id === m.vehicle || (m.classes.includes(v.spec.cls) && !flightProblem(v.spec, m.start === 'final' ? null : a, b))));
}
