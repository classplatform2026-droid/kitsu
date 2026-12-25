import { KeyRound, Settings, Shield } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import { ProvidersPage } from '../Providers/ProvidersPage';
import { PermissionsPage } from './PermissionsPage';
import { SettingsPage } from './SettingsPage';

export function SettingsHubPage() {
  const { settingsTab, setSettingsTab, providers, activeProvider } = useKitsu();

  const configuredKeysCount = providers.filter(
    (p) => (p.id !== 'provider-gemini-default' || p.has_api_key) && p.has_api_key
  ).length;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      {/* Unified Settings + Permissions + API Keys Segmented Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-auto max-w-full overflow-x-auto no-scrollbar">
          <div
            className="inline-flex flex-nowrap sm:flex-wrap items-center gap-1 rounded-xl border border-[#2C3340] bg-[#161A22] p-1"
            role="tablist"
            aria-label="Settings sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={settingsTab === 'general'}
              onClick={() => setSettingsTab('general')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                settingsTab === 'general'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Settings className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>General &amp; Backup</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={settingsTab === 'permissions'}
              onClick={() => setSettingsTab('permissions')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                settingsTab === 'permissions'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Shield className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Permissions</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={settingsTab === 'api'}
              onClick={() => setSettingsTab('api')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                settingsTab === 'api'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>API Keys &amp; Usage</span>
              <span className="font-mono text-[11px] text-[#8F9BAD] tabular-nums">
                {configuredKeysCount}
              </span>
            </button>
          </div>
        </div>

        <div className="text-xs text-[#8F9BAD]">
          {activeProvider?.has_api_key
            ? `Active API: ${activeProvider.name}`
            : 'No Gemini API key configured'}
        </div>
      </div>

      {settingsTab === 'general' ? (
        <SettingsPage />
      ) : settingsTab === 'permissions' ? (
        <PermissionsPage />
      ) : (
        <ProvidersPage />
      )}
    </div>
  );
}
