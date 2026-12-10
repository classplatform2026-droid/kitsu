# Kitsu Desktop Assistant

Kitsu is a local-first, emotionally expressive anime fox AI desktop companion built with React, TypeScript, Express, SQLite (`node:sqlite`), and Electron for Windows 10 and Windows 11.

## Features

- **100% Programmatic SVG Character (`KitsuCharacter`)**: Separately animated head, eyes, eyebrows, mouth, ears, body, paws, single fluffy tail, red scarf, and golden bell with 10 expressions (`neutral`, `happy`, `excited`, `sad`, `angry`, `shy`, `sleepy`, `thinking`, `surprised`, `caring`).
- **Floating Desktop Companion**: Transparent, frameless, always-on-top floating character window (in Electron) and interactive draggable overlay (in web mode) with click/double-click reactions, right-click context menu, size scaling, and persistent position.
- **Multi-Provider AI Engine**: Built-in server-side Google Gemini (`@google/genai`), plus configurable OpenAI, Anthropic Claude, Ollama (local), and custom OpenAI-compatible endpoints with encrypted third-party key storage and streaming SSE responses.
- **Local SQLite Persistence & Migrations**: Versioned SQLite schema storing conversations, messages, approved memories, provider configs, token usage, character preferences, settings, and application logs.
- **Backup & Restore**: Hot SQLite backup creation, `.sqlite` export, integrity-checked restore, and automatic pre-restore safety snapshots.
- **Voice Interaction**: Browser/Chromium Web Speech API Text-to-Speech and Speech-to-Text with voice loop mode, rate/pitch/volume sliders, and microphone testing.
- **Safe Desktop Assistant & Voice Windows PC Control**: Bangladeshi Bengali voice-controlled app launching, window management, user-folder file management, system metrics (CPU/RAM/Disk/Battery/Network), Windows Core Audio volume, local screenshots + opt-in AI Vision, 3-tier confirmation safety gate, global Emergency Stop, and SQLite action audit logs.

## Development Setup (Web + API Server)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (`.env`):
   - `GEMINI_API_KEY`: Required for the built-in Google Gemini provider (or configure via AI Studio Secrets).
   - `KITSU_DATA_DIR`: Optional directory path for SQLite database and backups (defaults to `./data`).
   - `KITSU_MASTER_KEY`: Optional encryption passphrase for third-party API keys stored in SQLite.
3. Start the development server on port `3000`:
   ```bash
   npm run dev
   ```
4. Verify TypeScript, production frontend bundle, and automated PC Control tests:
   ```bash
   npm run lint
   npm run build
   npx tsx --test tests/pcControl.test.ts
   ```

## Windows Desktop & Packaging (Electron)

To run or package Kitsu as a native Windows 10/11 desktop application with a transparent floating companion window, system tray icon, and Windows startup integration:

1. Install Electron and Electron Builder as dev dependencies on your Windows build machine:
   ```bash
   npm install -D electron electron-builder
   ```
2. Build the Electron main & preload bundles (`dist-electron/main.cjs`, `dist-electron/preload.cjs`):
   ```bash
   npm run electron:build
   ```
3. Launch Kitsu in Electron desktop mode:
   ```bash
   npm run electron:dev
   ```
4. Build the Windows NSIS Installer and Portable `.exe` into `release/`:
   ```bash
   npm run package:win
   ```

## Security Safeguards

- `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on all Electron BrowserWindows.
- All Gemini API calls run exclusively on the Node.js backend (`process.env.GEMINI_API_KEY` is never sent to the browser).
- Third-party provider keys are encrypted with AES-256-GCM before storage in SQLite and only masked previews are returned to the UI.
- Windows PC Control strictly enforces an allowlisted tool registry, `execFile`/encoded PowerShell (no unrestricted shell strings), folder boundary confinement with Recycle Bin deletions, medium/high-risk user confirmation, and a global Emergency Stop.
- Markdown output renders through React components with `javascript:` / `data:` URL blocking.
