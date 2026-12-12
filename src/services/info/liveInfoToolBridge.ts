import { Type, type FunctionDeclaration } from '@google/genai';
import type { LiveInfoPayload } from '../../types/kitsu.ts';
import { fetchLiveNews, fetchLiveWeather } from './liveWeatherNewsService.ts';

export const GET_LIVE_WEATHER_TOOL: FunctionDeclaration = {
  name: 'get_live_weather',
  description:
    'Fetch live real-time weather, temperature, rain status, humidity, wind, and 3-day forecast for a city. Call ONLY when the user asks about current weather, rain, temperature, forecast, or whether they need an umbrella. Never call for ordinary chat.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      location: {
        type: Type.STRING,
        description:
          'City name (e.g., "Dhaka", "Chattogram", "Sylhet", "London"). Leave empty if the user did not specify a city so default Dhaka is used.',
      },
    },
  },
};

export const GET_LIVE_NEWS_TOOL: FunctionDeclaration = {
  name: 'get_live_news',
  description:
    'Fetch live real-time news headlines. Call ONLY when the user specifically asks for news, today’s headlines, breaking updates, or latest news on a topic (such as Bangladesh, world, tech/AI, cricket/sports, business). Never call for ordinary chat or general knowledge.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Optional search keywords for specific news (e.g., "AI", "Bangladesh cricket", "Bitcoin").',
      },
      topic: {
        type: Type.STRING,
        description:
          'Optional category: general, bangladesh, world, tech, sports, business, science, entertainment, health.',
      },
      lang: {
        type: Type.STRING,
        description: 'Preferred news edition language: "bn" (Bangladesh Bengali), "en" (International English), or "auto".',
      },
      limit: {
        type: Type.NUMBER,
        description: 'Number of headlines to fetch (1 to 8, default 5).',
      },
    },
  },
};

export const NON_GEMINI_LIVE_TOOL_DIRECTIVE =
  'ON-DEMAND LIVE TOOLS (DO NOT fetch or mention unless asked): ONLY if the user specifically asks for live weather/rain or latest/today news, reply with ONLY this single line and nothing else: [[tool:get_live_weather {"location":"city"}]] OR [[tool:get_live_news {"query":"optional keywords","topic":"general|bangladesh|world|tech|sports|business","lang":"bn|en"}]]. Never output [[tool:...]] for regular conversation.';

export function isLiveInfoToolName(name: string): boolean {
  return (
    name === 'get_live_weather' ||
    name === 'getLiveWeather' ||
    name === 'get_live_news' ||
    name === 'getLiveNews'
  );
}

export async function executeLiveInfoToolCall(
  name: string,
  rawArgs: Record<string, unknown> = {}
): Promise<{
  payload: LiveInfoPayload;
  toolResultForModel: Record<string, unknown>;
}> {
  if (name === 'get_live_weather' || name === 'getLiveWeather') {
    const location = typeof rawArgs.location === 'string' ? rawArgs.location : '';
    const weather = await fetchLiveWeather({ location });
    return {
      payload: { kind: 'weather', weather },
      toolResultForModel: {
        ok: weather.ok,
        location: weather.location,
        country: weather.country,
        usedDefaultLocation: weather.usedDefaultLocation,
        conditionEn: weather.conditionEn,
        conditionBn: weather.conditionBn,
        temperatureC: weather.temperatureC,
        feelsLikeC: weather.feelsLikeC,
        humidityPct: weather.humidityPct,
        windKmh: weather.windKmh,
        precipitationMm: weather.precipitationMm,
        isRainy: weather.isRainy,
        forecastDaily: weather.forecastDaily,
        source: weather.source,
        fetchedAt: weather.fetchedAt,
        error: weather.error,
      },
    };
  }

  const query = typeof rawArgs.query === 'string' ? rawArgs.query : '';
  const topic = typeof rawArgs.topic === 'string' ? rawArgs.topic : 'general';
  const langRaw = typeof rawArgs.lang === 'string' ? rawArgs.lang.toLowerCase() : 'auto';
  const lang = langRaw === 'bn' || langRaw === 'en' ? langRaw : 'auto';
  const limit =
    typeof rawArgs.limit === 'number' && Number.isFinite(rawArgs.limit)
      ? Math.max(1, Math.min(8, Math.round(rawArgs.limit)))
      : 5;

  const news = await fetchLiveNews({ query, topic, lang, limit });
  return {
    payload: { kind: 'news', news },
    toolResultForModel: {
      ok: news.ok,
      query: news.query,
      topic: news.topic,
      language: news.language,
      providerLabel: news.providerLabel,
      fetchedAt: news.fetchedAt,
      articles: news.articles.map((a, idx) => ({
        index: idx + 1,
        title: a.title,
        source: a.source,
        publishedAt: a.publishedAt,
        url: a.url,
      })),
      error: news.error,
    },
  };
}

export function parseTextLiveToolCall(rawText: string): {
  name: 'get_live_weather' | 'get_live_news';
  args: Record<string, unknown>;
} | null {
  const match = /\[\[tool\s*:\s*(get_live_weather|get_live_news)\s*(\{[\s\S]*?\})?\s*\]\]/i.exec(
    rawText.trim()
  );
  if (!match) return null;
  const toolName =
    match[1].toLowerCase() === 'get_live_weather' ? 'get_live_weather' : 'get_live_news';
  let args: Record<string, unknown> = {};
  if (match[2]) {
    try {
      const parsed = JSON.parse(match[2]) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        args = parsed as Record<string, unknown>;
      }
    } catch {
      args = {};
    }
  }
  return { name: toolName, args };
}
