import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { buildFastStreamSystemPrompt } from '../src/services/ai/providerAdapter.ts';
import {
  executeLiveInfoToolCall,
  isLiveInfoToolName,
  parseTextLiveToolCall,
} from '../src/services/info/liveInfoToolBridge.ts';
import {
  describeWmoWeatherCode,
  fetchLiveNews,
  fetchLiveWeather,
  normalizeWeatherLocation,
  parseRssItems,
  sanitizeExternalHttpUrl,
} from '../src/services/info/liveWeatherNewsService.ts';

const originalFetch = globalThis.fetch;
const prevOwmKey = process.env.OPENWEATHER_API_KEY;
const prevGnewsKey = process.env.GNEWS_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (prevOwmKey === undefined) delete process.env.OPENWEATHER_API_KEY;
  else process.env.OPENWEATHER_API_KEY = prevOwmKey;
  if (prevGnewsKey === undefined) delete process.env.GNEWS_API_KEY;
  else process.env.GNEWS_API_KEY = prevGnewsKey;
});

describe('Live Weather & Live News On-Demand Integration', () => {
  it('normalizes Bengali, Banglish, and English city names cleanly and defaults to Dhaka', () => {
    assert.deepEqual(normalizeWeatherLocation(''), { city: 'Dhaka', usedDefault: true });
    assert.deepEqual(normalizeWeatherLocation('ঢাকার আবহাওয়া'), {
      city: 'Dhaka',
      usedDefault: false,
    });
    assert.deepEqual(normalizeWeatherLocation('চট্টগ্রাম'), {
      city: 'Chattogram',
      usedDefault: false,
    });
    assert.deepEqual(normalizeWeatherLocation('লন্ডন'), { city: 'London', usedDefault: false });
    assert.deepEqual(normalizeWeatherLocation('Tokyo'), { city: 'Tokyo', usedDefault: false });

    const rain = describeWmoWeatherCode(63);
    assert.equal(rain.isRainy, true);
    assert.equal(rain.bn, 'বৃষ্টি');

    const clear = describeWmoWeatherCode(0);
    assert.equal(clear.isRainy, false);
    assert.equal(clear.bn, 'পরিষ্কার আকাশ');
  });

  it('parses RSS news items safely and blocks unsafe non-http URLs', () => {
    assert.equal(sanitizeExternalHttpUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeExternalHttpUrl('data:text/html,<script>'), '');
    assert.equal(
      sanitizeExternalHttpUrl('https://example.com/news/1'),
      'https://example.com/news/1'
    );

    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title><![CDATA[AI &amp; Robotics Boom in Dhaka - Daily Star]]></title>
          <link>https://example.com/story-1</link>
          <pubDate>Sat, 12 Dec 2026 08:00:00 GMT</pubDate>
          <source>Daily Star</source>
        </item>
        <item>
          <title>Unsafe Link Item</title>
          <link>javascript:evil()</link>
          <source>Bad Source</source>
        </item>
        <item>
          <title>Rain Alert &amp; Forecast</title>
          <link>https://example.com/story-2</link>
          <source>Prothom Alo</source>
        </item>
      </channel></rss>`;

    const items = parseRssItems(sampleXml, 5);
    assert.equal(items.length, 2);
    assert.equal(items[0].title, 'AI & Robotics Boom in Dhaka');
    assert.equal(items[0].source, 'Daily Star');
    assert.equal(items[0].url, 'https://example.com/story-1');
    assert.equal(items[1].title, 'Rain Alert & Forecast');
    assert.equal(items[1].source, 'Prothom Alo');
  });

  it('keeps initial system prompt free of preloaded weather/news and parses on-demand tool tags', () => {
    const prompt = buildFastStreamSystemPrompt('You are Kitsu.', [], false, '');
    assert.ok(!/Open-Meteo|Google News Live|temperature_2m/i.test(prompt));

    assert.equal(isLiveInfoToolName('get_live_weather'), true);
    assert.equal(isLiveInfoToolName('get_live_news'), true);
    assert.equal(isLiveInfoToolName('unknown_tool'), false);

    assert.equal(parseTextLiveToolCall('কেমন আছো কিৎসু?'), null);

    const weatherCall = parseTextLiveToolCall(
      '[[tool:get_live_weather {"location":"Sylhet"}]]'
    );
    assert.deepEqual(weatherCall, {
      name: 'get_live_weather',
      args: { location: 'Sylhet' },
    });

    const newsCall = parseTextLiveToolCall(
      '[[tool:get_live_news {"query":"Bangladesh cricket","topic":"sports","lang":"bn"}]]'
    );
    assert.deepEqual(newsCall, {
      name: 'get_live_news',
      args: { query: 'Bangladesh cricket', topic: 'sports', lang: 'bn' },
    });
  });

  it('fetches live weather via Open-Meteo when called on-demand', async () => {
    delete process.env.OPENWEATHER_API_KEY;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('geocoding-api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                name: 'Dhaka',
                country: 'Bangladesh',
                latitude: 23.7104,
                longitude: 90.4074,
                timezone: 'Asia/Dhaka',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.open-meteo.com')) {
        return new Response(
          JSON.stringify({
            timezone: 'Asia/Dhaka',
            current: {
              temperature_2m: 26.4,
              apparent_temperature: 28.1,
              relative_humidity_2m: 72,
              wind_speed_10m: 11.2,
              precipitation: 0,
              weather_code: 2,
              is_day: 1,
            },
            daily: {
              time: ['2026-12-12'],
              weather_code: [2],
              temperature_2m_max: [29],
              temperature_2m_min: [18],
              precipitation_probability_max: [15],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const weather = await fetchLiveWeather({ location: 'ঢাকা' });
    assert.equal(weather.ok, true);
    assert.equal(weather.location, 'Dhaka');
    assert.equal(weather.temperatureC, 26.4);
    assert.equal(weather.conditionBn, 'আংশিক মেঘলা');
    assert.equal(weather.source, 'Open-Meteo');
    assert.equal(weather.forecastDaily.length, 1);

    const exec = await executeLiveInfoToolCall('get_live_weather', { location: 'Dhaka' });
    assert.equal(exec.payload.kind, 'weather');
    assert.equal(exec.toolResultForModel.location, 'Dhaka');
  });

  it('fetches live news via Google News RSS when called on-demand', async () => {
    delete process.env.GNEWS_API_KEY;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('news.google.com/rss')) {
        return new Response(
          `<rss version="2.0"><channel>
            <item>
              <title>বাংলাদেশে নতুন প্রযুক্তি উদ্যোগ - প্রথম আলো</title>
              <link>https://news.example.com/bd-tech</link>
              <pubDate>Sat, 12 Dec 2026 07:30:00 GMT</pubDate>
              <source>প্রথম আলো</source>
            </item>
          </channel></rss>`,
          { status: 200, headers: { 'Content-Type': 'application/xml' } }
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const news = await fetchLiveNews({ query: 'প্রযুক্তি', lang: 'bn', limit: 3 });
    assert.equal(news.ok, true);
    assert.equal(news.language, 'bn');
    assert.equal(news.articles.length, 1);
    assert.equal(news.articles[0].title, 'বাংলাদেশে নতুন প্রযুক্তি উদ্যোগ');
    assert.equal(news.articles[0].source, 'প্রথম আলো');
  });
});
