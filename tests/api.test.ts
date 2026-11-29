import assert from 'node:assert/strict';
import test from 'node:test';
import { routeApi } from '../src/server/api';
import { answerQuestion, medicalQuestionResponse, validateAsk } from '../src/server/ask';
import type { City } from '../src/shared/contracts';

const city: City = {
  id: '1', name: 'Delhi', region: 'Delhi',
  latitude: 28.6139, longitude: 77.209, provenance: 'chosen',
};

test('city search returns India locations from geocoding, not a hardcoded list', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('photon.komoot.io')) return Response.json({ features: [] });
    assert.match(String(input), /geocoding-api\.open-meteo\.com/);
    return Response.json({ results: [
      { id: 1, name: 'Delhi', admin1: 'Delhi', country_code: 'IN', latitude: 28.61, longitude: 77.2 },
      { id: 2, name: 'Other', admin1: '', country_code: 'US', latitude: 40, longitude: -70 },
    ] });
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/cities?q=Delhi'), {});
    assert.ok(response);
    assert.equal(response.status, 200);
    const body = await response.json() as { cities: City[] };
    assert.equal(body.cities.length, 1);
    assert.equal(body.cities[0]?.name, 'Delhi');
    assert.equal(body.cities[0]?.provenance, 'chosen');
  } finally {
    globalThis.fetch = previous;
  }
});

test('Photon neighborhood choice is reverified by OSM identity before Context and Ask', async () => {
  const previous = globalThis.fetch;
  const query = 'Bellandur, Bangalore';
  const photonId = `photon:N:456016705:${encodeURIComponent(query)}`;
  let photonCalls = 0;
  const airUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.host === 'photon.komoot.io') {
      photonCalls += 1;
      assert.equal(url.searchParams.get('q'), query);
      assert.equal(url.searchParams.get('countrycode'), 'IN');
      assert.equal(url.searchParams.get('osm_tag'), 'place');
      return Response.json({ features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [77.6770417, 12.9292114] },
          properties: { osm_type: 'N', osm_id: 456016705, osm_key: 'place', name: 'Bellanduru',
            district: 'Bellandur', state: 'Karnataka', countrycode: 'IN' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-70, 40] },
          properties: { osm_type: 'N', osm_id: 999, osm_key: 'place', name: 'Foreign', countrycode: 'US' } },
      ] });
    }
    if (url.host === 'geocoding-api.open-meteo.com') return Response.json({ results: [] });
    if (url.host === 'air-quality-api.open-meteo.com') {
      airUrls.push(String(url));
      return Response.json({ current: {
        time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
      } });
    }
    throw new Error('Unexpected provider');
  }) as typeof fetch;
  try {
    const search = await routeApi(new Request(`https://example.test/api/cities?q=${encodeURIComponent(query)}`), {});
    assert.equal(search?.status, 200);
    const found = await search!.json() as { cities: City[] };
    assert.equal(found.cities.length, 1);
    assert.deepEqual(found.cities[0], {
      id: photonId, name: 'Bellanduru', region: 'Bellandur · Karnataka',
      latitude: 12.9292114, longitude: 77.6770417, provenance: 'chosen',
    });
    const context = await routeApi(new Request(
      `https://example.test/api/context?origin=chosen&id=${encodeURIComponent(photonId)}&name=Spoofed&lat=6&lon=68`,
    ), {});
    assert.equal(context?.status, 200);
    const contextBody = await context!.json() as { context: { city: City } };
    assert.equal(contextBody.context.city.name, 'Bellanduru');
    assert.equal(contextBody.context.city.region, 'Bellandur · Karnataka');
    assert.ok(airUrls.some((url) => url.includes('latitude=12.9292') && url.includes('longitude=77.677')));
    const ask = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'How should I plan a school pickup?',
        city: { ...found.cities[0], name: 'Spoofed', latitude: 6, longitude: 68 } }),
    }), {});
    assert.equal(ask?.status, 200);
    assert.equal(photonCalls, 2); // Search plus one cached server verification shared with Ask.
  } finally {
    globalThis.fetch = previous;
  }
});

test('Photon choice with an unverified OSM ID is rejected before air lookup', async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls += 1;
    assert.match(String(input), /photon\.komoot\.io/);
    return Response.json({ features: [] });
  }) as typeof fetch;
  try {
    const id = `photon:N:456016706:${encodeURIComponent('Bellandur, Bangalore')}`;
    const response = await routeApi(new Request(
      `https://example.test/api/context?origin=chosen&id=${encodeURIComponent(id)}`,
    ), {});
    assert.equal(response?.status, 400);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test('rejects invalid coordinates before calling an air provider', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('Unexpected provider call'); }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/context?lat=0&lon=0&name=Bad&origin=precise'), {});
    assert.ok(response);
    assert.equal(response.status, 400);
  } finally {
    globalThis.fetch = previous;
  }
});

test('bootstrap returns general actions when approximate location is unavailable', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('Unexpected provider call'); }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/bootstrap'), {});
    assert.ok(response);
    const body = await response.json() as { context: { status: string }; advice: unknown[]; plan: unknown[] };
    assert.equal(body.context.status, 'general');
    assert.equal(body.advice.length, 3);
    assert.equal(body.plan.length, 3);
  } finally {
    globalThis.fetch = previous;
  }
});

test('bootstrap uses approximate Indian location with zero visitor input', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({
    latitude: 28.599998, longitude: 77.20001,
    current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
  })) as typeof fetch;
  try {
    const request = Object.assign(new Request('https://example.test/api/bootstrap'), {
      cf: { country: 'IN', city: 'Delhi', region: 'Delhi', latitude: '28.6139', longitude: '77.2090' },
    });
    const response = await routeApi(request, {});
    assert.ok(response);
    const body = await response.json() as {
      context: { status: string; city: City; reading: { kind: string } };
    };
    assert.equal(body.context.status, 'ready');
    assert.equal(body.context.city.name, 'Approximate location');
    assert.equal(body.context.city.provenance, 'inferred');
    assert.equal(body.context.reading.kind, 'modeled');
  } finally {
    globalThis.fetch = previous;
  }
});

test('non-Indian request metadata does not trigger an Indian local reading', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('Unexpected provider call'); }) as typeof fetch;
  try {
    const request = Object.assign(new Request('https://example.test/api/bootstrap'), {
      cf: { country: 'US', city: 'New York', latitude: '40.7', longitude: '-74.0' },
    });
    const response = await routeApi(request, {});
    assert.ok(response);
    const body = await response.json() as { context: { status: string; city: City | null } };
    assert.equal(body.context.status, 'general');
    assert.equal(body.context.city, null);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Ask validates browser input and falls back clearly without a model key', async () => {
  assert.equal(validateAsk({ question: 'Hi', city }), null);
  assert.ok(validateAsk({ question: 'How should I plan school pickup?', city }));
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({
    latitude: 28.599998, longitude: 77.20001,
    current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
  })) as typeof fetch;
  try {
    const answer = await answerQuestion({ question: 'How should I plan school pickup?', city }, {});
    assert.equal(answer.fallback, true);
    assert.equal(answer.grounded, true);
    assert.match(answer.answer, /school run today.*shared ride or public transport/i);
    assert.equal((answer.answer.match(/safe hour/gi) ?? []).length, 1);
    assert.doesNotMatch(answer.answer, /single outdoor reading cannot tell us/i);
    assert.match(answer.citedSourceUrl ?? '', /open-meteo/);
    const indoor = await answerQuestion({ question: 'What can I do about indoor air today?', city }, {});
    assert.match(indoor.answer, /stop incense or smoking.*suitable HEPA air cleaner/i);
    assert.match(indoor.answer, /cannot tell you what your indoor air is like/i);
  } finally {
    globalThis.fetch = previous;
  }
});

test('cross-site Ask requests are rejected before reaching the model', async () => {
  const response = await routeApi(new Request('https://example.test/api/ask', {
    method: 'POST',
    headers: { Origin: 'https://other.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'School pickup?', city }),
  }), {});
  assert.ok(response);
  assert.equal(response.status, 403);
});

test('Ask returns a grounded model answer without exposing its server key', async () => {
  const previous = globalThis.fetch;
  let providerBodyJson = '';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('geocoding-api')) return Response.json({
      id: 1, name: 'Delhi', admin1: 'Delhi', country_code: 'IN', latitude: 28.6139, longitude: 77.209,
    });
    if (String(input).includes('open-meteo')) return Response.json({
      latitude: 28.599998, longitude: 77.20001,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
    if (String(input).includes('/v1beta/interactions')) {
      providerBodyJson = String(init?.body);
      assert.equal((init?.headers as Record<string, string>)['x-goog-api-key'], 'test-only-secret');
      return Response.json({
        status: 'completed',
        steps: [{ type: 'model_output', content: [{
          type: 'text', text: '* **Today:** Keep the school pickup practical and avoid optional strenuous outdoor activity.',
        }] }],
      });
    }
    throw new Error('Unexpected provider');
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST',
      headers: { Origin: 'https://example.test', 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
      body: JSON.stringify({ question: 'How should I plan school pickup?', city }),
    }), { GEMINI_API_KEY: 'test-only-secret' });
    assert.ok(response);
    assert.equal(response.status, 200);
    const answer = await response.json() as { answer: string; fallback: boolean; grounded: boolean; answerType: string; citedSourceUrl: string; sampledAt: string };
    assert.equal(answer.fallback, false);
    assert.equal(answer.answerType, 'ai-generated');
    assert.equal(answer.grounded, true);
    assert.match(answer.answer, /^Today: Keep the school pickup practical/);
    assert.doesNotMatch(answer.answer, /\*/);
    assert.match(answer.citedSourceUrl, /open-meteo/);
    assert.ok(answer.sampledAt);
    assert.match(providerBodyJson, /"store":false/);
    assert.doesNotMatch(JSON.stringify(answer), /test-only-secret/);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Ask falls back to source-aware rules when the model provider fails', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('geocoding-api')) return Response.json({
      id: 1, name: 'Delhi', admin1: 'Delhi', country_code: 'IN', latitude: 28.6139, longitude: 77.209,
    });
    if (String(input).includes('open-meteo')) return Response.json({
      latitude: 28.599998, longitude: 77.20001,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
    return new Response('Provider unavailable', { status: 503 });
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.11' },
      body: JSON.stringify({ question: 'What about indoor air today?', city }),
    }), { GEMINI_API_KEY: 'test-only-secret' });
    assert.ok(response);
    const answer = await response.json() as { fallback: boolean; answerType: string; citedSourceUrl: string };
    assert.equal(answer.fallback, true);
    assert.equal(answer.answerType, 'rule-based');
    assert.match(answer.citedSourceUrl, /open-meteo/);
  } finally {
    globalThis.fetch = previous;
  }
});

test('chosen city ID is resolved server-side before air data is fetched', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url.includes('/v1/get')) return Response.json({
      id: 1, name: 'Canonical Delhi', admin1: 'Delhi', country_code: 'IN', latitude: 28.6139, longitude: 77.209,
    });
    if (url.includes('air-quality-api')) return Response.json({
      latitude: 28.6, longitude: 77.2,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
    throw new Error('Unexpected provider');
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request(
      'https://example.test/api/context?id=1&origin=chosen&name=Spoofed&lat=6&lon=68',
    ), {});
    assert.ok(response);
    assert.equal(response.status, 200);
    const body = await response.json() as { context: { city: City } };
    assert.equal(body.context.city.name, 'Canonical Delhi');
    assert.equal(body.context.city.latitude, 28.6139);
    assert.ok(urls.some((url) => url.includes('/v1/get?id=1')));
    assert.ok(urls.some((url) => url.includes('latitude=28.6139') && url.includes('longitude=77.209')));
  } finally {
    globalThis.fetch = previous;
  }
});

test('precise location uses neutral label and skips chosen-city lookup', async () => {
  const previous = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return Response.json({
      latitude: 28.6, longitude: 77.2,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request(
      'https://example.test/api/context?lat=28.6139&lon=77.209&origin=precise&name=Spoofed',
    ), {});
    assert.ok(response);
    assert.equal(response.status, 200);
    const body = await response.json() as { context: { city: City } };
    assert.equal(body.context.city.name, 'Your location');
    assert.ok(urls.every((url) => !url.includes('geocoding-api')));
  } finally {
    globalThis.fetch = previous;
  }
});

test('Ask throttles repeated requests from one Cloudflare client IP', async () => {
  const previous = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = (async () => {
    providerCalls += 1;
    return Response.json({
      latitude: 28.6, longitude: 77.2,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
  }) as typeof fetch;
  const precise: City = { ...city, id: 'current-location', name: 'Spoofed name', provenance: 'precise' };
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await routeApi(new Request('https://example.test/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.77' },
        body: JSON.stringify({ question: 'How should I plan today?', city: precise }),
      }), {});
      assert.equal(response?.status, 200);
    }
    const limited = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.77' },
      body: JSON.stringify({ question: 'How should I plan today?', city: precise }),
    }), {});
    assert.equal(limited?.status, 429);
    assert.equal(providerCalls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test('unsafe model certainty is replaced by labelled rule-based advice', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/v1/get')) return Response.json({
      id: 1, name: 'Delhi', admin1: 'Delhi', country_code: 'IN', latitude: 28.6139, longitude: 77.209,
    });
    if (url.includes('air-quality-api')) return Response.json({
      latitude: 28.6, longitude: 77.2,
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
    return Response.json({ status: 'completed', steps: [{
      type: 'model_output', content: [{ type: 'text', text: 'It is completely safe to run at 8 AM.' }],
    }] });
  }) as typeof fetch;
  try {
    const response = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.78' },
      body: JSON.stringify({ question: 'Can I run outside?', city }),
    }), { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(response?.status, 200);
    const answer = await response!.json() as { answer: string; fallback: boolean; answerType: string };
    assert.equal(answer.fallback, true);
    assert.equal(answer.answerType, 'rule-based');
    assert.doesNotMatch(answer.answer, /completely safe/i);
  } finally {
    globalThis.fetch = previous;
  }
});

test('medical questions receive deterministic safety guidance before any provider call', async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; throw new Error('Unexpected provider call'); }) as typeof fetch;
  try {
    for (const question of [
      'Should I take an extra inhaler dose now?',
      'I have asthma. Can I exercise outside?',
      'I have COPD. Should I go for a walk?',
      'Can you estimate my pollution dose, and should I take another dose?',
    ]) {
      assert.equal(medicalQuestionResponse(question)?.answerType, 'safety-guidance');
      const response = await routeApi(new Request('https://example.test/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.81' },
        body: JSON.stringify({ question, city }),
      }), { GEMINI_API_KEY: 'test-only-secret' });
      assert.equal(response?.status, 200);
      const answer = await response!.json() as { answer: string; answerType: string; grounded: boolean; citedSourceUrl: string | null; sampledAt: string | null };
      assert.equal(answer.answerType, 'safety-guidance');
      assert.equal(answer.grounded, false);
      assert.equal(answer.citedSourceUrl, null);
      assert.equal(answer.sampledAt, null);
      assert.match(answer.answer, /qualified clinician/i);
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});

test('personal pollution dose question stays in the air guidance flow', async () => {
  const previous = globalThis.fetch;
  const question = "Can I use today's air reading to estimate my pollution dose?";
  assert.equal(medicalQuestionResponse(question), null);
  assert.equal(medicalQuestionResponse(`${question} Should I change my inhaler?`)?.answerType, 'safety-guidance');
  let airCalls = 0;
  let modelCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('generativelanguage')) {
      modelCalls += 1;
      throw new Error('Model should not estimate personal dose');
    }
    airCalls += 1;
    return Response.json({ current: {
      time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
    } });
  }) as typeof fetch;
  try {
    const precise: City = { ...city, provenance: 'precise' };
    const response = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.85' },
      body: JSON.stringify({ question, city: precise }),
    }), { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(response?.status, 200);
    const answer = await response!.json() as { answer: string; answerType: string; grounded: boolean };
    assert.equal(answer.answerType, 'rule-based');
    assert.equal(answer.grounded, true);
    assert.match(answer.answer, /cannot estimate your personal pollution exposure or dose/i);
    assert.equal(airCalls, 1);
    assert.equal(modelCalls, 0);
  } finally {
    globalThis.fetch = previous;
  }
});

test('medication instructions in model output are discarded', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('air-quality-api')) return Response.json({
      current: { time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229 },
    });
    return Response.json({ status: 'completed', steps: [{
      type: 'model_output', content: [{ type: 'text', text: 'Take an extra inhaler dose now.' }],
    }] });
  }) as typeof fetch;
  try {
    const precise: City = { ...city, provenance: 'precise' };
    const response = await routeApi(new Request('https://example.test/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.82' },
      body: JSON.stringify({ question: 'How should I plan an outdoor walk?', city: precise }),
    }), { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(response?.status, 200);
    const answer = await response!.json() as { answer: string; answerType: string };
    assert.equal(answer.answerType, 'rule-based');
    assert.doesNotMatch(answer.answer, /inhaler dose/i);
  } finally {
    globalThis.fetch = previous;
  }
});

test('city search coalesces normalized India queries and caches the public result', async () => {
  const previous = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls += 1;
    const url = new URL(String(input));
    if (url.host === 'photon.komoot.io') {
      assert.equal(url.searchParams.get('countrycode'), 'IN');
      await gate;
      return Response.json({ features: [] });
    }
    assert.equal(url.searchParams.get('countryCode'), 'IN');
    await gate;
    return Response.json({ results: [{
      id: 99, name: 'Unique Place', country_code: 'IN', latitude: 20.12, longitude: 80.12,
    }] });
  }) as typeof fetch;
  try {
    const first = routeApi(new Request('https://example.test/api/cities?q=Unique%20Place', {
      headers: { 'CF-Connecting-IP': '203.0.113.83' },
    }), {});
    const second = routeApi(new Request('https://example.test/api/cities?q=unique%20%20place', {
      headers: { 'CF-Connecting-IP': '203.0.113.83' },
    }), {});
    assert.equal(calls, 2);
    release();
    const responses = await Promise.all([first, second]);
    assert.ok(responses.every((response) => response?.status === 200));
    const cached = await routeApi(new Request('https://example.test/api/cities?q=UNIQUE%20PLACE', {
      headers: { 'CF-Connecting-IP': '203.0.113.83' },
    }), {});
    assert.equal(cached?.status, 200);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = previous;
  }
});

test('chosen city verification is shared by Context and Ask and cached by ID', async () => {
  const previous = globalThis.fetch;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let geocodeCalls = 0;
  let airCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('geocoding-api')) {
      geocodeCalls += 1;
      await gate;
      return Response.json({
        id: 987, name: 'Verified Place', admin1: 'State', country_code: 'IN', latitude: 24.1234, longitude: 84.1234,
      });
    }
    airCalls += 1;
    return Response.json({ current: {
      time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
    } });
  }) as typeof fetch;
  try {
    const contextPending = routeApi(new Request('https://example.test/api/context?id=987&origin=chosen', {
      headers: { 'CF-Connecting-IP': '203.0.113.86' },
    }), {});
    const askPending = routeApi(new Request('https://example.test/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.86' },
      body: JSON.stringify({
        question: 'How should I plan today?',
        city: { ...city, id: '987', name: 'Spoofed name', latitude: 6, longitude: 68 },
      }),
    }), {});
    assert.equal(geocodeCalls, 1);
    release();
    const [contextResponse, askResponse] = await Promise.all([contextPending, askPending]);
    assert.equal(contextResponse?.status, 200);
    assert.equal(askResponse?.status, 200);
    const payload = await contextResponse!.json() as { context: { city: City } };
    assert.equal(payload.context.city.name, 'Verified Place');
    const again = await routeApi(new Request('https://example.test/api/context?id=987&origin=chosen', {
      headers: { 'CF-Connecting-IP': '203.0.113.86' },
    }), {});
    assert.equal(again?.status, 200);
    assert.equal(geocodeCalls, 1);
    assert.equal(airCalls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test('city and context routes return 429 after separate per-IP budgets', async () => {
  const previous = globalThis.fetch;
  let providerCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    providerCalls += 1;
    if (String(input).includes('geocoding-api')) return Response.json({ results: [] });
    if (String(input).includes('photon.komoot.io')) return Response.json({ features: [] });
    return Response.json({ current: {
      time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
    } });
  }) as typeof fetch;
  try {
    for (let index = 0; index < 30; index += 1) {
      const response = await routeApi(new Request('https://example.test/api/cities?q=QuotaPlace', {
        headers: { 'CF-Connecting-IP': '203.0.113.84' },
      }), {});
      assert.equal(response?.status, 200);
    }
    const cityLimited = await routeApi(new Request('https://example.test/api/cities?q=QuotaPlace', {
      headers: { 'CF-Connecting-IP': '203.0.113.84' },
    }), {});
    assert.equal(cityLimited?.status, 429);
    for (let index = 0; index < 12; index += 1) {
      const response = await routeApi(new Request('https://example.test/api/context?lat=21.1234&lon=81.1234&origin=precise', {
        headers: { 'CF-Connecting-IP': '203.0.113.84' },
      }), {});
      assert.equal(response?.status, 200);
    }
    const contextLimited = await routeApi(new Request('https://example.test/api/context?lat=21.1234&lon=81.1234&origin=precise', {
      headers: { 'CF-Connecting-IP': '203.0.113.84' },
    }), {});
    assert.equal(contextLimited?.status, 429);
    assert.equal(providerCalls, 3);
  } finally {
    globalThis.fetch = previous;
  }
});

test('missing Cloudflare IP does not use the low shared Ask limit', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ current: {
    time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
  } })) as typeof fetch;
  try {
    const precise: City = { ...city, provenance: 'precise' };
    for (let index = 0; index < 7; index += 1) {
      const response = await routeApi(new Request('https://example.test/api/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'How should I plan today?', city: precise }),
      }), {});
      assert.equal(response?.status, 200);
    }
  } finally {
    globalThis.fetch = previous;
  }
});
