import type { LiveNewsArticle, LiveNewsResult, LiveWeatherResult } from '../../types/kitsu.ts';

const REQUEST_TIMEOUT_MS = 8000;

const CITY_ALIASES: Array<[RegExp, string]> = [
  [/^(?:ঢাকা|dhaka|dacca)$/i, 'Dhaka'],
  [/^(?:চট্টগ্রাম|চাটগাঁ|chittagong|chattogram|ctg)$/i, 'Chattogram'],
  [/^(?:সিলেট|sylhet)$/i, 'Sylhet'],
  [/^(?:রাজশাহী|rajshahi)$/i, 'Rajshahi'],
  [/^(?:খুলনা|khulna)$/i, 'Khulna'],
  [/^(?:বরিশাল|barishal|barisal)$/i, 'Barishal'],
  [/^(?:রংপুর|rangpur)$/i, 'Rangpur'],
  [/^(?:ময়মনসিংহ|ময়মনসিংহ|mymensingh)$/i, 'Mymensingh'],
  [/^(?:কক্সবাজার|cox'?s\s*bazar|coxs\s*bazar)$/i, "Cox's Bazar"],
  [/^(?:গাজীপুর|gazipur)$/i, 'Gazipur'],
  [/^(?:নারায়ণগঞ্জ|নারায়ণগঞ্জ|narayanganj)$/i, 'Narayanganj'],
  [/^(?:কুমিল্লা|cumilla|comilla)$/i, 'Cumilla'],
  [/^(?:কলকাতা|kolkata|calcutta)$/i, 'Kolkata'],
  [/^(?:দিল্লি|নতুন\s*দিল্লি|delhi|new\s*delhi)$/i, 'New Delhi'],
  [/^(?:মুম্বাই|mumbai)$/i, 'Mumbai'],
  [/^(?:লন্ডন|london)$/i, 'London'],
  [/^(?:নিউ\s*ইয়র্ক|নিউইয়র্ক|new\s*york|nyc)$/i, 'New York'],
  [/^(?:টোকিও|tokyo)$/i, 'Tokyo'],
  [/^(?:দুবাই|dubai)$/i, 'Dubai'],
  [/^(?:সিঙ্গাপুর|singapore)$/i, 'Singapore'],
  [/^(?:প্যারিস|paris)$/i, 'Paris'],
  [/^(?:কুয়ালালামপুর|kuala\s*lumpur)$/i, 'Kuala Lumpur'],
  [/^(?:ব্যাংকক|bangkok)$/i, 'Bangkok'],
  [/^(?:রিয়াদ|রিয়াদ|riyadh)$/i, 'Riyadh'],
  [/^(?:জেদ্দা|jeddah)$/i, 'Jeddah'],
];

export function normalizeWeatherLocation(raw?: string | null): {
  city: string;
  usedDefault: boolean;
} {
  const cleaned = (raw || '')
    .trim()
    .replace(/^(?:in|at|for|of|আজকের|বর্তমান)\s+/i, '')
    .replace(/\s+(?:weather|temperature|আবহাওয়া|আবহাওয়া|বৃষ্টি|এখন)$/i, '')
    .replace(/^(?:ঢাকার|চট্টগ্রামের|সিলেটের|রাজশাহীর|খুলনার|বরিশালের|রংপুরের|কলকাতার|লন্ডনের|টোকিওর)\s*$/i, (m) =>
      m.slice(0, -1)
    )
    .trim();

  if (!cleaned) {
    return { city: 'Dhaka', usedDefault: true };
  }

  for (const [rx, canonical] of CITY_ALIASES) {
    if (rx.test(cleaned)) {
      return { city: canonical, usedDefault: false };
    }
  }

  // Handle common Bengali possessive suffix "-এর" / "-র"
  const strippedPossessive = cleaned.replace(/(?:ের|র)$/, '').trim();
  if (strippedPossessive) {
    for (const [rx, canonical] of CITY_ALIASES) {
      if (rx.test(strippedPossessive)) {
        return { city: canonical, usedDefault: false };
      }
    }
  }

  return { city: cleaned.slice(0, 80), usedDefault: false };
}

export function describeWmoWeatherCode(code: number): {
  en: string;
  bn: string;
  isRainy: boolean;
} {
  if (code === 0) return { en: 'Clear sky', bn: 'পরিষ্কার আকাশ', isRainy: false };
  if (code === 1) return { en: 'Mainly clear', bn: 'প্রায় পরিষ্কার আকাশ', isRainy: false };
  if (code === 2) return { en: 'Partly cloudy', bn: 'আংশিক মেঘলা', isRainy: false };
  if (code === 3) return { en: 'Overcast', bn: 'মেঘলা আকাশ', isRainy: false };
  if (code === 45 || code === 48) return { en: 'Foggy', bn: 'কুয়াশাচ্ছন্ন', isRainy: false };
  if (code >= 51 && code <= 57) return { en: 'Drizzle', bn: 'গুঁড়ি গুঁড়ি বৃষ্টি', isRainy: true };
  if (code >= 61 && code <= 67) return { en: 'Rain', bn: 'বৃষ্টি', isRainy: true };
  if (code >= 71 && code <= 77) return { en: 'Snow', bn: 'তুষারপাত', isRainy: false };
  if (code >= 80 && code <= 82) return { en: 'Rain showers', bn: 'হালকা থেকে মাঝারি বৃষ্টি', isRainy: true };
  if (code >= 85 && code <= 86) return { en: 'Snow showers', bn: 'তুষার বৃষ্টি', isRainy: false };
  if (code >= 95) return { en: 'Thunderstorm', bn: 'বজ্রসহ বৃষ্টি', isRainy: true };
  return { en: 'Variable weather', bn: 'স্বাভাবিক আবহাওয়া', isRainy: false };
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'KitsuDesktopAssistant/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'KitsuDesktopAssistant/1.0',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLiveWeather(params?: {
  location?: string | null;
}): Promise<LiveWeatherResult> {
  const { city, usedDefault } = normalizeWeatherLocation(params?.location);
  const fetchedAt = new Date().toISOString();

  // Optional OpenWeatherMap if user configured OPENWEATHER_API_KEY in Secrets/.env
  const openWeatherKey = process.env.OPENWEATHER_API_KEY?.trim();
  if (openWeatherKey) {
    try {
      const owmUrl = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(
        city
      )}&units=metric&appid=${encodeURIComponent(openWeatherKey)}`;
      const owm = await fetchJsonWithTimeout<{
        name?: string;
        sys?: { country?: string };
        main?: { temp?: number; feels_like?: number; humidity?: number; temp_min?: number; temp_max?: number };
        wind?: { speed?: number };
        weather?: Array<{ main?: string; description?: string }>;
        rain?: { '1h'?: number };
      }>(owmUrl);

      if (owm.main && typeof owm.main.temp === 'number') {
        const desc = owm.weather?.[0]?.description || owm.weather?.[0]?.main || 'Clear';
        const isRainy = /rain|drizzle|thunder|storm/i.test(desc);
        return {
          ok: true,
          location: owm.name || city,
          country: owm.sys?.country || '',
          usedDefaultLocation: usedDefault,
          conditionEn: desc,
          conditionBn: isRainy ? `বৃষ্টি (${desc})` : desc,
          temperatureC: Math.round(owm.main.temp * 10) / 10,
          feelsLikeC: Math.round((owm.main.feels_like ?? owm.main.temp) * 10) / 10,
          humidityPct: Math.round(owm.main.humidity ?? 0),
          windKmh: Math.round(((owm.wind?.speed ?? 0) * 3.6) * 10) / 10,
          precipitationMm: Number(owm.rain?.['1h'] ?? 0),
          isDay: true,
          isRainy,
          forecastDaily: [],
          fetchedAt,
          source: 'OpenWeather',
        };
      }
    } catch {
      // Fall through cleanly to keyless Open-Meteo
    }
  }

  // Primary keyless provider: Open-Meteo Geocoding + Forecast
  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      city
    )}&count=1&language=en&format=json`;
    const geo = await fetchJsonWithTimeout<{
      results?: Array<{
        name: string;
        country?: string;
        admin1?: string;
        latitude: number;
        longitude: number;
        timezone?: string;
      }>;
    }>(geoUrl);

    const place = geo.results?.[0];
    if (place) {
      const forecastUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
        `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,weather_code,wind_speed_10m` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
        `&timezone=auto&forecast_days=3`;

      const fc = await fetchJsonWithTimeout<{
        timezone?: string;
        current?: {
          temperature_2m?: number;
          relative_humidity_2m?: number;
          apparent_temperature?: number;
          is_day?: number;
          precipitation?: number;
          rain?: number;
          weather_code?: number;
          wind_speed_10m?: number;
        };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: number[];
        };
      }>(forecastUrl);

      if (fc.current && typeof fc.current.temperature_2m === 'number') {
        const codeInfo = describeWmoWeatherCode(Number(fc.current.weather_code ?? 0));
        const days = (fc.daily?.time || []).slice(0, 3).map((dateStr, idx) => {
          const dayCode = describeWmoWeatherCode(Number(fc.daily?.weather_code?.[idx] ?? 0));
          return {
            date: dateStr,
            conditionEn: dayCode.en,
            conditionBn: dayCode.bn,
            tempMinC: Math.round((fc.daily?.temperature_2m_min?.[idx] ?? 0) * 10) / 10,
            tempMaxC: Math.round((fc.daily?.temperature_2m_max?.[idx] ?? 0) * 10) / 10,
            rainChancePct: Math.round(fc.daily?.precipitation_probability_max?.[idx] ?? 0),
          };
        });

        const precip = Number(fc.current.precipitation ?? fc.current.rain ?? 0);
        return {
          ok: true,
          location: place.name || city,
          country: place.country || '',
          resolvedTimezone: fc.timezone || place.timezone,
          usedDefaultLocation: usedDefault,
          conditionEn: codeInfo.en,
          conditionBn: codeInfo.bn,
          temperatureC: Math.round(fc.current.temperature_2m * 10) / 10,
          feelsLikeC: Math.round((fc.current.apparent_temperature ?? fc.current.temperature_2m) * 10) / 10,
          humidityPct: Math.round(fc.current.relative_humidity_2m ?? 0),
          windKmh: Math.round((fc.current.wind_speed_10m ?? 0) * 10) / 10,
          precipitationMm: precip,
          isDay: fc.current.is_day !== 0,
          isRainy: codeInfo.isRainy || precip > 0.1,
          forecastDaily: days,
          fetchedAt,
          source: 'Open-Meteo',
        };
      }
    }
  } catch {
    // Fall back to wttr.in below
  }

  // Secondary keyless fallback: wttr.in JSON
  try {
    const wttrUrl = `https://wttr.in/${encodeURIComponent(city)}?format=j1`;
    const wttr = await fetchJsonWithTimeout<{
      current_condition?: Array<{
        temp_C?: string;
        FeelsLikeC?: string;
        humidity?: string;
        windspeedKmph?: string;
        precipMM?: string;
        weatherDesc?: Array<{ value?: string }>;
      }>;
      nearest_area?: Array<{
        areaName?: Array<{ value?: string }>;
        country?: Array<{ value?: string }>;
      }>;
    }>(wttrUrl);

    const cur = wttr.current_condition?.[0];
    if (cur && cur.temp_C !== undefined) {
      const desc = cur.weatherDesc?.[0]?.value || 'Clear';
      const isRainy = /rain|drizzle|thunder|shower/i.test(desc);
      return {
        ok: true,
        location: wttr.nearest_area?.[0]?.areaName?.[0]?.value || city,
        country: wttr.nearest_area?.[0]?.country?.[0]?.value || '',
        usedDefaultLocation: usedDefault,
        conditionEn: desc,
        conditionBn: isRainy ? `বৃষ্টি (${desc})` : desc,
        temperatureC: Number(cur.temp_C) || 0,
        feelsLikeC: Number(cur.FeelsLikeC || cur.temp_C) || 0,
        humidityPct: Number(cur.humidity) || 0,
        windKmh: Number(cur.windspeedKmph) || 0,
        precipitationMm: Number(cur.precipMM) || 0,
        isDay: true,
        isRainy,
        forecastDaily: [],
        fetchedAt,
        source: 'wttr.in',
      };
    }
  } catch {
    // Exhausted fallbacks
  }

  return {
    ok: false,
    location: city,
    country: '',
    usedDefaultLocation: usedDefault,
    conditionEn: 'Unavailable',
    conditionBn: 'তথ্য পাওয়া যায়নি',
    temperatureC: 0,
    feelsLikeC: 0,
    humidityPct: 0,
    windKmh: 0,
    precipitationMm: 0,
    isDay: true,
    isRainy: false,
    forecastDaily: [],
    fetchedAt,
    source: 'Open-Meteo',
    error: `Could not fetch live weather for "${city}".`,
  };
}

/* -------------------------------------------------------------------------- */
/* Live News (Google News RSS primary + GNews/HN fallback)                    */
/* -------------------------------------------------------------------------- */

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeExternalHttpUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function parseRssItems(xml: string, limit = 6): LiveNewsArticle[] {
  const articles: LiveNewsArticle[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  for (const rawItem of itemMatches) {
    if (articles.length >= limit) break;
    const titleRaw = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(rawItem)?.[1] || '';
    const linkRaw = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(rawItem)?.[1] || '';
    const pubRaw = /<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i.exec(rawItem)?.[1] || '';
    const sourceRaw = /<source\b[^>]*>([\s\S]*?)<\/source>/i.exec(rawItem)?.[1] || '';

    let title = decodeXmlEntities(titleRaw);
    const source = decodeXmlEntities(sourceRaw) || 'News';
    const url = sanitizeExternalHttpUrl(decodeXmlEntities(linkRaw));

    if (!title || !url) continue;

    // Google News RSS titles often end with " - Source Name"
    if (source && title.endsWith(` - ${source}`)) {
      title = title.slice(0, title.length - (` - ${source}`).length).trim();
    }

    let publishedAt = decodeXmlEntities(pubRaw);
    if (publishedAt) {
      const parsedDate = new Date(publishedAt);
      if (!Number.isNaN(parsedDate.getTime())) {
        publishedAt = parsedDate.toISOString();
      }
    }

    articles.push({
      title: title.slice(0, 220),
      source: source.slice(0, 80),
      url,
      publishedAt,
    });
  }

  return articles;
}

const GOOGLE_NEWS_TOPICS: Record<string, string> = {
  world: 'WORLD',
  international: 'WORLD',
  global: 'WORLD',
  tech: 'TECHNOLOGY',
  technology: 'TECHNOLOGY',
  ai: 'TECHNOLOGY',
  sports: 'SPORTS',
  cricket: 'SPORTS',
  football: 'SPORTS',
  business: 'BUSINESS',
  economy: 'BUSINESS',
  finance: 'BUSINESS',
  entertainment: 'ENTERTAINMENT',
  science: 'SCIENCE',
  health: 'HEALTH',
  national: 'NATION',
  bangladesh: 'NATION',
};

function buildGoogleNewsRssUrl(params: {
  query?: string;
  topic?: string;
  lang: 'bn' | 'en';
}): string {
  const locale =
    params.lang === 'bn'
      ? 'hl=bn&gl=BD&ceid=BD:bn'
      : 'hl=en-US&gl=US&ceid=US:en';

  const cleanQuery = (params.query || '').trim();
  if (cleanQuery) {
    return `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQuery)}&${locale}`;
  }

  const normalizedTopic = (params.topic || '').trim().toLowerCase();
  const topicCode = GOOGLE_NEWS_TOPICS[normalizedTopic];
  if (topicCode) {
    return `https://news.google.com/rss/headlines/section/topic/${topicCode}?${locale}`;
  }

  return `https://news.google.com/rss?${locale}`;
}

export async function fetchLiveNews(params?: {
  query?: string | null;
  topic?: string | null;
  lang?: 'bn' | 'en' | 'auto' | null;
  limit?: number;
}): Promise<LiveNewsResult> {
  const query = (params?.query || '').trim().slice(0, 120);
  const topic = (params?.topic || '').trim().toLowerCase().slice(0, 40) || 'general';
  const limit = Math.max(1, Math.min(8, Math.round(params?.limit ?? 5)));
  const fetchedAt = new Date().toISOString();

  let resolvedLang: 'bn' | 'en' = 'bn';
  if (params?.lang === 'en') {
    resolvedLang = 'en';
  } else if (params?.lang === 'bn') {
    resolvedLang = 'bn';
  } else {
    // Auto-detect sensible edition based on query/topic
    if (/[\u0980-\u09FF]/.test(query) || /bangladesh|dhaka|bd|cricket/i.test(`${query} ${topic}`)) {
      resolvedLang = 'bn';
    } else if (query && /^[a-z0-9\s.,'"-]+$/i.test(query)) {
      resolvedLang = 'en';
    } else if (topic === 'world' || topic === 'tech' || topic === 'technology' || topic === 'science') {
      resolvedLang = 'en';
    } else {
      resolvedLang = 'bn';
    }
  }

  // Optional GNews API key if user configured GNEWS_API_KEY in environment
  const gnewsKey = process.env.GNEWS_API_KEY?.trim();
  if (gnewsKey) {
    try {
      const gnewsEndpoint = query
        ? `https://gnews.io/api/v4/search?q=${encodeURIComponent(query)}&lang=${resolvedLang}&max=${limit}&apikey=${encodeURIComponent(gnewsKey)}`
        : `https://gnews.io/api/v4/top-headlines?category=${encodeURIComponent(
            topic === 'tech' ? 'technology' : topic || 'general'
          )}&lang=${resolvedLang}&max=${limit}&apikey=${encodeURIComponent(gnewsKey)}`;
      const gn = await fetchJsonWithTimeout<{
        articles?: Array<{
          title?: string;
          description?: string;
          url?: string;
          publishedAt?: string;
          source?: { name?: string };
        }>;
      }>(gnewsEndpoint);
      const articles: LiveNewsArticle[] = (gn.articles || [])
        .map((a) => ({
          title: (a.title || '').trim(),
          summary: a.description?.trim().slice(0, 160),
          source: a.source?.name?.trim() || 'GNews',
          url: sanitizeExternalHttpUrl(a.url),
          publishedAt: a.publishedAt || '',
        }))
        .filter((a) => a.title && a.url)
        .slice(0, limit);

      if (articles.length > 0) {
        return {
          ok: true,
          query: query || undefined,
          topic,
          language: resolvedLang,
          articles,
          fetchedAt,
          providerLabel: 'GNews Live API',
        };
      }
    } catch {
      // Fall back smoothly to keyless Google News RSS
    }
  }

  // Primary keyless live source: Google News RSS
  const primaryUrl = buildGoogleNewsRssUrl({ query, topic, lang: resolvedLang });
  try {
    const xml = await fetchTextWithTimeout(primaryUrl);
    let articles = parseRssItems(xml, limit);

    // If Bengali query/topic returned 0 results, retry once in English edition
    if (articles.length === 0 && resolvedLang === 'bn') {
      const fallbackUrl = buildGoogleNewsRssUrl({ query, topic, lang: 'en' });
      const fallbackXml = await fetchTextWithTimeout(fallbackUrl);
      articles = parseRssItems(fallbackXml, limit);
    }

    if (articles.length > 0) {
      return {
        ok: true,
        query: query || undefined,
        topic,
        language: resolvedLang,
        articles,
        fetchedAt,
        providerLabel: 'Google News Live',
      };
    }
  } catch {
    // Fall through to Hacker News for tech/AI fallback if applicable
  }

  // Tech / AI resilience fallback via Hacker News Algolia API (keyless)
  if (/tech|ai|software|coding|science|startup/i.test(`${topic} ${query}`)) {
    try {
      const hnUrl = query
        ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${limit}`
        : `https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=${limit}`;
      const hn = await fetchJsonWithTimeout<{
        hits?: Array<{
          title?: string;
          url?: string;
          objectID?: string;
          created_at?: string;
          author?: string;
        }>;
      }>(hnUrl);
      const articles: LiveNewsArticle[] = (hn.hits || [])
        .map((h) => ({
          title: (h.title || '').trim(),
          source: 'Hacker News',
          url: sanitizeExternalHttpUrl(
            h.url || (h.objectID ? `https://news.ycombinator.com/item?id=${h.objectID}` : '')
          ),
          publishedAt: h.created_at || '',
        }))
        .filter((a) => a.title && a.url)
        .slice(0, limit);

      if (articles.length > 0) {
        return {
          ok: true,
          query: query || undefined,
          topic,
          language: 'en',
          articles,
          fetchedAt,
          providerLabel: 'Hacker News Live',
        };
      }
    } catch {
      // Exhausted fallbacks
    }
  }

  return {
    ok: false,
    query: query || undefined,
    topic,
    language: resolvedLang,
    articles: [],
    fetchedAt,
    providerLabel: 'Google News Live',
    error: 'Could not fetch live news right now. Please check internet connectivity.',
  };
}
