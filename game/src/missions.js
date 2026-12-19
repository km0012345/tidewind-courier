// Sorties, career progress, refits and achievements. Career persists in
// localStorage; a fresh pilot starts with a little credit and big dreams.

export const MISSIONS = [
  {
    id: 'rings', name: 'Kestrel Ring Run', kind: 'rings', pay: 420,
    brief: 'Thread 8 slalom gates around Kestrel Peak, then land back at Home Strip. Clean gates pay a bonus; clipped ones just sting.',
    start: 'runway',
  },
  {
    id: 'rescue', name: 'Widow Rock Rescue', kind: 'rescue', pay: 650,
    brief: 'A keeper is stranded by the lighthouse. Land on the grass flat beside it (slow, gentle!), pick him up, and bring him home.',
    start: 'runway',
  },
  {
    id: 'cargo', name: 'Medicine Drop', kind: 'cargo', pay: 560,
    brief: 'Drop the medicine crate (Space) into the marked zone at Palm Shoal Town. Low and slow drops land true; then return and land.',
    start: 'runway',
  },
  {
    id: 'fire', name: 'Palm Shoal Fire', kind: 'fire', pay: 720,
    brief: 'Forest fire on Palm Shoal. Scoop water by skimming low over the sea with gear up, douse 3 fire fronts (Space), then land home.',
    start: 'runway',
  },
  {
    id: 'tour', name: 'Grand Archipelago Tour', kind: 'tour', pay: 900,
    brief: 'Touch-and-go or full-stop landings at Palm Shoal, Tern Cay and Kestrel strips, in any order, then home. Fuel discipline matters.',
    start: 'runway',
  },
  {
    id: 'free', name: 'Free Flight', kind: 'free', pay: 0,
    brief: 'No radio, no timetable. Explore the islands, practise landings, chase the sunset. Land anywhere to log the flight.',
    start: 'air',
  },
];

export const REFITS = [
  { id: 'engine', name: 'Bored-out engine', cost: 600, desc: '+18% thrust, faster climb' },
  { id: 'tank', name: 'Long-range tank', cost: 450, desc: '+60% fuel capacity' },
  { id: 'armour', name: 'Reinforced frame', cost: 500, desc: 'Half damage from hard arrivals' },
  { id: 'avionics', name: 'Glass avionics', cost: 400, desc: 'Objective marker + wind readout on HUD' },
  { id: 'flaps', name: 'Fowler flaps', cost: 380, desc: 'Slower stall, shorter landings' },
  { id: 'paint', name: 'Sunset livery', cost: 250, desc: 'Pure vanity. Looks fast standing still' },
];

export const ACHIEVEMENTS = [
  { id: 'first', name: 'Wheels Up', desc: 'Complete a first sortie' },
  { id: 'grease', name: 'Greased It', desc: 'Land with a grade of 90+' },
  { id: 'rings8', name: 'Thread the Needle', desc: 'Clear all 8 gates in one run' },
  { id: 'hero', name: 'Lighthouse Keeper', desc: 'Complete the rescue' },
  { id: 'firefighter', name: 'Rainmaker', desc: 'Douse all 3 fire fronts' },
  { id: 'tourist', name: 'Island Hopper', desc: 'Finish the Grand Tour' },
  { id: 'rich', name: 'Flush', desc: 'Hold 2,000 credits at once' },
  { id: 'veteran', name: 'Old Hand', desc: 'Log 10 sorties' },
];

const KEY = 'tidewind-courier-career-v1';
export function loadCareer() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* private mode: fly without a logbook */ }
  return { credits: 150, sorties: 0, landings: 0, bestGrade: 0, refits: [],
           achievements: [], log: [], bestTimes: {} };
}
export function saveCareer(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ }
}
export function award(career, id) {
  if (career.achievements.includes(id)) return null;
  career.achievements.push(id);
  return ACHIEVEMENTS.find(a => a.id === id);
}
export function logLine(career, text) {
  career.log.unshift(text);
  career.log = career.log.slice(0, 14);
}
