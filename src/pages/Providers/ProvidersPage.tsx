import { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Plus,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../../services/apiClient';
import { useKitsu } from '../../store/KitsuContext';
import type { AIProviderConfig, AIProviderType } from '../../types/kitsu';

const GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (Fast Balanced Default)' },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite (Lightweight Fast)' },
  { id: 'gemini-4-neon', label: 'gemini-4-neon (Complex Reasoning · Paid Key)' },
  { id: 'gemini-4-argon', label: 'gemini-4-argon (High Speed · Paid Key)' },
  { id: 'gemini-4-carbon', label: 'gemini-4-carbon (Deep Reasoning · Paid Key)' },
];

interface ProviderPreset {
  id: string;
  label: string;
  name: string;
  type: AIProviderType;
  baseUrl: string;
  model: string;
  note: string;
}

const QUICK_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI Backup',
    type: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    note: 'Uses api.openai.com',
  },
  {
    id: 'groq',
    label: 'Groq',
    name: 'Groq Ultra-Fast',
    type: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    note: 'Fast Llama / Mixtral API',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter Multi-Model',
    type: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    note: 'Routes 100+ models',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek Chat',
    type: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    note: 'DeepSeek v3 API',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    name: 'Claude Backup',
    type: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-3-5-sonnet-latest',
    note: 'Messages API',
  },
  {
    id: 'ollama',
    label: 'Ollama Local',
    name: 'Ollama Local LLM',
    type: 'ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'llama3.2',
    note: 'Offline local models',
  },
  {
    id: 'gemini_slot',
    label: 'Gemini Backup',
    name: 'Gemini Flash Lite Backup',
    type: 'gemini',
    baseUrl: '',
    model: 'gemini-3.1-flash-lite',
    note: 'Uses Server Secret',
  },
  {
    id: 'custom',
    label: 'Custom API',
    name: 'Custom OpenAI-Compatible',
    type: 'openai_compatible',
    baseUrl: 'https://api.example.com/v1',
    model: 'gpt-4o-mini',
    note: 'Any /chat/completions API',
  },
];

function isProviderArmed(p: AIProviderConfig): boolean {
  if (p.type === 'ollama') return Boolean(p.base_url.trim());
  return p.has_api_key;
}

export function ProvidersPage() {
  const { providers, usage, settings, refreshProviders, updateAppSettings } = useKitsu();
  const [selected, setSelected] = useState<AIProviderConfig | null>(null);
  const [showAddCustom, setShowAddCustom] = useState(false);

  const [formName, setFormName] = useState('');
  const [formType, setFormType] = useState<AIProviderType>('openai_compatible');
  const [formBaseUrl, setFormBaseUrl] = useState('');
  const [formApiKey, setFormApiKey] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formTemp, setFormTemp] = useState(0.7);
  const [formMaxTokens, setFormMaxTokens] = useState(2048);
  const [formFailover, setFormFailover] = useState(true);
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

  const primaryProvider = providers.find((p) => p.is_active === 1) ?? providers[0] ?? null;
  const armedBackups = providers.filter(
    (p) => p.id !== primaryProvider?.id && p.failover_enabled === 1 && isProviderArmed(p)
  );

  const applyPreset = (preset: ProviderPreset) => {
    setFormName(preset.name);
    setFormType(preset.type);
    setFormBaseUrl(preset.baseUrl);
    setFormApiKey('');
    setFormModel(preset.model);
    setFormTemp(0.7);
    setFormMaxTokens(2048);
    setFormFailover(true);
    setFormError(null);
  };

  const openEdit = (p: AIProviderConfig) => {
    setShowAddCustom(false);
    setSelected(p);
    setFormName(p.name);
    setFormType(p.type);
    setFormBaseUrl(p.base_url);
    setFormApiKey('');
    setFormModel(p.model);
    setFormTemp(p.temperature);
    setFormMaxTokens(p.max_tokens);
    setFormFailover(p.failover_enabled === 1);
    setFormError(null);
  };

  const openNewCustom = () => {
    setSelected(null);
    setShowAddCustom(true);
    applyPreset(QUICK_PRESETS[1]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      await api.saveProvider({
        id: selected?.id,
        name: formName,
        type: formType,
        base_url: formType === 'gemini' ? '' : formBaseUrl,
        api_key: formType === 'gemini' || formType === 'ollama' ? undefined : formApiKey || undefined,
        model: formModel,
        temperature: formTemp,
        max_tokens: formMaxTokens,
        failover_enabled: formFailover,
      });
      setFormApiKey('');
      setSelected(null);
      setShowAddCustom(false);
      await refreshProviders();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save provider.');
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
    if (targetIdx < 0 || targetIdx >= providers.length || reordering) return;
    setReordering(true);
    try {
      const copy = [...providers];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      await api.reorderProviders(copy.map((item) => item.id));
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
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteProvider(id);
    if (selected?.id === id) setSelected(null);
    await refreshProviders();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Top Failover Chain Summary Header */}
      <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              Multi-API Providers &amp; Auto-Failover
            </h2>
            <p className="text-xs text-[#8F9BAD]">
              {armedBackups.length} armed backup{armedBackups.length === 1 ? '' : 's'}
              <span aria-hidden="true"> · </span>
              Automatically switches in priority order if the active API hits a limit or error.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void updateAppSettings({ auto_failover: !settings.auto_failover })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                settings.auto_failover
                  ? 'border-[#42C98A]/50 bg-[#42C98A]/10 text-[#42C98A]'
                  : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Auto-Failover: {settings.auto_failover ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={openNewCustom}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Add API Provider</span>
            </button>
          </div>
        </div>

        {/* Minimal Failover Chain Line */}
        {providers.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-[#2C3340] pt-3 text-xs">
            <span className="font-medium text-[#8F9BAD]">Failover Chain:</span>
            {primaryProvider && (
              <span className="inline-flex items-center gap-1.5 font-medium text-[#E8F0FF]">
                <span className="font-mono text-[11px] text-[#5BA2FF] tabular-nums">#1</span>
                <span>{primaryProvider.name}</span>
              </span>
            )}
            {settings.auto_failover &&
              armedBackups.map((b, idx) => (
                <span key={b.id} className="inline-flex items-center gap-1.5 text-[#E8F0FF]">
                  <span className="text-[#8F9BAD]" aria-hidden="true">→</span>
                  <span className="font-mono text-[11px] text-[#42C98A] tabular-nums">#{idx + 2}</span>
                  <span>{b.name}</span>
                </span>
              ))}
            {settings.auto_failover && armedBackups.length === 0 && (
              <span className="text-[#8F9BAD]">
                → Configure a second provider below to enable automatic backup switching.
              </span>
            )}
            {!settings.auto_failover && (
              <span className="text-[#F0AD4E]">
                (Paused — only primary provider will run)
              </span>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Provider List */}
        <div className="lg:col-span-7 space-y-3">
          {providers.map((p, index) => {
            const isActive = p.is_active === 1;
            const armed = isProviderArmed(p);
            const currentTest = testResult?.id === p.id ? testResult : null;
            const backupIdx = providers
              .filter((item) => item.is_active !== 1 && item.failover_enabled === 1 && isProviderArmed(item))
              .findIndex((item) => item.id === p.id);

            return (
              <div
                key={p.id}
                className={`rounded-xl border p-4 transition-colors ${
                  isActive
                    ? 'border-[#368BFF]/55 bg-[#223552]/40'
                    : 'border-[#2C3340] bg-[#1D222B]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#8F9BAD]">
                      {isActive ? (
                        <span className="text-[#42C98A] font-semibold">Primary #1</span>
                      ) : backupIdx >= 0 && settings.auto_failover ? (
                        <span className="text-[#5BA2FF] font-semibold">Backup #{backupIdx + 2}</span>
                      ) : (
                        <span className="text-[#8F9BAD]">
                          {p.failover_enabled === 1 ? 'Needs Key / URL' : 'Standby (Paused)'}
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{p.type}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {p.api_key_preview || (p.type === 'ollama' ? 'Local Endpoint' : 'No Key Saved')}
                      </span>
                      {p.last_status === 'ok' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#42C98A] tabular-nums">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>{p.last_latency_ms ? `${p.last_latency_ms} ms` : 'Healthy'}</span>
                          </span>
                        </>
                      )}
                      {p.last_status === 'error' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-[#F06D78]" title={p.last_error}>
                            <AlertCircle className="h-3 w-3" />
                            <span>Last Error</span>
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-sm font-semibold text-[#E8F0FF] truncate">
                      {p.name}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-[#8F9BAD] min-w-0">
                      <span>
                        Model: <span className="font-mono text-[#E8F0FF]">{p.model}</span>
                      </span>
                      {p.base_url && (
                        <span className="truncate max-w-full font-mono text-[11px]" title={p.base_url}>
                          · {p.base_url}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {!isActive && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleMovePriority(index, -1)}
                          disabled={index <= 1 || reordering}
                          className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
                          title="Move up in backup priority"
                          aria-label={`Move ${p.name} up in priority`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleMovePriority(index, 1)}
                          disabled={index >= providers.length - 1 || reordering}
                          className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer shrink-0"
                          title="Move down in backup priority"
                          aria-label={`Move ${p.name} down in priority`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleFailoverItem(p)}
                          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                            p.failover_enabled === 1
                              ? 'border-[#368BFF]/50 bg-[#223552] text-[#5BA2FF]'
                              : 'border-[#2C3340] bg-[#161A22] text-[#8F9BAD] hover:text-[#E8F0FF]'
                          }`}
                          title={armed ? 'Participates in automatic failover' : 'Add an API key to arm this backup'}
                        >
                          {p.failover_enabled === 1 ? 'Auto-Backup: ON' : 'Auto-Backup: OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleActivate(p.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#368BFF] px-3 py-1.5 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Set Primary</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleTest(p.id)}
                      disabled={testingId === p.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Zap className="h-3.5 w-3.5 text-[#5BA2FF]" />
                      <span>{testingId === p.id ? 'Testing...' : 'Test'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-1.5 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] hover:bg-[#252B37] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Configure
                    </button>
                    {p.id !== 'provider-gemini-default' && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        className="rounded-lg border border-[#2C3340] bg-[#161A22] p-1.5 text-[#8F9BAD] hover:text-[#F06D78] cursor-pointer shrink-0"
                        title="Remove provider"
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
                  <div className="mt-2.5 rounded-lg border border-[#F06D78]/30 bg-[#F06D78]/5 px-3 py-1.5 text-[11px] text-[#F06D78] break-words">
                    Last issue: {p.last_error}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Editor or Token Usage Panel */}
        <div className="lg:col-span-5 space-y-5">
          {(selected || showAddCustom) && (
            <form
              onSubmit={handleSave}
              className="rounded-xl border border-[#368BFF]/50 bg-[#1D222B] p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#2C3340] pb-3">
                <h3 className="font-display text-sm font-semibold text-[#E8F0FF] truncate">
                  {selected ? `Configure ${selected.name}` : 'Add New API Provider'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    setShowAddCustom(false);
                    setFormError(null);
                  }}
                  className="text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Close
                </button>
              </div>

              {showAddCustom && !selected && (
                <div>
                  <div className="text-[11px] font-medium text-[#8F9BAD] mb-2">
                    Quick Presets
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          formName === preset.name && formType === preset.type
                            ? 'border-[#368BFF] bg-[#223552]'
                            : 'border-[#2C3340] bg-[#161A22] hover:border-[#5BA2FF]/50'
                        }`}
                      >
                        <div className="text-xs font-medium text-[#E8F0FF]">{preset.label}</div>
                        <div className="text-[10px] text-[#8F9BAD] truncate">{preset.note}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                />
              </div>

              {(!selected || selected.id !== 'provider-gemini-default') && (
                <div>
                  <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Provider Type</label>
                  <select
                    value={formType}
                    onChange={(e) => {
                      const nextType = e.target.value as AIProviderType;
                      setFormType(nextType);
                      if (nextType === 'gemini') {
                        setFormBaseUrl('');
                        if (!GEMINI_MODELS.some((m) => m.id === formModel)) {
                          setFormModel('gemini-3.1-flash-lite');
                        }
                      } else if (nextType === 'openai' && !formBaseUrl) {
                        setFormBaseUrl('https://api.openai.com/v1');
                      } else if (nextType === 'anthropic' && !formBaseUrl) {
                        setFormBaseUrl('https://api.anthropic.com/v1');
                      } else if (nextType === 'ollama' && !formBaseUrl) {
                        setFormBaseUrl('http://127.0.0.1:11434/v1');
                      }
                    }}
                    className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                  >
                    <option value="openai_compatible">OpenAI-Compatible (Groq, OpenRouter, DeepSeek, etc.)</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic Claude</option>
                    <option value="ollama">Ollama (Local)</option>
                    <option value="gemini">Google Gemini (Server Secret)</option>
                  </select>
                </div>
              )}

              {formType === 'gemini' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Model</label>
                    <select
                      value={formModel}
                      onChange={(e) => setFormModel(e.target.value)}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    >
                      {GEMINI_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="rounded-lg border border-[#2C3340] bg-[#161A22] p-3 text-xs text-[#8F9BAD]">
                    Google Gemini uses the server-side environment secret configured in{' '}
                    <span className="text-[#E8F0FF] font-medium">Settings &gt; Secrets</span>.
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#8F9BAD] mb-1">Model ID</label>
                    <input
                      type="text"
                      required
                      value={formModel}
                      onChange={(e) => setFormModel(e.target.value)}
                      placeholder="e.g. gpt-4o-mini, llama-3.3-70b-versatile, deepseek-chat"
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                      Base Endpoint URL
                    </label>
                    <input
                      type="url"
                      required
                      value={formBaseUrl}
                      onChange={(e) => setFormBaseUrl(e.target.value)}
                      className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                    />
                  </div>

                  {formType !== 'ollama' && (
                    <div>
                      <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                        API Key {selected?.has_api_key ? `(Saved: ${selected.api_key_preview})` : ''}
                      </label>
                      <input
                        type="password"
                        value={formApiKey}
                        onChange={(e) => setFormApiKey(e.target.value)}
                        placeholder={selected?.has_api_key ? 'Leave blank to keep existing key' : 'Enter provider API key (encrypted on backend)'}
                        className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-sm font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                        Temperature ({formTemp.toFixed(1)})
                      </label>
                      <input
                        type="range"
                        min="0"
                        max="1.5"
                        step="0.1"
                        value={formTemp}
                        onChange={(e) => setFormTemp(Number(e.target.value))}
                        className="w-full accent-[#368BFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#8F9BAD] mb-1">
                        Max Tokens
                      </label>
                      <input
                        type="number"
                        min={128}
                        max={32768}
                        value={formMaxTokens}
                        onChange={(e) => setFormMaxTokens(Number(e.target.value))}
                        className="w-full rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-1.5 text-sm font-mono text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              )}

              <label className="flex items-center justify-between rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2.5 text-xs cursor-pointer">
                <span className="text-[#E8F0FF]">Include in Auto-Failover Chain</span>
                <input
                  type="checkbox"
                  checked={formFailover}
                  onChange={(e) => setFormFailover(e.target.checked)}
                  className="h-4 w-4 accent-[#368BFF]"
                />
              </label>

              {formError && (
                <div className="rounded-lg border border-[#F06D78]/40 bg-[#F06D78]/10 px-3 py-2 text-xs text-[#F06D78]">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save API Configuration'}
              </button>
            </form>
          )}

          {/* Token Usage Breakdown (Flat editorial layout, no nested cards) */}
          <div className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5">
            <h3 className="font-display text-sm font-semibold text-[#E8F0FF]">
              Token Usage Summary
            </h3>
            <div className="mt-3 grid grid-cols-3 divide-x divide-[#2C3340] border-t border-[#2C3340] pt-3 text-xs">
              <div className="pr-3">
                <div className="text-[#8F9BAD]">Prompt</div>
                <div className="mt-1 font-mono text-sm text-[#E8F0FF] tabular-nums">
                  {(usage?.total_prompt_tokens ?? 0).toLocaleString()}
                </div>
              </div>
              <div className="px-3">
                <div className="text-[#8F9BAD]">Completion</div>
                <div className="mt-1 font-mono text-sm text-[#E8F0FF] tabular-nums">
                  {(usage?.total_completion_tokens ?? 0).toLocaleString()}
                </div>
              </div>
              <div className="pl-3">
                <div className="text-[#8F9BAD]">Total</div>
                <div className="mt-1 font-mono text-sm text-[#5BA2FF] tabular-nums">
                  {(usage?.total_tokens ?? 0).toLocaleString()}
                </div>
              </div>
            </div>

            {usage && usage.by_provider.length > 0 && (
              <div className="mt-4 divide-y divide-[#2C3340] border-t border-[#2C3340] text-xs">
                {usage.by_provider.map((row) => (
                  <div
                    key={`${row.provider_id}-${row.model}`}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[#E8F0FF] truncate">{row.provider_name}</div>
                      <div className="font-mono text-[11px] text-[#8F9BAD] truncate">{row.model}</div>
                    </div>
                    <div className="font-mono text-[#E8F0FF] tabular-nums shrink-0">
                      {row.total_tokens.toLocaleString()} tok
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
