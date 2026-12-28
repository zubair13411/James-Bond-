/**
 * Bounded NPC Memory & Relationship Store with Deterministic Save Migration.
 *
 * Stores player introductions, conversations, choices, mission meetings,
 * and relationship progression per important NPC without ever accumulating
 * unbounded memory or persisting disposable background pedestrians.
 */

import type {
  NpcDisposition,
  NpcMemoryRecord,
  NpcPersistedRecord,
  NpcRelationshipState,
} from './npcTypes';

export const DEFAULT_MAX_MEMORIES_PER_NPC = 24;

export function computeDisposition(trust: number, familiarity: number): NpcDisposition {
  if (trust >= 4 && familiarity >= 2) return 'trusted';
  if (trust >= 2) return 'warm';
  if (trust <= -1) return 'reserved';
  return 'neutral';
}

export function createInitialRelationship(trust = 0, encounters = 0): NpcRelationshipState {
  const clampedTrust = Math.max(-5, Math.min(10, trust));
  const clampedEncounters = Math.max(0, Math.floor(encounters));
  const familiarity = Math.min(20, clampedEncounters);
  return {
    trust: clampedTrust,
    familiarity,
    encounters: clampedEncounters,
    lastInteractionGameMinute: null,
    disposition: computeDisposition(clampedTrust, familiarity),
  };
}

export class NpcMemoryStore {
  private readonly relationships = new Map<string, NpcRelationshipState>();
  private readonly memories = new Map<string, NpcMemoryRecord[]>();
  private readonly maxPerNpc: number;
  private seq = 0;

  constructor(maxMemoriesPerNpc = DEFAULT_MAX_MEMORIES_PER_NPC) {
    this.maxPerNpc = Math.max(4, Math.floor(maxMemoriesPerNpc));
  }

  public ensureNpc(npcId: string, initialTrust = 0, initialEncounters = 0): NpcRelationshipState {
    let rel = this.relationships.get(npcId);
    if (!rel) {
      rel = createInitialRelationship(initialTrust, initialEncounters);
      this.relationships.set(npcId, rel);
    }
    if (!this.memories.has(npcId)) {
      this.memories.set(npcId, []);
    }
    return rel;
  }

  public getRelationship(npcId: string): NpcRelationshipState {
    return this.ensureNpc(npcId);
  }

  public updateRelationship(
    npcId: string,
    delta: { trustDelta?: number; familiarityDelta?: number; encounterDelta?: number; gameTimeMinutes?: number }
  ): NpcRelationshipState {
    const rel = this.ensureNpc(npcId);
    if (typeof delta.trustDelta === 'number' && Number.isFinite(delta.trustDelta)) {
      rel.trust = Math.max(-5, Math.min(10, rel.trust + delta.trustDelta));
    }
    if (typeof delta.familiarityDelta === 'number' && Number.isFinite(delta.familiarityDelta)) {
      rel.familiarity = Math.max(0, Math.min(20, rel.familiarity + delta.familiarityDelta));
    }
    if (typeof delta.encounterDelta === 'number' && Number.isFinite(delta.encounterDelta)) {
      rel.encounters = Math.max(0, rel.encounters + Math.floor(delta.encounterDelta));
    }
    if (typeof delta.gameTimeMinutes === 'number' && Number.isFinite(delta.gameTimeMinutes)) {
      rel.lastInteractionGameMinute = delta.gameTimeMinutes;
    }
    rel.disposition = computeDisposition(rel.trust, rel.familiarity);
    return { ...rel };
  }

  public addMemory(
    npcId: string,
    input: {
      kind: NpcMemoryRecord['kind'];
      summary: string;
      gameTimeMinutes: number;
      relevance: number;
      persistent: boolean;
      ttlGameMinutes?: number;
      tag?: string;
    }
  ): NpcMemoryRecord {
    this.ensureNpc(npcId);
    this.pruneExpired(npcId, input.gameTimeMinutes);
    const list = this.memories.get(npcId)!;

    // Avoid storing exact duplicate tagged memories; refresh relevance & timestamp instead
    if (input.tag) {
      const existing = list.find((m) => m.tag === input.tag);
      if (existing) {
        existing.summary = input.summary;
        existing.relevance = Math.max(existing.relevance, Math.max(0, Math.min(1, input.relevance)));
        existing.createdAtGameMinute = input.gameTimeMinutes;
        existing.timestampIso = new Date().toISOString();
        if (input.persistent) existing.persistent = true;
        return { ...existing };
      }
    }

    const record: NpcMemoryRecord = {
      id: `mem_${npcId}_${++this.seq}`,
      npcId,
      kind: input.kind,
      summary: input.summary.slice(0, 220),
      createdAtGameMinute: input.gameTimeMinutes,
      timestampIso: new Date().toISOString(),
      relevance: Math.max(0, Math.min(1, input.relevance)),
      persistent: input.persistent,
      expiresAtGameMinute:
        !input.persistent && typeof input.ttlGameMinutes === 'number'
          ? input.gameTimeMinutes + Math.max(10, input.ttlGameMinutes)
          : undefined,
      tag: input.tag,
    };

    list.push(record);
    // Bounded eviction: drop session-only lowest-relevance memories first
    while (list.length > this.maxPerNpc) {
      let dropIdx = 0;
      let worstScore = Infinity;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const score = (m.persistent ? 2.0 : 0.0) + m.relevance;
        if (score < worstScore) {
          worstScore = score;
          dropIdx = i;
        }
      }
      list.splice(dropIdx, 1);
    }
    return { ...record };
  }

  public pruneExpired(npcId: string, currentGameMinute: number): number {
    const list = this.memories.get(npcId);
    if (!list) return 0;
    const before = list.length;
    const kept = list.filter(
      (m) => m.persistent || m.expiresAtGameMinute === undefined || m.expiresAtGameMinute > currentGameMinute
    );
    this.memories.set(npcId, kept);
    return before - kept.length;
  }

  public getMemories(npcId: string, currentGameMinute?: number): NpcMemoryRecord[] {
    if (typeof currentGameMinute === 'number') {
      this.pruneExpired(npcId, currentGameMinute);
    }
    return [...(this.memories.get(npcId) ?? [])].sort((a, b) => b.relevance - a.relevance);
  }

  public hasMemoryTag(npcId: string, tag: string): boolean {
    return (this.memories.get(npcId) ?? []).some((m) => m.tag === tag);
  }

  public getMemoryCount(npcId: string): number {
    return (this.memories.get(npcId) ?? []).length;
  }

  public getMostRelevantMemory(npcId: string): NpcMemoryRecord | null {
    const list = this.getMemories(npcId);
    return list.length > 0 ? list[0] : null;
  }

  public clearSessionMemories(npcId?: string): void {
    if (npcId) {
      const list = this.memories.get(npcId);
      if (list) this.memories.set(npcId, list.filter((m) => m.persistent));
      return;
    }
    for (const [id, list] of this.memories.entries()) {
      this.memories.set(id, list.filter((m) => m.persistent));
    }
  }

  public exportPersistedRecord(
    npcId: string,
    chunkId: string,
    lastBehaviour: NpcPersistedRecord['lastBehaviour'],
    lastDestinationId: string | null,
    lastActivityLabel: string,
    flags: Record<string, boolean | string | number>
  ): NpcPersistedRecord {
    const rel = this.ensureNpc(npcId);
    const persistentMemories = (this.memories.get(npcId) ?? [])
      .filter((m) => m.persistent)
      .slice(0, this.maxPerNpc);
    return {
      schemaVersion: '1.0.0',
      id: npcId,
      chunkId,
      relationship: { ...rel },
      memories: persistentMemories.map((m) => ({ ...m })),
      lastBehaviour,
      lastDestinationId,
      lastActivityLabel,
      flags: { ...flags },
    };
  }

  /**
   * Restores saved NPC relationships and persistent memories with defensive
   * migration for legacy v1.0.0 `npcMemory` records and malformed entries.
   */
  public importPersistedRecord(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const obj = raw as Partial<NpcPersistedRecord>;
    if (!obj.id || typeof obj.id !== 'string') return false;

    const relRaw = obj.relationship;
    const rel: NpcRelationshipState = createInitialRelationship(
      typeof relRaw?.trust === 'number' && Number.isFinite(relRaw.trust) ? relRaw.trust : 0,
      typeof relRaw?.encounters === 'number' && Number.isFinite(relRaw.encounters) ? relRaw.encounters : 0
    );
    if (typeof relRaw?.familiarity === 'number' && Number.isFinite(relRaw.familiarity)) {
      rel.familiarity = Math.max(0, Math.min(20, relRaw.familiarity));
      rel.disposition = computeDisposition(rel.trust, rel.familiarity);
    }
    if (typeof relRaw?.lastInteractionGameMinute === 'number' && Number.isFinite(relRaw.lastInteractionGameMinute)) {
      rel.lastInteractionGameMinute = relRaw.lastInteractionGameMinute;
    }
    this.relationships.set(obj.id, rel);

    const validMemories: NpcMemoryRecord[] = [];
    if (Array.isArray(obj.memories)) {
      const seenIds = new Set<string>();
      for (const m of obj.memories) {
        if (!m || typeof m !== 'object' || typeof m.summary !== 'string' || !m.summary.trim()) continue;
        const memId = typeof m.id === 'string' && m.id ? m.id : `mem_${obj.id}_${++this.seq}`;
        if (seenIds.has(memId)) continue;
        seenIds.add(memId);
        validMemories.push({
          id: memId,
          npcId: obj.id,
          kind: m.kind ?? 'conversation',
          summary: m.summary.slice(0, 220),
          createdAtGameMinute: typeof m.createdAtGameMinute === 'number' ? m.createdAtGameMinute : 0,
          timestampIso: typeof m.timestampIso === 'string' ? m.timestampIso : new Date().toISOString(),
          relevance: typeof m.relevance === 'number' && Number.isFinite(m.relevance) ? Math.max(0, Math.min(1, m.relevance)) : 0.5,
          persistent: true,
          tag: typeof m.tag === 'string' ? m.tag : undefined,
        });
        if (validMemories.length >= this.maxPerNpc) break;
      }
    }
    this.memories.set(obj.id, validMemories);
    return true;
  }

  public importLegacyNpcMemoryMap(
    legacy: Record<string, { encounters: number; trustScore: number; notes: string[] }> | undefined
  ): number {
    if (!legacy || typeof legacy !== 'object') return 0;
    let restored = 0;
    for (const [npcId, entry] of Object.entries(legacy)) {
      if (!entry || typeof entry !== 'object') continue;
      this.relationships.set(
        npcId,
        createInitialRelationship(
          typeof entry.trustScore === 'number' ? entry.trustScore : 0,
          typeof entry.encounters === 'number' ? entry.encounters : 0
        )
      );
      if (Array.isArray(entry.notes)) {
        for (const note of entry.notes.slice(0, 6)) {
          if (typeof note === 'string' && note.trim()) {
            this.addMemory(npcId, {
              kind: 'conversation',
              summary: note,
              gameTimeMinutes: 0,
              relevance: 0.65,
              persistent: true,
            });
          }
        }
      }
      restored++;
    }
    return restored;
  }
}
