import { Menu, Tray, nativeImage } from 'electron';

function createTrayIconDataUrl(): string {
  // Minimal 16x16 orange & electric-blue fox emblem BMP/SVG data URL for tray
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="8" fill="#191D25"/>
    <path d="M7 10 L11 4 L15 10 Z" fill="#F58B4C"/>
    <path d="M25 10 L21 4 L17 10 Z" fill="#F58B4C"/>
    <circle cx="16" cy="17" r="8" fill="#F58B4C"/>
    <path d="M10 18 Q16 25 22 18 Q19 23 16 23 Q13 23 10 18 Z" fill="#FFF7EB"/>
    <circle cx="13" cy="16" r="1.5" fill="#28160C"/>
    <circle cx="19" cy="16" r="1.5" fill="#28160C"/>
    <circle cx="16" cy="24" r="2" fill="#FBBF24"/>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

export function createSystemTray(params: {
  onOpenMain: () => void;
  onToggleCompanion: () => void;
  onQuit: () => void;
}): Tray {
  const icon = nativeImage.createFromDataURL(createTrayIconDataUrl());
  const tray = new Tray(icon.resize({ width: 16, height: 16 }));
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
