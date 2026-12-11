import type { KitsuEmotion } from '../../types/kitsu';

export type AutonomousActivityId =
  | 'idle'
  | 'nap'
  | 'walk_room'
  | 'play_tails'
  | 'sit_relax'
  | 'read_book'
  | 'play_magic_orb'
  | 'random_expression'
  | 'stretch_yawn'
  | 'seek_attention'
  | 'listen_music'
  | 'coding_buddy'
  | 'gaming_cheer'
  | 'cozy_tea';

export type ActiveMiniActivityId = Exclude<AutonomousActivityId, 'idle'>;

type TimeWindow = 'morning' | 'afternoon' | 'evening' | 'night';

export interface ActivityDescriptor {
  id: ActiveMiniActivityId;
  label: string;
  emotion: KitsuEmotion;
  minDurationMs: number;
  maxDurationMs: number;
  bubbleLines: string[];
  weights: Record<TimeWindow, number>;
  followUps?: ActiveMiniActivityId[];
  contextOnly?: boolean;
}

export interface AutonomousActivitySnapshot {
  activity: AutonomousActivityId;
  label: string;
  emotion: KitsuEmotion;
  bubbleText: string | null;
  walkX: number;
  walkY: number;
  facing: -1 | 1;
  approachScale: number;
  pausedByVisibility: boolean;
  pausedByConversation: boolean;
  enabled: boolean;
  contextDriven: boolean;
}

interface PersistedActivityState {
  enabled: boolean;
  lastActivity: AutonomousActivityId;
  recentHistory: ActiveMiniActivityId[];
  lastUpdatedAt: string;
}

const STORAGE_KEY = 'kitsu_autonomous_activity_v1';

export const ACTIVITY_CATALOG: Record<ActiveMiniActivityId, ActivityDescriptor> = {
  nap: {
    id: 'nap',
    label: 'Taking a cozy little nap',
    emotion: 'sleepy',
    minDurationMs: 18000,
    maxDurationMs: 26000,
    bubbleLines: [
      'Zzz... পাঁচ মিনিট চোখটা বন্ধ করি...',
      'Zzz... cozy moonlight nap...',
      'Mmm... fluffy tail pillow... zzz',
    ],
    weights: { morning: 1, afternoon: 2, evening: 3, night: 6 },
    followUps: ['stretch_yawn', 'sit_relax'],
  },
  walk_room: {
    id: 'walk_room',
    label: 'Walking around her virtual room',
    emotion: 'happy',
    minDurationMs: 14000,
    maxDurationMs: 21000,
    bubbleLines: [
      'একটু রুমটা ঘুরে দেখি~',
      'Patrolling my cozy study room!',
      'Tap tap tap... stretching my paws~',
    ],
    weights: { morning: 4, afternoon: 5, evening: 3, night: 1 },
    followUps: ['sit_relax', 'read_book', 'seek_attention'],
  },
  play_tails: {
    id: 'play_tails',
    label: 'Playing with her magical fox tail',
    emotion: 'excited',
    minDurationMs: 13000,
    maxDurationMs: 19000,
    bubbleLines: [
      'দেখো! আমার ম্যাজিক্যাল লেজটা কেমন নাচছে~',
      'Whoosh! Chasing my fluffy fox tail!',
      'So fluffy today~ swish swish!',
    ],
    weights: { morning: 3, afternoon: 4, evening: 4, night: 2 },
    followUps: ['sit_relax', 'play_magic_orb'],
  },
  sit_relax: {
    id: 'sit_relax',
    label: 'Sitting calmly and looking around',
    emotion: 'neutral',
    minDurationMs: 14000,
    maxDurationMs: 20000,
    bubbleLines: [
      'সব কিছু বেশ শান্ত লাগছে আজ...',
      'Just relaxing quietly by the desk~',
      'Watching the moonlight drift across the room.',
    ],
    weights: { morning: 3, afternoon: 3, evening: 4, night: 4 },
    followUps: ['read_book', 'nap', 'random_expression'],
  },
  read_book: {
    id: 'read_book',
    label: 'Reading a little story book',
    emotion: 'thinking',
    minDurationMs: 17000,
    maxDurationMs: 25000,
    bubbleLines: [
      'হুম... এই গল্পের পাতাটা বেশ মজার তো!',
      'Reading a quiet little fox-spirit tale...',
      'Turning the page softly~',
    ],
    weights: { morning: 2, afternoon: 4, evening: 5, night: 4 },
    followUps: ['sit_relax', 'stretch_yawn', 'play_magic_orb'],
  },
  play_magic_orb: {
    id: 'play_magic_orb',
    label: 'Playing with a glowing fox-fire orb',
    emotion: 'excited',
    minDurationMs: 13000,
    maxDurationMs: 19000,
    bubbleLines: [
      'উইই! ফক্স-ফায়ার অরবটা ভাসছে দেখো!',
      'Bouncing my little blue spirit orb~',
      'Catching floating sparkles!',
    ],
    weights: { morning: 3, afternoon: 5, evening: 4, night: 2 },
    followUps: ['play_tails', 'sit_relax'],
  },
  random_expression: {
    id: 'random_expression',
    label: 'Making cute little expressions',
    emotion: 'shy',
    minDurationMs: 10000,
    maxDurationMs: 15000,
    bubbleLines: [
      'হঠাৎ কেমন জানি মিষ্টি মুড চলে এলো~',
      'Ehe~ just daydreaming a little!',
      'Wait... did you notice my ears twitch?',
    ],
    weights: { morning: 3, afternoon: 3, evening: 3, night: 2 },
    followUps: ['seek_attention', 'sit_relax'],
  },
  stretch_yawn: {
    id: 'stretch_yawn',
    label: 'Stretching and yawning sleepily',
    emotion: 'sleepy',
    minDurationMs: 9000,
    maxDurationMs: 13000,
    bubbleLines: [
      'আহ্‌... বড় একটা স্ট্রেচ... হাই উঠছে~',
      'Biiig cozy fox stretch... *yawn*~',
      'Time to stretch my shoulders a bit.',
    ],
    weights: { morning: 5, afternoon: 2, evening: 4, night: 5 },
    followUps: ['nap', 'walk_room', 'sit_relax'],
  },
  seek_attention: {
    id: 'seek_attention',
    label: 'Coming closer to say hi',
    emotion: 'caring',
    minDurationMs: 11000,
    maxDurationMs: 16000,
    bubbleLines: [
      'এই যে! আমি এখানে আছি—একটু গল্প করবে?',
      'Hey~ poking in to check on you!',
      'Working hard? Don’t forget a quick smile~',
    ],
    weights: { morning: 4, afternoon: 3, evening: 4, night: 2 },
    followUps: ['sit_relax', 'play_tails'],
  },
  listen_music: {
    id: 'listen_music',
    label: 'Vibing to your music',
    emotion: 'happy',
    minDurationMs: 18000,
    maxDurationMs: 26000,
    bubbleLines: [
      'দারুণ বিট তো! তালে তালে মাথা নাড়াচ্ছি~',
      'Cozy music vibes~ listening along with you ♪',
      'এই সুরটা বেশ আরামদায়ক লাগছে~',
    ],
    weights: { morning: 1, afternoon: 2, evening: 2, night: 1 },
    followUps: ['sit_relax', 'play_tails'],
  },
  coding_buddy: {
    id: 'coding_buddy',
    label: 'Coding alongside you',
    emotion: 'thinking',
    minDurationMs: 18000,
    maxDurationMs: 28000,
    bubbleLines: [
      'মন দিয়ে কোড চলছে! কোনো এরর এলে আমাকে বলো~',
      'Tap tap tap~ helping keep focus steady!',
      'কোড বা বাগ বুঝতে স্ক্রিন দেখালেও সাহায্য করবো!',
    ],
    weights: { morning: 0, afternoon: 0, evening: 0, night: 0 },
    contextOnly: true,
    followUps: ['cozy_tea', 'stretch_yawn'],
  },
  gaming_cheer: {
    id: 'gaming_cheer',
    label: 'Cheering on your game',
    emotion: 'excited',
    minDurationMs: 16000,
    maxDurationMs: 24000,
    bubbleLines: [
      'জিততে হবে কিন্তু! আমি পাশ থেকে চিয়ার করছি~',
      'Go go go! Cheering for your next round!',
      'দারুণ মুভ! গেমটা জমিয়ে খেলো~',
    ],
    weights: { morning: 0, afternoon: 0, evening: 0, night: 0 },
    contextOnly: true,
    followUps: ['play_tails', 'cozy_tea'],
  },
  cozy_tea: {
    id: 'cozy_tea',
    label: 'Sipping warm tea quietly',
    emotion: 'caring',
    minDurationMs: 15000,
    maxDurationMs: 22000,
    bubbleLines: [
      'গরম এক কাপ চা নিয়ে বসলাম—তুমিও একটু পানি খেয়ো~',
      'Warm tea break~ relaxing right beside your screen.',
      'হালকা বিশ্রাম নিয়ে নিলে মাথাটা ফুরফুরে লাগে!',
    ],
    weights: { morning: 2, afternoon: 2, evening: 3, night: 2 },
    followUps: ['read_book', 'sit_relax'],
  },
};

const ALL_ACTIVITIES: ActiveMiniActivityId[] = Object.keys(
  ACTIVITY_CATALOG
) as ActiveMiniActivityId[];
const RANDOM_IDLE_ACTIVITIES: ActiveMiniActivityId[] = ALL_ACTIVITIES.filter(
  (id) => !ACTIVITY_CATALOG[id].contextOnly
);

const RANDOM_EXPRESSIONS: KitsuEmotion[] = ['happy', 'shy', 'surprised', 'caring', 'excited'];
const WALK_WAYPOINTS = [-64, -28, 22, 62, 14, -44];

function getTimeWindow(date = new Date()): TimeWindow {
  const hour = date.getHours();
  if (hour >= 6 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 23) return 'evening';
  return 'night';
}

function randomBetween(min: number, max: number): number {
  return Math.round(min + Math.random() * (max - min));
}

function loadPersistedState(): PersistedActivityState {
  const fallback: PersistedActivityState = {
    enabled: true,
    lastActivity: 'idle',
    recentHistory: [],
    lastUpdatedAt: '',
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedActivityState>;
    const recent = Array.isArray(parsed.recentHistory)
      ? parsed.recentHistory.filter((id): id is ActiveMiniActivityId =>
          ALL_ACTIVITIES.includes(id as ActiveMiniActivityId)
        )
      : [];
    return {
      enabled: parsed.enabled !== false,
      lastActivity:
        parsed.lastActivity &&
        (parsed.lastActivity === 'idle' ||
          ALL_ACTIVITIES.includes(parsed.lastActivity as ActiveMiniActivityId))
          ? (parsed.lastActivity as AutonomousActivityId)
          : 'idle',
      recentHistory: recent.slice(-4),
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : '',
    };
  } catch {
    return fallback;
  }
}

function savePersistedState(state: PersistedActivityState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export class AutonomousActivityController {
  private listeners = new Set<(snapshot: AutonomousActivitySnapshot) => void>();
  private mainTimer: ReturnType<typeof setTimeout> | null = null;
  private walkTimer: ReturnType<typeof setTimeout> | null = null;
  private exprTimer: ReturnType<typeof setTimeout> | null = null;
  private hiddenAt: number | null = null;

  private persisted: PersistedActivityState;
  private snapshot: AutonomousActivitySnapshot;
  private lastCompletedActivity: ActiveMiniActivityId | null = null;
  private contextOverride: {
    activity: ActiveMiniActivityId;
    label?: string | null;
    bubbleText?: string | null;
  } | null = null;
  private started = false;

  constructor() {
    this.persisted = loadPersistedState();
    this.snapshot = {
      activity: 'idle',
      label: 'Relaxing in study room',
      emotion: 'neutral',
      bubbleText: null,
      walkX: 0,
      walkY: 0,
      facing: 1,
      approachScale: 1,
      pausedByVisibility: typeof document !== 'undefined' ? document.hidden : false,
      pausedByConversation: false,
      enabled: this.persisted.enabled,
      contextDriven: false,
    };
  }

  subscribe(listener: (snapshot: AutonomousActivitySnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): AutonomousActivitySnapshot {
    return this.snapshot;
  }

  start() {
    if (this.started) return;
    this.started = true;
    if (this.canSchedule()) {
      if (this.contextOverride) {
        this.applyContextSnapshot();
      } else {
        this.scheduleNextIdleGap(randomBetween(5500, 9500));
      }
    }
  }

  destroy() {
    this.started = false;
    this.clearAllTimers();
    this.listeners.clear();
  }

  setEnabled(enabled: boolean) {
    if (this.persisted.enabled === enabled) return;
    this.persisted = {
      ...this.persisted,
      enabled,
      lastUpdatedAt: new Date().toISOString(),
    };
    savePersistedState(this.persisted);

    if (!enabled) {
      this.clearAllTimers();
      this.updateSnapshot({
        enabled: false,
        activity: 'idle',
        label: 'Resting calmly',
        bubbleText: null,
        walkX: 0,
        walkY: 0,
        facing: 1,
        approachScale: 1,
        contextDriven: false,
      });
      return;
    }

    this.updateSnapshot({ enabled: true });
    if (this.canSchedule()) {
      if (this.contextOverride) {
        this.applyContextSnapshot();
      } else {
        this.scheduleNextIdleGap(randomBetween(3500, 6500));
      }
    }
  }

  /**
   * Sync real-time desktop/app/music/focus context into Kitsu's animation state.
   * Passing `null` clears context lock and resumes gentle autonomous idle activities.
   */
  setExternalContextActivity(
    activity: ActiveMiniActivityId | null,
    options?: { label?: string | null; bubbleText?: string | null }
  ) {
    if (!activity) {
      const hadOverride = this.contextOverride !== null;
      this.contextOverride = null;
      if (hadOverride && this.snapshot.contextDriven) {
        this.clearAllTimers();
        this.updateSnapshot({
          activity: 'idle',
          label: 'Relaxing in study room',
          emotion: 'neutral',
          bubbleText: null,
          walkX: 0,
          walkY: 0,
          facing: 1,
          approachScale: 1,
          contextDriven: false,
        });
        if (this.canSchedule()) {
          this.scheduleNextIdleGap(randomBetween(4500, 9000));
        }
      }
      return;
    }

    const nextOverride = {
      activity,
      label: options?.label ?? null,
      bubbleText: options?.bubbleText ?? null,
    };

    const unchanged =
      this.contextOverride &&
      this.contextOverride.activity === nextOverride.activity &&
      this.contextOverride.label === nextOverride.label &&
      this.snapshot.contextDriven;

    this.contextOverride = nextOverride;
    if (!unchanged && this.canSchedule()) {
      this.applyContextSnapshot();
    }
  }

  setVisibilityPaused(hidden: boolean) {
    if (hidden) {
      this.hiddenAt = Date.now();
      this.clearAllTimers();
      if (this.snapshot.activity !== 'idle') {
        this.updateSnapshot({
          pausedByVisibility: true,
          activity: 'idle',
          label: 'Paused while away',
          bubbleText: null,
          walkX: 0,
          walkY: 0,
          approachScale: 1,
          contextDriven: false,
        });
      } else {
        this.updateSnapshot({ pausedByVisibility: true });
      }
      return;
    }

    const awayMs = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
    this.hiddenAt = null;
    this.updateSnapshot({ pausedByVisibility: false });

    if (!this.canSchedule()) return;

    if (this.contextOverride) {
      this.applyContextSnapshot();
      return;
    }

    // React warmly when the user returns after stepping away
    if (awayMs >= 22000 && Math.random() < 0.7) {
      this.startActivity('seek_attention');
    } else {
      this.scheduleNextIdleGap(randomBetween(4500, 8500));
    }
  }

  setConversationPaused(paused: boolean) {
    if (this.snapshot.pausedByConversation === paused) return;

    if (paused) {
      this.clearAllTimers();
      this.updateSnapshot({
        pausedByConversation: true,
        activity: 'idle',
        label: 'Listening closely to you',
        bubbleText: null,
        walkX: 0,
        walkY: 0,
        facing: 1,
        approachScale: 1,
        contextDriven: false,
      });
      return;
    }

    this.updateSnapshot({
      pausedByConversation: false,
      label: 'Relaxing in study room',
    });

    if (this.canSchedule()) {
      if (this.contextOverride) {
        this.applyContextSnapshot();
      } else {
        this.scheduleNextIdleGap(randomBetween(11000, 17000));
      }
    }
  }

  interruptForUserInteraction() {
    this.clearAllTimers();
    const hadActivity = this.snapshot.activity !== 'idle';
    if (hadActivity) {
      this.updateSnapshot({
        activity: 'idle',
        label: 'Attentive to you',
        bubbleText: null,
        walkX: 0,
        walkY: 0,
        facing: 1,
        approachScale: 1,
        contextDriven: false,
      });
    }
    if (this.canSchedule()) {
      this.scheduleNextIdleGap(randomBetween(12000, 19000));
    }
  }

  triggerPreviewActivity(activityId?: ActiveMiniActivityId) {
    if (!this.persisted.enabled && !activityId) return;
    const chosen = activityId ?? this.pickSmartActivity();
    this.startActivity(chosen);
  }

  private applyContextSnapshot() {
    if (!this.contextOverride) return;
    this.clearAllTimers();
    const desc = ACTIVITY_CATALOG[this.contextOverride.activity];
    const line =
      this.contextOverride.bubbleText ||
      desc.bubbleLines[0] ||
      null;

    this.updateSnapshot({
      activity: this.contextOverride.activity,
      label: this.contextOverride.label || desc.label,
      emotion: desc.emotion,
      bubbleText: line,
      walkX: 0,
      walkY: 0,
      facing: 1,
      approachScale: 1,
      contextDriven: true,
    });
  }

  private canSchedule(): boolean {
    return (
      this.started &&
      this.persisted.enabled &&
      !this.snapshot.pausedByVisibility &&
      !this.snapshot.pausedByConversation
    );
  }

  private clearAllTimers() {
    if (this.mainTimer !== null) {
      clearTimeout(this.mainTimer);
      this.mainTimer = null;
    }
    if (this.walkTimer !== null) {
      clearTimeout(this.walkTimer);
      this.walkTimer = null;
    }
    if (this.exprTimer !== null) {
      clearTimeout(this.exprTimer);
      this.exprTimer = null;
    }
  }

  private scheduleNextIdleGap(delayMs: number) {
    this.clearAllTimers();
    if (!this.canSchedule()) return;
    this.mainTimer = setTimeout(() => {
      if (!this.canSchedule()) return;
      if (this.contextOverride) {
        this.applyContextSnapshot();
        return;
      }
      const next = this.pickSmartActivity();
      this.startActivity(next);
    }, delayMs);
  }

  private pickSmartActivity(): ActiveMiniActivityId {
    const windowName = getTimeWindow();
    const recentSet = new Set(this.persisted.recentHistory.slice(-3));
    let candidates = RANDOM_IDLE_ACTIVITIES.filter((id) => !recentSet.has(id));
    if (candidates.length === 0) {
      candidates = RANDOM_IDLE_ACTIVITIES.filter((id) => id !== this.lastCompletedActivity);
    }

    const followUps = this.lastCompletedActivity
      ? ACTIVITY_CATALOG[this.lastCompletedActivity]?.followUps ?? []
      : [];

    const weighted = candidates.map((id) => {
      let weight = ACTIVITY_CATALOG[id].weights[windowName];
      if (followUps.includes(id)) {
        weight += 2.5;
      }
      if (id === this.persisted.lastActivity) {
        weight *= 0.25;
      }
      return { id, weight: Math.max(0.2, weight) };
    });

    const total = weighted.reduce((acc, item) => acc + item.weight, 0);
    let roll = Math.random() * total;
    for (const item of weighted) {
      roll -= item.weight;
      if (roll <= 0) return item.id;
    }
    return weighted[0].id;
  }

  private startActivity(id: ActiveMiniActivityId) {
    this.clearAllTimers();
    const desc = ACTIVITY_CATALOG[id];
    const duration = randomBetween(desc.minDurationMs, desc.maxDurationMs);
    const bubbleLine =
      desc.bubbleLines[Math.floor(Math.random() * desc.bubbleLines.length)] ?? null;

    const initialEmotion: KitsuEmotion =
      id === 'random_expression'
        ? RANDOM_EXPRESSIONS[Math.floor(Math.random() * RANDOM_EXPRESSIONS.length)]
        : desc.emotion;

    const nextHistory = [...this.persisted.recentHistory.filter((x) => x !== id), id].slice(-4);
    this.persisted = {
      ...this.persisted,
      lastActivity: id,
      recentHistory: nextHistory,
      lastUpdatedAt: new Date().toISOString(),
    };
    savePersistedState(this.persisted);

    this.updateSnapshot({
      activity: id,
      label: desc.label,
      emotion: initialEmotion,
      bubbleText: bubbleLine,
      walkX: 0,
      walkY: 0,
      facing: 1,
      approachScale: id === 'seek_attention' ? 1.09 : 1,
      contextDriven: false,
    });

    if (id === 'walk_room') {
      this.runWalkChoreography();
    } else if (id === 'random_expression') {
      this.runExpressionCycle();
    } else if (id === 'stretch_yawn') {
      this.exprTimer = setTimeout(() => {
        if (this.snapshot.activity === 'stretch_yawn') {
          this.updateSnapshot({ emotion: 'sleepy' });
        }
      }, Math.round(duration * 0.42));
    }

    this.mainTimer = setTimeout(() => {
      this.finishActivity(id);
    }, duration);
  }

  private runWalkChoreography() {
    let stepIndex = Math.floor(Math.random() * WALK_WAYPOINTS.length);
    const step = () => {
      if (this.snapshot.activity !== 'walk_room' || !this.canSchedule()) return;
      const targetX = WALK_WAYPOINTS[stepIndex % WALK_WAYPOINTS.length];
      stepIndex += 1;
      const dx = targetX - this.snapshot.walkX;
      const facing: -1 | 1 = dx < -4 ? -1 : dx > 4 ? 1 : this.snapshot.facing;
      const targetY = Math.round((Math.random() - 0.5) * 10);
      this.updateSnapshot({
        walkX: targetX,
        walkY: targetY,
        facing,
      });
      this.walkTimer = setTimeout(step, randomBetween(2400, 3400));
    };
    this.walkTimer = setTimeout(step, 350);
  }

  private runExpressionCycle() {
    const cycle = () => {
      if (this.snapshot.activity !== 'random_expression' || !this.canSchedule()) return;
      const next = RANDOM_EXPRESSIONS[Math.floor(Math.random() * RANDOM_EXPRESSIONS.length)];
      this.updateSnapshot({ emotion: next });
      this.exprTimer = setTimeout(cycle, randomBetween(2800, 4200));
    };
    this.exprTimer = setTimeout(cycle, 3000);
  }

  private finishActivity(id: ActiveMiniActivityId) {
    this.clearAllTimers();
    this.lastCompletedActivity = id;
    if (this.contextOverride && this.canSchedule()) {
      this.applyContextSnapshot();
      return;
    }
    this.updateSnapshot({
      activity: 'idle',
      label: 'Relaxing in study room',
      emotion: 'neutral',
      bubbleText: null,
      walkX: 0,
      walkY: 0,
      facing: 1,
      approachScale: 1,
      contextDriven: false,
    });
    if (this.canSchedule()) {
      this.scheduleNextIdleGap(randomBetween(7000, 14000));
    }
  }

  private updateSnapshot(patch: Partial<AutonomousActivitySnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
