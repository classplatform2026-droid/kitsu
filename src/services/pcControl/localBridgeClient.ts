export interface LocalBridgeConfig {
  enabled: boolean;
  url: string;
  token: string;
}

const STORAGE_KEY = 'kitsu_pc_bridge_config_v1';

const DEFAULT_CONFIG: LocalBridgeConfig = {
  enabled: false,
  url: 'http://127.0.0.1:3000',
  token: '',
};

export function validateLoopbackBridgeUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Bridge URL is required.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'Only http:// or https:// loopback URLs are allowed.' };
    }
    const cleanHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (cleanHost !== '127.0.0.1' && cleanHost !== 'localhost' && cleanHost !== '::1') {
      return {
        valid: false,
        error: 'Security rule: Local Bridge URL must point strictly to localhost or 127.0.0.1.',
      };
    }
    const normalized = `${parsed.protocol}//${parsed.host}`;
    return { valid: true, normalized };
  } catch {
    return { valid: false, error: 'Invalid URL format. Example: http://127.0.0.1:3000' };
  }
}

export function getLocalBridgeConfig(): LocalBridgeConfig {
  if (typeof window === 'undefined') return DEFAULT_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<LocalBridgeConfig>;
    const urlCheck = validateLoopbackBridgeUrl(parsed.url || DEFAULT_CONFIG.url);
    return {
      enabled: Boolean(parsed.enabled && urlCheck.valid && parsed.token),
      url: urlCheck.normalized || DEFAULT_CONFIG.url,
      token: typeof parsed.token === 'string' ? parsed.token.trim() : '',
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveLocalBridgeConfig(next: LocalBridgeConfig): LocalBridgeConfig {
  const urlCheck = validateLoopbackBridgeUrl(next.url);
  if (next.enabled && !urlCheck.valid) {
    throw new Error(urlCheck.error || 'Invalid local bridge URL.');
  }
  const clean: LocalBridgeConfig = {
    enabled: Boolean(next.enabled && urlCheck.valid && next.token.trim()),
    url: urlCheck.normalized || DEFAULT_CONFIG.url,
    token: next.token.trim(),
  };
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  }
  return clean;
}

export function clearLocalBridgeConfig(): void {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export function isRunningOnLocalDesktopHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.kitsuDesktop?.isElectron) return true;
  const host = window.location.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function isMobileOrTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
}

export function resolvePcBridgeTarget(apiPath: string): {
  url: string;
  headers: Record<string, string>;
  usingRemoteBridge: boolean;
} {
  const cfg = getLocalBridgeConfig();
  if (cfg.enabled && cfg.token && !isRunningOnLocalDesktopHost()) {
    return {
      url: `${cfg.url}${apiPath}`,
      headers: {
        'X-Kitsu-Bridge-Token': cfg.token,
      },
      usingRemoteBridge: true,
    };
  }
  return {
    url: apiPath,
    headers: {},
    usingRemoteBridge: false,
  };
}
