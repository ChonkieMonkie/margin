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

// Optional explanations from the AI provider the user picked (M5): Claude, ChatGPT, a local
// server (LM Studio, Ollama) or the built-in model (llama.cpp). The checker decides what is right;
// the model only puts the checker's finding into words for this step. In the app every request
// goes through the Rust core, which holds the API keys (in the system keychain) and only reaches
// the provider's own host or localhost.

import type { Issue } from '@margin/checker';

/** Inside the Tauri app (not the browser preview). */
const inApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type ProviderId = 'off' | 'claude' | 'openai' | 'local' | 'builtin';
export type CloudId = 'claude' | 'openai';
export type BuiltinId = 'small' | 'large';

export interface AiSettings {
  /** Off until the user picks a provider (user, 2026-12-13). */
  provider: ProviderId;
  /** The Claude model; the fast, cheap one by default. */
  claudeModel: string;
  /** The OpenAI model; empty means the newest "mini" model OpenAI lists. */
  openaiModel: string;
  /** The local server's OpenAI-compatible base address, on this computer (M3). */
  endpoint: string;
  /** The local server's model id; empty means the server's default (M3). */
  model: string;
  /** Which built-in model: a downloaded size, or the user's own .gguf file. */
  builtinModel: BuiltinId | 'file';
  /** The user's own .gguf file (Settings → Built-in → Advanced). */
  builtinFile: string;
  /** Cloud providers the user said not to ask about again before sending. */
  consented: CloudId[];
}

export const CLAUDE_DEFAULT = 'claude-haiku-5-5';

export const AI_DEFAULTS: AiSettings = {
  provider: 'off',
  claudeModel: CLAUDE_DEFAULT,
  openaiModel: '',
  endpoint: 'http://localhost:1234/v1',
  model: '',
  builtinModel: 'small',
  builtinFile: '',
  consented: [],
};

const PROVIDERS: ProviderId[] = ['off', 'claude', 'openai', 'local', 'builtin'];

/** Settings as saved, from any version since M3 (which had only `enabled`, `endpoint`, `model`). */
export function readAiSettings(d: unknown): AiSettings {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const str = (k: string, fallback: string) => (typeof o[k] === 'string' ? (o[k] as string) : fallback);
  const provider = PROVIDERS.includes(o.provider as ProviderId) ? (o.provider as ProviderId) : o.enabled === true ? 'local' : 'off';
  const endpoint = str('endpoint', AI_DEFAULTS.endpoint);
  return {
    provider,
    claudeModel: str('claudeModel', CLAUDE_DEFAULT) || CLAUDE_DEFAULT,
    openaiModel: str('openaiModel', ''),
    endpoint: isLocal(endpoint) ? endpoint : AI_DEFAULTS.endpoint,
    model: str('model', ''),
    builtinModel: o.builtinModel === 'large' || o.builtinModel === 'file' ? o.builtinModel : 'small',
    builtinFile: str('builtinFile', ''),
    consented: Array.isArray(o.consented) ? (o.consented as unknown[]).filter((c): c is CloudId => c === 'claude' || c === 'openai') : [],
  };
}

/** Only addresses on this computer. */
export function isLocal(url: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(url.trim());
}

export const isCloud = (p: ProviderId): p is CloudId => p === 'claude' || p === 'openai';

/** The company a cloud provider sends to. */
export const company = (p: CloudId) => (p === 'claude' ? 'Anthropic' : 'OpenAI');

/** A model id in words: "claude-haiku-5-5" → "Claude Haiku 5.5", "gpt-5.4-mini" → "GPT-5.4 mini". */
export function modelName(id: string): string {
  const c = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (c) return `Claude ${c[1][0].toUpperCase()}${c[1].slice(1)} ${c[2]}${c[3] ? `.${c[3]}` : ''}`;
  const g = /^gpt-([\d.]+)(?:-(.+))?$/.exec(id);
  if (g) return `GPT-${g[1]}${g[2] ? ` ${g[2]}` : ''}`;
  return id;
}

/** Who wrote an explanation, for its label "AI · …". */
export function authorOf(s: AiSettings): string {
  switch (s.provider) {
    case 'claude':
      return 'Claude';
    case 'openai':
      return 'ChatGPT';
    case 'local':
      return s.model || 'local model';
    default:
      return 'built-in model';
  }
}

/** The Claude models worth listing (newest first, as Anthropic lists them). */
export const claudeModels = (ids: string[]) => ids.filter((m) => m.startsWith('claude-'));

/** The OpenAI chat models worth listing: no audio, image, search or dated snapshot models. */
export function openaiModels(ids: string[]): string[] {
  return ids
    .filter((m) => /^(gpt-\d|o\d)/.test(m) && !/(audio|realtime|transcribe|tts|image|search|embedding|instruct|moderation|codex|deep-research|-\d{4}-\d{2}-\d{2}$)/.test(m))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

/** OpenAI's fast, cheap model: the newest "gpt-N-mini" it lists. */
export function openaiDefault(ids: string[]): string {
  const version = (m: string) => /^gpt-([\d.]+)-mini$/.exec(m)?.[1];
  const minis = ids.filter((m) => version(m) !== undefined);
  minis.sort((a, b) => version(b)!.localeCompare(version(a)!, 'en', { numeric: true }));
  return minis[0] ?? openaiModels(ids).find((m) => m.includes('mini')) ?? openaiModels(ids)[0] ?? '';
}

// ---------- talking to the Rust core ----------

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inApp()) throw new Error('This works in the installed app only.');
  const { invoke: call } = await import('@tauri-apps/api/core');
  try {
    return await call<T>(cmd, args);
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e), { cause: e });
  }
}

/** Checks a pasted key with one free request, keeps it in the keychain, and lists the models. */
export const saveKey = (provider: CloudId, key: string) => invoke<string[]>('ai_key_save', { provider, key });
/** The last four characters of the saved key, or null. */
export const keyHint = (provider: CloudId) => invoke<string | null>('ai_key_hint', { provider });
export const removeKey = (provider: CloudId) => invoke<void>('ai_key_remove', { provider });

/** The models a provider offers. */
export async function listModels(s: AiSettings, provider: ProviderId = s.provider): Promise<string[]> {
  if (provider === 'local' && !inApp()) {
    // the browser preview (development only)
    const r = await fetch(`${s.endpoint.replace(/\/+$/, '')}/models`);
    const d = (await r.json()) as { data?: { id?: string }[] };
    return (d.data ?? []).map((m) => m.id ?? '').filter(Boolean);
  }
  const ids = await invoke<string[]>('ai_models', { provider, endpoint: s.endpoint });
  return provider === 'claude' ? claudeModels(ids) : provider === 'openai' ? openaiModels(ids) : ids;
}

/** The model to send to, for the provider in use. */
async function modelFor(s: AiSettings): Promise<string> {
  switch (s.provider) {
    case 'claude':
      return s.claudeModel || CLAUDE_DEFAULT;
    case 'openai':
      return s.openaiModel || openaiDefault(await listModels(s, 'openai'));
    case 'local':
      return s.model;
    default:
      return s.builtinModel === 'file' ? s.builtinFile : s.builtinModel;
  }
}

interface Ask {
  system: string;
  user: string;
  maxTokens: number;
}

/** One request; `onText` gets the text piece by piece as it arrives. Returns the whole text. */
async function ask(s: AiSettings, a: Ask, onText: (piece: string) => void): Promise<string> {
  if (s.provider === 'off') throw new Error('AI explanations are off. Pick a provider in Settings.');
  if (!inApp()) throw new Error('Explanations work in the installed app only.');
  const { invoke: call, Channel } = await import('@tauri-apps/api/core');
  const channel = new Channel<string>();
  channel.onmessage = onText;
  const req = { provider: s.provider, model: await modelFor(s), endpoint: s.endpoint, ...a };
  try {
    return await call<string>('ai_ask', { ask: req, onText: channel });
  } catch (e) {
    throw new Error(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e), { cause: e });
  }
}

// ---------- the explanation ----------

const SYSTEM = [
  "You explain one step of a student's math solution.",
  'A computer algebra system has already checked the step and found what is wrong. Never judge whether the step is right yourself, and never contradict the checker.',
  "Explain why the step goes wrong, in two or three short sentences, about this step only and in the terms of the student's own line.",
  'Do not give the final answer of the exercise. Plain English; write math as LaTeX between $ signs.',
].join(' ');

/** What is sent: the lines up to the flagged one, the checker's note and the correct step. */
export function explainPrompt(issue: Issue, lines: string[], number: (k: number) => string): string {
  const last = lines.length - 1;
  return [
    `The student's solution so far, one line per row; line ${number(last)} is the one the checker flagged:`,
    ...lines.map((l, k) => `${number(k)}: $${l}$`),
    issue.step ? `Kind of step: ${issue.step.label}` : null,
    `Checker's finding: ${issue.message}`,
    issue.correct ? `A correct version of line ${number(last)}: $= ${issue.correct}$` : null,
    issue.hint ? `The rule: ${issue.hint}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Strip a model's thinking and tidy the text. */
export function clean(text: string): string {
  return text
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/^\s+/, '');
}

/** One explanation for a flagged line, streamed through `onText` (the text so far, cleaned). */
export async function explain(s: AiSettings, issue: Issue, lines: string[], number: (k: number) => string, onText: (soFar: string) => void): Promise<string> {
  let raw = '';
  const text = await ask(
    s,
    { system: SYSTEM, user: explainPrompt(issue, lines, number), maxTokens: isCloud(s.provider) ? 2000 : 400 },
    (piece) => {
      raw += piece;
      onText(clean(raw));
    },
  );
  const done = clean(text).trim();
  if (!done) throw new Error('The model gave no answer. Try again.');
  return done;
}

/** Settings → Test: one short request, timed. */
export async function testModel(s: AiSettings): Promise<number> {
  const t0 = performance.now();
  await ask(s, { system: 'Answer with one word.', user: 'Answer with the word OK.', maxTokens: isCloud(s.provider) ? 400 : 8 }, () => {});
  return (performance.now() - t0) / 1000;
}

// ---------- the built-in model ----------

export interface BuiltinModelStatus {
  id: BuiltinId;
  bytes: number;
  ready: boolean;
  partial: number;
}

export interface BuiltinStatus {
  supported: boolean;
  llama: boolean;
  llamaBytes: number;
  models: BuiltinModelStatus[];
  running: string | null;
  downloading: boolean;
}

export interface Progress {
  what: 'llama' | BuiltinId;
  done: number;
  total: number;
}

export const builtinStatus = () => invoke<BuiltinStatus>('builtin_status');

/** Downloads llama.cpp (the first time) and the model. */
export async function downloadBuiltin(model: BuiltinId | 'llama', onProgress: (p: Progress) => void): Promise<void> {
  if (!inApp()) throw new Error('This works in the installed app only.');
  const { Channel } = await import('@tauri-apps/api/core');
  const channel = new Channel<Progress>();
  channel.onmessage = onProgress;
  await invoke<void>('builtin_download', { model, onProgress: channel });
}

export const cancelDownload = () => invoke<void>('builtin_cancel');
/** Deletes one model, or (no id) everything Built-in downloaded. */
export const deleteBuiltin = (model?: BuiltinId) => invoke<void>('builtin_delete', { model: model ?? null });

/** Bytes in words: "2.7 GB", "24 MB". */
export function size(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
