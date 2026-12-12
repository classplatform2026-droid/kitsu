import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  ClipboardList,
  MessageSquare,
  Monitor,
  Sparkles,
  X,
} from 'lucide-react';
import {
  KitsuCharacter,
  type KitsuParticleBurst,
  type KitsuPetZone,
} from './KitsuCharacter';
import { useKitsu } from '../../store/KitsuContext';
import { buildLiveContextReaction } from '../../utils/liveReactionHelper';
import type {
  ClipboardAssistMode,
  KitsuEmotion,
  ScreenAssistMode,
} from '../../types/kitsu';

interface FloatingCompanionProps {
  mode: 'overlay' | 'electron-window';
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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef(pos);
  const liveSizeRef = useRef(liveSize);
  const bubbleTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const wheelSaveTimerRef = useRef<number | null>(null);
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

  // Sensitive real-time cursor eye tracking across the viewport
  useEffect(() => {
    const onGlobalPointerMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height * 0.44;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const strength = Math.min(1, dist / 260);
      setGazeOffset({
        x: Number(((dx / dist) * 3.2 * strength).toFixed(2)),
        y: Number(((dy / dist) * 2.4 * strength).toFixed(2)),
      });
    };
    window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onGlobalPointerMove);
  }, []);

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
        void updateCharacterPrefs({ floating_size: liveSizeRef.current });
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
  };

  const handleDoubleClick = () => {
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

  const showingScreenCard = (activeCardKind === 'screen' && hasScreenCard) || (!hasClipboardCard && hasScreenCard);
  const showingClipboardCard = !showingScreenCard && hasClipboardCard;
  const hasAnyInteractiveCard = showingScreenCard || showingClipboardCard || Boolean(proactiveCheckIn);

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

  return (
    <div
      ref={containerRef}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className={
        mode === 'electron-window'
          ? `flex h-screen w-screen flex-col items-center justify-end pb-3.5 bg-transparent select-none overflow-hidden ${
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

        {/* Interactive Proactive Check-In Bubble */}
        {!showingScreenCard && !showingClipboardCard && proactiveCheckIn && !isDragging && (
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
        {!showingScreenCard && !showingClipboardCard && !proactiveCheckIn && bubbleText && (
          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-lg border border-[#368BFF]/50 bg-[#161A22]/95 px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] shadow-lg ${
              bubbleText.length > 34
                ? 'w-[228px] whitespace-normal text-center leading-snug'
                : 'whitespace-nowrap'
            } ${bubblePlacementClass}`}
          >
            {bubbleText}
          </div>
        )}

        <KitsuCharacter
          emotion={
            isScreenAssisting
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
          gazeOffset={gazeOffset}
          externalTilt={dragTilt}
          autonomousActivity={
            !isDragging && !isSpeaking && !isLiveVoiceActive && !isScreenAssisting && emotion === 'neutral'
              ? autonomousState.activity
              : 'idle'
          }
          activityFacing={autonomousState.facing}
          isDragging={isDragging}
          particleBurst={particleBurst}
          particleBurstKey={particleBurstKey}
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
