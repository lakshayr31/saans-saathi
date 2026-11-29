import assert from 'node:assert/strict';
import test from 'node:test';
import { answerQuestion, GEMINI_MAX_CALLS_PER_DAY, GEMINI_MAX_CALLS_PER_MINUTE } from '../src/server/ask';
import { createProviderBudget } from '../src/server/providerBudget';
import type { City } from '../src/shared/contracts';

test('Gemini outbound limit falls back to rule guidance after five calls', async () => {
  const previous = globalThis.fetch;
  const city: City = {
    id: 'test-point', name: 'Your location', region: '',
    latitude: 25.1234, longitude: 85.1234, provenance: 'precise',
  };
  let airCalls = 0;
  let modelCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes('generativelanguage')) {
      modelCalls += 1;
      return Response.json({ status: 'completed', steps: [{
        type: 'model_output', content: [{ type: 'text', text: 'Keep optional outdoor activity flexible today.' }],
      }] });
    }
    airCalls += 1;
    return Response.json({ current: {
      time: Math.floor(Date.now() / 1000), pm2_5: 42, pm10: 60, us_aqi: 120,
    } });
  }) as typeof fetch;
  try {
    for (let index = 0; index < GEMINI_MAX_CALLS_PER_MINUTE; index += 1) {
      const result = await answerQuestion({ question: 'How should I plan today?', city }, { GEMINI_API_KEY: 'test-only-secret' });
      assert.equal(result.answerType, 'ai-generated');
    }
    const limited = await answerQuestion({ question: 'How should I plan today?', city }, { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(limited.answerType, 'rule-based');
    assert.equal(limited.fallback, true);
    assert.equal(modelCalls, GEMINI_MAX_CALLS_PER_MINUTE);
    assert.equal(airCalls, 1);
  } finally {
    globalThis.fetch = previous;
  }
});

test('Gemini daily window caps outbound attempts at one hundred', () => {
  const consume = createProviderBudget([
    { maxCalls: GEMINI_MAX_CALLS_PER_MINUTE, durationMs: 60_000 },
    { maxCalls: GEMINI_MAX_CALLS_PER_DAY, durationMs: 24 * 60 * 60_000 },
  ]);
  for (let minute = 0; minute < GEMINI_MAX_CALLS_PER_DAY / GEMINI_MAX_CALLS_PER_MINUTE; minute += 1) {
    for (let call = 0; call < GEMINI_MAX_CALLS_PER_MINUTE; call += 1) {
      assert.equal(consume(minute * 60_000), true);
    }
  }
  assert.equal(consume(20 * 60_000), false);
  assert.equal(consume(24 * 60 * 60_000), true);
});
