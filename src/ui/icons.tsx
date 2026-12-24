/** One icon set on a 24 px grid, shared by the DOM (menus, touch controls) and the canvas instruments. */
const DOT = (x: number, y: number, r: number) => `M${x} ${y - r}a${r} ${r} 0 1 1 0 ${r * 2}a${r} ${r} 0 1 1 0-${r * 2}z`;
const LAMP = DOT(12, 12, 6.6) + 'M4.6 5.6a9.6 9.6 0 0 0 0 12.800M19.400 5.600a9.600 9.600 0 0 1 0 12.800';

/** Path data; a leading "!" means filled instead of stroked. */
export const ICONS = {
  // Controls
  lights: 'M11.500 5c5.500 0 9 3.200 9 7s-3.500 7-9 7c-1.800-4-1.800-10 0-14zM7 6.500L3 5.300M6.300 10.200l-4-.500M6.300 13.800l-4 .500M7 17.500l-4 1.200',
  left: '!M3 12l8.500-7.500v4.700H21v5.600h-9.500v4.700z',
  right: '!M21 12l-8.500-7.500v4.700H3v5.600h9.500v4.700z',
  handbrake: LAMP + 'M10.300 15.300V8.700h2.100a2 2 0 0 1 0 4h-2.100',
  brake: LAMP + 'M12 8.300v4.400M12 15.200v.300',
  engine: DOT(12, 12, 9) + DOT(12, 12, 2.4) + 'M12 9.600c.2-2.500 1.300-4.500 3.200-5.800M14.080 10.800c2.270-1.080 4.550-1.120 6.630-.120M14.080 13.200c2.070 1.420 3.240 3.370 3.420 5.670M12 14.400c-.2 2.500-1.300 4.500-3.200 5.800M9.920 13.200c-2.270 1.080-4.550 1.120-6.630.120M9.920 10.800c-2.070-1.420-3.240-3.370-3.420-5.670',
  // Aircraft
  gear: 'M8 3h8M12 3v13M12 11.500L8.800 3M8.500 16h7M4.300 12.900a1.700 1.700 0 0 1 3.400 0v6.200a1.700 1.700 0 0 1-3.400 0zM16.300 12.900a1.700 1.700 0 0 1 3.400 0v6.200a1.700 1.700 0 0 1-3.400 0z',
  wing: 'M2 13.400c2.900-4.700 9.600-5 14-.700z',
  takeoff: '!M2.700 10.400l1.700-.500 2.300 1.900 3.100-.900-3.900-5.800 2.100-.600 6.200 4.700 3.800-1.100c1.500-.4 2.900-.1 3.200.8s-.7 1.900-2.200 2.300L5.900 14.900zM3 18.200h18v2.100H3z',
  flapsDown: 'M2.500 9.500c3-3.400 8.500-3.400 12.500-.500zM16.500 10l5 5.500M8.500 13.500v7M5.700 17.700l2.800 2.800 2.800-2.800',
  flapsUp: 'M2.500 9.500c3-3.400 8.500-3.400 12.500-.500zM16.500 9h5.500M8.500 20.500v-7M5.700 16.300l2.800-2.800 2.800 2.800',
  spoilers: 'M2 17c4-3.800 13-3.800 20 1zM9.500 14L13 6.500M15 14.700l3-6.200',
  afterburner: 'M12.300 2.800c.8 4.200 5.200 6 5.200 11a5.500 5.500 0 0 1-11 0c0-2.200 1-3.600 2.200-5 .4 1.600 1.100 2.400 2 2.700-.4-3.200-.2-6.400 1.600-8.700z',
  assist: 'M12 3l7.500 2.700V11c0 5-3.200 8.200-7.500 10-4.300-1.800-7.500-5-7.500-10V5.700zM8.600 11.800l2.500 2.500 4.400-4.800',
  throttle: 'M12 20V8.500M8 4h8v4.500H8zM6 20h12M4 9.500h1.500M4 13h1.500M4 16.500h1.500',
  pitch: 'M12 3v18M8.300 6.700L12 3l3.700 3.700M8.300 17.300L12 21l3.700-3.700',
  roll: 'M4 14.500a8 8 0 0 1 16 0M1.500 11.800L4 14.800l3-2.500M17 12.300l3 2.500 2.500-3',
  yaw: 'M3 12h18M6.700 8.300L3 12l3.700 3.700M17.300 8.300L21 12l-3.700 3.700',
  plane: '!M12 2c1 0 1.700 1.300 1.700 3v4.300L21.500 14v2.200l-7.800-2.400v4.200l2.300 1.700v1.600L12 20.200l-4 1.100v-1.600l2.300-1.700v-4.200l-7.800 2.400V14l7.800-4.700V5c0-1.700.7-3 1.700-3z',
  jet: '!M12 1.500l1.600 6 1.100 3.500 6.800 6v2l-6.300-1.200-1 3.200h-4.400l-1-3.200L2.500 19v-2l6.800-6 1.100-3.500z',
  tower: 'M8.500 9.500l1.300 11h4.400l1.300-11M6 4.500h12l-1.500 5h-9zM12 4.500V2M4.500 20.500h15',
  autopilot: DOT(12, 12, 8.7) + 'M12 7.500v2.500M5.500 12.500H9l3 2 3-2h3.500M12 14.500V17',
  approach: 'M2.500 6.500l12.500 8M10 20.500h11.500M12.500 17.500h6.500M4.500 11.500V6.500h5',
  radio: 'M12 11.500v9M9.500 20.500h5' + DOT(12, 9.500, 1.800) + 'M7.700 13.800a6 6 0 0 1 0-8.600M16.300 5.200a6 6 0 0 1 0 8.600M4.900 16.600a10 10 0 0 1 0-14.200M19.100 2.400a10 10 0 0 1 0 14.200',
  faster: '!M3 5.500l8.500 6.500L3 18.500zM12 5.500l8.500 6.500-8.500 6.500z',
  slower: '!M21 5.500L12.500 12l8.500 6.500zM12 5.500L3.500 12l8.500 6.500z',
  skip: '!M3 5.500l7.500 6.500L3 18.500zM10.500 5.500L18 12l-7.500 6.500zM18.700 5.500h2.300v13h-2.300z',
  map: 'M3 6l6-2.500 6 2.500 6-2.500v14.500L15 20.500 9 18l-6 2.500zM9 3.500V18M15 6v14.500',
  search: DOT(10.500, 10.500, 6.500) + 'M15.500 15.500l5 5',
  swap: 'M7 4v15M3.500 15.500L7 19l3.500-3.500M17 20V5M13.500 8.500L17 5l3.500 3.500',
  seat: 'M7 3.500h5.500l1.500 9.500H18a2 2 0 0 1 2 2v1.500H9.500zM9.500 16.500v4M18 16.500v4',
  // Status
  person: '!' + DOT(12, 7, 3.6) + 'M4.800 20.500c0-4.600 3-7.300 7.200-7.300s7.200 2.700 7.200 7.300z',
  clock: DOT(12, 12, 8.7) + 'M12 7v5.200l3.500 2',
  fuel: 'M5 20.500V5a1.500 1.500 0 0 1 1.500-1.500h5A1.500 1.500 0 0 1 13 5v15.500M3.500 20.500h11M7.500 7h3v3.500h-3zM13 12h2v5a1.700 1.700 0 0 0 3.400 0V8.500L16 6',
  temp: 'M10 5a2 2 0 0 1 4 0v8.300a4 4 0 1 1-4 0zM12 9v7.500M17 6h3M17 9.500h3',
  // Interface
  camera: 'M3 8h4l1.700-2.500h6.600L17 8h4v11H3z' + DOT(12, 13.3, 3.3),
  recover: 'M19.700 12.500a7.700 7.700 0 1 1-2.300-5.900M20 3v4.500h-4.500',
  pause: '!M6.500 4.500h4v15h-4zM13.500 4.500h4v15h-4z',
  more: '!' + DOT(5, 12, 1.9) + DOT(12, 12, 1.9) + DOT(19, 12, 1.9),
  close: 'M6 6l12 12M18 6L6 18',
  eye: 'M2.500 12c4.500-7.300 14.500-7.300 19 0-4.500 7.300-14.500 7.300-19 0z' + DOT(12, 12, 2.8),
  prev: 'M15 5l-7 7 7 7',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  next: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  lock: 'M5.500 10.500h13v10h-13zM8.300 10.500V7.500a3.700 3.700 0 0 1 7.400 0v3',
  tablet: 'M3.500 2.500H12v13.500H3.500zM15 12.500h6.500V21H8v-2M15.500 3.500c2.900.4 4.600 2.200 4.800 5.200M22.300 6.600l-2 2.300-2.500-1.800',
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const d = ICONS[name] as string, fill = d[0] === '!';
  return <svg className="ic" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d={fill ? d.slice(1) : d} /></svg>;
}

const paths = new Map<IconName, Path2D>();
/** Draws an icon centred on x, y. */
export function drawIcon(c: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string) {
  const d = ICONS[name] as string, fill = d[0] === '!';
  let p = paths.get(name);
  if (!p) paths.set(name, (p = new Path2D(fill ? d.slice(1) : d)));
  c.save();
  c.translate(x - size / 2, y - size / 2);
  c.scale(size / 24, size / 24);
  if (fill) { c.fillStyle = color; c.fill(p); } else { c.strokeStyle = color; c.lineWidth = 2; c.lineCap = c.lineJoin = 'round'; c.stroke(p); }
  c.restore();
}

/** Icon that stands for an action, for prompts without words. */
export const ACTION_ICON: Record<string, IconName> = {
  pitch: 'pitch', roll: 'roll', yaw: 'yaw', throttle: 'throttle', wheelBrake: 'brake', gear: 'gear', flapsDown: 'flapsDown', flapsUp: 'flapsUp', spoilers: 'spoilers', afterburner: 'takeoff', parkingBrake: 'handbrake', engine: 'engine', lights: 'lights', assist: 'assist',
  autopilot: 'autopilot', approach: 'approach', radio: 'radio', comms: 'radio', warpUp: 'faster', warpDown: 'slower', skip: 'skip', map: 'map', camera: 'camera', recover: 'recover', pause: 'pause', hud: 'eye',
};
