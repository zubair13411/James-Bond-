/**
 * Canonical NPC Entity, Lifecycle, Behaviour, Memory, Event, Dialogue & Persistence Contracts.
 *
 * Pure TypeScript (zero Three.js / DOM dependencies) so every state transition,
 * schedule evaluation, memory limit, dialogue outcome, and save migration is
 * deterministically testable in Node and portable across Windows and Browser targets.
 */

import type { InteriorTemplateId, NpcCategory, NpcLodTier, RegionId, WeatherMode } from '../../shared/types/atlas';

export type NpcLifecycleState =
  | 'NOT_INITIALIZED'
  | 'SPAWNING'
  | 'ACTIVE'
  | 'IDLE'
  | 'MOVING'
  | 'INTERACTING'
  | 'DESPAWNING'
  | 'DESPAWNED'
  | 'FAILED';

export type NpcBehaviourState =
  | 'daily_routine'
  | 'going_to_work'
  | 'returning_home'
  | 'walking'
  | 'standing'
  | 'sitting'
  | 'waiting'
  | 'visiting_public'
  | 'shopping'
  | 'socializing'
  | 'conversing'
  | 'observing'
  | 'reacting'
  | 'resting'
  | 'sheltering';

export type NpcAnimationState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'turn'
  | 'sit'
  | 'converse'
  | 'greet';

export type NpcDisposition = 'reserved' | 'neutral' | 'warm' | 'trusted';

export type NpcDestinationKind =
  | 'residential'
  | 'business'
  | 'public_building'
  | 'shop'
  | 'cafe'
  | 'restaurant'
  | 'park'
  | 'transport'
  | 'poi';

export interface NpcAppearanceConfig {
  coatColor: number;
  trouserColor: number;
  skinColor: number;
  hairColor: number;
  accentColor?: number;
  heightScale?: number;
}

export interface NpcDestination {
  id: string;
  chunkId: string;
  name: string;
  kind: NpcDestinationKind;
  lat: number;
  lon: number;
  x: number;
  z: number;
  supportedActivities: NpcBehaviourState[];
  openMinute: number; // 0..1439
  closeMinute: number; // 1..1440 (wraps midnight if close < open)
  available: boolean;
  enterable: boolean;
  interiorTemplate: InteriorTemplateId | null;
  buildingId?: string;
  sourceOsmId?: number;
}

export interface NpcMemoryRecord {
  id: string;
  npcId: string;
  kind:
    | 'introduction'
    | 'conversation'
    | 'choice'
    | 'mission_meeting'
    | 'relationship'
    | 'location_visit'
    | 'world_event';
  summary: string;
  createdAtGameMinute: number;
  timestampIso: string;
  relevance: number; // 0..1
  persistent: boolean;
  expiresAtGameMinute?: number;
  tag?: string;
}

export interface NpcRelationshipState {
  trust: number; // -5..10
  familiarity: number; // 0..20
  encounters: number;
  lastInteractionGameMinute: number | null;
  disposition: NpcDisposition;
}

export interface NpcPersistedRecord {
  schemaVersion: '1.0.0';
  id: string;
  chunkId: string;
  relationship: NpcRelationshipState;
  memories: NpcMemoryRecord[];
  lastBehaviour: NpcBehaviourState;
  lastDestinationId: string | null;
  lastActivityLabel: string;
  flags: Record<string, boolean | string | number>;
}

export type NpcEventType =
  | 'time_phase_changed'
  | 'weather_changed'
  | 'business_state_changed'
  | 'player_interaction'
  | 'mission_updated'
  | 'public_event'
  | 'crowd_activity';

export interface NpcWorldEvent {
  id: string;
  type: NpcEventType;
  priority: number; // higher = more urgent (1..10)
  chunkId?: string;
  x?: number;
  z?: number;
  radiusMeters?: number;
  gameTimeMinutes: number;
  weather?: WeatherMode;
  missionId?: string;
  payload?: Record<string, string | number | boolean>;
  createdAtMs: number;
}

export interface NpcDialogueChoice {
  id: string;
  label: string;
  requiresFlag?: string;
  minTrust?: number;
  outcome: NpcDialogueOutcome;
}

export interface NpcDialogueOutcome {
  nextNodeId: string | null; // null ends conversation
  responseText?: string;
  trustDelta?: number;
  familiarityDelta?: number;
  setFlag?: { key: string; value: boolean | string | number };
  memory?: {
    kind: NpcMemoryRecord['kind'];
    summary: string;
    relevance: number;
    persistent: boolean;
    tag?: string;
  };
  journalNote?: {
    id: string;
    title: string;
    subtitle: string;
    body: string;
  };
  completeObjectiveId?: string;
}

export interface NpcDialogueNode {
  id: string;
  text: string;
  choices: NpcDialogueChoice[];
}

export interface NpcDialogueSessionView {
  npcId: string;
  profileId?: string;
  name: string;
  role: string;
  activityLabel: string;
  behaviourState: NpcBehaviourState;
  disposition: NpcDisposition;
  trust: number;
  encounters: number;
  text: string;
  rememberedNote: string | null;
  choices: Array<{ id: string; label: string }>;
}

export interface NpcEnvironmentState {
  chunkId: string;
  regionId: RegionId;
  gameTimeMinutes: number;
  weather: WeatherMode;
  sheltered: boolean;
  insideBuildingId: string | null;
}

export interface DistrictPopulationProfile {
  profileId: string;
  label: string;
  maxAmbientNpcs: number;
  morningMultiplier: number;
  dayMultiplier: number;
  eveningMultiplier: number;
  nightMultiplier: number;
  rainMultiplier: number;
  roleWeights: Record<NpcCategory, number>;
}

export interface PedestrianObstacle {
  id: string;
  x: number;
  z: number;
  /** Ground-plane collision radius in metres. */
  radius: number;
}

export interface NpcEntityState {
  id: string;
  profileId?: string;
  name: string;
  role: string;
  category: NpcCategory;
  isImportant: boolean;
  chunkId: string;
  appearance: NpcAppearanceConfig;
  x: number;
  z: number;
  yaw: number;
  targetYaw: number;
  baseSpeed: number;
  speed: number;
  lifecycle: NpcLifecycleState;
  behaviour: NpcBehaviourState;
  previousBehaviour: NpcBehaviourState | null;
  animation: NpcAnimationState;
  animationBlend: number;
  walkPhase: number;
  lod: NpcLodTier;
  interactable: boolean;
  activityLabel: string;
  destinationId: string | null;
  previousDestinationId: string | null;
  path: Array<[number, number]>;
  pathIdx: number;
  pathFailedCount: number;
  decisionCooldown: number;
  stateTimer: number;
  waitTimer: number;
  conversationPartnerId: string | null;
  conversationCooldown: number;
  greetingTimer: number;
  animAccum: number;
  decisionAccum: number;
  environment: NpcEnvironmentState;
  flags: Record<string, boolean | string | number>;
  error: string | null;
}
