/**
 * Original Authored NPC Branching Dialogue Engine.
 *
 * Pure TypeScript, zero external AI APIs, zero protected franchise scripts.
 * Choices produce genuine gameplay-state consequences: trust & familiarity updates,
 * persistent memories, journal notes, mission objective completions, and flags.
 */

import type { WeatherMode } from '../../shared/types/atlas';
import type { NpcMemoryStore } from './npcMemory';
import type {
  NpcDialogueNode,
  NpcDialogueOutcome,
  NpcDialogueSessionView,
  NpcEntityState,
} from './npcTypes';

export interface ActiveDialogueSession {
  npcId: string;
  profileId?: string;
  currentNodeId: string;
  activeText: string;
  tree: Record<string, NpcDialogueNode>;
}

export interface DialogueChoiceExecutionResult {
  ended: boolean;
  view: NpcDialogueSessionView | null;
  outcome: NpcDialogueOutcome;
  trustChanged: number;
  familiarityChanged: number;
}

function weatherComment(weather: WeatherMode): string {
  switch (weather) {
    case 'rain':
      return 'The rain is keeping everyone close to the awnings.';
    case 'fog':
      return 'Thick mist settling along the streets this hour.';
    case 'mist':
      return 'Damp air rolling in off the river.';
    case 'overcast':
      return 'Grey sky overhead, quiet along the pavement.';
    case 'clear':
      return 'Rare clear stretch out here today.';
    default:
      return 'Quiet shift out on the street.';
  }
}

function buildNamedDialogueTree(
  npc: NpcEntityState,
  greeting: string,
  followUp: string,
  isRepeat: boolean,
  isTrusted: boolean
): Record<string, NpcDialogueNode> {
  const weatherLine = weatherComment(npc.environment.weather);
  if (npc.profileId === 'npc-clara-mercer') {
    return {
      root: {
        id: 'root',
        text: isRepeat
          ? `Back again along the corridor. ${weatherLine} What do you need from the registry desk?`
          : `${greeting} ${weatherLine}`,
        choices: [
          {
            id: 'ask-courier',
            label: 'Ask about the late-afternoon diplomatic courier',
            outcome: {
              nextNodeId: 'courier-detail',
              trustDelta: 1,
              familiarityDelta: 1,
              setFlag: { key: 'asked_courier', value: true },
              memory: {
                kind: 'mission_meeting',
                summary: 'Asked Clara Mercer about the Whitehall diplomatic courier.',
                relevance: 0.95,
                persistent: true,
                tag: 'clara_courier',
              },
              journalNote: {
                id: 'jr-clara-courier',
                title: 'Registry Note — Whitehall Corridor',
                subtitle: 'Clara Mercer · Civic Archivist',
                body: 'Clara noted a courier passing west toward King Charles Street around dusk and suggested checking an adjacent public building.',
              },
              completeObjectiveId: 'obj-speak-npc',
            },
          },
          {
            id: 'introduce',
            label: 'Introduce yourself politely as a field researcher',
            outcome: {
              nextNodeId: 'intro-reply',
              trustDelta: 2,
              familiarityDelta: 2,
              setFlag: { key: 'introduced', value: true },
              memory: {
                kind: 'introduction',
                summary: 'Player introduced themselves politely as a field researcher.',
                relevance: 0.85,
                persistent: true,
                tag: 'player_intro',
              },
            },
          },
          {
            id: 'dismiss',
            label: 'Brush past — "I have everything I need."',
            outcome: {
              nextNodeId: null,
              responseText: 'Suit yourself. The archive doors stay shut if you change your tone.',
              trustDelta: -1,
              familiarityDelta: 1,
              memory: {
                kind: 'choice',
                summary: 'Player cut the conversation short abruptly.',
                relevance: 0.7,
                persistent: true,
                tag: 'clara_brusque',
              },
            },
          },
        ],
      },
      'courier-detail': {
        id: 'courier-detail',
        text: isTrusted
          ? 'Since you have been straight with me: the courier turned down the west lane before the bells struck five. Check the civic rooms nearby.'
          : followUp,
        choices: [
          {
            id: 'thank',
            label: 'Thank Clara for the record note',
            outcome: {
              nextNodeId: null,
              responseText: 'Any time. Mind the wet flagstones heading north toward Trafalgar Square.',
              trustDelta: 1,
              familiarityDelta: 1,
            },
          },
        ],
      },
      'intro-reply': {
        id: 'intro-reply',
        text: 'Good to put a name to the face. Few people bother asking properly anymore.',
        choices: [
          {
            id: 'ask-after-intro',
            label: 'Ask about the courier now',
            outcome: {
              nextNodeId: 'courier-detail',
              trustDelta: 1,
              familiarityDelta: 1,
              memory: {
                kind: 'mission_meeting',
                summary: 'Shared Whitehall courier timing after a polite introduction.',
                relevance: 0.95,
                persistent: true,
                tag: 'clara_courier',
              },
              completeObjectiveId: 'obj-speak-npc',
            },
          },
          {
            id: 'leave-polite',
            label: 'Offer a nod and continue walking',
            outcome: { nextNodeId: null, trustDelta: 0 },
          },
        ],
      },
    };
  }

  if (npc.profileId === 'npc-nadia-okafor') {
    return {
      root: {
        id: 'root',
        text: isRepeat
          ? `Good to see you back out of the damp. ${weatherLine}`
          : `${greeting} ${weatherLine}`,
        choices: [
          {
            id: 'ask-crowd',
            label: 'Ask how busy the square has been today',
            outcome: {
              nextNodeId: 'crowd-info',
              trustDelta: 1,
              familiarityDelta: 1,
              memory: {
                kind: 'conversation',
                summary: 'Asked Nadia about foot traffic along Whitehall and the square.',
                relevance: 0.7,
                persistent: true,
                tag: 'nadia_traffic',
              },
              completeObjectiveId: 'obj-speak-npc',
            },
          },
          {
            id: 'order-tea',
            label: 'Pause for a warm word about the café',
            outcome: {
              nextNodeId: null,
              responseText: 'Appreciate the quiet moment — we lock up around seven most evenings.',
              trustDelta: 2,
              familiarityDelta: 1,
              memory: {
                kind: 'relationship',
                summary: 'Took a friendly moment to chat with Nadia during her shift.',
                relevance: 0.8,
                persistent: true,
                tag: 'nadia_friendly',
              },
            },
          },
          {
            id: 'leave',
            label: 'Excuse yourself and keep moving',
            outcome: { nextNodeId: null, trustDelta: 0 },
          },
        ],
      },
      'crowd-info': {
        id: 'crowd-info',
        text: `${followUp} Things thin right out after dusk, save for the night shift.`,
        choices: [
          {
            id: 'close',
            label: 'Thank her and step back onto the street',
            outcome: { nextNodeId: null, familiarityDelta: 1 },
          },
        ],
      },
    };
  }

  // Generic named NPC tree (David Hale, Callum Fraser, Fiona Grant, etc.)
  return {
    root: {
      id: 'root',
      text: isRepeat
        ? `Good to cross paths again. Currently on ${npc.activityLabel.toLowerCase()}. ${weatherLine}`
        : `${greeting} ${weatherLine}`,
      choices: [
        {
          id: 'ask-area',
          label: 'Ask what is happening around the district',
          outcome: {
            nextNodeId: 'area-detail',
            trustDelta: 1,
            familiarityDelta: 1,
            memory: {
              kind: 'conversation',
              summary: `Discussed the district around ${npc.activityLabel}.`,
              relevance: 0.75,
              persistent: true,
              tag: `${npc.id}_local_note`,
            },
            completeObjectiveId: 'obj-speak-npc',
          },
        },
        {
          id: 'greet-warm',
          label: 'Introduce yourself briefly',
          outcome: {
            nextNodeId: null,
            responseText: 'Pleasure. Always worth knowing a reliable face along these streets.',
            trustDelta: 1,
            familiarityDelta: 2,
            setFlag: { key: 'introduced', value: true },
            memory: {
              kind: 'introduction',
              summary: `Player introduced themselves to ${npc.name}.`,
              relevance: 0.8,
              persistent: true,
              tag: 'player_intro',
            },
          },
        },
        {
          id: 'curt',
          label: 'Move along without saying much',
          outcome: {
            nextNodeId: null,
            responseText: 'Fair enough — keep to your own schedule then.',
            trustDelta: -1,
            familiarityDelta: 0,
          },
        },
      ],
    },
    'area-detail': {
      id: 'area-detail',
      text: followUp,
      choices: [
        {
          id: 'done',
          label: 'Thank them and continue',
          outcome: { nextNodeId: null, trustDelta: 0, familiarityDelta: 1 },
        },
      ],
    },
  };
}

function buildAmbientDialogueTree(npc: NpcEntityState, isRepeat: boolean): Record<string, NpcDialogueNode> {
  const weatherLine = weatherComment(npc.environment.weather);
  const actText = npc.activityLabel.toLowerCase();
  return {
    root: {
      id: 'root',
      text: isRepeat
        ? `Hello again — still ${actText}. ${weatherLine}`
        : `Evening. Just out for ${actText}. ${weatherLine}`,
      choices: [
        {
          id: 'ask-directions',
          label: 'Ask about foot traffic nearby',
          outcome: {
            nextNodeId: 'traffic',
            trustDelta: 1,
            familiarityDelta: 1,
            memory: {
              kind: 'conversation',
              summary: `Asked ${npc.name} about nearby streets.`,
              relevance: 0.45,
              persistent: false,
              tag: 'ambient_chat',
            },
          },
        },
        {
          id: 'leave',
          label: 'Wish them a good day',
          outcome: { nextNodeId: null, trustDelta: 0 },
        },
      ],
    },
    traffic: {
      id: 'traffic',
      text:
        npc.environment.weather === 'rain'
          ? 'Most folks are ducking under the shopfronts and cafés until it passes.'
          : 'Main street stays steady until dusk, then it settles down quickly.',
      choices: [
        {
          id: 'end',
          label: 'Thanks — take care',
          outcome: { nextNodeId: null, familiarityDelta: 1 },
        },
      ],
    },
  };
}

export class NpcDialogueEngine {
  private activeSession: ActiveDialogueSession | null = null;
  private readonly memoryStore: NpcMemoryStore;

  constructor(memoryStore: NpcMemoryStore) {
    this.memoryStore = memoryStore;
  }

  public getActiveSession(): ActiveDialogueSession | null {
    return this.activeSession;
  }

  public startConversation(
    npc: NpcEntityState,
    greeting: string,
    followUp: string,
    gameTimeMinutes: number
  ): NpcDialogueSessionView {
    const rel = this.memoryStore.ensureNpc(npc.id);
    const isRepeat = rel.encounters > 0;
    const isTrusted = rel.disposition === 'trusted' || rel.disposition === 'warm';

    this.memoryStore.updateRelationship(npc.id, {
      encounterDelta: 1,
      familiarityDelta: isRepeat ? 1 : 0,
      gameTimeMinutes,
    });

    const tree = npc.isImportant
      ? buildNamedDialogueTree(npc, greeting, followUp, isRepeat, isTrusted)
      : buildAmbientDialogueTree(npc, isRepeat);

    const rootNode = tree.root;
    this.activeSession = {
      npcId: npc.id,
      profileId: npc.profileId,
      currentNodeId: rootNode.id,
      activeText: rootNode.text,
      tree,
    };

    return this.buildView(npc);
  }

  public selectChoice(
    npc: NpcEntityState,
    choiceId: string,
    gameTimeMinutes: number
  ): DialogueChoiceExecutionResult | null {
    if (!this.activeSession || this.activeSession.npcId !== npc.id) return null;
    const node = this.activeSession.tree[this.activeSession.currentNodeId];
    if (!node) return null;
    const choice = node.choices.find((c) => c.id === choiceId);
    if (!choice) return null;

    const outcome = choice.outcome;
    const trustChanged = outcome.trustDelta ?? 0;
    const familiarityChanged = outcome.familiarityDelta ?? 0;

    if (trustChanged !== 0 || familiarityChanged !== 0) {
      this.memoryStore.updateRelationship(npc.id, {
        trustDelta: trustChanged,
        familiarityDelta: familiarityChanged,
        gameTimeMinutes,
      });
    }

    if (outcome.setFlag) {
      npc.flags[outcome.setFlag.key] = outcome.setFlag.value;
    }

    if (outcome.memory) {
      this.memoryStore.addMemory(npc.id, {
        kind: outcome.memory.kind,
        summary: outcome.memory.summary,
        gameTimeMinutes,
        relevance: outcome.memory.relevance,
        persistent: outcome.memory.persistent && npc.isImportant,
        ttlGameMinutes: 240,
        tag: outcome.memory.tag,
      });
    }

    if (!outcome.nextNodeId) {
      this.activeSession = null;
      return {
        ended: true,
        view: outcome.responseText
          ? {
              ...this.buildView(npc),
              text: outcome.responseText,
              choices: [],
            }
          : null,
        outcome,
        trustChanged,
        familiarityChanged,
      };
    }

    const nextNode = this.activeSession.tree[outcome.nextNodeId];
    if (!nextNode) {
      this.activeSession = null;
      return { ended: true, view: null, outcome, trustChanged, familiarityChanged };
    }
    this.activeSession.currentNodeId = nextNode.id;
    this.activeSession.activeText = nextNode.text;
    return {
      ended: false,
      view: this.buildView(npc),
      outcome,
      trustChanged,
      familiarityChanged,
    };
  }

  public endConversation(): void {
    this.activeSession = null;
  }

  private buildView(npc: NpcEntityState): NpcDialogueSessionView {
    const rel = this.memoryStore.getRelationship(npc.id);
    const topMem = this.memoryStore.getMostRelevantMemory(npc.id);
    const node = this.activeSession
      ? this.activeSession.tree[this.activeSession.currentNodeId]
      : null;

    const visibleChoices = (node?.choices ?? []).filter((c) => {
      if (c.requiresFlag && !npc.flags[c.requiresFlag]) return false;
      if (typeof c.minTrust === 'number' && rel.trust < c.minTrust) return false;
      return true;
    });

    return {
      npcId: npc.id,
      profileId: npc.profileId,
      name: npc.name,
      role: npc.role,
      activityLabel: npc.activityLabel,
      behaviourState: npc.behaviour,
      disposition: rel.disposition,
      trust: rel.trust,
      encounters: rel.encounters,
      text: this.activeSession?.activeText ?? '',
      rememberedNote: rel.encounters > 1 && topMem ? topMem.summary : null,
      choices: visibleChoices.map((c) => ({ id: c.id, label: c.label })),
    };
  }
}
