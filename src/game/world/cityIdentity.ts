import type { RegionId } from '../../shared/types/atlas';

export type CityFacadeStyle =
  | 'portland-stone'
  | 'bath-stone'
  | 'victorian-brick'
  | 'edinburgh-sandstone'
  | 'stucco-plaster'
  | 'modern-glass';

export type CityRoofStyle = 'flat-parapet' | 'mansard-slate' | 'terracotta-cap' | 'zinc-crown';
export type CityTreeSpecies = 'plane' | 'conifer' | 'birch' | 'ornamental';

export interface CityIdentityProfile {
  id: string;
  cityName: string;
  regionId: RegionId;
  architecturalCharacter: string;
  facadeMaterials: readonly CityFacadeStyle[];
  roofStyles: readonly CityRoofStyle[];
  treeSpecies: readonly CityTreeSpecies[];
  parkTreeCount: number;
  lampBudget: number;
  benchBudget: number;
  busStopBudget: number;
  pedestrianDensity: 'rural' | 'town' | 'urban' | 'metropolitan';
  pedestrianNames: readonly string[];
  pedestrianRoles: Readonly<Record<'civilian' | 'office' | 'commercial' | 'service', readonly string[]>>;
  interiorPalette: readonly [number, number, number];
}

const LONDON_NAMES = [
  'Amelia Clarke', 'Oliver Bennett', 'Grace Turner', 'George Ellis',
  'Eleanor Walsh', 'Henry Foster', 'Sophie Grant', 'Arthur Collins',
  'Isla Morgan', 'Theodore Price', 'Florence Reed', 'Oscar Hughes',
] as const;
const SCOTTISH_NAMES = [
  'Isla Fraser', 'Callum Reid', 'Mairi Campbell', 'Ewan Stewart',
  'Fiona MacLeod', 'Hamish Douglas', 'Catriona Ross', 'Alasdair Grant',
  'Skye Robertson', 'Iain Murray', 'Morag Sinclair', 'Finlay Kerr',
] as const;

const PROFILES: Record<string, CityIdentityProfile> = {
  london: {
    id: 'london',
    cityName: 'London',
    regionId: 'england',
    architecturalCharacter: 'Portland stone civic façades, restrained Victorian brick, formal cornices and London plane trees',
    facadeMaterials: ['portland-stone', 'bath-stone', 'victorian-brick', 'stucco-plaster', 'modern-glass'],
    roofStyles: ['flat-parapet', 'mansard-slate', 'zinc-crown'],
    treeSpecies: ['plane', 'ornamental', 'birch'],
    parkTreeCount: 6,
    lampBudget: 36,
    benchBudget: 14,
    busStopBudget: 5,
    pedestrianDensity: 'metropolitan',
    pedestrianNames: LONDON_NAMES,
    pedestrianRoles: {
      civilian: ['Commuter', 'Local Resident', 'Visitor', 'Street Photographer', 'Dog Walker'],
      office: ['Civil Servant', 'Legal Clerk', 'Policy Analyst', 'Office Manager'],
      commercial: ['Café Barista', 'Newsagent', 'Shop Assistant', 'Restaurant Host'],
      service: ['Cycle Courier', 'Transport Officer', 'Night Porter', 'Street Cleaner'],
    },
    interiorPalette: [0x38322d, 0x514638, 0xc6a667],
  },
  edinburgh: {
    id: 'edinburgh',
    cityName: 'Edinburgh',
    regionId: 'scotland',
    architecturalCharacter: 'Edinburgh sandstone, dark slate roofs, close-set historic façades and stone closes',
    facadeMaterials: ['edinburgh-sandstone', 'victorian-brick', 'portland-stone'],
    roofStyles: ['mansard-slate', 'flat-parapet', 'zinc-crown'],
    treeSpecies: ['conifer', 'birch', 'ornamental'],
    parkTreeCount: 5,
    lampBudget: 31,
    benchBudget: 12,
    busStopBudget: 4,
    pedestrianDensity: 'urban',
    pedestrianNames: SCOTTISH_NAMES,
    pedestrianRoles: {
      civilian: ['Old Town Resident', 'University Student', 'Visitor', 'Bookshop Customer'],
      office: ['University Lecturer', 'Archive Researcher', 'Council Officer', 'Legal Assistant'],
      commercial: ['Bookseller', 'Café Host', 'Antiquarian', 'Hotel Receptionist'],
      service: ['Museum Steward', 'Night Porter', 'Street Warden', 'Delivery Courier'],
    },
    interiorPalette: [0x33342f, 0x4b493e, 0xbfa477],
  },
  manchester: {
    id: 'manchester',
    cityName: 'Manchester',
    regionId: 'england',
    architecturalCharacter: 'Red engineering brick, industrial stone details, warehouse conversions and modern commercial glazing',
    facadeMaterials: ['victorian-brick', 'modern-glass', 'portland-stone', 'stucco-plaster'],
    roofStyles: ['flat-parapet', 'zinc-crown', 'mansard-slate'],
    treeSpecies: ['birch', 'plane', 'ornamental'],
    parkTreeCount: 5,
    lampBudget: 34,
    benchBudget: 13,
    busStopBudget: 5,
    pedestrianDensity: 'urban',
    pedestrianNames: LONDON_NAMES,
    pedestrianRoles: {
      civilian: ['Local Resident', 'Commuter', 'Market Visitor', 'Music Fan'],
      office: ['Media Producer', 'Office Analyst', 'Architect', 'Council Planner'],
      commercial: ['Market Trader', 'Barista', 'Record Shop Assistant', 'Restaurant Host'],
      service: ['Tram Inspector', 'Cycle Courier', 'Night Security Officer', 'Street Cleaner'],
    },
    interiorPalette: [0x303033, 0x4a3b35, 0xb85c43],
  },
  glasgow: {
    id: 'glasgow',
    cityName: 'Glasgow',
    regionId: 'scotland',
    architecturalCharacter: 'Glasgow red sandstone, Victorian tenement rhythm, dark ironwork and broad civic streets',
    facadeMaterials: ['victorian-brick', 'edinburgh-sandstone', 'bath-stone'],
    roofStyles: ['mansard-slate', 'flat-parapet', 'terracotta-cap'],
    treeSpecies: ['birch', 'conifer', 'plane'],
    parkTreeCount: 5,
    lampBudget: 33,
    benchBudget: 13,
    busStopBudget: 5,
    pedestrianDensity: 'urban',
    pedestrianNames: SCOTTISH_NAMES,
    pedestrianRoles: {
      civilian: ['Local Resident', 'Commuter', 'Gallery Visitor', 'Student'],
      office: ['Civic Officer', 'Designer', 'University Researcher', 'Office Clerk'],
      commercial: ['Shopkeeper', 'Café Worker', 'Market Trader', 'Restaurant Host'],
      service: ['Rail Steward', 'Night Porter', 'Street Warden', 'Delivery Courier'],
    },
    interiorPalette: [0x342e2d, 0x51413b, 0x9d5a48],
  },
  york: {
    id: 'york',
    cityName: 'York',
    regionId: 'england',
    architecturalCharacter: 'Pale historic stone, warm brick, timber details and compact medieval street furniture',
    facadeMaterials: ['bath-stone', 'victorian-brick', 'stucco-plaster'],
    roofStyles: ['mansard-slate', 'terracotta-cap', 'flat-parapet'],
    treeSpecies: ['ornamental', 'birch', 'conifer'],
    parkTreeCount: 6,
    lampBudget: 25,
    benchBudget: 11,
    busStopBudget: 3,
    pedestrianDensity: 'town',
    pedestrianNames: LONDON_NAMES,
    pedestrianRoles: {
      civilian: ['York Resident', 'River Walker', 'Heritage Visitor', 'Student'],
      office: ['Heritage Researcher', 'Council Clerk', 'Museum Curator', 'Office Worker'],
      commercial: ['Tea Room Host', 'Bookseller', 'Gift Shop Assistant', 'Innkeeper'],
      service: ['Museum Steward', 'River Warden', 'Night Porter', 'Delivery Courier'],
    },
    interiorPalette: [0x443a31, 0x65513e, 0xc4a06c],
  },
  cotswolds: {
    id: 'cotswolds',
    cityName: 'Bourton-on-the-Water',
    regionId: 'england',
    architecturalCharacter: 'Cotswold honey-coloured limestone, low rooflines, cottage gardens and village green planting',
    facadeMaterials: ['bath-stone', 'stucco-plaster', 'victorian-brick'],
    roofStyles: ['terracotta-cap', 'mansard-slate', 'flat-parapet'],
    treeSpecies: ['ornamental', 'birch', 'conifer'],
    parkTreeCount: 8,
    lampBudget: 15,
    benchBudget: 10,
    busStopBudget: 2,
    pedestrianDensity: 'rural',
    pedestrianNames: LONDON_NAMES,
    pedestrianRoles: {
      civilian: ['Village Resident', 'Walker', 'Visitor', 'Garden Volunteer'],
      office: ['Village Clerk', 'Local Researcher', 'Estate Administrator', 'Remote Worker'],
      commercial: ['Tea Room Host', 'Village Shopkeeper', 'Innkeeper', 'Craft Seller'],
      service: ['Park Warden', 'Post Carrier', 'Maintenance Worker', 'Night Caretaker'],
    },
    interiorPalette: [0x51463a, 0x74624d, 0xb99b6c],
  },
  inverness: {
    id: 'inverness',
    cityName: 'Inverness',
    regionId: 'scotland',
    architecturalCharacter: 'Highland pale stone, muted slate, riverside greenery and a compact northern town centre',
    facadeMaterials: ['edinburgh-sandstone', 'stucco-plaster', 'victorian-brick'],
    roofStyles: ['mansard-slate', 'zinc-crown', 'flat-parapet'],
    treeSpecies: ['conifer', 'birch', 'ornamental'],
    parkTreeCount: 7,
    lampBudget: 21,
    benchBudget: 12,
    busStopBudget: 3,
    pedestrianDensity: 'town',
    pedestrianNames: SCOTTISH_NAMES,
    pedestrianRoles: {
      civilian: ['Highland Resident', 'River Walker', 'Visitor', 'Student'],
      office: ['Council Officer', 'Local Historian', 'Office Clerk', 'Researcher'],
      commercial: ['Café Worker', 'Bookseller', 'Hotel Host', 'Outdoor Shop Assistant'],
      service: ['River Warden', 'Night Porter', 'Station Steward', 'Delivery Courier'],
    },
    interiorPalette: [0x394047, 0x526069, 0xb59b75],
  },
};

const ENGLAND_FALLBACK: CityIdentityProfile = {
  ...PROFILES.york,
  id: 'historic-england',
  cityName: 'Historic England',
  architecturalCharacter: 'Regional English stone, brick, slate and varied town-centre streetscape',
};
const SCOTLAND_FALLBACK: CityIdentityProfile = {
  ...PROFILES.edinburgh,
  id: 'historic-scotland',
  cityName: 'Historic Scotland',
  architecturalCharacter: 'Regional Scottish sandstone, brick, slate and compact historic streetscape',
};

export function getCityIdentityProfile(cityName: string, regionId: RegionId): CityIdentityProfile {
  const key = cityName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
  if (key.includes('london') || key.includes('westminster')) return PROFILES.london;
  if (key.includes('edinburgh')) return PROFILES.edinburgh;
  if (key.includes('manchester')) return PROFILES.manchester;
  if (key.includes('glasgow')) return PROFILES.glasgow;
  if (key.includes('york')) return PROFILES.york;
  if (key.includes('cotswold') || key.includes('bourton')) return PROFILES.cotswolds;
  if (key.includes('inverness')) return PROFILES.inverness;
  return regionId === 'scotland' ? SCOTLAND_FALLBACK : ENGLAND_FALLBACK;
}

export function getCityNpcName(cityName: string, regionId: RegionId, index: number): string {
  const names = getCityIdentityProfile(cityName, regionId).pedestrianNames;
  const normalized = Math.abs(Math.trunc(index)) % names.length;
  return names[normalized];
}

export function getCityPedestrianRole(
  cityName: string,
  regionId: RegionId,
  category: 'civilian' | 'office' | 'commercial' | 'service',
  index: number
): string {
  const roles = getCityIdentityProfile(cityName, regionId).pedestrianRoles[category];
  return roles[Math.abs(Math.trunc(index)) % roles.length];
}
