import type { Express, Request, Response } from 'express';
import { getSettings } from '../../../database/db.ts';
import {
  type CursorCommandAction,
  type CursorHotkeyPreset,
  type CursorTonePreset,
  generateCursorActionDraft,
  getCursorTypingPrefs,
  matchAppToneRule,
  polishSpokenTranscript,
  updateCursorTypingPrefs,
} from './cursorCommandService.ts';
import {
  type CursorInjectionMode,
  getCursorHelperStatus,
  getLastCursorUndoRecord,
  inspectActiveCursor,
  performHybridCursorType,
  undoLastCursorInsertion,
} from './cursorHelperBridge.ts';

const VALID_ACTIONS = new Set<CursorCommandAction>([
  'compose',
  'dictate',
  'rewrite',
  'formal',
  'casual',
  'fix_grammar',
  'translate_en',
  'translate_bn',
  'shorten',
  'reply',
]);

export function registerCursorRoutes(app: Express): void {
  const ensurePcEnabled = (res: Response): boolean => {
    const settings = getSettings();
    if (settings.pc_control?.enabled === false) {
      res.status(403).json({
        ok: false,
        error: 'Windows PC Control is currently disabled in Settings.',
        errorBangla: 'Windows PC Control বন্ধ আছে। Settings → Permissions থেকে চালু করো।',
      });
      return false;
    }
    const cursorMode = settings.pc_control?.permissions?.cursorTyping ?? 'allow';
    if (cursorMode === 'deny') {
      res.status(403).json({
        ok: false,
        error: 'Global Cursor Typing is denied in Settings → Permissions.',
        errorBangla:
          'Global Cursor Bar টাইপিংয়ের অনুমতি বন্ধ (Deny) করা আছে। Settings → Permissions থেকে চালু করো।',
      });
      return false;
    }
    return true;
  };

  app.get('/api/pc/cursor/config', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      prefs: getCursorTypingPrefs(),
      helper: getCursorHelperStatus(),
      lastUndo: getLastCursorUndoRecord(),
    });
  });

  app.patch('/api/pc/cursor/config', (req: Request, res: Response) => {
    try {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const prefs = updateCursorTypingPrefs({
        hotkeyEnabled: typeof body.hotkeyEnabled === 'boolean' ? body.hotkeyEnabled : undefined,
        globalHotkey:
          typeof body.globalHotkey === 'string'
            ? (body.globalHotkey as CursorHotkeyPreset)
            : undefined,
        defaultMode:
          body.defaultMode === 'instant' || body.defaultMode === 'preview'
            ? body.defaultMode
            : undefined,
        defaultInjection:
          body.defaultInjection === 'hybrid' ||
          body.defaultInjection === 'clipboard' ||
          body.defaultInjection === 'unicode'
            ? body.defaultInjection
            : undefined,
        polishVoiceFillers:
          typeof body.polishVoiceFillers === 'boolean' ? body.polishVoiceFillers : undefined,
        autoAppRules: typeof body.autoAppRules === 'boolean' ? body.autoAppRules : undefined,
        appToneRules: Array.isArray(body.appToneRules) ? body.appToneRules : undefined,
        addRule: body.addRule && typeof body.addRule === 'object' ? body.addRule : undefined,
        removeRuleId: typeof body.removeRuleId === 'string' ? body.removeRuleId : undefined,
        toggleRuleId: typeof body.toggleRuleId === 'string' ? body.toggleRuleId : undefined,
      });
      res.json({ ok: true, prefs, helper: getCursorHelperStatus() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to update cursor preferences.',
      });
    }
  });

  app.get('/api/pc/cursor/inspect', async (_req: Request, res: Response) => {
    if (!ensurePcEnabled(res)) return;
    try {
      const inspection = await inspectActiveCursor();
      const prefs = getCursorTypingPrefs();
      const matchedRule = prefs.autoAppRules
        ? matchAppToneRule({
            processName: inspection.processName,
            windowTitle: inspection.windowTitle,
            rules: prefs.appToneRules,
          })
        : null;
      res.json({
        ok: inspection.ok,
        inspection,
        matchedRule,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Cursor inspection failed.',
      });
    }
  });

  app.post('/api/pc/cursor/polish', (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.slice(0, 3000) : '';
    const langRaw = typeof req.body?.language === 'string' ? req.body.language : 'auto';
    const language = langRaw === 'bangla' || langRaw === 'english' ? langRaw : 'auto';
    const stripFillers = req.body?.stripFillers !== false;
    res.json({
      ok: true,
      polished: polishSpokenTranscript(text, { language, stripFillers }),
    });
  });

  app.post('/api/pc/cursor/draft', async (req: Request, res: Response) => {
    try {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const rawAction = String(body.action || 'compose').trim();
      const action: CursorCommandAction = VALID_ACTIONS.has(rawAction as CursorCommandAction)
        ? (rawAction as CursorCommandAction)
        : 'compose';
      const langRaw = typeof body.language === 'string' ? body.language : 'auto';
      const language = langRaw === 'bangla' || langRaw === 'english' ? langRaw : 'auto';

      const result = await generateCursorActionDraft({
        action,
        instruction: typeof body.instruction === 'string' ? body.instruction.slice(0, 2000) : undefined,
        selectedText: typeof body.selectedText === 'string' ? body.selectedText.slice(0, 3000) : undefined,
        language,
        targetProcessName:
          typeof body.targetProcessName === 'string' ? body.targetProcessName.slice(0, 120) : undefined,
        targetWindowTitle:
          typeof body.targetWindowTitle === 'string' ? body.targetWindowTitle.slice(0, 240) : undefined,
        targetApp: typeof body.targetApp === 'string' ? body.targetApp.slice(0, 80) : undefined,
        toneOverride:
          typeof body.toneOverride === 'string'
            ? (body.toneOverride as CursorTonePreset)
            : undefined,
        preferAi: body.preferAi !== false,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to generate cursor draft.',
      });
    }
  });

  app.post('/api/pc/cursor/type', async (req: Request, res: Response) => {
    if (!ensurePcEnabled(res)) return;
    try {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const cursorMode = getSettings().pc_control?.permissions?.cursorTyping ?? 'allow';
      if (cursorMode === 'ask' && body.confirmed !== true) {
        res.status(403).json({
          ok: false,
          requiresPermission: true,
          permissionMode: 'ask',
          error: 'Cursor typing requires confirmation (Settings → Permissions).',
          errorBangla:
            'কার্সারে টাইপ করার আগে অনুমতি লাগবে। Cursor Bar প্রিভিউ দেখে আবার Insert চাপো।',
        });
        return;
      }
      const prefs = getCursorTypingPrefs();
      const text = typeof body.text === 'string' ? body.text.slice(0, 3000) : '';
      const rawInjection =
        typeof body.injectionMode === 'string' ? body.injectionMode : prefs.defaultInjection;
      const injectionMode: CursorInjectionMode =
        rawInjection === 'clipboard' || rawInjection === 'unicode' ? rawInjection : 'hybrid';
      const newlineOverride =
        body.newlineMode === 'shift_enter' ||
        body.newlineMode === 'strip_trailing_enter' ||
        body.newlineMode === 'enter'
          ? body.newlineMode
          : undefined;

      const result = await performHybridCursorType({
        text,
        targetHwnd: typeof body.targetHwnd === 'string' ? body.targetHwnd : undefined,
        targetPid: typeof body.targetPid === 'number' ? body.targetPid : undefined,
        targetWindowTitle:
          typeof body.targetWindowTitle === 'string' ? body.targetWindowTitle : undefined,
        targetProcessName:
          typeof body.targetProcessName === 'string' ? body.targetProcessName : undefined,
        injectionMode,
        newlineModeOverride: newlineOverride,
      });

      res.json({
        ...result,
        lastUndo: getLastCursorUndoRecord(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Cursor typing failed.',
      });
    }
  });

  app.post('/api/pc/cursor/undo', async (req: Request, res: Response) => {
    if (!ensurePcEnabled(res)) return;
    try {
      const undoId = typeof req.body?.undoId === 'string' ? req.body.undoId : undefined;
      const result = await undoLastCursorInsertion(undoId);
      res.status(result.ok ? 200 : 400).json({
        ...result,
        lastUndo: getLastCursorUndoRecord(),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Undo failed.',
      });
    }
  });
}
