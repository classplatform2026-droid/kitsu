import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  ClipboardList,
  MessageSquare,
  Monitor,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  KitsuCharacter,
  type KitsuParticleBurst,
  type KitsuPetZone,
} from './KitsuCharacter';
import type { DeskTrashAnimState } from './KitsuPaws';
import { CursorHudOverlay, type CursorHudPrefill } from '../cursor/CursorHudOverlay';
import { GlobalPcConfirmModal } from '../pc/GlobalPcConfirmModal';
import { useKitsu } from '../../store/KitsuContext';
import {
  createCursorPlayTrackerState,
  stepCursorPlayTelemetry,
  type DeskFoxTelemetry,
} from '../../services/companion/deskFoxEngine';
import { buildLiveContextReaction } from '../../utils/liveReactionHelper';
import type {
  ClipboardAssistMode,
  DroppedTrashCandidate,
  KitsuEmotion,
  ScreenAssistMode,
} from '../../types/kitsu';

interface FloatingCompanionProps {
  mode: 'overlay' | 'electron-window';
}

interface PendingTrashDropState {
  source: 'electron' | 'web-preview';
  items: DroppedTrashCandidate[];
  allowedPaths: string[];
  allowedCount: number;
  blockedCount: number;
  error?: string;
}

function formatPreviewFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const MIN_FLOATING_SIZE = 80;
const MAX_FLOATING_SIZE = 340;
const VIEWPORT_PADDING = 12;

const ZONE_REACTIONS: Record<
  KitsuPetZone,
  Array<{ emotion: KitsuEmotion; line: string; burst: KitsuParticleBurst }>
> = {
  head: [
    { emotion: 'caring', line: 'ম্মম~ মাথায় আদর করলে খুব আরাম লাগে!', burst: 'hearts' },
    { emotion: 'happy', line: 'Hehe~ headpats give me extra energy!', burst: 'hearts' },
  ],
  cheek: [
    { emotion: 'shy', line: 'ইহ! গাল আর স্কার্ফে সুড়সুড়ি লাগে তো~', burst: 'sparkles' },
    { emotion: 'shy', line: 'Eep! My scarf bell is ticklish~', burst: 'sparkles' },
  ],
  paws: [
    { emotion: 'excited', line: 'হাই-ফাইভ! আজকের কাজ দারুণ হবে ♪', burst: 'notes' },
    { emotion: 'happy', line: 'High paw! Ready to help anytime~', burst: 'sparkles' },
  ],
};

function clampSize(val: number): number {
  return Math.max(MIN_FLOATING_SIZE, Math.min(MAX_FLOATING_SIZE, Math.round(val)));
}

function clampPosToViewport(x: number, y: number, size: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(VIEWPORT_PADDING, window.innerWidth - size - VIEWPORT_PADDING);
  const maxY = Math.max(VIEWPORT_PADDING, window.innerHeight - size - VIEWPORT_PADDING);
  return {
    x: Math.max(VIEWPORT_PADDING, Math.min(maxX, x)),
    y: Math.max(VIEWPORT_PADDING, Math.min(maxY, y)),
  };
}

export function FloatingCompanion({ mode }: FloatingCompanionProps) {
  const {
    emotion,
    setEmotion,
    isSpeaking,
    isLiveVoiceActive,
    startLiveConversation,
    endLiveConversation,
    mouthLevel,
    characterPrefs,
    updateCharacterPrefs,
    setPage,
    setFloatingOverlayOpen,
    autonomousState,
    notifyUserInteraction,
    proactiveCheckIn,
    dismissProactiveCheckIn,
    handleProactiveAction,
    isScreenAssisting,
    lastScreenAssist,
    lastHotkeyScreenFrame,
    clearLastScreenAssist,
    runScreenAssist,
    clipboardPrompt,
    clipboardAssistResult,
    isClipboardAssisting,
    runClipboardAssist,
    dismissClipboardAssist,
    copyClipboardResult,
    launchChatWithPrompt,
    companionContext,
    companionMood,
    kitsuLore,
    recordMoodInteraction,
    audioBeatState,
    pendingPcConfirmation,
  } = useKitsu();

  const initialSize = clampSize(characterPrefs.floating_size || 180);
  const [liveSize, setLiveSize] = useState<number>(initialSize);
  const [pos, setPos] = useState<{ x: number; y: number }>(() =>
    clampPosToViewport(characterPrefs.floating_x ?? 40, characterPrefs.floating_y ?? 40, initialSize)
  );
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [reactionIndex, setReactionIndex] = useState(0);
  const [gazeOffset, setGazeOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragTilt, setDragTilt] = useState(0);
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [particleBurst, setParticleBurst] = useState<KitsuParticleBurst>('none');
  const [particleBurstKey, setParticleBurstKey] = useState(0);
  const [showAssistCard, setShowAssistCard] = useState(false);
  const [activeCardKind, setActiveCardKind] = useState<'screen' | 'clipboard'>('screen');
  const [copiedCardType, setCopiedCardType] = useState<'screen' | 'clipboard' | null>(null);
  const [deskTelemetry, setDeskTelemetry] = useState<DeskFoxTelemetry | null>(null);
  const [overlayCursorHeat, setOverlayCursorHeat] = useState(0);
  const [overlayCuriosityTilt, setOverlayCuriosityTilt] = useState(0);
  const [overlayPerched, setOverlayPerched] = useState(() =>
    (characterPrefs.window_sitting_enabled ?? 1) === 1 && (characterPrefs.floating_y ?? 40) <= 36
  );
  const [isDragFileOver, setIsDragFileOver] = useState(false);
  const [dragTrashState, setDragTrashState] = useState<DeskTrashAnimState>('none');
  const [pendingTrashDrop, setPendingTrashDrop] = useState<PendingTrashDropState | null>(null);
  const [isRecyclingTrash, setIsRecyclingTrash] = useState(false);
  const [cursorHudOpen, setCursorHudOpen] = useState(false);
  const [cursorHudPrefill, setCursorHudPrefill] = useState<CursorHudPrefill | null>(null);
  const [cursorUndoVisible, setCursorUndoVisible] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef(pos);
  const liveSizeRef = useRef(liveSize);
  const bubbleTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const wheelSaveTimerRef = useRef<number | null>(null);
  const pendingZoneClickTimerRef = useRef<number | null>(null);
  const windowSittingEnabledRef = useRef((characterPrefs.window_sitting_enabled ?? 1) !== 0);
  windowSittingEnabledRef.current = (characterPrefs.window_sitting_enabled ?? 1) !== 0;
  const trashAnimTimersRef = useRef<number[]>([]);
  const dragDepthRef = useRef(0);
  const overlayCursorTrackerRef = useRef(createCursorPlayTrackerState());
  const lastCursorPlayBubbleAtRef = useRef(0);
  const suppressClickUntilRef = useRef(0);
  const clickTimestampsRef = useRef<number[]>([]);
  const hasShownReunionRef = useRef(false);
  const lastContextReactedKeyRef = useRef<string | null>(null);
  const lastContextReactionAtRef = useRef<number>(0);

  const draggingRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  posRef.current = pos;
  liveSizeRef.current = liveSize;

  const triggerBurst = useCallback((burst: KitsuParticleBurst) => {
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    setParticleBurst(burst);
    setParticleBurstKey((k) => k + 1);
    burstTimerRef.current = window.setTimeout(() => {
      setParticleBurst('none');
    }, 1150);
  }, []);

  const showBubble = useCallback((text: string, ms = 2400) => {
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    setBubbleText(text);
    bubbleTimerRef.current = window.setTimeout(() => {
      setBubbleText(null);
    }, ms);
  }, []);

  useEffect(() => {
    if (isScreenAssisting || (lastScreenAssist && (lastScreenAssist.ok || lastScreenAssist.error))) {
      setShowAssistCard(true);
      setActiveCardKind('screen');
    }
  }, [isScreenAssisting, lastScreenAssist]);

  useEffect(() => {
    if (isClipboardAssisting || clipboardPrompt || clipboardAssistResult) {
      setActiveCardKind('clipboard');
    }
  }, [clipboardPrompt?.id, clipboardAssistResult, isClipboardAssisting]);

  useEffect(() => {
    if (!copiedCardType) return;
    const t = window.setTimeout(() => setCopiedCardType(null), 1600);
    return () => window.clearTimeout(t);
  }, [copiedCardType]);

  useEffect(() => {
    return () => {
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      if (wheelSaveTimerRef.current) window.clearTimeout(wheelSaveTimerRef.current);
      if (pendingZoneClickTimerRef.current) window.clearTimeout(pendingZoneClickTimerRef.current);
      for (const timer of trashAnimTimersRef.current) {
        window.clearTimeout(timer);
      }
      trashAnimTimersRef.current = [];
    };
  }, []);

  // Sync liveSize from persisted prefs only when not actively wheel-resizing
  useEffect(() => {
    if (wheelSaveTimerRef.current !== null) return;
    const syncedSize = clampSize(characterPrefs.floating_size || 180);
    liveSizeRef.current = syncedSize;
    setLiveSize(syncedSize);
  }, [characterPrefs.floating_size]);

  const triggerFloatingScreenHelp = useCallback(async () => {
    notifyUserInteraction();
    showBubble('স্ক্রিন দেখে নিচ্ছি...', 6000);
    const res = await runScreenAssist({ mode: 'explain' });
    if (res.ok) {
      setShowAssistCard(true);
      triggerBurst('sparkles');
    } else if (res.error) {
      showBubble(res.error, 3600);
    }
  }, [notifyUserInteraction, runScreenAssist, showBubble, triggerBurst]);

  // Show cute absence reunion message once when user returns after >= 4 hours
  useEffect(() => {
    if (hasShownReunionRef.current) return;
    if (!companionMood?.isSulky || companionMood.neglectHours < 4 || !companionMood.reunionGreetingBangla) {
      return;
    }
    if (isDragging || isSpeaking || isLiveVoiceActive) return;

    hasShownReunionRef.current = true;
    const t = window.setTimeout(() => {
      setEmotion('angry', { durationMs: 5200 });
      showBubble(companionMood.reunionGreetingBangla || 'অনেকক্ষণ পরে দেখা হলো~', 5400);
    }, 900);
    return () => window.clearTimeout(t);
  }, [companionMood, isDragging, isLiveVoiceActive, isSpeaking, setEmotion, showBubble]);

  // Live Context Reactions when user listens to music, codes, games, or reads
  useEffect(() => {
    if (!companionContext || companionContext.category === 'idle') return;
    if (isDragging || isSpeaking || isLiveVoiceActive || isScreenAssisting || isClipboardAssisting) return;
    if (proactiveCheckIn || clipboardPrompt || clipboardAssistResult) return;

    const liveReaction = buildLiveContextReaction({
      context: companionContext,
      moodState: companionMood,
      lore: kitsuLore,
    });
    if (!liveReaction) return;

    const now = Date.now();
    const sameContext = lastContextReactedKeyRef.current === liveReaction.contextKey;
    if (sameContext && now - lastContextReactionAtRef.current < 100_000) {
      return;
    }
    if (!sameContext && now - lastContextReactionAtRef.current < 16_000) {
      return;
    }

    lastContextReactedKeyRef.current = liveReaction.contextKey;
    lastContextReactionAtRef.current = now;

    setEmotion(liveReaction.emotion, { durationMs: 4400 });
    if (liveReaction.burst !== 'none') {
      triggerBurst(liveReaction.burst);
    }
    showBubble(liveReaction.bubbleText, 4400);
  }, [
    clipboardAssistResult,
    clipboardPrompt,
    companionContext,
    companionMood,
    isClipboardAssisting,
    isDragging,
    isLiveVoiceActive,
    isScreenAssisting,
    isSpeaking,
    kitsuLore,
    proactiveCheckIn,
    setEmotion,
    showBubble,
    triggerBurst,
  ]);

  // Listen to native Electron context-menu actions
  useEffect(() => {
    if (mode !== 'electron-window' || !window.kitsuDesktop?.onCompanionAction) return;
    return window.kitsuDesktop.onCompanionAction((action) => {
      notifyUserInteraction();
      if (action.type === 'cheer') {
        void recordMoodInteraction('cheer').then((res) => {
          const rx = res?.reaction;
          setEmotion(rx?.emotion || 'happy', { durationMs: 3600 });
          triggerBurst(rx?.burst && rx.burst !== 'none' ? rx.burst : 'hearts');
          showBubble(rx?.bubbleText || 'হেহে, ধন্যবাদ! মুড ফুরফুরে হয়ে গেল~', 3200);
        });
      } else if (action.type === 'size' && typeof action.size === 'number') {
        const safe = clampSize(action.size);
        liveSizeRef.current = safe;
        setLiveSize(safe);
        showBubble(`Size: ${safe}px`, 1100);
      } else if (action.type === 'screen_help') {
        void triggerFloatingScreenHelp();
      }
    });
  }, [mode, notifyUserInteraction, recordMoodInteraction, setEmotion, showBubble, triggerBurst, triggerFloatingScreenHelp]);

  // Listen to global cursor hotkey (Alt+Space) inside the Electron companion window
  useEffect(() => {
    if (mode !== 'electron-window') return;
    const onOpenHud = (ev: Event) => {
      const detail = (ev as CustomEvent<CursorHudPrefill | undefined>)?.detail;
      setCursorHudPrefill(detail && typeof detail === 'object' ? detail : null);
      setCursorHudOpen(true);
    };
    const onCloseHud = () => {
      setCursorHudOpen(false);
      setCursorHudPrefill(null);
    };
    window.addEventListener('kitsu:open-cursor-hud', onOpenHud);
    window.addEventListener('kitsu:close-cursor-hud', onCloseHud);
    const unsub = window.kitsuDesktop?.onGlobalCursorHotkey?.(() => {
      setCursorHudPrefill(null);
      setCursorHudOpen(true);
    });
    return () => {
      window.removeEventListener('kitsu:open-cursor-hud', onOpenHud);
      window.removeEventListener('kitsu:close-cursor-hud', onCloseHud);
      unsub?.();
    };
  }, [mode]);

  // Sync position from persisted prefs when floating_x / floating_y change externally (overlay mode only)
  useEffect(() => {
    if (mode !== 'overlay' || draggingRef.current.active) return;
    const clamped = clampPosToViewport(
      characterPrefs.floating_x ?? 40,
      characterPrefs.floating_y ?? 40,
      liveSizeRef.current
    );
    posRef.current = clamped;
    setPos(clamped);
  }, [characterPrefs.floating_x, characterPrefs.floating_y, mode]);

  // Keep companion inside viewport when size changes or window resizes (overlay mode)
  useEffect(() => {
    if (mode !== 'overlay') return;
    const clampCurrentPosition = () => {
      if (draggingRef.current.active) return;
      const clamped = clampPosToViewport(posRef.current.x, posRef.current.y, liveSizeRef.current);
      if (clamped.x !== posRef.current.x || clamped.y !== posRef.current.y) {
        posRef.current = clamped;
        setPos(clamped);
      }
    };
    clampCurrentPosition();
    window.addEventListener('resize', clampCurrentPosition);
    return () => window.removeEventListener('resize', clampCurrentPosition);
  }, [liveSize, mode]);

  useEffect(() => {
    if (mode !== 'electron-window') return;
    document.documentElement.classList.add('transparent-companion');
    return () => {
      document.documentElement.classList.remove('transparent-companion');
    };
  }, [mode]);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  // Listen to Electron Desk Fox telemetry (foreground window perch + global cursor tracking)
  useEffect(() => {
    if (mode !== 'electron-window' || !window.kitsuDesktop?.onDeskFoxTelemetry) return;
    return window.kitsuDesktop.onDeskFoxTelemetry((telemetry) => {
      setDeskTelemetry(telemetry);
    });
  }, [mode]);

  // Keep overlay perch synced with user setting
  useEffect(() => {
    if ((characterPrefs.window_sitting_enabled ?? 1) === 0) {
      setOverlayPerched(false);
    }
  }, [characterPrefs.window_sitting_enabled]);

  // Sensitive real-time cursor play & eye tracking across the viewport (web/overlay)
  useEffect(() => {
    if (mode !== 'overlay') return;
    const cursorEnabled = (characterPrefs.cursor_play_enabled ?? 1) !== 0;

    if (!cursorEnabled) {
      overlayCursorTrackerRef.current = createCursorPlayTrackerState();
      setGazeOffset({ x: 0, y: 0 });
      setOverlayCursorHeat(0);
      setOverlayCuriosityTilt(0);
      return;
    }

    const onGlobalPointerMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height * 0.44;

      const step = stepCursorPlayTelemetry({
        tracker: overlayCursorTrackerRef.current,
        cursorX: e.clientX,
        cursorY: e.clientY,
        foxCenterX: cx,
        foxCenterY: cy,
        nowMs: Date.now(),
        enabled: true,
      });

      setGazeOffset(step.gazeOffset);
      setOverlayCursorHeat(step.cursorPlayHeat);
      setOverlayCuriosityTilt(step.curiosityTilt);
    };

    const decayTimer = window.setInterval(() => {
      const tracker = overlayCursorTrackerRef.current;
      if (tracker.heat <= 0.01) return;
      const el = containerRef.current;
      if (!el || tracker.prevX === null || tracker.prevY === null) return;
      const rect = el.getBoundingClientRect();
      const step = stepCursorPlayTelemetry({
        tracker,
        cursorX: tracker.prevX,
        cursorY: tracker.prevY,
        foxCenterX: rect.left + rect.width / 2,
        foxCenterY: rect.top + rect.height * 0.44,
        nowMs: Date.now(),
        enabled: true,
      });
      setOverlayCursorHeat(step.cursorPlayHeat);
      setOverlayCuriosityTilt(step.curiosityTilt);
    }, 220);

    window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onGlobalPointerMove);
      window.clearInterval(decayTimer);
    };
  }, [characterPrefs.cursor_play_enabled, mode]);

  const activeCursorPlayHeat =
    (characterPrefs.cursor_play_enabled ?? 1) === 0
      ? 0
      : mode === 'electron-window'
        ? (deskTelemetry?.cursorPlayHeat ?? 0)
        : overlayCursorHeat;

  const activeGazeOffset =
    (characterPrefs.cursor_play_enabled ?? 1) === 0
      ? { x: 0, y: 0 }
      : mode === 'electron-window'
        ? (deskTelemetry?.gazeOffset ?? gazeOffset)
        : gazeOffset;

  const activeCuriosityTilt =
    (characterPrefs.cursor_play_enabled ?? 1) === 0
      ? 0
      : mode === 'electron-window'
        ? (deskTelemetry?.curiosityTilt ?? 0)
        : overlayCuriosityTilt;

  const isFoxPerched =
    (characterPrefs.window_sitting_enabled ?? 1) !== 0 &&
    !isDragging &&
    (mode === 'electron-window' ? Boolean(deskTelemetry?.isPerched) : overlayPerched);

  // Subtle zero-AI playful reaction when user playfully waves cursor near Kitsu
  useEffect(() => {
    if (activeCursorPlayHeat < 0.68) return;
    if (
      isDragging ||
      isSpeaking ||
      isLiveVoiceActive ||
      isScreenAssisting ||
      isClipboardAssisting ||
      pendingTrashDrop ||
      proactiveCheckIn ||
      clipboardPrompt ||
      clipboardAssistResult
    ) {
      return;
    }

    const now = Date.now();
    if (now - lastCursorPlayBubbleAtRef.current < 16_000) return;
    lastCursorPlayBubbleAtRef.current = now;

    triggerBurst('sparkles');
    showBubble('হাহা! কার্সর নিয়ে খেলছো নাকি~?', 2200);
  }, [
    activeCursorPlayHeat,
    clipboardAssistResult,
    clipboardPrompt,
    isClipboardAssisting,
    isDragging,
    isLiveVoiceActive,
    isScreenAssisting,
    isSpeaking,
    pendingTrashDrop,
    proactiveCheckIn,
    showBubble,
    triggerBurst,
  ]);

  // Unified drag tracking for both web overlay and Electron frameless desktop window
  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      const drag = draggingRef.current;
      if (!drag.active) return;
      if (drag.pointerId !== null && e.pointerId !== drag.pointerId) return;

      const curX = mode === 'electron-window' ? e.screenX : e.clientX;
      const curY = mode === 'electron-window' ? e.screenY : e.clientY;
      const dx = curX - drag.startX;
      const dy = curY - drag.startY;
      const vx = curX - drag.lastX;
      drag.lastX = curX;

      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        setContextMenu(null);
        setIsDragging(true);
        setEmotion('surprised', { persistent: true });
        showBubble('উইই~!', 1300);
      }

      if (!drag.moved) return;

      setDragTilt(Math.max(-16, Math.min(16, vx * 1.15)));

      if (mode === 'electron-window') {
        window.kitsuDesktop?.moveCompanion?.(drag.originX + dx, drag.originY + dy);
      } else {
        const next = clampPosToViewport(
          drag.originX + dx,
          drag.originY + dy,
          liveSizeRef.current
        );
        posRef.current = next;
        setPos(next);
      }
    };

    const finishDrag = (e: PointerEvent) => {
      const drag = draggingRef.current;
      if (!drag.active) return;
      if (drag.pointerId !== null && e.pointerId !== drag.pointerId) return;

      const wasMoved = drag.moved;
      const pid = drag.pointerId;
      drag.active = false;
      drag.pointerId = null;

      if (pid !== null) {
        try {
          if (containerRef.current?.hasPointerCapture?.(pid)) {
            containerRef.current.releasePointerCapture(pid);
          }
        } catch {
          // ignore pointer capture release failure
        }
      }

      setIsDragging(false);
      setDragTilt(0);
      if (mode === 'electron-window') {
        window.kitsuDesktop?.setDeskFoxDragging?.(false);
      }

      if (wasMoved) {
        suppressClickUntilRef.current = Date.now() + 260;
        setEmotion('happy', { durationMs: 2400 });
        if (mode === 'electron-window') {
          const finalBounds = window.kitsuDesktop?.getCompanionBounds?.();
          const finalX = finalBounds?.x ?? drag.originX;
          const finalY = finalBounds?.y ?? drag.originY;
          window.kitsuDesktop?.saveCompanionPosition?.(finalX, finalY);
        } else {
          const finalPos = posRef.current;
          if (windowSittingEnabledRef.current) {
            setOverlayPerched(finalPos.y <= 42);
          } else {
            setOverlayPerched(false);
          }
          void updateCharacterPrefs({
            floating_x: Math.round(finalPos.x),
            floating_y: Math.round(finalPos.y),
          });
        }
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [mode, setEmotion, showBubble, updateCharacterPrefs]);

  // Non-passive wheel listener so scrolling on Kitsu smoothly resizes both SVG and native Electron window
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-kitsu-context-menu],[data-kitsu-interactive-bubble]')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;

      const magnitude = Math.max(6, Math.min(18, Math.round(Math.abs(rawDelta) * 0.14) || 10));
      const delta = rawDelta < 0 ? magnitude : -magnitude;
      const nextSize = clampSize(liveSizeRef.current + delta);

      if (nextSize === liveSizeRef.current) {
        showBubble(
          `Size: ${nextSize}px (${nextSize <= MIN_FLOATING_SIZE ? 'min' : 'max'})`,
          900
        );
        return;
      }

      liveSizeRef.current = nextSize;
      setLiveSize(nextSize);

      if (mode === 'electron-window') {
        window.kitsuDesktop?.resizeCompanion?.(nextSize);
      } else {
        const clamped = clampPosToViewport(posRef.current.x, posRef.current.y, nextSize);
        posRef.current = clamped;
        setPos(clamped);
      }

      showBubble(`Size: ${nextSize}px`, 1100);

      if (wheelSaveTimerRef.current) window.clearTimeout(wheelSaveTimerRef.current);
      wheelSaveTimerRef.current = window.setTimeout(() => {
        wheelSaveTimerRef.current = null;
        if (mode === 'electron-window') {
          const bounds = window.kitsuDesktop?.getCompanionBounds?.();
          void updateCharacterPrefs({
            floating_size: liveSizeRef.current,
            ...(bounds
              ? {
                  floating_x: Math.round(bounds.x),
                  floating_y: Math.round(bounds.y),
                }
              : {}),
          });
        } else {
          void updateCharacterPrefs({
            floating_size: liveSizeRef.current,
            floating_x: Math.round(posRef.current.x),
            floating_y: Math.round(posRef.current.y),
          });
        }
      }, 180);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [mode, showBubble, updateCharacterPrefs]);

  const handlePointerDown = (e: React.PointerEvent) => {
    notifyUserInteraction();
    if (
      (e.target as HTMLElement | null)?.closest(
        '[data-kitsu-context-menu],[data-kitsu-interactive-bubble]'
      )
    ) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();

    if (mode === 'electron-window') {
      window.kitsuDesktop?.setDeskFoxDragging?.(true);
      const bounds = window.kitsuDesktop?.getCompanionBounds?.();
      const originX = bounds?.x ?? characterPrefs.floating_x ?? 40;
      const originY = bounds?.y ?? characterPrefs.floating_y ?? 40;
      draggingRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.screenX,
        startY: e.screenY,
        lastX: e.screenX,
        originX,
        originY,
        moved: false,
      };
    } else {
      draggingRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        originX: posRef.current.x,
        originY: posRef.current.y,
        moved: false,
      };
    }

    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      // Window-level listeners still handle dragging cleanly if capture is unavailable
    }
  };

  const handlePetZone = useCallback(
    (zone: KitsuPetZone) => {
      if (draggingRef.current.active) return;
      notifyUserInteraction();
      const instantBubble =
        zone === 'head'
          ? 'পারর~ মাথায় আদর খুব ভালো লাগছে!'
          : zone === 'cheek'
            ? 'হাহা~ স্কার্ফে সুড়সুড়ি লাগে তো!'
            : 'থ্যাংক ইউ~ আমার থাবা ধরে আছো!';
      setEmotion('caring', { durationMs: 3600 });
      triggerBurst(zone === 'paws' ? 'sparkles' : 'hearts');
      showBubble(instantBubble, 2600);

      void recordMoodInteraction('pet').then((res) => {
        if (res?.reaction?.bubbleText) {
          setEmotion(res.reaction.emotion, { durationMs: 3800 });
          if (res.reaction.burst !== 'none') {
            triggerBurst(res.reaction.burst);
          }
          showBubble(res.reaction.bubbleText, 3000);
        }
      });
    },
    [notifyUserInteraction, recordMoodInteraction, setEmotion, showBubble, triggerBurst]
  );

  const handleHoverWake = () => {
    notifyUserInteraction();
    if (emotion === 'sleepy' || autonomousState.activity === 'nap') {
      setEmotion('surprised', { durationMs: 2200 });
      triggerBurst('sparkles');
      showBubble('ওহ! জেগে গেছি~');
    }
  };

  const handleZoneClick = (zone: KitsuPetZone) => {
    notifyUserInteraction();
    if (draggingRef.current.moved || Date.now() < suppressClickUntilRef.current) return;

    if (pendingZoneClickTimerRef.current) {
      window.clearTimeout(pendingZoneClickTimerRef.current);
      pendingZoneClickTimerRef.current = null;
    }

    pendingZoneClickTimerRef.current = window.setTimeout(() => {
      pendingZoneClickTimerRef.current = null;
      if (draggingRef.current.moved || Date.now() < suppressClickUntilRef.current) return;

      const now = Date.now();
      clickTimestampsRef.current = clickTimestampsRef.current.filter((t) => now - t < 1300);
      clickTimestampsRef.current.push(now);

      if (clickTimestampsRef.current.length >= 4) {
        clickTimestampsRef.current = [];
        setEmotion('angry', { durationMs: 3200 });
        showBubble('এই! এত খোঁচা দিচ্ছো কেন? মিষ্টি অভিমান হলো কিন্তু!', 3200);
        void recordMoodInteraction('poke', { intensity: 3 });
        return;
      }

      const pool = ZONE_REACTIONS[zone];
      const picked = pool[reactionIndex % pool.length];
      setReactionIndex((i) => i + 1);
      setEmotion(picked.emotion, { durationMs: 3200 });
      triggerBurst(picked.burst);
      showBubble(picked.line);
      void recordMoodInteraction(zone === 'cheek' ? 'praise' : 'pet', { applyEmotion: false });
    }, 210);
  };

  const handleDoubleClick = () => {
    if (pendingZoneClickTimerRef.current) {
      window.clearTimeout(pendingZoneClickTimerRef.current);
      pendingZoneClickTimerRef.current = null;
    }
    clickTimestampsRef.current = [];
    if (draggingRef.current.moved || Date.now() < suppressClickUntilRef.current) return;
    if (mode === 'electron-window') {
      if (window.kitsuDesktop?.openMainChat) {
        window.kitsuDesktop.openMainChat();
      } else {
        window.kitsuDesktop?.openMainWindow?.('chats');
      }
      showBubble('Opening chat!');
    } else {
      setPage('chats');
      showBubble('Opening chat!');
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (mode === 'electron-window' && window.kitsuDesktop?.showCompanionMenu) {
      window.kitsuDesktop.showCompanionMenu({ currentSize: liveSizeRef.current });
      return;
    }
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const applyPresetSize = (nextVal: number) => {
    const safe = clampSize(nextVal);
    if (wheelSaveTimerRef.current) {
      window.clearTimeout(wheelSaveTimerRef.current);
      wheelSaveTimerRef.current = null;
    }
    liveSizeRef.current = safe;
    setLiveSize(safe);
    if (mode === 'electron-window') {
      window.kitsuDesktop?.resizeCompanion?.(safe);
    } else {
      const clamped = clampPosToViewport(posRef.current.x, posRef.current.y, safe);
      posRef.current = clamped;
      setPos(clamped);
    }
    void updateCharacterPrefs({ floating_size: safe });
    showBubble(`Size: ${safe}px`, 1100);
    setContextMenu(null);
  };

  const bubblePlacementClass =
    mode === 'overlay' && pos.y < 110 ? 'top-full mt-1.5' : 'bottom-full mb-1.5';

  const activeScreenCard =
    showAssistCard &&
    (isScreenAssisting || (lastScreenAssist && (lastScreenAssist.ok || lastScreenAssist.error)))
      ? lastScreenAssist
      : null;
  const hasScreenCard = Boolean(showAssistCard && (isScreenAssisting || activeScreenCard));
  const hasClipboardCard = Boolean(isClipboardAssisting || clipboardPrompt || clipboardAssistResult);

  const showingConfirmCard =
    mode === 'electron-window' &&
    Boolean(pendingPcConfirmation?.requiresConfirmation && pendingPcConfirmation?.confirmationId);
  const showingCursorCard =
    mode === 'electron-window' && (cursorHudOpen || cursorUndoVisible);
  const showingScreenCard =
    !showingConfirmCard &&
    !showingCursorCard &&
    ((activeCardKind === 'screen' && hasScreenCard) || (!hasClipboardCard && hasScreenCard));
  const showingClipboardCard =
    !showingConfirmCard && !showingCursorCard && !showingScreenCard && hasClipboardCard;
  const showingTrashCard =
    !showingConfirmCard &&
    !showingCursorCard &&
    !showingScreenCard &&
    !showingClipboardCard &&
    Boolean(pendingTrashDrop);
  const hasAnyInteractiveCard =
    showingConfirmCard ||
    showingCursorCard ||
    showingScreenCard ||
    showingClipboardCard ||
    showingTrashCard ||
    Boolean(proactiveCheckIn);

  useEffect(() => {
    if (mode !== 'electron-window') return;
    window.kitsuDesktop?.setCompanionCardOpen?.(hasAnyInteractiveCard);
  }, [mode, hasAnyInteractiveCard]);

  useEffect(() => {
    if (mode !== 'electron-window') return;
    return () => {
      window.kitsuDesktop?.setCompanionCardOpen?.(false);
    };
  }, [mode]);

  const scheduleTrashTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    trashAnimTimersRef.current.push(id);
  }, []);

  const hasDraggedFiles = (dt: DataTransfer | null): boolean => {
    if (!dt) return false;
    if (dt.files && dt.files.length > 0) return true;
    return Array.from(dt.types || []).includes('Files');
  };

  const handleContainerDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragFileOver(true);
    setEmotion('excited', { durationMs: 2400 });
  };

  const handleContainerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (!isDragFileOver) setIsDragFileOver(true);
  };

  const hasVisibleInteractiveCard = !isDragging && hasAnyInteractiveCard;

  useEffect(() => {
    const clearDragHover = () => {
      dragDepthRef.current = 0;
      setIsDragFileOver(false);
    };
    window.addEventListener('dragend', clearDragHover);
    window.addEventListener('blur', clearDragHover);
    return () => {
      window.removeEventListener('dragend', clearDragHover);
      window.removeEventListener('blur', clearDragHover);
    };
  }, []);

  const handleContainerDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isDragFileOver) return;
    e.preventDefault();
    e.stopPropagation();
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) {
      dragDepthRef.current = 0;
      setIsDragFileOver(false);
      return;
    }
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragFileOver(false);
    }
  };

  const handleContainerDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragFileOver(false);
    notifyUserInteraction();

    const droppedFiles = Array.from(e.dataTransfer?.files || []).slice(0, 10);
    if (droppedFiles.length === 0) {
      showBubble('কোনো ফাইল পাওয়া যায়নি—আবার চেষ্টা করো!', 2400);
      return;
    }

    if (
      mode === 'electron-window' &&
      window.kitsuDesktop?.extractDroppedFilePaths &&
      window.kitsuDesktop?.inspectDroppedTrash
    ) {
      const nativePaths = window.kitsuDesktop.extractDroppedFilePaths(droppedFiles);
      if (nativePaths.length === 0) {
        showBubble('ফাইলের পাথ পড়া যায়নি—ফোল্ডার থেকে ফাইল এনে ছাড়ো।', 2800);
        return;
      }

      try {
        const inspected = await window.kitsuDesktop.inspectDroppedTrash(nativePaths);
        const allowedPaths = inspected.items.filter((i) => i.allowed).map((i) => i.path);
        setPendingTrashDrop({
          source: 'electron',
          items: inspected.items,
          allowedPaths,
          allowedCount: inspected.allowedCount,
          blockedCount: inspected.blockedCount,
          error: inspected.error,
        });
        setEmotion(allowedPaths.length > 0 ? 'happy' : 'thinking', { durationMs: 3200 });
      } catch (err) {
        showBubble(
          err instanceof Error ? err.message : 'ফাইল যাচাই করা যায়নি।',
          2800
        );
      }
      return;
    }

    const previewItems: DroppedTrashCandidate[] = droppedFiles.map((file) => ({
      path: file.name,
      name: file.name,
      isDirectory: false,
      sizeBytes: file.size || 0,
      sizeFormatted: formatPreviewFileSize(file.size || 0),
      allowed: false,
      reasonBangla: 'ব্রাউজার মোড থেকে আসল ফাইল Recycle Bin-এ পাঠানো যায় না।',
    }));

    setPendingTrashDrop({
      source: 'web-preview',
      items: previewItems,
      allowedPaths: [],
      allowedCount: 0,
      blockedCount: previewItems.length,
    });
    setEmotion('shy', { durationMs: 2800 });
  };

  const handleConfirmDroppedTrash = async () => {
    if (!pendingTrashDrop || pendingTrashDrop.allowedPaths.length === 0 || isRecyclingTrash) {
      return;
    }
    if (!window.kitsuDesktop?.confirmDroppedTrash) return;

    const targetPaths = [...pendingTrashDrop.allowedPaths];
    setIsRecyclingTrash(true);

    try {
      const res = await window.kitsuDesktop.confirmDroppedTrash(targetPaths);
      setPendingTrashDrop(null);
      setIsRecyclingTrash(false);

      if (res.ok && res.recycledCount > 0) {
        setDragTrashState('eating');
        setEmotion('excited', { durationMs: 3200 });
        showBubble('খপ! চিবুচ্ছি... মজা হচ্ছে~', 1100);

        scheduleTrashTimer(() => {
          setDragTrashState('celebrating');
          triggerBurst('sparkles');
          showBubble(res.bengaliResponse, 3600);
        }, 780);

        scheduleTrashTimer(() => {
          setDragTrashState('none');
        }, 1800);
      } else {
        setEmotion('sad', { durationMs: 2800 });
        showBubble(res.bengaliResponse || res.error || 'Recycle Bin-এ পাঠানো যায়নি।', 3400);
      }
    } catch (err) {
      setIsRecyclingTrash(false);
      setPendingTrashDrop(null);
      setEmotion('sad', { durationMs: 2600 });
      showBubble(err instanceof Error ? err.message : 'Recycle Bin ত্রুটি হয়েছে।', 3200);
    }
  };

  const toggleOverlayPerch = () => {
    const sittingEnabled = (characterPrefs.window_sitting_enabled ?? 1) !== 0;
    if (!sittingEnabled) {
      void updateCharacterPrefs({ window_sitting_enabled: 1 });
    }
    const next = !overlayPerched;
    setOverlayPerched(next);
    if (next) {
      const snapped = clampPosToViewport(posRef.current.x, 14, liveSizeRef.current);
      posRef.current = snapped;
      setPos(snapped);
      void updateCharacterPrefs({ floating_x: Math.round(snapped.x), floating_y: Math.round(snapped.y) });
      showBubble('উইন্ডোর উপরে বসে পা দোলাচ্ছি~', 2200);
    } else {
      showBubble('ফ্রি ফ্লোটিং মোডে আসলাম~', 1800);
    }
    setContextMenu(null);
  };

  const triggerFloatingScreenMode = (nextMode: ScreenAssistMode) => {
    if (lastHotkeyScreenFrame?.imageBase64) {
      void runScreenAssist({
        mode: nextMode,
        source: 'browser',
        imageBase64: lastHotkeyScreenFrame.imageBase64,
        mimeType: lastHotkeyScreenFrame.mimeType,
      });
    } else {
      void runScreenAssist({ mode: nextMode });
    }
  };

  const effectiveTrashAnim: DeskTrashAnimState = isDragFileOver ? 'hovering' : dragTrashState;

  return (
    <div
      ref={containerRef}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onDragEnter={handleContainerDragEnter}
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={(e) => void handleContainerDrop(e)}
      className={
        mode === 'electron-window'
          ? `flex h-screen w-screen flex-col items-center justify-end ${
              isFoxPerched ? 'pb-2.5' : 'pb-3.5'
            } bg-transparent select-none overflow-hidden ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`
          : `fixed z-50 select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`
      }
      style={
        mode === 'overlay'
          ? {
              left: pos.x,
              top: pos.y,
              touchAction: 'none',
            }
          : {
              touchAction: 'none',
            }
      }
      onMouseEnter={handleHoverWake}
      onPointerDown={handlePointerDown}
      onContextMenu={handleContextMenu}
    >
      <div className="relative group flex flex-col items-center">
        {/* Interactive Smart Clipboard Helper Card */}
        {showingClipboardCard && !isDragging && (
          <div
            data-kitsu-interactive-bubble="true"
            data-kitsu-ignore-copy="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-1/2 -translate-x-1/2 w-[268px] rounded-xl border border-[#368BFF]/65 bg-[#161A22]/96 p-2.5 text-[11px] text-[#E8F0FF] shadow-xl ${bubblePlacementClass}`}
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#2C3340]">
              <span className="font-semibold text-[#5BA2FF] inline-flex items-center gap-1 truncate">
                <ClipboardList className="h-3 w-3 shrink-0" />
                <span>Smart Clipboard</span>
              </span>
              <button
                type="button"
                onClick={() => dismissClipboardAssist()}
                className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
                title="Close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {(clipboardPrompt?.preview || clipboardAssistResult?.sourceText) && (
              <div className="mt-1.5 rounded border border-[#2C3340] bg-[#111318] px-2 py-1 text-[10px] text-[#929DAD] line-clamp-2">
                {clipboardPrompt?.preview ||
                  clipboardAssistResult?.sourceText.replace(/\s+/g, ' ').slice(0, 96)}
              </div>
            )}

            <div className="mt-1.5 flex flex-wrap gap-1">
              {(
                [
                  { mode: 'translate', label: 'অনুবাদ' },
                  { mode: 'summarize', label: 'সারাংশ' },
                  { mode: 'grammar', label: 'গ্রামার' },
                  { mode: 'explain', label: 'ব্যাখ্যা' },
                ] as Array<{ mode: ClipboardAssistMode; label: string }>
              ).map((item) => {
                const selected = clipboardAssistResult?.mode === item.mode && !isClipboardAssisting;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    disabled={isClipboardAssisting}
                    onClick={() => void runClipboardAssist(item.mode)}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium border cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'border-[#368BFF] bg-[#263C5B] text-[#E8F0FF]'
                        : 'border-[#343B48] bg-[#222630] text-[#E8F0FF] hover:border-[#368BFF]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {(isClipboardAssisting || clipboardAssistResult) && (
              <div className="mt-1.5 rounded border border-[#2C3340] bg-[#111318] p-2 max-h-28 overflow-y-auto leading-relaxed select-text">
                {isClipboardAssisting ? (
                  <span className="inline-flex items-center gap-1 text-[#929DAD]">
                    <Sparkles className="h-3 w-3 text-[#5BA2FF] animate-pulse" />
                    প্রসেস করছি...
                  </span>
                ) : clipboardAssistResult?.ok ? (
                  <>
                    <p className="whitespace-pre-wrap text-[#E8F0FF]">
                      {clipboardAssistResult.resultText}
                    </p>
                    {clipboardAssistResult.note && (
                      <p className="mt-1 border-t border-[#2C3340] pt-1 text-[10px] text-[#929DAD]">
                        {clipboardAssistResult.note}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-[#F06D78]">{clipboardAssistResult?.error}</p>
                )}
              </div>
            )}

            {!isClipboardAssisting && clipboardAssistResult?.ok && (
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void copyClipboardResult(clipboardAssistResult.resultText).then(() => {
                      setCopiedCardType('clipboard');
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#343B48] bg-[#222630] px-2 py-0.5 text-[10px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  {copiedCardType === 'clipboard' ? (
                    <>
                      <Check className="h-2.5 w-2.5 text-[#42C98A]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-2.5 w-2.5 text-[#5BA2FF]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const snippet = clipboardAssistResult.resultText.slice(0, 260);
                    const prompt = `ক্লিপবোর্ডের এই ফলাফল নিয়ে আরও একটু সাহায্য করো: ${snippet}`;
                    dismissClipboardAssist();
                    if (mode === 'electron-window') {
                      if (window.kitsuDesktop?.openMainChatWithPrompt) {
                        window.kitsuDesktop.openMainChatWithPrompt(prompt);
                      } else {
                        window.kitsuDesktop?.openMainChat?.();
                      }
                    } else {
                      launchChatWithPrompt(prompt);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded bg-[#368BFF] px-2 py-0.5 text-[10px] font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <MessageSquare className="h-2.5 w-2.5" />
                  <span>Chat</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Interactive Screen-Help Result Card (Ctrl+Shift+K) */}
        {showingScreenCard && !isDragging && (
          <div
            data-kitsu-interactive-bubble="true"
            data-kitsu-ignore-copy="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-1/2 -translate-x-1/2 w-[268px] rounded-xl border border-[#368BFF]/65 bg-[#161A22]/96 p-2.5 text-[11px] text-[#E8F0FF] shadow-xl ${bubblePlacementClass}`}
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#2C3340]">
              <span className="font-semibold text-[#5BA2FF] inline-flex items-center gap-1 truncate">
                <Monitor className="h-3 w-3 shrink-0" />
                <span>Screen Help · Ctrl+Shift+K</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowAssistCard(false);
                  clearLastScreenAssist();
                }}
                className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0"
                title="Close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-1.5 flex items-center gap-1">
              {(
                [
                  { mode: 'explain', label: 'ব্যাখ্যা/সমাধান' },
                  { mode: 'fix_error', label: 'Fix Error' },
                  { mode: 'translate', label: 'Translate' },
                ] as const
              ).map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  disabled={isScreenAssisting}
                  onClick={() => triggerFloatingScreenMode(item.mode)}
                  className="flex-1 rounded border border-[#343B48] bg-[#222630] px-1.5 py-0.5 text-[10px] font-medium text-[#E8F0FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="mt-1.5 rounded border border-[#2C3340] bg-[#111318] p-2 max-h-32 overflow-y-auto leading-relaxed text-[#E8F0FF]/95 select-text">
              {isScreenAssisting ? (
                <span className="inline-flex items-center gap-1 text-[#929DAD]">
                  <Sparkles className="h-3 w-3 text-[#5BA2FF] animate-pulse" />
                  স্ক্রিন দেখে ব্যাখ্যা করছি...
                </span>
              ) : (
                <p className="whitespace-pre-wrap">
                  {activeScreenCard?.ok ? activeScreenCard.answer : activeScreenCard?.error}
                </p>
              )}
            </div>

            {!isScreenAssisting && activeScreenCard?.ok && (
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void copyClipboardResult(activeScreenCard.answer).then(() => {
                      setCopiedCardType('screen');
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#343B48] bg-[#222630] px-2 py-0.5 text-[10px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer"
                >
                  {copiedCardType === 'screen' ? (
                    <>
                      <Check className="h-2.5 w-2.5 text-[#42C98A]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-2.5 w-2.5 text-[#5BA2FF]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const summary = activeScreenCard.answer.slice(0, 260);
                    const prompt = `এই স্ক্রিন ব্যাখ্যার ওপর ভিত্তি করে আমার সাথে চালিয়ে কথা বলো: ${summary}`;
                    setShowAssistCard(false);
                    if (mode === 'electron-window') {
                      if (window.kitsuDesktop?.openMainChatWithPrompt) {
                        window.kitsuDesktop.openMainChatWithPrompt(prompt);
                      } else {
                        window.kitsuDesktop?.openMainChat?.();
                      }
                    } else {
                      launchChatWithPrompt(prompt);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded bg-[#368BFF] px-2 py-0.5 text-[10px] font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                >
                  <MessageSquare className="h-2.5 w-2.5" />
                  <span>Chat</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Interactive Drag-and-Drop Recycle Bin Confirmation Card */}
        {showingTrashCard && pendingTrashDrop && !isDragging && (
          <div
            data-kitsu-interactive-bubble="true"
            data-kitsu-ignore-copy="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-1/2 -translate-x-1/2 w-[268px] rounded-xl border border-[#368BFF]/65 bg-[#161A22]/96 p-2.5 text-[11px] text-[#E8F0FF] shadow-xl ${bubblePlacementClass}`}
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#2C3340]">
              <span className="font-semibold text-[#5BA2FF] inline-flex items-center gap-1.5 truncate">
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Recycle Bin-এ পাঠাবো?</span>
              </span>
              <button
                type="button"
                disabled={isRecyclingTrash}
                onClick={() => setPendingTrashDrop(null)}
                className="text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer shrink-0 disabled:opacity-50"
                title="Close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {pendingTrashDrop.error && (
              <p className="mt-1.5 text-[10px] text-[#F06D78] leading-snug">
                {pendingTrashDrop.error}
              </p>
            )}

            <div className="mt-1.5 space-y-1 max-h-28 overflow-y-auto">
              {pendingTrashDrop.items.map((item) => (
                <div
                  key={item.path}
                  className="rounded border border-[#2C3340] bg-[#111318] px-2 py-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[#E8F0FF]">{item.name}</span>
                    <span className="shrink-0 font-mono text-[10px] text-[#929DAD] tabular-nums">
                      {item.sizeFormatted}
                    </span>
                  </div>
                  {!item.allowed && item.reasonBangla && (
                    <p className="mt-0.5 text-[10px] leading-snug text-[#F06D78]">
                      {item.reasonBangla}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {pendingTrashDrop.source === 'web-preview' ? (
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#929DAD]">
                  Desktop অ্যাপে সরাসরি ট্র্যাশ করা যায়।
                </span>
                <button
                  type="button"
                  onClick={() => setPendingTrashDrop(null)}
                  className="rounded border border-[#343B48] bg-[#222630] px-2 py-0.5 text-[10px] font-medium text-[#E8F0FF] hover:border-[#368BFF] cursor-pointer whitespace-nowrap shrink-0"
                >
                  বন্ধ করো
                </button>
              </div>
            ) : (
              <div className="mt-2 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={isRecyclingTrash}
                  onClick={() => setPendingTrashDrop(null)}
                  className="rounded border border-[#343B48] bg-[#222630] px-2.5 py-1 text-[10px] font-medium text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  বাতিল
                </button>
                {pendingTrashDrop.allowedPaths.length > 0 && (
                  <button
                    type="button"
                    disabled={isRecyclingTrash}
                    onClick={() => void handleConfirmDroppedTrash()}
                    className="inline-flex items-center gap-1 rounded bg-[#D94F5C] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#E75E6B] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Trash2 className="h-2.5 w-2.5 shrink-0" />
                    <span>
                      {isRecyclingTrash
                        ? 'পাঠাচ্ছি...'
                        : `Recycle Bin-এ পাঠাও (${pendingTrashDrop.allowedPaths.length})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Global Permission Approval Card (Electron Companion Window) */}
        {mode === 'electron-window' && !isDragging && (
          <GlobalPcConfirmModal
            variant="companion"
            onOpenCursorBar={(detail) => {
              setCursorHudPrefill(detail);
              setCursorHudOpen(true);
            }}
          />
        )}

        {/* Global Cursor Command HUD (Electron Companion Window) */}
        {mode === 'electron-window' && !showingConfirmCard && !isDragging && (
          <CursorHudOverlay
            embedded
            open={cursorHudOpen}
            prefill={cursorHudPrefill}
            onUndoVisibleChange={setCursorUndoVisible}
            onClose={() => {
              setCursorHudOpen(false);
              setCursorHudPrefill(null);
            }}
          />
        )}

        {/* Interactive Proactive Check-In Bubble */}
        {!showingConfirmCard && !showingCursorCard && !showingScreenCard && !showingClipboardCard && !showingTrashCard && proactiveCheckIn && !isDragging && (
          <div
            data-kitsu-interactive-bubble="true"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-1/2 -translate-x-1/2 w-[212px] rounded-xl border border-[#368BFF]/55 bg-[#161A22]/96 p-2.5 text-[11px] text-[#E8F0FF] shadow-xl ${bubblePlacementClass}`}
          >
            <div className="flex items-start justify-between gap-1.5">
              <p className="leading-relaxed text-[#E8F0FF]">{proactiveCheckIn.message}</p>
              <button
                type="button"
                onClick={dismissProactiveCheckIn}
                className="text-[#929DAD] hover:text-[#E8F0FF] shrink-0 cursor-pointer"
                title="Dismiss"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {proactiveCheckIn.actions.map((act, idx) => (
                <button
                  key={`${proactiveCheckIn.id}-${idx}`}
                  type="button"
                  onClick={() => handleProactiveAction(act)}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                    act.kind === 'dismiss'
                      ? 'border border-[#343B48] bg-[#222630] text-[#929DAD] hover:text-[#E8F0FF]'
                      : 'bg-[#368BFF] text-[#E8F0FF] hover:bg-[#5BA2FF]'
                  }`}
                >
                  {act.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Lightweight Transient Speech Bubble */}
        {!hasVisibleInteractiveCard && (isDragFileOver || bubbleText) && (
          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-lg border border-[#368BFF]/50 bg-[#161A22]/95 px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] shadow-lg ${
              (isDragFileOver ? 'এখানে ছাড়ো—Recycle Bin-এ নেব!' : bubbleText || '').length > 22
                ? 'w-max max-w-[236px] whitespace-normal text-center leading-snug'
                : 'max-w-[236px] whitespace-nowrap'
            } ${bubblePlacementClass}`}
          >
            {isDragFileOver ? 'এখানে ছাড়ো—Recycle Bin-এ নেব!' : bubbleText}
          </div>
        )}

        <KitsuCharacter
          emotion={
            isDragFileOver
              ? 'excited'
              : isScreenAssisting
                ? 'thinking'
                : !isDragging &&
                    !isSpeaking &&
                    !isLiveVoiceActive &&
                    emotion === 'neutral' &&
                    autonomousState.activity !== 'idle'
                  ? autonomousState.emotion
                  : emotion
          }
          preferences={characterPrefs}
          isSpeaking={isSpeaking}
          isListening={isLiveVoiceActive}
          mouthLevel={mouthLevel}
          sizePx={liveSize}
          gazeOffset={activeGazeOffset}
          externalTilt={dragTilt}
          cursorPlayHeat={activeCursorPlayHeat}
          curiosityTilt={activeCuriosityTilt}
          isPerched={isFoxPerched}
          dragTrashState={effectiveTrashAnim}
          audioBeat={isSpeaking || isLiveVoiceActive || isDragging ? null : audioBeatState}
          autonomousActivity={
            !isDragging && !isSpeaking && !isLiveVoiceActive && !isScreenAssisting && emotion === 'neutral'
              ? autonomousState.activity
              : 'idle'
          }
          activityFacing={autonomousState.facing}
          isDragging={isDragging}
          particleBurst={particleBurst}
          particleBurstKey={particleBurstKey}
          bondLevel={companionMood?.bondLevel}
          moodKind={companionMood?.mood}
          aiActivityState={isScreenAssisting ? 'tool_running' : 'idle'}
          onInteractZone={handleZoneClick}
          onPetZone={handlePetZone}
          onInteractDoubleClick={handleDoubleClick}
          className={isDragging ? 'cursor-grabbing' : 'cursor-grab'}
        />

        {mode === 'overlay' && !isDragging && (
          <div className="mt-1 flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              data-kitsu-interactive-bubble="true"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => void triggerFloatingScreenHelp()}
              disabled={isScreenAssisting}
              className="inline-flex items-center gap-1 rounded bg-[#191D25]/95 border border-[#368BFF]/50 px-2 py-0.5 text-[10px] font-medium text-[#E8F0FF] hover:bg-[#263C5B] cursor-pointer"
              title="Help with current screen"
            >
              <Monitor className="h-2.5 w-2.5 text-[#5BA2FF]" />
              <span>{isScreenAssisting ? 'Reading...' : 'Screen Help'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Right-Click Context Menu (Web Overlay fallback; Electron uses native OS Menu popup) */}
      {contextMenu && (
        <div
          data-kitsu-context-menu="true"
          className="fixed z-50 w-48 rounded-lg border border-[#2C3340] bg-[#161A22] py-1.5 shadow-xl text-xs text-[#E8F0FF]"
          style={{
            left: Math.max(12, Math.min(contextMenu.x, window.innerWidth - 204)),
            top: Math.max(12, Math.min(contextMenu.y, window.innerHeight - 260)),
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              handleDoubleClick();
            }}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
          >
            <span>Open Main App</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              notifyUserInteraction();
              if (isLiveVoiceActive) {
                endLiveConversation();
                showBubble('Live Voice off', 1800);
              } else {
                showBubble('Live Voice চালু হচ্ছে...', 2200);
                void startLiveConversation();
              }
            }}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
          >
            <span>Live Voice</span>
            <span className={isLiveVoiceActive ? 'text-[#42C98A]' : 'text-[#929DAD]'}>
              {isLiveVoiceActive ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              void triggerFloatingScreenHelp();
            }}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
          >
            <span>Help with Screen</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              void recordMoodInteraction('cheer').then((res) => {
                const rx = res?.reaction;
                setEmotion(rx?.emotion || 'happy', { durationMs: 3400 });
                triggerBurst(rx?.burst && rx.burst !== 'none' ? rx.burst : 'hearts');
                showBubble(rx?.bubbleText || 'হাহা, ধন্যবাদ~', 3200);
              });
            }}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
          >
            <span>Cheer Up Kitsu</span>
          </button>

          {mode === 'overlay' && (
            <>
              <button
                type="button"
                onClick={toggleOverlayPerch}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
              >
                <span>Sit on Top Edge</span>
                <span className={isFoxPerched ? 'text-[#42C98A]' : 'text-[#929DAD]'}>
                  {isFoxPerched ? 'On' : 'Off'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = (characterPrefs.cursor_play_enabled ?? 1) === 1 ? 0 : 1;
                  void updateCharacterPrefs({ cursor_play_enabled: next });
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
              >
                <span>Follow Cursor</span>
                <span
                  className={(characterPrefs.cursor_play_enabled ?? 1) === 1 ? 'text-[#42C98A]' : 'text-[#929DAD]'}
                >
                  {(characterPrefs.cursor_play_enabled ?? 1) === 1 ? 'On' : 'Off'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = (characterPrefs.audio_vibe_sync_enabled ?? 1) === 1 ? 0 : 1;
                  void updateCharacterPrefs({ audio_vibe_sync_enabled: next });
                  setContextMenu(null);
                }}
                className="flex w-full items-center justify-between px-3.5 py-2 text-left hover:bg-[#263C5B] cursor-pointer"
              >
                <span>Audio Beat Vibe</span>
                <span
                  className={(characterPrefs.audio_vibe_sync_enabled ?? 1) === 1 ? 'text-[#42C98A]' : 'text-[#929DAD]'}
                >
                  {(characterPrefs.audio_vibe_sync_enabled ?? 1) === 1 ? 'On' : 'Off'}
                </span>
              </button>
            </>
          )}

          <div className="my-1 border-t border-[#343B48]" />

          <div className="px-3.5 py-1 text-[10px] text-[#929DAD]">Companion Size</div>
          <div className="flex items-center gap-1 px-3 py-1">
            {[
              { label: 'S', val: 130 },
              { label: 'M', val: 180 },
              { label: 'L', val: 230 },
            ].map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => applyPresetSize(s.val)}
                className={`flex-1 rounded py-1 text-center border cursor-pointer ${
                  liveSize === s.val
                    ? 'border-[#368BFF] bg-[#263C5B] text-[#E8F0FF]'
                    : 'border-[#343B48] bg-[#222630] text-[#929DAD]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="my-1 border-t border-[#343B48]" />

          <button
            type="button"
            onClick={() => {
              setContextMenu(null);
              if (mode === 'electron-window') {
                window.kitsuDesktop?.hideCompanion?.();
              } else {
                setFloatingOverlayOpen(false);
              }
            }}
            className="flex w-full items-center justify-between px-3.5 py-2 text-left text-[#929DAD] hover:bg-[#222630] hover:text-[#E8F0FF] cursor-pointer"
          >
            <span>Hide Kitsu</span>
          </button>

          {mode === 'electron-window' && (
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                window.kitsuDesktop?.quitApp?.();
              }}
              className="flex w-full items-center justify-between px-3.5 py-2 text-left text-[#F06D78] hover:bg-[#222630] cursor-pointer"
            >
              <span>Exit Kitsu</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
