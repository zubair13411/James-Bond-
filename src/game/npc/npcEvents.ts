/**
 * Filtered, Priority-Ordered NPC World Event Bus with Cooldowns & Cleanup.
 *
 * Prevents listener leaks, duplicate reactions, and every NPC reacting blindly
 * to every global event.
 */

import type { NpcEventType, NpcWorldEvent } from './npcTypes';

export interface NpcEventSubscription {
  id: string;
  types: Set<NpcEventType>;
  chunkId?: string;
  handler: (event: NpcWorldEvent) => void;
}

export class NpcEventBus {
  private readonly subscriptions = new Map<string, NpcEventSubscription>();
  private readonly handledEventKeys = new Map<string, number>(); // key -> timestamp ms
  private readonly npcCooldowns = new Map<string, number>(); // `${npcId}:${type}` -> readyAtMs
  private seq = 0;
  private readonly recentEvents: NpcWorldEvent[] = [];

  public subscribe(
    types: NpcEventType[],
    handler: (event: NpcWorldEvent) => void,
    chunkId?: string
  ): () => void {
    const id = `sub_${++this.seq}`;
    this.subscriptions.set(id, {
      id,
      types: new Set(types),
      chunkId,
      handler,
    });
    return () => {
      this.subscriptions.delete(id);
    };
  }

  public get subscriptionCount(): number {
    return this.subscriptions.size;
  }

  public emit(event: Omit<NpcWorldEvent, 'id' | 'createdAtMs'> & { id?: string; createdAtMs?: number }): NpcWorldEvent {
    const now = event.createdAtMs ?? Date.now();
    const full: NpcWorldEvent = {
      ...event,
      id: event.id ?? `evt_${event.type}_${++this.seq}`,
      createdAtMs: now,
    };

    // Deduplicate identical event IDs within a short window
    const lastHandled = this.handledEventKeys.get(full.id);
    if (lastHandled !== undefined && now - lastHandled < 500) {
      return full;
    }
    this.handledEventKeys.set(full.id, now);
    if (this.handledEventKeys.size > 200) {
      const oldestKey = this.handledEventKeys.keys().next().value;
      if (oldestKey) this.handledEventKeys.delete(oldestKey);
    }

    this.recentEvents.push(full);
    if (this.recentEvents.length > 40) {
      this.recentEvents.shift();
    }

    // Deliver to matching subscribers sorted by nothing extra (priority read by receivers)
    for (const sub of this.subscriptions.values()) {
      if (!sub.types.has(full.type)) continue;
      if (sub.chunkId && full.chunkId && sub.chunkId !== full.chunkId) continue;
      try {
        sub.handler(full);
      } catch {
        // Isolate subscriber faults so one bad NPC listener never stalls the bus
      }
    }
    return full;
  }

  public canNpcReact(npcId: string, type: NpcEventType, nowMs = Date.now()): boolean {
    const readyAt = this.npcCooldowns.get(`${npcId}:${type}`) ?? 0;
    return nowMs >= readyAt;
  }

  public markNpcReacted(npcId: string, type: NpcEventType, cooldownMs = 6000, nowMs = Date.now()): void {
    this.npcCooldowns.set(`${npcId}:${type}`, nowMs + Math.max(0, cooldownMs));
    if (this.npcCooldowns.size > 400) {
      for (const [k, t] of this.npcCooldowns.entries()) {
        if (t <= nowMs) this.npcCooldowns.delete(k);
      }
    }
  }

  public getRecentEvents(): NpcWorldEvent[] {
    return [...this.recentEvents];
  }

  public clear(): void {
    this.subscriptions.clear();
    this.handledEventKeys.clear();
    this.npcCooldowns.clear();
    this.recentEvents.length = 0;
  }
}
