import { useEffect, useRef, useState } from 'react';
import { KitsuCharacter } from './KitsuCharacter';
import { useKitsu } from '../../store/KitsuContext';
import type { KitsuEmotion } from '../../types/kitsu';

interface FloatingCompanionProps {
  mode: 'overlay' | 'electron-window';
}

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

  const [pos, setPos] = useState({
    x: characterPrefs.floating_x || 40,
    y: characterPrefs.floating_y || 40,
  });
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [reactionIndex, setReactionIndex] = useState(0);
  const [gazeOffset, setGazeOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragTilt, setDragTilt] = useState(0);
  const [bubbleText, setBubbleText] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const wheelSaveTimerRef = useRef<number | null>(null);
  const clickTimestampsRef = useRef<number[]>([]);
  const petTrackerRef = useRef<{ lastX: number; reversals: number; lastDir: number; lastPetAt: number }>({
    lastX: 0,
    reversals: 0,
    lastDir: 0,
    lastPetAt: 0,
  });

  const draggingRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lastX: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, lastX: 0, originX: 0, originY: 0, moved: false });

  const showBubble = (text: string, ms = 2200) => {
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    setBubbleText(text);
    bubbleTimerRef.current = window.setTimeout(() => {
      setBubbleText(null);
    }, ms);
  };

  useEffect(() => {
    return () => {
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
      if (wheelSaveTimerRef.current) window.clearTimeout(wheelSaveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (mode !== 'overlay') return;
    const clampToViewport = () => {
      const sz = characterPrefs.floating_size || 180;
      setPos((prev) => ({
        x: Math.max(16, Math.min(window.innerWidth - sz - 16, prev.x)),
        y: Math.max(16, Math.min(window.innerHeight - sz - 16, prev.y)),
      }));
    };
    setPos({
      x: Math.max(16, Math.min(window.innerWidth - 220, characterPrefs.floating_x || 40)),
      y: Math.max(16, Math.min(window.innerHeight - 240, characterPrefs.floating_y || 40)),
    });
    window.addEventListener('resize', clampToViewport);
    return () => window.removeEventListener('resize', clampToViewport);
  }, [characterPrefs.floating_x, characterPrefs.floating_y, characterPrefs.floating_size, mode]);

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

  const handlePointerDown = (e: React.PointerEvent) => {
    notifyUserInteraction();
    if (e.button !== 0 || mode !== 'overlay') return;
    draggingRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    // Detect gentle head petting while hovering over upper half of Kitsu
    if (!draggingRef.current.active && containerRef.current) {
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
      return;
    }

    if (!draggingRef.current.active || mode !== 'overlay') return;
    const dx = e.clientX - draggingRef.current.startX;
    const dy = e.clientY - draggingRef.current.startY;
    const vx = e.clientX - draggingRef.current.lastX;
    draggingRef.current.lastX = e.clientX;

    if (!draggingRef.current.moved && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) {
      draggingRef.current.moved = true;
      setIsDragging(true);
      setEmotion('surprised', { persistent: true });
      showBubble('Wheee~!', 1400);
    }

    if (draggingRef.current.moved) {
      setDragTilt(Math.max(-16, Math.min(16, vx * 1.15)));
    }

    const sz = characterPrefs.floating_size || 180;
    const maxX = Math.max(16, window.innerWidth - sz - 16);
    const maxY = Math.max(16, window.innerHeight - sz - 16);
    setPos({
      x: Math.max(16, Math.min(maxX, draggingRef.current.originX + dx)),
      y: Math.max(16, Math.min(maxY, draggingRef.current.originY + dy)),
    });
  };

  const handlePointerUp = () => {
    if (!draggingRef.current.active || mode !== 'overlay') return;
    const wasMoved = draggingRef.current.moved;
    draggingRef.current.active = false;
    setIsDragging(false);
    setDragTilt(0);
    if (wasMoved) {
      setEmotion('happy', { durationMs: 2400 });
      void updateCharacterPrefs({ floating_x: Math.round(pos.x), floating_y: Math.round(pos.y) });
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
    if (draggingRef.current.moved) return;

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
    if (mode === 'electron-window' && window.kitsuDesktop?.openMainWindow) {
      window.kitsuDesktop.openMainWindow();
    } else {
      setPage('chats');
      showBubble('Opening chat!');
    }
  };

  const handleWheelResize = (e: React.WheelEvent) => {
    if (mode !== 'overlay') return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 12 : -12;
    const nextSize = Math.max(110, Math.min(280, (characterPrefs.floating_size || 180) + delta));
    if (nextSize === characterPrefs.floating_size) return;
    if (wheelSaveTimerRef.current) window.clearTimeout(wheelSaveTimerRef.current);
    wheelSaveTimerRef.current = window.setTimeout(() => {
      void updateCharacterPrefs({ floating_size: nextSize });
    }, 140);
    showBubble(`Size: ${nextSize}px`, 1100);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const size = characterPrefs.floating_size || 180;

  return (
    <div
      ref={containerRef}
      className={
        mode === 'electron-window'
          ? 'flex h-screen w-screen items-center justify-center bg-transparent select-none'
          : 'fixed z-50 select-none'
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
            }
      }
      onMouseEnter={handleHoverWake}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheelResize}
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
          sizePx={size}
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
          className="fixed z-50 w-48 rounded-lg border border-[#2C3340] bg-[#161A22] py-1.5 shadow-xl text-xs text-[#E8F0FF]"
          style={{
            left: Math.max(12, Math.min(contextMenu.x, window.innerWidth - 204)),
            top: Math.max(12, Math.min(contextMenu.y, window.innerHeight - 230)),
          }}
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
                onClick={() => {
                  void updateCharacterPrefs({ floating_size: s.val });
                  setContextMenu(null);
                }}
                className={`flex-1 rounded py-1 text-center border cursor-pointer ${
                  size === s.val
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
