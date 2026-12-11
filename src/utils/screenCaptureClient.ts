/**
 * Client-side single-frame browser screen capture helper.
 * Prompts the user explicitly via getDisplayMedia, grabs 1 scaled JPEG frame (<= 1440px),
 * and immediately stops all MediaStream tracks so there is zero background recording.
 */
export async function captureBrowserScreenFrame(): Promise<{
  ok: boolean;
  imageBase64?: string;
  mimeType?: 'image/jpeg' | 'image/png';
  windowHint?: string;
  cancelled?: boolean;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    return {
      ok: false,
      error: 'এই ব্রাউজারে স্ক্রিন ক্যাপচার সাপোর্ট নেই।',
    };
  }

  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: 1, max: 5 },
      },
      audio: false,
    });

    const track = stream.getVideoTracks()[0];
    if (!track) {
      return { ok: false, error: 'কোনো স্ক্রিন ভিডিও ট্র্যাক পাওয়া যায়নি।' };
    }

    const trackLabel = track.label || undefined;

    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Screen capture timed out.')), 5000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        void video.play().then(resolve).catch(resolve);
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Failed to load captured frame.'));
      };
    });

    // Wait a single animation frame so the video frame is painted cleanly
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

    const srcWidth = video.videoWidth || 1280;
    const srcHeight = video.videoHeight || 720;
    const maxEdge = 1440;
    const scale = Math.min(1, maxEdge / Math.max(srcWidth, srcHeight));
    const targetW = Math.max(320, Math.round(srcWidth * scale));
    const targetH = Math.max(200, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, error: 'Canvas context তৈরি করা যায়নি।' };
    }

    ctx.drawImage(video, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    return {
      ok: true,
      imageBase64: base64,
      mimeType: 'image/jpeg',
      windowHint: trackLabel,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return {
        ok: false,
        cancelled: true,
        error: 'স্ক্রিন শেয়ার অনুমতি বাতিল করা হয়েছে।',
      };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'ব্রাউজার থেকে স্ক্রিন ক্যাপচার করা যায়নি।',
    };
  } finally {
    if (stream) {
      for (const t of stream.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
    }
  }
}
