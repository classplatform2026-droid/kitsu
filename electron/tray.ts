import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Menu, Tray, app, nativeImage } from 'electron';
import type { NativeImage } from 'electron';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createFallbackPngIcon(size = 16): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (dist <= size * 0.45) {
        r = 245;
        g = 139;
        b = 76;
        a = 255;
      }
      if (y > size * 0.56 && dist <= size * 0.34) {
        r = 255;
        g = 247;
        b = 235;
        a = 255;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function resolveAppIconImage(): NativeImage {
  const appPath = (() => {
    try {
      return app.getAppPath();
    } catch {
      return process.cwd();
    }
  })();

  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'dist', 'pwa-512x512.png'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'dist', 'pwa-192x192.png'),
    path.join(appPath, 'dist', 'pwa-512x512.png'),
    path.join(appPath, 'dist', 'pwa-192x192.png'),
    path.join(appPath, 'assets', 'icon.png'),
    path.join(appPath, 'public', 'pwa-192x192.png'),
    path.resolve(process.cwd(), 'dist', 'pwa-192x192.png'),
    path.resolve(process.cwd(), 'assets', 'icon.png'),
    path.resolve(process.cwd(), 'public', 'pwa-192x192.png'),
  ].filter(Boolean);

  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const img = nativeImage.createFromPath(file);
        if (!img.isEmpty()) return img;
      }
    } catch {
      // try next candidate
    }
  }

  return nativeImage.createFromBuffer(createFallbackPngIcon(32));
}

export function createSystemTray(params: {
  onOpenMain: () => void;
  onToggleCompanion: () => void;
  onQuit: () => void;
}): Tray {
  const baseIcon = resolveAppIconImage();
  const trayIcon = baseIcon.resize({ width: 16, height: 16 });
  const tray = new Tray(trayIcon.isEmpty() ? nativeImage.createFromBuffer(createFallbackPngIcon(16)) : trayIcon);
  tray.setToolTip('Kitsu Desktop Assistant');

  const menu = Menu.buildFromTemplate([
    { label: 'Open Kitsu Main Window', click: params.onOpenMain },
    { label: 'Show / Hide Floating Kitsu', click: params.onToggleCompanion },
    { type: 'separator' },
    { label: 'Exit Kitsu', click: params.onQuit },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', params.onOpenMain);
  return tray;
}
