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

// Settings → AI explanations (M5, board "AIProviders", option A): a card per provider, each saying
// where the lines go. The chosen card opens to show its key, model and test. Off by default.

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  CLAUDE_DEFAULT,
  builtinStatus,
  cancelDownload,
  company,
  deleteBuiltin,
  downloadBuiltin,
  isLocal,
  keyHint,
  listModels,
  modelName,
  openaiDefault,
  removeKey,
  saveKey,
  size,
  testModel,
  type AiSettings,
  type BuiltinId,
  type BuiltinStatus,
  type CloudId,
  type Progress,
  type ProviderId,
} from './ai';
import { Dialog } from './Dialog';
import type { Settings } from './draft';
import { inApp } from './library/backend';

type Patch = (patch: Partial<AiSettings>) => void;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const CARDS: { id: ProviderId; name: string; sub: string; where: string; local: boolean }[] = [
  { id: 'off', name: 'Off', sub: 'No explanations from a model. Everything else works as before.', where: 'Nothing is sent', local: true },
  { id: 'claude', name: 'Claude', sub: 'Anthropic’s models, with your own API key.', where: 'Sent to Anthropic', local: false },
  { id: 'openai', name: 'ChatGPT', sub: 'OpenAI’s models, with your own API key.', where: 'Sent to OpenAI', local: false },
  { id: 'local', name: 'Local server', sub: 'LM Studio or Ollama, running on this computer.', where: 'Stays on this computer', local: true },
  { id: 'builtin', name: 'Built-in', sub: 'A small model that runs inside Margin. One download.', where: 'Stays on this computer', local: true },
];

// ---------- the built-in download, kept while the settings page is closed ----------

interface Download {
  running: boolean;
  progress: Progress | null;
  error: string;
}
let download: Download = { running: false, progress: null, error: '' };
const listeners = new Set<() => void>();
function setDownload(patch: Partial<Download>) {
  download = { ...download, ...patch };
  listeners.forEach((l) => l());
}
const useDownload = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => download,
  );
async function startDownload(model: BuiltinId | 'llama', after: () => void) {
  if (download.running) return;
  setDownload({ running: true, progress: null, error: '' });
  try {
    await downloadBuiltin(model, (progress) => setDownload({ progress }));
    setDownload({ running: false, progress: null });
  } catch (e) {
    const m = message(e);
    setDownload({ running: false, progress: null, error: m === 'Cancelled.' ? '' : m });
  }
  after();
}

// ---------- the section ----------

export function AiSection({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const ai = settings.ai;
  const set: Patch = (patch) => update({ ai: { ...ai, ...patch } });
  const [status, setStatus] = useState<BuiltinStatus | null>(null);
  const [leaving, setLeaving] = useState<ProviderId | null>(null);
  const refresh = useCallback(() => {
    if (!inApp()) return;
    builtinStatus().then(setStatus, () => setStatus(null));
  }, []);
  useEffect(refresh, [refresh, ai.provider]);

  const downloaded = status ? (status.llama ? status.llamaBytes : 0) + status.models.reduce((n, m) => n + (m.ready ? m.bytes : m.partial), 0) : 0;
  const pick = (p: ProviderId) => {
    if (p === ai.provider) return;
    if (ai.provider === 'builtin' && downloaded > 0 && !download.running) setLeaving(p);
    else set({ provider: p });
  };

  return (
    <section>
      <h2>AI explanations</h2>
      <p className="section-help">“Explain more” under a flagged line asks a model to explain that step in plain words. The checker still decides what is right; the model only explains.</p>
      <div className="ai-cards" role="radiogroup" aria-label="AI provider">
        {CARDS.map((c) => {
          const on = ai.provider === c.id;
          return (
            <div key={c.id} className={`ai-card ${on ? 'on' : ''}`}>
              <label className="ai-card-head">
                <input type="radio" name="ai-provider" checked={on} onChange={() => pick(c.id)} />
                <span className="ai-card-text">
                  <span className="setting-name">{c.name}</span>
                  <span className="setting-help">{c.sub}</span>
                </span>
                <span className={`where ${c.local ? 'local' : 'cloud'}`}>{c.where}</span>
              </label>
              {on && (c.id === 'claude' || c.id === 'openai') && <CloudBody key={c.id} provider={c.id} ai={ai} set={set} />}
              {on && c.id === 'local' && <LocalBody ai={ai} set={set} />}
              {on && c.id === 'builtin' && <BuiltinBody ai={ai} set={set} status={status} refresh={refresh} />}
            </div>
          );
        })}
      </div>
      {leaving && (
        <Dialog
          title="Delete the built-in model too?"
          onCancel={() => setLeaving(null)}
          buttons={[
            {
              label: 'Keep it',
              onClick: () => {
                set({ provider: leaving });
                setLeaving(null);
              },
            },
            {
              label: 'Delete',
              kind: 'danger',
              onClick: () => {
                const to = leaving;
                setLeaving(null);
                deleteBuiltin().then(refresh, refresh);
                set({ provider: to });
              },
            },
          ]}
        >
          <p>llama.cpp and the downloaded model take {size(downloaded)} in Margin’s data folder. Keep them to switch back later without downloading again.</p>
        </Dialog>
      )}
    </section>
  );
}

function TestRow({ ai, help }: { ai: AiSettings; help?: string }) {
  const [test, setTest] = useState<{ state: 'idle' | 'busy' | 'ok' | 'failed'; text: string }>({ state: 'idle', text: '' });
  const run = () => {
    setTest({ state: 'busy', text: '' });
    testModel(ai).then(
      (s) => setTest({ state: 'ok', text: `✓ Answered in ${s.toFixed(1)} s` }),
      (e: unknown) => setTest({ state: 'failed', text: message(e) }),
    );
  };
  return (
    <div className="ai-row">
      <div>
        <div className="setting-name">Test</div>
        <div className={`setting-help ${test.state === 'ok' ? 'ok' : test.state === 'failed' ? 'bad' : ''}`} role="status">
          {test.state === 'idle' ? (help ?? 'Ask the model for one word.') : test.state === 'busy' ? 'Waiting for the model…' : test.text}
        </div>
      </div>
      <button className="quiet small" onClick={run} disabled={test.state === 'busy'}>
        Test
      </button>
    </div>
  );
}

// ---------- Claude and ChatGPT ----------

function CloudBody({ provider, ai, set }: { provider: CloudId; ai: AiSettings; set: Patch }) {
  const who = company(provider);
  // undefined: still reading the keychain; null: no key saved
  const [hint, setHint] = useState<string | null | undefined>(() => (inApp() ? undefined : null));
  const [typed, setTyped] = useState('');
  const [editing, setEditing] = useState(false);
  const [phase, setPhase] = useState<{ state: 'idle' | 'checking' | 'rejected'; text: string }>({ state: 'idle', text: '' });
  const [models, setModels] = useState<string[] | null>(null);
  const [modelsError, setModelsError] = useState('');
  const current = provider === 'claude' ? ai.claudeModel || CLAUDE_DEFAULT : ai.openaiModel;

  useEffect(() => {
    if (!inApp()) return;
    keyHint(provider).then(setHint, (e: unknown) => {
      setHint(null);
      setPhase({ state: 'rejected', text: message(e) });
    });
  }, [provider]);

  useEffect(() => {
    if (!hint) return;
    let live = true;
    listModels(ai, provider).then(
      (m) => {
        if (!live) return;
        setModels(m);
        setModelsError('');
        if (provider === 'openai' && !ai.openaiModel) set({ openaiModel: openaiDefault(m) });
      },
      (e: unknown) => live && setModelsError(message(e)),
    );
    return () => {
      live = false;
    };
    // the list only depends on the key; `ai` changes with every setting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint, provider]);

  const save = () => {
    const key = typed.trim();
    if (!key) return;
    setPhase({ state: 'checking', text: '' });
    saveKey(provider, key).then(
      (m) => {
        setHint(key.slice(-4));
        setTyped('');
        setEditing(false);
        setPhase({ state: 'idle', text: '' });
        setModels(provider === 'claude' ? m.filter((x) => x.startsWith('claude-')) : null);
      },
      (e: unknown) => setPhase({ state: 'rejected', text: message(e) }),
    );
  };
  const remove = () => {
    removeKey(provider).then(
      () => {
        setHint(null);
        setModels(null);
      },
      (e: unknown) => setPhase({ state: 'rejected', text: message(e) }),
    );
  };

  const showInput = hint === null || editing;
  const options = models ? (models.includes(current) || !current ? models : [current, ...models]) : current ? [current] : [];
  return (
    <div className="ai-card-body">
      <div className={`ai-row ${showInput ? 'stack' : ''}`}>
        <div>
          <div className="setting-name">
            <label htmlFor={`key-${provider}`}>API key</label>
          </div>
          <div className={`setting-help ${phase.state === 'rejected' ? 'bad' : ''}`} role="status">
            {phase.state === 'rejected'
              ? phase.text
              : phase.state === 'checking'
                ? `Checking the key with ${who}…`
                : showInput
                  ? `Kept in the system keychain, never in Margin’s files. Get one at ${provider === 'claude' ? 'console.anthropic.com' : 'platform.openai.com'}. Calls are billed to your ${who} account.`
                  : 'Kept in the system keychain. Only the last four characters are shown.'}
          </div>
        </div>
        {hint === undefined ? null : showInput ? (
          <div className="ai-key">
            <input
              id={`key-${provider}`}
              className="text-input mono"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="Paste your API key"
              value={typed}
              disabled={phase.state === 'checking'}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
            />
            <button className="primary" onClick={save} disabled={!typed.trim() || phase.state === 'checking'}>
              Save
            </button>
            {editing && (
              <button className="quiet small" onClick={() => setEditing(false)}>
                Cancel
              </button>
            )}
          </div>
        ) : (
          <div className="ai-key">
            <span className="key-saved mono">••••••••{hint}</span>
            <button className="quiet small" onClick={() => setEditing(true)}>
              Change
            </button>
            <button className="quiet danger" onClick={remove}>
              Remove
            </button>
          </div>
        )}
      </div>
      {hint && (
        <>
          <div className="ai-row">
            <div>
              <div className="setting-name">
                <label htmlFor={`model-${provider}`}>Model</label>
              </div>
              <div className={`setting-help ${modelsError ? 'bad' : ''}`}>{modelsError || 'Fast and cheap is enough to explain one step.'}</div>
            </div>
            <select
              id={`model-${provider}`}
              value={current}
              onChange={(e) => set(provider === 'claude' ? { claudeModel: e.target.value } : { openaiModel: e.target.value })}
            >
              {options.map((m) => (
                <option key={m} value={m}>
                  {modelName(m)}
                </option>
              ))}
            </select>
          </div>
          <TestRow ai={ai} />
        </>
      )}
    </div>
  );
}

// ---------- LM Studio, Ollama ----------

function LocalBody({ ai, set }: { ai: AiSettings; set: Patch }) {
  const [endpoint, setEndpoint] = useState(ai.endpoint);
  const [models, setModels] = useState<string[] | null>(null);
  const endpointOk = isLocal(endpoint);
  useEffect(() => {
    let live = true;
    listModels(ai, 'local').then(
      (m) => live && setModels(m),
      () => live && setModels(null),
    );
    return () => {
      live = false;
    };
  }, [ai]);
  return (
    <div className="ai-card-body">
      <div className="ai-row">
        <div>
          <div className="setting-name">
            <label htmlFor="ai-endpoint">Endpoint</label>
          </div>
          <div className="setting-help">{endpointOk ? 'LM Studio: http://localhost:1234/v1, Ollama: http://localhost:11434/v1.' : 'Only addresses on this computer (http://localhost:…) are allowed.'}</div>
        </div>
        <input
          id="ai-endpoint"
          className={`text-input ${endpointOk ? '' : 'invalid'}`}
          value={endpoint}
          spellCheck={false}
          onChange={(e) => setEndpoint(e.target.value)}
          onBlur={() => endpointOk && endpoint !== ai.endpoint && set({ endpoint: endpoint.trim() })}
        />
      </div>
      <div className="ai-row">
        <div>
          <div className="setting-name">
            <label htmlFor="ai-model">Model</label>
          </div>
          <div className="setting-help">{models ? 'As listed by the server.' : 'The server did not answer; type the id, or leave it empty for its default.'}</div>
        </div>
        {models && models.length ? (
          <select id="ai-model" value={ai.model} onChange={(e) => set({ model: e.target.value })}>
            <option value="">Server default</option>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <input id="ai-model" className="text-input" value={ai.model} spellCheck={false} placeholder="Server default" onChange={(e) => set({ model: e.target.value })} />
        )}
      </div>
      <TestRow ai={ai} />
    </div>
  );
}

// ---------- the built-in model ----------

const SIZES: { id: BuiltinId; name: string; text: string }[] = [
  { id: 'small', name: 'Small', text: 'Fast: an answer in a few seconds on most laptops. Short, plain explanations. Works with 8 GB of memory.' },
  { id: 'large', name: 'Larger', text: 'Better at longer reasoning, about twice as slow. Needs 16 GB of memory to run well.' },
];

function BuiltinBody({ ai, set, status, refresh }: { ai: AiSettings; set: Patch; status: BuiltinStatus | null; refresh: () => void }) {
  const dl = useDownload();
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    // a download started before the page was opened
    if (status?.downloading && !dl.running) {
      const t = setInterval(refresh, 1500);
      return () => clearInterval(t);
    }
  }, [status?.downloading, dl.running, refresh]);

  if (!inApp()) return <div className="ai-card-body setting-help">The built-in model works in the installed app only.</div>;
  if (!status) return <div className="ai-card-body setting-help">Looking for the built-in model…</div>;
  if (!status.supported) return <div className="ai-card-body setting-help">The built-in model is not available for this computer.</div>;

  const own = ai.builtinModel === 'file';
  const chosen = status.models.find((m) => m.id === (own ? 'small' : ai.builtinModel))!;
  const name = SIZES.find((s) => s.id === chosen.id)!.name;
  const llamaNeed = status.llama ? 0 : status.llamaBytes;

  const progress = dl.progress;
  const downloading = dl.running || status.downloading;
  const progressRow = downloading ? (
    <div className="ai-row column">
      <div className="ai-progress">
        <span>
          {!progress
            ? 'Starting the download…'
            : progress.what === 'llama'
              ? `llama.cpp: ${size(progress.done)} of ${size(progress.total)}`
              : `${size(progress.done)} of ${size(progress.total)}`}
        </span>
        <span className="bar">
          <span style={{ width: `${progress && progress.total ? Math.min(100, (100 * progress.done) / progress.total) : 0}%` }} />
        </span>
        <span className="muted">{progress && progress.total ? `${Math.floor((100 * progress.done) / progress.total)} %` : ''}</span>
        <button className="quiet small" onClick={() => void cancelDownload()}>
          Cancel
        </button>
      </div>
      <div className="setting-help">You can keep working. If the download stops, it goes on from where it was.</div>
    </div>
  ) : null;

  const pickFile = async () => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ multiple: false, directory: false, filters: [{ name: 'Model file', extensions: ['gguf'] }] });
    if (typeof path === 'string') set({ builtinModel: 'file', builtinFile: path });
  };

  return (
    <div className="ai-card-body">
      {!own && (
        <div className="ai-sizes" role="radiogroup" aria-label="Model size">
          {SIZES.map((s) => {
            const m = status.models.find((x) => x.id === s.id)!;
            return (
              <label key={s.id} className={`ai-size ${ai.builtinModel === s.id ? 'on' : ''}`}>
                <input type="radio" name="builtin-size" checked={ai.builtinModel === s.id} disabled={downloading} onChange={() => set({ builtinModel: s.id })} />
                <span>
                  <span className="setting-name">
                    {s.name} <span className="muted">· {size(m.bytes)}</span>
                    {m.ready && <span className="ok"> · downloaded</span>}
                  </span>
                  <span className="setting-help">{s.text}</span>
                </span>
              </label>
            );
          })}
        </div>
      )}
      {own && (
        <div className="ai-row">
          <div>
            <div className="setting-name">Your model file</div>
            <div className="setting-help mono path">{ai.builtinFile}</div>
          </div>
          <button className="quiet small" onClick={() => set({ builtinModel: 'small' })}>
            Use a downloaded model
          </button>
        </div>
      )}
      {downloading
        ? progressRow
        : !own && !chosen.ready
          ? (
            <div className="ai-row">
              <div>
                <div className="setting-name">
                  {name} model · {size(chosen.bytes + llamaNeed)}
                </div>
                <div className={`setting-help ${dl.error ? 'bad' : ''}`} role="status">
                  {dl.error ||
                    (chosen.partial > 0
                      ? `${size(chosen.partial)} downloaded so far; it goes on from there.`
                      : `Downloaded once into Margin’s data folder${llamaNeed ? ', with llama.cpp to run it' : ''}. Works offline after that.`)}
                </div>
              </div>
              <button className="primary" onClick={() => void startDownload(chosen.id, refresh)}>
                {chosen.partial > 0 ? 'Go on' : 'Download'}
              </button>
            </div>
          )
          : own && !status.llama
            ? (
              <div className="ai-row">
                <div>
                  <div className="setting-name">llama.cpp · {size(status.llamaBytes)}</div>
                  <div className={`setting-help ${dl.error ? 'bad' : ''}`}>{dl.error || 'Runs your model file. Downloaded once.'}</div>
                </div>
                <button className="primary" onClick={() => void startDownload('llama', refresh)}>
                  Download
                </button>
              </div>
            )
            : (
              <>
                <TestRow ai={ai} help="Starts when you press “Explain more”, stops after 10 minutes without use. The first answer takes a few seconds longer." />
                {!own && (
                  <div className="ai-row">
                    <div className="setting-help">The {name.toLowerCase()} model takes {size(chosen.bytes)} in Margin’s data folder.</div>
                    <button className="quiet danger" onClick={() => setConfirmDelete(true)}>
                      Delete the model
                    </button>
                  </div>
                )}
              </>
            )}
      <details className="ai-advanced">
        <summary>Advanced</summary>
        <div className="ai-row">
          <div className="setting-help">Use another model file (.gguf) that you have on this computer. Margin only reads it.</div>
          <button className="quiet small" onClick={() => void pickFile()} disabled={downloading}>
            Choose a file…
          </button>
        </div>
      </details>
      {confirmDelete && (
        <Dialog
          title={`Delete the ${name.toLowerCase()} model?`}
          onCancel={() => setConfirmDelete(false)}
          buttons={[
            { label: 'Cancel', onClick: () => setConfirmDelete(false) },
            {
              label: 'Delete',
              kind: 'danger',
              onClick: () => {
                setConfirmDelete(false);
                deleteBuiltin(chosen.id).then(refresh, refresh);
              },
            },
          ]}
        >
          <p>It frees {size(chosen.bytes)}. You can download it again later.</p>
        </Dialog>
      )}
    </div>
  );
}
