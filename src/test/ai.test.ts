// Margin, a math notebook that checks your solutions line by line.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

import { describe, expect, it } from 'vitest';
import type { Issue } from '@margin/checker';
import { AI_DEFAULTS, clean, explainPrompt, modelName, openaiDefault, openaiModels, readAiSettings } from '../ai';

describe('AI settings from earlier versions', () => {
  it('is off when nothing was saved', () => {
    expect(readAiSettings(undefined)).toEqual(AI_DEFAULTS);
  });
  it('keeps an M3 local server that was turned on', () => {
    const s = readAiSettings({ enabled: true, endpoint: 'http://localhost:11434/v1', model: 'qwen3.5-9b' });
    expect(s.provider).toBe('local');
    expect(s.endpoint).toBe('http://localhost:11434/v1');
    expect(s.model).toBe('qwen3.5-9b');
  });
  it('keeps M3 explanations off when they were off', () => {
    expect(readAiSettings({ enabled: false, endpoint: 'http://localhost:1234/v1', model: '' }).provider).toBe('off');
  });
  it('never accepts an address off this computer', () => {
    expect(readAiSettings({ provider: 'local', endpoint: 'http://example.com/v1' }).endpoint).toBe(AI_DEFAULTS.endpoint);
  });
  it('drops unknown values', () => {
    const s = readAiSettings({ provider: 'gemini', builtinModel: 'huge', consented: ['claude', 'x'] });
    expect(s.provider).toBe('off');
    expect(s.builtinModel).toBe('small');
    expect(s.consented).toEqual(['claude']);
  });
});

describe('models', () => {
  it('names models in words', () => {
    expect(modelName('claude-haiku-5-5')).toBe('Claude Haiku 5.5');
    expect(modelName('claude-opus-4-1-20250805')).toBe('Claude Opus 4.1');
    expect(modelName('claude-sonnet-5')).toBe('Claude Sonnet 5');
    expect(modelName('gpt-5.4-mini')).toBe('GPT-5.4 mini');
    expect(modelName('o4-mini')).toBe('o4-mini');
  });
  it('picks the newest OpenAI mini model', () => {
    const ids = ['gpt-4.1-mini', 'gpt-5-mini', 'gpt-5.4-mini', 'gpt-5.10-mini', 'gpt-5.4', 'gpt-5.4-mini-2026-03-01', 'text-embedding-3-small'];
    expect(openaiDefault(ids)).toBe('gpt-5.10-mini');
    expect(openaiModels(ids)).not.toContain('text-embedding-3-small');
    expect(openaiModels(ids)).not.toContain('gpt-5.4-mini-2026-03-01');
  });
});

describe('what an explanation sends', () => {
  const issue = {
    severity: 'error',
    message: 'Wrong sign in front of the integral.',
    correct: '[x e^x]_0^1 - \\int_0^1 e^x\\,dx',
    hint: 'By parts gives uv - \\int u\'v.',
    step: { label: 'Integration by parts' },
  } as unknown as Issue;
  it('has the lines up to the flagged one, the note and the correct step, and nothing else', () => {
    const p = explainPrompt(issue, ['\\int_0^1 x e^x\\,dx', '= [x e^x]_0^1 + \\int_0^1 e^x\\,dx'], (k) => String(k + 1));
    expect(p).toContain('line 2 is the one the checker flagged');
    expect(p).toContain('1: $\\int_0^1 x e^x\\,dx$');
    expect(p).toContain("Checker's finding: Wrong sign");
    expect(p).toContain('A correct version of line 2: $= [x e^x]_0^1 - ');
    expect(p.split('\n')).toHaveLength(7);
  });
  it('strips a model’s thinking, also while it is still coming', () => {
    expect(clean('<think>hmm</think>\n\nThe sign is wrong.')).toBe('The sign is wrong.');
    expect(clean('<think>still thinking')).toBe('');
  });
});
