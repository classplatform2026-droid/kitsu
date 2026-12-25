import { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type { AIProviderConfig } from '../../types/kitsu';

export function ProvidersPage() {
  const { providers, usage, settings, refreshProviders, updateAppSettings } = useKitsu();

  const [showAddForm, setShowAddForm] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKeyText, setShowKeyText] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [reordering, setReordering] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    id: string;
    ok: boolean;
    latencyMs: number;
    message: string;
  } | null>(null);

  // Only show usable keys (hide unconfigured built-in server key when GEMINI_API_KEY env is absent)
  const visibleKeys = providers.filter(
    (p) => p.id !== 'provider-gemini-default' || p.has_api_key
  );

  const activeKey = visibleKeys.find((p) => p.is_active === 1) ?? visibleKeys[0] ?? null;
  const backupKeys = visibleKeys.filter(
    (p) => p.id !== activeKey?.id && p.failover_enabled === 1 && p.has_api_key
  );

  const handleOpenAdd = () => {
    setApiKeyInput('');
    setShowKeyText(false);
    setFormError(null);
    setShowAddForm(true);
  };

  const handleAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = apiKeyInput.trim();
    if (!cleaned) {
      setFormError('Please enter your Gemini API key.');
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      await api.saveProvider({
        api_key: cleaned,
        type: 'gemini',
        model: 'auto',
        failover_enabled: true,
      });
      setApiKeyInput('');
      setShowAddForm(false);
      await refreshProviders();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save API key.');
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (id: string) => {
    await api.activateProvider(id);
    await refreshProviders();
  };

  const handleToggleFailoverItem = async (p: AIProviderConfig) => {
    await api.setProviderFailover(p.id, p.failover_enabled !== 1);
    await refreshProviders();
  };

  const handleMovePriority = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= visibleKeys.length || reordering) return;
    setReordering(true);
    try {
      const reordered = [...visibleKeys];
      const [moved] = reordered.splice(index, 1);
      reordered.splice(targetIdx, 0, moved);
      const hiddenIds = providers
        .filter((p) => !visibleKeys.some((v) => v.id === p.id))
        .map((p) => p.id);
      await api.reorderProviders([...reordered.map((item) => item.id), ...hiddenIds]);
      await refreshProviders();
    } finally {
      setReordering(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    setTestResult(null);
    try {
      const res = await api.testProvider(id);
      setTestResult({ id, ...res });
      await refreshProviders();
    } catch (err) {
      setTestResult({
        id,
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteProvider(id);
    if (testResult?.id === id) setTestResult(null);
    await refreshProviders();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Minimal Header */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              Gemini API Keys
            </h2>
            <p className="text-xs text-[#8F9BAD]">
              Model is selected automatically
              <span aria-hidden="true"> · </span>
              {visibleKeys.length > 1
                ? `${backupKeys.length} backup key${backupKeys.length === 1 ? '' : 's'} ready for limit switching`
                : 'Add multiple keys to switch automatically when limits are reached'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void updateAppSettings({ auto_failover: !settings.auto_failover })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                settings.auto_failover
                  ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Auto-Switch: {settings.auto_failover ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Add API</span>
            </button>
          </div>
        </div>
      </section>

      {/* Focused Add API Key Form (API Key Only) */}
      {showAddForm && (
        <form
          onSubmit={handleAddKey}
          className="rounded-xl border border-[#368BFF]/50 bg-[#1D222B] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="gemini-api-key-input" className="font-display text-sm font-semibold text-[#E8F0FF]">
              Add Gemini API Key
            </label>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormError(null);
                setApiKeyInput('');
              }}
              className="text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>

          <div className="relative">
            <input
              id="gemini-api-key-input"
              type={showKeyText ? 'text' : 'password'}
              autoFocus
              required
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste your Gemini API key (AIza...)"
              className="w-full rounded-lg border border-[#2C3340] bg-[#111318] py-2.5 pl-3.5 pr-10 text-sm font-mono text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKeyText((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
              aria-label={showKeyText ? 'Hide API key' : 'Show API key'}
            >
              {showKeyText ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {formError && (
            <div className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]">
              {formError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-[#8F9BAD]">
              Gemini models are auto-selected. Extra keys act as automatic backups when limits run out.
            </p>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{saving ? 'Saving...' : 'Save Key'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Clean Single-Elevation Key List */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B]">
        {visibleKeys.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#2C3340] bg-[#161A22] text-[#5BA2FF]">
              <KeyRound className="h-5 w-5" />
            </div>
            <h3 className="mt-3 font-display text-sm font-semibold text-[#E8F0FF]">
              No Gemini API key added
            </h3>
            <p className="mt-1 max-w-md text-xs text-[#8F9BAD]">
              Add your Gemini API key to chat with Kitsu. Models are selected automatically, and additional keys act as limit backups.
            </p>
            <button
              type="button"
              onClick={handleOpenAdd}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add API</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#2C3340]">
            {visibleKeys.map((p, index) => {
              const isActive = activeKey?.id === p.id;
              const currentTest = testResult?.id === p.id ? testResult : null;
              const isBackupReady = !isActive && p.failover_enabled === 1 && settings.auto_failover;

              return (
                <div
                  key={p.id}
                  className={`p-4 md:px-5 transition-colors ${
                    isActive ? 'bg-[#223552]/25' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs text-[#5BA2FF] tabular-nums shrink-0">
                          #{index + 1}
                        </span>
                        <h3 className="font-display text-sm font-semibold text-[#E8F0FF] truncate">
                          {p.name}
                        </h3>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8F9BAD]">
                        <span
                          className={
                            isActive
                              ? 'font-medium text-[#42C98A]'
                              : isBackupReady
                                ? 'font-medium text-[#5BA2FF]'
                                : 'text-[#8F9BAD]'
                          }
                        >
                          {isActive ? 'Active' : isBackupReady ? 'Auto-Backup' : 'Standby'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Auto model</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#E8F0FF]/90">
                          {p.api_key_preview || 'Configured'}
                        </span>

                        {p.last_status === 'ok' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-[#42C98A] tabular-nums">
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              <span>{p.last_latency_ms ? `${p.last_latency_ms} ms` : 'Healthy'}</span>
                            </span>
                          </>
                        )}

                        {p.last_status === 'error' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className="inline-flex items-center gap-1 text-[#F06D78]"
                              title={p.last_error}
                            >
                              <AlertCircle className="h-3 w-3 shrink-0" />
                              <span>Limit / Error</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {visibleKeys.length > 1 && !isActive && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleMovePriority(index, -1)}
                            disabled={index <= 1 || reordering}
                            className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
                            title="Move up in failover priority"
                            aria-label={`Move ${p.name} up`}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMovePriority(index, 1)}
                            disabled={index >= visibleKeys.length - 1 || reordering}
                            className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
                            title="Move down in failover priority"
                            aria-label={`Move ${p.name} down`}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleFailoverItem(p)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              p.failover_enabled === 1
                                ? 'border-[#368BFF]/50 bg-[#223552] text-[#5BA2FF]'
                                : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                            }`}
                          >
                            {p.failover_enabled === 1 ? 'Backup On' : 'Backup Off'}
                          </button>
                        </>
                      )}

                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => void handleActivate(p.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>Use</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleTest(p.id)}
                        disabled={testingId === p.id}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs font-medium text-[#E8F0FF] hover:bg-[#252B37] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Zap className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
                        <span>{testingId === p.id ? 'Testing...' : 'Test'}</span>
                      </button>

                      {p.id !== 'provider-gemini-default' && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(p.id)}
                          className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer shrink-0"
                          title="Remove API key"
                          aria-label={`Delete ${p.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {currentTest && (
                    <div
                      className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
                        currentTest.ok
                          ? 'border-[#42C98A]/40 bg-[#42C98A]/10 text-[#42C98A]'
                          : 'border-[#F06D78]/40 bg-[#F06D78]/10 text-[#F06D78]'
                      }`}
                    >
                      {currentTest.message}
                      {currentTest.ok ? ` (${currentTest.latencyMs} ms)` : ''}
                    </div>
                  )}

                  {!currentTest && p.last_status === 'error' && p.last_error && (
                    <div className="mt-2.5 text-xs text-[#F06D78] break-words">
                      {p.last_error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Compact Token Usage Strip */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-4 border-b border-[#2C3340] pb-3">
          <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
            Token Usage
          </h3>
          <span className="text-xs text-[#8F9BAD] tabular-nums">
            {(usage?.request_count ?? 0).toLocaleString()} requests
          </span>
        </div>

        <div className="mt-3 grid grid-cols-3 divide-x divide-[#2C3340] text-xs">
          <div className="pr-2 sm:pr-4 min-w-0">
            <div className="text-[#8F9BAD] truncate">Prompt</div>
            <div className="mt-1 font-mono text-xs sm:text-sm text-[#E8F0FF] tabular-nums truncate">
              {(usage?.total_prompt_tokens ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="px-2 sm:px-4 min-w-0">
            <div className="text-[#8F9BAD] truncate">Completion</div>
            <div className="mt-1 font-mono text-xs sm:text-sm text-[#E8F0FF] tabular-nums truncate">
              {(usage?.total_completion_tokens ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="pl-2 sm:pl-4 min-w-0">
            <div className="text-[#8F9BAD] truncate">Total</div>
            <div className="mt-1 font-mono text-xs sm:text-sm text-[#5BA2FF] tabular-nums truncate">
              {(usage?.total_tokens ?? 0).toLocaleString()}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
