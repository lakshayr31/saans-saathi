import assert from 'node:assert/strict';
import test from 'node:test';
import { answerQuestion } from '../src/server/ask';
import type { City } from '../src/shared/contracts';

test('Ask rejects a walking trip under air concern while allowing a transit answer', async () => {
  const previous = globalThis.fetch;
  const city: City = {
    id: 'point', name: 'Your location', region: '',
    latitude: 28.6139, longitude: 77.209, provenance: 'precise',
  };
  let modelCalls = 0;
  let systemInstruction = '';
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('generativelanguage')) {
      modelCalls += 1;
      const prompt = JSON.parse(String(init?.body)) as { system_instruction: string };
      systemInstruction = prompt.system_instruction;
      return Response.json({ status: 'completed', steps: [{
        type: 'model_output', content: [{
          type: 'text', text: modelCalls === 1
            ? 'Take a twenty-minute walk to the market instead of driving.'
            : 'Public transport or a shared ride can limit optional time near busy traffic.',
        }],
      }] });
    }
    return Response.json({ current: {
      time: Math.floor(Date.now() / 1000), pm2_5: 72.6, pm10: 75.2, us_aqi: 229,
    } });
  }) as typeof fetch;
  try {
    const input = { question: 'Should I walk to the market?', city };
    const unsafe = await answerQuestion(input, { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(unsafe.answerType, 'rule-based');
    assert.equal(unsafe.fallback, true);
    assert.match(unsafe.answer, /public transport or a shared ride/i);
    assert.doesNotMatch(unsafe.answer, /walk|cycl|bike|bicycle/i);
    assert.match(systemInstruction, /Do not recommend a walking or cycling trip/i);
    const safe = await answerQuestion(input, { GEMINI_API_KEY: 'test-only-secret' });
    assert.equal(safe.answerType, 'ai-generated');
    assert.match(safe.answer, /Public transport or a shared ride/i);
    assert.equal(modelCalls, 2);
  } finally {
    globalThis.fetch = previous;
  }
});
