import { useCallback, useEffect, useRef, useState } from 'react';
import { KitsuCharacter } from './KitsuCharacter';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

interface FloatingCompanionProps {
  mode: 'overlay' | 'electron-window';
}

const MIN_FLOATING_SIZE = 80;
const MAX_FLOATING_SIZE = 340;
const VIEWPORT_PADDING = 12;

const QUICK_REACTION_EMOTIONS: KitsuEmotion[] = ['happy', 'excited', 'caring', 'shy', 'surprised'];
const REACTION_LINES: Record<KitsuEmotion, string> = {
  neutral: 'I am right here!',
  happy: 'Hehe, hi!',
  excited: 'Yay! Ready to help!',
  caring: 'Take a quick breather too~',
  shy: 'Eep, that tickles!',
  surprised: 'Whoa! What is up?',
  thinking: 'Hmm, let me think...',
  sleepy: 'Zzz... sleepy fox...',
  sad: 'Aww, need a hug?',
  angry: 'Hey! Too many pokes!',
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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef(pos);
  const liveSizeRef = useRef(liveSize);
  const bubbleTimerRef = useRef<number | null>(null);
  const wheelSaveTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef(0);
  const clickTimestampsRef = useRef<number[]>([]);
  const petTrackerRef = useRef<{ lastX: number; reversals: number; lastDir: number; lastPetAt: number }>({
    lastX: 0,
    reversals: 0,
    lastDir: 0,
    lastPetAt: 0,
  });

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

  const showBubble = useCallback((text: string, ms = 2200) => {
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    setBubbleText(text);
    bubbleTimerRef.current = window.setTimeout(() => {
      setBubbleText(null);
    }, ms);
  }, []);

  useEffect(() => {
    return () => {
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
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

  // Sync position from persisted prefs when floating_x / floating_y change externally (never mid-drag)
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

  // Keep companion inside viewport when size changes or window resizes (without resetting position)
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

  // Window-level drag tracking so fast movement, SVG children, or iframes never drop drag state
  useEffect(() => {
    if (mode !== 'overlay') return;

    const onWindowPointerMove = (e: PointerEvent) => {
      const drag = draggingRef.current;
      if (!drag.active) return;
      if (drag.pointerId !== null && e.pointerId !== drag.pointerId) return;

      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const vx = e.clientX - drag.lastX;
      drag.lastX = e.clientX;

      if (!drag.moved && Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        setContextMenu(null);
        setIsDragging(true);
        setEmotion('surprised', { persistent: true });
        showBubble('Wheee~!', 1400);
      }

      if (!drag.moved) return;

      setDragTilt(Math.max(-16, Math.min(16, vx * 1.15)));
      const next = clampPosToViewport(
        drag.originX + dx,
        drag.originY + dy,
        liveSizeRef.current
      );
      posRef.current = next;
      setPos(next);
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
        const finalPos = posRef.current;
        void updateCharacterPrefs({
          floating_x: Math.round(finalPos.x),
          floating_y: Math.round(finalPos.y),
        });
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

  // Non-passive wheel listener so scrolling on Kitsu smoothly resizes without scrolling the page behind it
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-kitsu-context-menu]')) return;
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

      if (mode === 'overlay') {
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
    if (mode !== 'overlay') return;
    if ((e.target as HTMLElement | null)?.closest('[data-kitsu-context-menu]')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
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

    try {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    } catch {
      // Window-level listeners still handle dragging cleanly if capture is unavailable
    }
  };

  const handlePointerMoveHover = (e: React.PointerEvent) => {
    // Detect gentle head petting while hovering over upper half of Kitsu
    if (draggingRef.current.active || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (relY > 0.1 && relY < 0.55) {
      const diff = e.clientX - petTrackerRef.current.lastX;
      if (Math.abs(diff) > 5) {
        const dir = diff > 0 ? 1 : -1;
        if (petTrackerRef.current.lastDir !== 0 && dir !== petTrackerRef.current.lastDir) {
          petTrackerRef.current.reversals += 1;
        }
        petTrackerRef.current.lastDir = dir;
        petTrackerRef.current.lastX = e.clientX;
        const now = Date.now();
        if (petTrackerRef.current.reversals >= 3 && now - petTrackerRef.current.lastPetAt > 2500) {
          petTrackerRef.current.reversals = 0;
          petTrackerRef.current.lastPetAt = now;
          setEmotion('caring', { durationMs: 3600 });
          showBubble('Purr~ that feels cozy!');
        }
      }
    }
  };

  const handleHoverWake = () => {
    notifyUserInteraction();
    if (emotion === 'sleepy' || autonomousState.activity === 'nap') {
      setEmotion('surprised', { durationMs: 2200 });
      showBubble('Oh! I am awake!');
    }
  };

  const handleClick = () => {
    notifyUserInteraction();
    if (draggingRef.current.moved || Date.now() < suppressClickUntilRef.current) return;

    const now = Date.now();
    clickTimestampsRef.current = clickTimestampsRef.current.filter((t) => now - t < 1300);
    clickTimestampsRef.current.push(now);

    if (clickTimestampsRef.current.length >= 4) {
      clickTimestampsRef.current = [];
      setEmotion('angry', { durationMs: 2800 });
      showBubble(REACTION_LINES.angry);
      return;
    }

    const nextEm = QUICK_REACTION_EMOTIONS[reactionIndex % QUICK_REACTION_EMOTIONS.length];
    setReactionIndex((i) => i + 1);
    setEmotion(nextEm, { durationMs: 3200 });
    showBubble(REACTION_LINES[nextEm]);
  };

  const handleDoubleClick = () => {
    if (draggingRef.current.moved || Date.now() < suppressClickUntilRef.current) return;
    if (mode === 'electron-window' && window.kitsuDesktop?.openMainWindow) {
      window.kitsuDesktop.openMainWindow();
    } else {
      setPage('chats');
      showBubble('Opening chat!');
    }
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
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
    if (mode === 'overlay') {
      const clamped = clampPosToViewport(posRef.current.x, posRef.current.y, safe);
      posRef.current = clamped;
      setPos(clamped);
    }
    void updateCharacterPrefs({ floating_size: safe });
    showBubble(`Size: ${safe}px`, 1100);
    setContextMenu(null);
  };

  return (
    <div
      ref={containerRef}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className={
        mode === 'electron-window'
          ? 'flex h-screen w-screen items-center justify-center bg-transparent select-none'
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
              // @ts-expect-error Electron CSS drag region
              WebkitAppRegion: 'drag',
              touchAction: 'none',
            }
      }
      onMouseEnter={handleHoverWake}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMoveHover}
      onContextMenu={handleContextMenu}
    >
      <div
        className="relative group"
        style={
          mode === 'electron-window'
            ? {
                // @ts-expect-error Allow clicking character inside drag window
                WebkitAppRegion: 'no-drag',
              }
            : undefined
        }
      >
        {bubbleText && (
          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-[#368BFF]/50 bg-[#161A22]/95 px-2.5 py-1 text-[11px] font-medium text-[#E8F0FF] shadow-lg ${
              mode === 'overlay' && pos.y < 52 ? 'top-full mt-1.5' : '-top-8'
            }`}
          >
            {bubbleText}
          </div>
        )}

        <KitsuCharacter
          emotion={
            !isDragging &&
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
            !isDragging && !isSpeaking && !isLiveVoiceActive && emotion === 'neutral'
              ? autonomousState.activity
              : 'idle'
          }
          activityFacing={autonomousState.facing}
          isDragging={isDragging}
          onInteractClick={handleClick}
          onInteractDoubleClick={handleDoubleClick}
          className={mode === 'overlay' ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''}
        />

        {mode === 'overlay' && !isDragging && (
          <div className="pointer-events-none mt-1 text-center opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="rounded bg-[#191D25]/90 border border-[#343B48] px-2 py-0.5 text-[10px] text-[#929DAD]">
              Drag · Scroll Resize · Double-click Chat
            </span>
          </div>
        )}
      </div>

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          data-kitsu-context-menu="true"
          className="fixed z-50 w-48 rounded-lg border border-[#2C3340] bg-[#161A22] py-1.5 shadow-xl text-xs text-[#E8F0FF]"
          style={{
            left: Math.max(12, Math.min(contextMenu.x, window.innerWidth - 204)),
            top: Math.max(12, Math.min(contextMenu.y, window.innerHeight - 230)),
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
              setEmotion('happy', { durationMs: 3000 });
              showBubble(REACTION_LINES.happy);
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
