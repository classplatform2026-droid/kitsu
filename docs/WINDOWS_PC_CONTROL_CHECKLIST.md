# Kitsu Windows 10/11 PC Control Verification Checklist

Kitsu extends its existing **React 19 + TypeScript + Express + SQLite + Electron** desktop architecture with a native Windows PowerShell / Win32 bridge (`src/services/pcControl/*`).

## Automated Verification (Runs Cross-Platform)

```bash
npm run lint
npm run build
npx tsx --test tests/pcControl.test.ts
```

## Windows 10 / 11 Desktop Packaging (EXE)

1. Install Electron build tooling on your Windows 10/11 machine:
   ```bash
   npm install -D electron electron-builder
   ```
2. Build the frontend, Electron main/preload bundles, and Windows installer / portable `.exe`:
   ```bash
   npm run package:win
   ```
3. Output artifacts appear in `release/`:
   - NSIS Installer (`.exe`)
   - `Kitsu-Desktop-Assistant-Portable-<version>.exe`

## Manual Windows 10 / 11 Runtime Verification Checklist

- [ ] **Push-to-Talk Voice Command (`bn-BD`)**: Click *Push to Talk (বাংলা)* on the PC Control page, speak `"Kitsu, Chrome চালু করো।"` -> verify Google Chrome launches and Kitsu speaks a natural Bangladeshi Bengali confirmation.
- [ ] **User Folder Opening**: Speak `"Downloads folder খোলো।"` -> verify Windows Explorer opens `%USERPROFILE%\Downloads`.
- [ ] **Live System Monitoring**: Speak `"আমার কম্পিউটারের RAM কত ব্যবহার হচ্ছে?"` -> verify real RAM usage matches Windows Task Manager.
- [ ] **Windows Volume Control**: Speak `"Volume কমিয়ে দাও।"` -> verify the Windows master volume slider drops cleanly via Core Audio COM.
- [ ] **Local Screenshot Capture**: Speak `"একটা Screenshot নাও।"` -> verify a PNG appears locally inside Kitsu's data `screenshots/` folder and renders in the Screen Awareness panel without uploading externally.
- [ ] **MEDIUM/HIGH Risk Confirmation Gate**: Speak `"কম্পিউটার বন্ধ করো"` or `"Chrome বন্ধ করো"` -> verify Kitsu pauses with `pending_confirmation`, speaks the Bengali confirmation prompt, and cancels cleanly if rejected.
- [ ] **Global Emergency Stop**: Click **Emergency Stop** (or say `"জরুরি স্টপ"`) -> verify active voice playback stops and all automation calls return `aborted` until **Resume Automation** is clicked.
- [ ] **Floating Companion + Tray**: Verify the floating Kitsu overlay stays responsive and reflects emotion updates (`happy`, `surprised`, `caring`, `thinking`).
