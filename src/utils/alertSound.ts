let sharedChimeCtx: AudioContext | null = null;

function getChimeAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedChimeCtx || sharedChimeCtx.state === 'closed') {
    sharedChimeCtx = new AudioCtx();
  }
  return sharedChimeCtx;
}

export function unlockTimerAudio(): void {
  const ctx = getChimeAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

/**
 * Plays a gentle 3-note harmonic chime using the Web Audio API.
 * Safe in Electron and iframe sandboxes with zero external asset dependencies.
 */
export function playTimerAlertChime(): void {
  const ctx = getChimeAudioContext();
  if (!ctx) return;

  const scheduleNotes = () => {
    const now = ctx.currentTime;
    // Pleasant ascending C5 -> E5 -> G5 -> C6 soft bell chime
    const notes = [
      { freq: 523.25, start: 0, duration: 0.28, gain: 0.14 },
      { freq: 659.25, start: 0.16, duration: 0.28, gain: 0.14 },
      { freq: 783.99, start: 0.32, duration: 0.34, gain: 0.15 },
      { freq: 1046.5, start: 0.5, duration: 0.55, gain: 0.16 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gainNode.gain.setValueAtTime(0.0001, now + note.start);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.025);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  };

  if (ctx.state === 'suspended') {
    void ctx.resume().then(scheduleNotes).catch(() => {});
  } else {
    scheduleNotes();
  }
}

export function formatCountdownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatStopwatchClock(totalMs: number): string {
  const safe = Math.max(0, Math.floor(totalMs));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}
