/**
 * Project Atlas Phase 02 — Clock-Driven NPC Schedule Contract
 *
 * Future-ready interface compatible with existing `NpcProfile` records so
 * Phase 03+ simulation can drive daily routines from the world clock without
 * altering player saves or D1 profiles.
 */

export type NpcActivityState =
  | 'commuting'
  | 'working'
  | 'dining'
  | 'patrolling'
  | 'resting'
  | 'socializing'
  | 'idle';

export interface NpcScheduleBlock {
  startMinute: number; // 0..1439
  endMinute: number;   // 1..1440 (wraps midnight if endMinute < startMinute)
  activity: NpcActivityState;
  chunkId: string;
  anchorOsmId?: number;
  interiorPreferred: boolean;
  label: string;
}

export interface NpcScheduleState {
  npcId: string;
  currentBlock: NpcScheduleBlock | null;
  lastEvaluatedMinute: number;
}

export function resolveScheduleBlock(
  blocks: NpcScheduleBlock[],
  gameTimeMinutes: number
): NpcScheduleBlock | null {
  const m = ((gameTimeMinutes % 1440) + 1440) % 1440;
  for (const block of blocks) {
    if (block.startMinute <= block.endMinute) {
      if (m >= block.startMinute && m < block.endMinute) return block;
    } else {
      // Overnight wrap-around
      if (m >= block.startMinute || m < block.endMinute) return block;
    }
  }
  return null;
}
