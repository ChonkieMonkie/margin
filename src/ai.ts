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

// Optional explanations from a local model (LM Studio or Ollama, OpenAI-compatible API). The
// checker decides what is right; the model only puts the checker's finding into words for this
// step. In the app the request goes through the Rust core, which only reaches localhost.

import type { Issue } from '@margin/checker';
import { inApp } from './library/backend';

export interface AiSettings {
  /** "Explain more" under a flagged line. Off until the user turns it on. */
  enabled: boolean;
  /** The server's OpenAI-compatible base address, on this computer. */
  endpoint: string;
  /** The model's id as the server lists it; empty means the server's default. */
  model: string;
}

export const AI_DEFAULTS: AiSettings = { enabled: false, endpoint: 'http://localhost:1234/v1', model: '' };

/** Only addresses on this computer. */
export function isLocal(url: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(url.trim());
}

async function request(method: 'GET' | 'POST', url: string, body?: unknown): Promise<unknown> {
  if (!isLocal(url)) throw new Error('Only addresses on this computer (localhost) are allowed.');
  const data = body === undefined ? undefined : JSON.stringify(body);
  if (inApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const text = await invoke<string>('ai_request', { method, url, body: data ?? null });
    return JSON.parse(text);
  }
  // the browser preview (development only)
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: data });
  if (!r.ok) throw new Error(`The local model answered with an error (${r.status}).`);
  return r.json();
}

const base = (s: AiSettings) => s.endpoint.trim().replace(/\/+$/, '');

/** The models the server offers. */
export async function listModels(s: AiSettings): Promise<string[]> {
  const r = (await request('GET', `${base(s)}/models`)) as { data?: { id?: string }[] };
  return (r.data ?? []).map((m) => m.id ?? '').filter(Boolean);
}

const SYSTEM = [
  "You explain one step of a student's math solution.",
  'A computer algebra system has already checked the step and found what is wrong. Never judge whether the step is right yourself, and never contradict the checker.',
  'Explain why the step goes wrong, in two or three short sentences, about this step only and in the terms of the student\'s own line.',
  'Do not give the final answer of the exercise. Plain English; write math as LaTeX between $ signs.',
].join(' ');

/** Strip a model's thinking and tidy the text. */
function clean(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

/** One explanation for a flagged line, in a few seconds. */
export async function explain(s: AiSettings, issue: Issue, line: string, before: string | null): Promise<string> {
  const facts = [
    before ? `Line before: $${before}$` : null,
    `Student's line: $${line}$`,
    issue.step ? `Kind of step: ${issue.step.label}` : null,
    `Checker's finding: ${issue.message}`,
    issue.correct ? `A correct version of the line: $= ${issue.correct}$` : null,
    issue.hint ? `The rule: ${issue.hint}` : null,
  ].filter(Boolean);
  const r = (await request('POST', `${base(s)}/chat/completions`, {
    ...(s.model ? { model: s.model } : {}),
    temperature: 0.3,
    max_tokens: 300,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: facts.join('\n') },
      // some local models think first, which is too slow here: an empty thought skips it
      { role: 'assistant', content: '<think>\n\n</think>\n\n' },
    ],
  })) as { choices?: { message?: { content?: string } }[] };
  const text = clean(r.choices?.[0]?.message?.content ?? '');
  if (!text) throw new Error('The local model gave no answer.');
  return text;
}

/** Settings → Test: one short request, timed. */
export async function testModel(s: AiSettings): Promise<number> {
  const t0 = performance.now();
  await request('POST', `${base(s)}/chat/completions`, {
    ...(s.model ? { model: s.model } : {}),
    max_tokens: 5,
    messages: [
      { role: 'user', content: 'Answer with the word OK.' },
      { role: 'assistant', content: '<think>\n\n</think>\n\n' },
    ],
  });
  return (performance.now() - t0) / 1000;
}
