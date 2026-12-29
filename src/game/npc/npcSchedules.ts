/**
 * Configurable Daily Routine & Population Profiles for Living Districts.
 *
 * Extends the existing `scheduleTypes.ts` clock contract (`resolveScheduleBlock`)
 * with role-specific schedules connected directly to destination kinds and
 * behaviour states.
 */

import type { NpcCategory } from '../../shared/types/atlas';
import { getCityIdentityProfile } from '../world/cityIdentity';
import {
  type NpcActivityState,
  type NpcScheduleBlock,
  resolveScheduleBlock,
} from './scheduleTypes';
import type {
  DistrictPopulationProfile,
  NpcBehaviourState,
  NpcDestinationKind,
} from './npcTypes';

export interface ResolvedRoutineDirective {
  block: NpcScheduleBlock;
  behaviour: NpcBehaviourState;
  preferredDestinations: NpcDestinationKind[];
  paceMultiplier: number;
}

const ACTIVITY_TO_BEHAVIOUR: Record<
  NpcActivityState,
  { behaviour: NpcBehaviourState; destinations: NpcDestinationKind[]; pace: number }
> = {
  commuting: {
    behaviour: 'going_to_work',
    destinations: ['transport', 'business', 'public_building'],
    pace: 1.15,
  },
  working: {
    behaviour: 'daily_routine',
    destinations: ['business', 'public_building', 'cafe', 'shop'],
    pace: 0.95,
  },
  dining: {
    behaviour: 'visiting_public',
    destinations: ['cafe', 'restaurant'],
    pace: 0.9,
  },
  socializing: {
    behaviour: 'socializing',
    destinations: ['cafe', 'restaurant', 'park', 'poi', 'public_building'],
    pace: 0.85,
  },
  patrolling: {
    behaviour: 'walking',
    destinations: ['public_building', 'transport', 'poi'],
    pace: 1.0,
  },
  resting: {
    behaviour: 'returning_home',
    destinations: ['residential', 'public_building'],
    pace: 0.88,
  },
  idle: {
    behaviour: 'observing',
    destinations: ['park', 'poi', 'transport'],
    pace: 0.8,
  },
};

export function buildRoleSchedule(
  category: NpcCategory,
  chunkId: string,
  variant = 0
): NpcScheduleBlock[] {
  const shiftOffset = ((variant % 3) - 1) * 30; // deterministic staggered hours (-30, 0, +30 min)
  const clampMin = (m: number) => ((m % 1440) + 1440) % 1440;

  if (category === 'commercial') {
    return [
      { startMinute: 0, endMinute: clampMin(420 + shiftOffset), activity: 'resting', chunkId, interiorPreferred: true, label: 'Closed — Off Shift' },
      { startMinute: clampMin(420 + shiftOffset), endMinute: clampMin(480 + shiftOffset), activity: 'commuting', chunkId, interiorPreferred: false, label: 'Opening Commute' },
      { startMinute: clampMin(480 + shiftOffset), endMinute: clampMin(810 + shiftOffset), activity: 'working', chunkId, interiorPreferred: true, label: 'Serving Morning Trade' },
      { startMinute: clampMin(810 + shiftOffset), endMinute: clampMin(870 + shiftOffset), activity: 'dining', chunkId, interiorPreferred: true, label: 'Midday Break' },
      { startMinute: clampMin(870 + shiftOffset), endMinute: clampMin(1170 + shiftOffset), activity: 'working', chunkId, interiorPreferred: true, label: 'Afternoon Counter Shift' },
      { startMinute: clampMin(1170 + shiftOffset), endMinute: clampMin(1320 + shiftOffset), activity: 'socializing', chunkId, interiorPreferred: false, label: 'Evening Errands' },
      { startMinute: clampMin(1320 + shiftOffset), endMinute: 1440, activity: 'resting', chunkId, interiorPreferred: true, label: 'Returning Home' },
    ];
  }

  if (category === 'office') {
    return [
      { startMinute: 0, endMinute: clampMin(450 + shiftOffset), activity: 'resting', chunkId, interiorPreferred: true, label: 'Off Duty' },
      { startMinute: clampMin(450 + shiftOffset), endMinute: clampMin(540 + shiftOffset), activity: 'commuting', chunkId, interiorPreferred: false, label: 'Morning Commute' },
      { startMinute: clampMin(540 + shiftOffset), endMinute: clampMin(750 + shiftOffset), activity: 'working', chunkId, interiorPreferred: true, label: 'Morning Office Hours' },
      { startMinute: clampMin(750 + shiftOffset), endMinute: clampMin(810 + shiftOffset), activity: 'dining', chunkId, interiorPreferred: false, label: 'Lunch Walk' },
      { startMinute: clampMin(810 + shiftOffset), endMinute: clampMin(1080 + shiftOffset), activity: 'working', chunkId, interiorPreferred: true, label: 'Afternoon Briefings' },
      { startMinute: clampMin(1080 + shiftOffset), endMinute: clampMin(1230 + shiftOffset), activity: 'socializing', chunkId, interiorPreferred: false, label: 'After-Work Stroll' },
      { startMinute: clampMin(1230 + shiftOffset), endMinute: 1440, activity: 'resting', chunkId, interiorPreferred: true, label: 'Evening Home' },
    ];
  }

  if (category === 'service') {
    // Includes evening/night shift workers so night-time streets remain realistically inhabited
    return [
      { startMinute: 0, endMinute: 360, activity: 'patrolling', chunkId, interiorPreferred: false, label: 'Night Rounds' },
      { startMinute: 360, endMinute: 450, activity: 'resting', chunkId, interiorPreferred: true, label: 'Shift Handover' },
      { startMinute: 450, endMinute: 900, activity: 'resting', chunkId, interiorPreferred: true, label: 'Daytime Rest' },
      { startMinute: 900, endMinute: 1020, activity: 'commuting', chunkId, interiorPreferred: false, label: 'Transit to Sector' },
      { startMinute: 1020, endMinute: 1140, activity: 'dining', chunkId, interiorPreferred: false, label: 'Evening Meal' },
      { startMinute: 1140, endMinute: 1440, activity: 'patrolling', chunkId, interiorPreferred: false, label: 'Evening Duty' },
    ];
  }

  if (category === 'story') {
    return [
      { startMinute: 0, endMinute: 420, activity: 'resting', chunkId, interiorPreferred: true, label: 'Early Hours' },
      { startMinute: 420, endMinute: 540, activity: 'commuting', chunkId, interiorPreferred: false, label: 'Morning Arrival' },
      { startMinute: 540, endMinute: 780, activity: 'working', chunkId, interiorPreferred: false, label: 'District Rounds' },
      { startMinute: 780, endMinute: 870, activity: 'dining', chunkId, interiorPreferred: false, label: 'Café Pause' },
      { startMinute: 870, endMinute: 1080, activity: 'patrolling', chunkId, interiorPreferred: false, label: 'Archive Walk' },
      { startMinute: 1080, endMinute: 1290, activity: 'socializing', chunkId, interiorPreferred: false, label: 'Evening Observation' },
      { startMinute: 1290, endMinute: 1440, activity: 'resting', chunkId, interiorPreferred: false, label: 'Late Watch' },
    ];
  }

  // Civilian varied daily cycle
  return [
    { startMinute: 0, endMinute: clampMin(450 + shiftOffset), activity: 'resting', chunkId, interiorPreferred: true, label: 'Asleep / Home' },
    { startMinute: clampMin(450 + shiftOffset), endMinute: clampMin(570 + shiftOffset), activity: 'commuting', chunkId, interiorPreferred: false, label: 'Morning Commute' },
    { startMinute: clampMin(570 + shiftOffset), endMinute: clampMin(750 + shiftOffset), activity: 'patrolling', chunkId, interiorPreferred: false, label: 'Morning Errands' },
    { startMinute: clampMin(750 + shiftOffset), endMinute: clampMin(870 + shiftOffset), activity: 'dining', chunkId, interiorPreferred: false, label: 'Lunch Hour' },
    { startMinute: clampMin(870 + shiftOffset), endMinute: clampMin(1080 + shiftOffset), activity: 'working', chunkId, interiorPreferred: false, label: 'Afternoon Walk' },
    { startMinute: clampMin(1080 + shiftOffset), endMinute: clampMin(1290 + shiftOffset), activity: 'socializing', chunkId, interiorPreferred: false, label: 'Evening Socializing' },
    { startMinute: clampMin(1290 + shiftOffset), endMinute: 1440, activity: 'resting', chunkId, interiorPreferred: true, label: 'Heading Home' },
  ];
}

export function resolveRoutineDirective(
  blocks: NpcScheduleBlock[],
  gameTimeMinutes: number
): ResolvedRoutineDirective {
  const block = resolveScheduleBlock(blocks, gameTimeMinutes) ?? {
    startMinute: 0,
    endMinute: 1440,
    activity: 'idle' as NpcActivityState,
    chunkId: blocks[0]?.chunkId ?? '',
    interiorPreferred: false,
    label: 'Out and About',
  };
  const mapping = ACTIVITY_TO_BEHAVIOUR[block.activity];
  return {
    block,
    behaviour: mapping.behaviour,
    preferredDestinations: mapping.destinations,
    paceMultiplier: mapping.pace,
  };
}

export const DISTRICT_POPULATION_PROFILES: Record<string, DistrictPopulationProfile> = {
  civic: {
    profileId: 'civic',
    label: 'Civic & Government District',
    maxAmbientNpcs: 14,
    morningMultiplier: 0.9,
    dayMultiplier: 1.0,
    eveningMultiplier: 0.85,
    nightMultiplier: 0.35,
    rainMultiplier: 0.72,
    roleWeights: { civilian: 0.42, office: 0.32, commercial: 0.14, service: 0.12, story: 0 },
  },
  commercial: {
    profileId: 'commercial',
    label: 'Commercial & Public Square',
    maxAmbientNpcs: 16,
    morningMultiplier: 0.85,
    dayMultiplier: 1.0,
    eveningMultiplier: 0.95,
    nightMultiplier: 0.45,
    rainMultiplier: 0.78,
    roleWeights: { civilian: 0.46, commercial: 0.28, office: 0.14, service: 0.12, story: 0 },
  },
  rural: {
    profileId: 'rural',
    label: 'Historic Village & Riverfront',
    maxAmbientNpcs: 9,
    morningMultiplier: 0.75,
    dayMultiplier: 1.0,
    eveningMultiplier: 0.65,
    nightMultiplier: 0.22,
    rainMultiplier: 0.6,
    roleWeights: { civilian: 0.6, commercial: 0.22, office: 0.06, service: 0.12, story: 0 },
  },
};

export function selectPopulationProfileForChunk(
  chunkId: string,
  buildingCount: number,
  cityName = ''
): DistrictPopulationProfile {
  const regionId = /edinburgh|glasgow|inverness|scotland/i.test(`${chunkId} ${cityName}`) ? 'scotland' : 'england';
  const city = getCityIdentityProfile(cityName || chunkId, regionId);
  let base = DISTRICT_POPULATION_PROFILES.civic;
  if (/trafalgar|george|oldtown/.test(chunkId)) base = DISTRICT_POPULATION_PROFILES.commercial;
  if (/cotswolds|bourton|inverness/.test(chunkId) || buildingCount < 55) base = DISTRICT_POPULATION_PROFILES.rural;

  // Preserve the pre-city-profile contract for older callers; production game chunks
  // always pass chunk.city and receive the richer city-specific distribution.
  if (!cityName) return base;

  const density = { rural: 9, town: 12, urban: 17, metropolitan: 21 }[city.pedestrianDensity];
  const roleWeights = city.pedestrianDensity === 'metropolitan'
    ? { civilian: 0.34, office: 0.29, commercial: 0.25, service: 0.12, story: 0 }
    : city.pedestrianDensity === 'urban'
      ? { civilian: 0.40, office: 0.22, commercial: 0.26, service: 0.12, story: 0 }
      : city.pedestrianDensity === 'town'
        ? { civilian: 0.52, office: 0.14, commercial: 0.22, service: 0.12, story: 0 }
        : { civilian: 0.62, office: 0.06, commercial: 0.20, service: 0.12, story: 0 };

  return {
    ...base,
    profileId: city.id,
    label: `${city.cityName} · ${city.pedestrianDensity} population`,
    maxAmbientNpcs: density,
    roleWeights,
  };
}

export function computeTargetAmbientPopulation(
  profile: DistrictPopulationProfile,
  gameTimeMinutes: number,
  weather: string,
  densityCap?: number
): number {
  const m = ((gameTimeMinutes % 1440) + 1440) % 1440;
  let mult = profile.dayMultiplier;
  if (m >= 360 && m < 600) mult = profile.morningMultiplier;
  else if (m >= 600 && m < 1050) mult = profile.dayMultiplier;
  else if (m >= 1050 && m < 1320) mult = profile.eveningMultiplier;
  else mult = profile.nightMultiplier;

  if (weather === 'rain') mult *= profile.rainMultiplier;
  const baseMax = typeof densityCap === 'number' ? Math.min(profile.maxAmbientNpcs, densityCap) : profile.maxAmbientNpcs;
  return Math.max(2, Math.round(baseMax * mult));
}
