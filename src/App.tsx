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

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { encodeStatus, isLive, parseStatus, titleOf, trashItems, type Mark as LibraryMark } from '@margin/library';
import { EXAMPLE, Editor } from './Editor';
import { SettingsPage } from './SettingsPage';
import { TrashPage } from './TrashPage';
import { MistakesPage } from './MistakesPage';
import { ExportDialog, PrintDoc, printPage, type PrintJob } from './Export';
import { Sidebar, UNSORTED, crumbs } from './Sidebar';
import { Dialog } from './Dialog';
import { Icon, Logo } from './Marks';
import { hasSavedView, loadSettings, loadView, savedTrashDays, saveSettings, saveView, type Settings, type View } from './draft';
import { store, useLibrary } from './library/store';
import { inApp } from './inApp';
import { backend, type StoredVersion } from './library/backend';
import { HistoryDrawer, dayText, reasonText, timeText, versionLines } from './History';
import { warmUp } from './checkClient';
import { UpdateBar } from './UpdateBar';
import { keys } from './platform';
import { CHECK_EVERY_MS, checkForUpdate, restartApp } from './updates';

// The test suite page is loaded only when it is opened.
const DebugPage = lazy(() => import('./DebugPage').then((m) => ({ default: m.DebugPage })));

// Start the checker's worker at once, so the first check is quick.
warmUp();

export type Page = 'editor' | 'settings' | 'debug' | 'trash' | 'mistakes';

/** Apply the theme to the page and, in the app, to the window's title bar. */
function applyTheme(theme: Settings['theme']) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  if (inApp()) {
    import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(theme === 'system' ? null : theme))
      .catch(() => {
        // The page still follows the theme; only the title bar keeps the system look.
      });
  }
}

const NARROW = '(max-width: 760px)';

/** A question before leaving unsaved changes (autosave off). */
interface Leaving {
  id: string;
  then: () => void;
}

export function App() {
  const [page, setPage] = useState<Page>('editor');
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  /** As saved before this start (the settings are written again, with defaults filled in, just below). */
  const [trashDays] = useState(() => savedTrashDays());
  const [view, setView] = useState<View>(() => loadView());
  /** Folders keep the open or closed state they had last time; only the very first start opens them. */
  const [restored] = useState(() => hasSavedView());
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  const [overlay, setOverlay] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [closing, setClosing] = useState(false);
  /** Bumped to open the editor again from the library, after exercises were combined into it. */
  const [reload, setReload] = useState(0);
  const searchBox = useRef<HTMLInputElement>(null);
  /** The history drawer (M6), and the old version shown read-only in place of the exercise. */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [picked, setPicked] = useState<StoredVersion | null>(null);
  /** The folder the Mistakes page shows (null: every course). */
  const [mistakesIn, setMistakesIn] = useState<string | null>(null);
  /** Export (M6): the folder or exercise in the export window, and what is being printed. */
  const [exportFor, setExportFor] = useState<string | null>(null);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  // Once the page to print is in the document, open the print window.
  useEffect(() => {
    if (!printJob) return;
    // (if the print window cannot open there is nothing more to do: the page stays as it was)
    const frame = requestAnimationFrame(() => void printPage().catch(() => undefined));
    return () => cancelAnimationFrame(frame);
  }, [printJob]);
  const state = useLibrary();
  const { lib } = state;

  useEffect(() => {
    saveSettings(settings);
    applyTheme(settings.theme);
    store.autosave = settings.autosave;
    if (settings.autosave) void store.flush();
  }, [settings]);
  useEffect(() => saveView(view), [view]);
  useEffect(() => {
    void store.load(trashDays);
  }, [trashDays]);
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const update = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));

  // The open exercise: the one you had open, else the one you changed last.
  const current = useMemo(() => {
    if (!state.ready) return null;
    if (view.current && lib.exercises.has(view.current) && isLive(lib, view.current)) return view.current;
    let best: string | null = null;
    let at = -1;
    for (const x of lib.exercises.values())
      if (isLive(lib, x.id) && x.updatedAt > at) {
        best = x.id;
        at = x.updatedAt;
      }
    return best;
  }, [state.ready, lib, view]);
  const exercise = current ? lib.exercises.get(current) : undefined;
  // a version of another exercise is not shown
  const viewing = picked && picked.exercise === current && page === 'editor' ? picked : null;

  // The folders above the open exercise are shown open when you move to another exercise.
  // Not at start: the exercise restored from last time keeps the folders as you left them,
  // so a folder you closed stays closed after a restart.
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!current || openedFor.current === current) return;
    const first = openedFor.current === null;
    openedFor.current = current;
    if (first && restored) return;
    const want = [UNSORTED];
    let f = lib.exercises.get(current)?.folder ?? null;
    if (f !== null) want.length = 0;
    while (f) {
      want.push(f);
      f = lib.folders.get(f)?.parent ?? null;
    }
    setView((v) => (want.every((w) => v.open.includes(w)) ? v : { ...v, open: [...new Set([...v.open, ...want])] }));
  }, [current, lib, restored]);

  const setOpen = useCallback((id: string, open: boolean) => {
    setView((v) => ({ ...v, open: open ? [...new Set([...v.open, id])] : v.open.filter((x) => x !== id) }));
  }, []);

  /** Leave the open exercise: save and keep a version, or ask first when autosave is off. */
  const leaveThen = useCallback(
    (then: () => void) => {
      if (!current) return then();
      if (!settings.autosave && state.unsaved.has(current)) return setLeaving({ id: current, then });
      void store.leave(current, 'switch');
      then();
    },
    [current, settings.autosave, state.unsaved],
  );

  const show = useCallback(
    (id: string) => {
      const x = lib.exercises.get(id);
      setView((v) => {
        const open = new Set(v.open);
        let f = x?.folder ?? null;
        if (f === null) open.add(UNSORTED);
        while (f) {
          open.add(f);
          f = lib.folders.get(f)?.parent ?? null;
        }
        return { ...v, current: id, open: [...open] };
      });
      setPage('editor');
      if (narrow) setOverlay(false);
    },
    [lib, narrow],
  );

  const openExercise = useCallback(
    (id: string) => {
      if (id === current) {
        setPage('editor');
        if (narrow) setOverlay(false);
        return;
      }
      leaveThen(() => show(id));
    },
    [current, leaveThen, show, narrow],
  );

  const newExercise = useCallback(
    (folder: string | null, init?: { title: string; lines: string[] }) => {
      // A folder from the menu, else next to the exercise you have open.
      if (!state.ready) return;
      const target = folder ?? exercise?.folder ?? null;
      leaveThen(() => {
        void store.createExercise(target && isLive(lib, target) ? target : null, init).then((id) => {
          if (!init) setFresh(id);
          show(id);
        });
      });
    },
    [exercise, leaveThen, lib, show, state.ready],
  );

  const trash = useCallback((id: string) => void store.trash(id), []);

  const openMistakes = useCallback(
    (folder: string | null) =>
      leaveThen(() => {
        setMistakesIn(folder);
        setPage('mistakes');
        if (narrow) setOverlay(false);
      }),
    [leaveThen, narrow],
  );
  /** From an example on the Mistakes page: the exercise, with that version shown from the history. */
  const openVersion = useCallback(
    (v: StoredVersion) => {
      openExercise(v.exercise);
      setHistoryOpen(true);
      setPicked(v);
    },
    [openExercise],
  );

  // Exercises combined as parts of the first: open it, with its new lines.
  const combine = useCallback(
    (ids: string[]) => {
      void store.combine(ids).then(() => {
        setReload((r) => r + 1);
        show(ids[0]);
      });
    },
    [show],
  );

  const flagged = exercise?.flagged ?? false;
  const toggleFlag = useCallback(() => current && void store.flag(current, !flagged), [current, flagged]);

  // Keys: ⌘S save, ⌘N new exercise, ⌘K search, ⌘\ sidebar, ⌘D bookmark.
  const sidebarShown = narrow ? overlay : !view.sidebarHidden;
  const toggleSidebar = useCallback(() => {
    if (narrow) setOverlay((o) => !o);
    else setView((v) => ({ ...v, sidebarHidden: !v.sidebarHidden }));
  }, [narrow]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        if (current) void store.save(current);
      } else if (k === 'n' && !e.shiftKey) {
        e.preventDefault();
        newExercise(null);
      } else if (k === 'k') {
        e.preventDefault();
        if (narrow) setOverlay(true);
        else setView((v) => ({ ...v, sidebarHidden: false }));
        setTimeout(() => searchBox.current?.focus(), 0);
      } else if (e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      } else if (k === 'd' && !e.shiftKey && page === 'editor') {
        e.preventDefault();
        toggleFlag();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, narrow, newExercise, toggleSidebar, toggleFlag, page]);

  // Closing the window: save (autosave) and keep a version, or ask when there are unsaved changes.
  const latest = useRef({ current, autosave: settings.autosave, unsaved: state.unsaved });
  useEffect(() => {
    latest.current = { current, autosave: settings.autosave, unsaved: state.unsaved };
  });
  useEffect(() => {
    if (!inApp()) return;
    let off: (() => void) | undefined;
    let cancelled = false;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
      getCurrentWindow()
        .onCloseRequested(async (e) => {
          const l = latest.current;
          if (!l.autosave && l.unsaved.size > 0) {
            e.preventDefault();
            setClosing(true);
            return;
          }
          if (l.current) await store.leave(l.current, 'close');
          // what could not be written would be lost: ask first
          if (!(await store.flush()) && store.hasUnsaved()) {
            e.preventDefault();
            setClosing(true);
          }
        })
        .then((u) => (cancelled ? u() : (off = u))),
    );
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);
  // Updates: look at start (after a short pause, so opening stays fast) and every six hours.
  useEffect(() => {
    if (!settings.autoUpdate || !inApp()) return;
    const first = setTimeout(() => void checkForUpdate(), 8000);
    const every = setInterval(() => void checkForUpdate(), CHECK_EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [settings.autoUpdate]);
  /** "Restart now" after an update: save everything and keep a version, as when closing. */
  const restartForUpdate = async () => {
    const l = latest.current;
    for (const id of l.unsaved) await store.save(id);
    if (l.current) await store.leave(l.current, 'close');
    // (what went wrong is shown; the update is still there to install later)
    if (!(await store.flush()) && store.hasUnsaved()) return;
    await restartApp();
  };

  const closeWindow = () =>
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().destroy());

  const onChange = useCallback((title: string, lines: string[]) => current && store.edit(current, title, lines), [current]);
  const onChecked = useCallback((mark: LibraryMark, parts: LibraryMark[]) => current && void store.checked(current, encodeStatus(mark, parts)), [current]);

  const restoreVersion = (v: StoredVersion) => {
    if (!current) return;
    void store.restoreVersion(current, { title: v.title, lines: versionLines(v), status: v.status }).then(() => {
      setPicked(null);
      setReload((r) => r + 1);
    });
  };

  const unsaved = current ? state.unsaved.has(current) : false;
  const trashCount = useMemo(() => trashItems(lib).length, [lib]);
  const snap = current ? store.snapshot(current) : undefined;

  return (
    <div className={`app ${sidebarShown ? 'with-side' : 'no-side'} ${narrow ? 'narrow' : ''}`}>
      {sidebarShown && (
        <>
          {narrow && <div className="side-backdrop" onClick={() => setOverlay(false)} />}
          <Sidebar
            lib={lib}
            current={current}
            open={new Set(view.open)}
            setOpen={setOpen}
            page={page}
            trashCount={trashCount}
            searchBox={searchBox}
            onOpen={openExercise}
            onNewExercise={(f) => newExercise(f)}
            openTrash={() => leaveThen(() => (setPage('trash'), narrow && setOverlay(false)))}
            openSettings={() => leaveThen(() => (setPage('settings'), narrow && setOverlay(false)))}
            openMistakes={openMistakes}
            onExport={setExportFor}
            hide={toggleSidebar}
            restartForUpdate={() => void restartForUpdate()}
            onTrash={trash}
            onCombine={combine}
          />
        </>
      )}
      <div className="main-col">
        <header className="app-bar">
          {(!sidebarShown || narrow) && (
            <>
              <button className="tool icon" onClick={toggleSidebar} title={`Show the sidebar (${keys('⌘\\')})`} aria-label="Show the sidebar">
                <Icon name="sidebar" />
              </button>
              {!narrow && <Logo size={20} />}
            </>
          )}
          {page === 'editor' && exercise ? (
            <div className="crumbs">
              {!narrow &&
                crumbs(lib, exercise.folder).map((c, i) => (
                  <span key={i} className="crumb">
                    {c}
                    <span className="sep">/</span>
                  </span>
                ))}
              <span className="crumb here">{titleOf(exercise)}</span>
              <button
                className={`tool icon flag ${flagged ? 'on' : ''}`}
                onClick={toggleFlag}
                title={flagged ? `Remove the bookmark (${keys('⌘D')})` : `Bookmark to come back to (${keys('⌘D')})`}
                aria-label={flagged ? 'Remove the bookmark' : 'Bookmark to come back to'}
                aria-pressed={flagged}
              >
                <Icon name="bookmark" />
              </button>
              <SaveState autosave={settings.autosave} unsaved={unsaved} saving={state.saving} failed={state.saveFailed} />
            </div>
          ) : (
            <div className="crumbs">
              <span className="crumb here">{page === 'trash' ? 'Trash' : page === 'mistakes' ? 'Mistakes' : page === 'editor' ? '' : 'Settings'}</span>
            </div>
          )}
          <div className="toolbar" ref={setToolbar} />
          {page === 'editor' && exercise && (
            <button className="tool history-toggle" onClick={() => setHistoryOpen((o) => !o)} aria-pressed={historyOpen} title="Earlier versions and checks of this exercise">
              <Icon name="clock" /> <span className="long">History</span>
            </button>
          )}
          {page === 'editor' && exercise && !settings.autosave && (
            <button className="quiet save" onClick={() => current && void store.save(current)} disabled={!unsaved}>
              Save <kbd>{keys('⌘S')}</kbd>
            </button>
          )}
          {page !== 'editor' && (
            <button className="tool suite" onClick={() => setPage('editor')}>
              Back to the editor
            </button>
          )}
        </header>
        {!sidebarShown && <UpdateBar restart={() => void restartForUpdate()} />}
        <main className={page}>
          {page === 'editor' && state.ready && exercise && snap && (
            <div className="editor-row">
              <div className="editor-col">
                {viewing && (
                  <div className="version-banner" role="status">
                    <Icon name="clock" />
                    <span className="version-what">
                      <b>
                        {dayText(viewing.at)} {timeText(viewing.at)}
                      </b>{' '}
                      · {reasonText(viewing.reason).toLowerCase()} · read only
                    </span>
                    <button className="quiet" onClick={() => setPicked(null)}>
                      Back to now
                    </button>
                    <button className="primary" onClick={() => restoreVersion(viewing)}>
                      Restore this version
                    </button>
                  </div>
                )}
                {viewing ? (
                  <Editor
                    key={`v${viewing.id}`}
                    readOnly
                    toolbar={null}
                    autoCheck={false}
                    practice={settings.practice}
                    setPractice={(practice) => update({ practice })}
                    ai={settings.ai}
                    onAiConsent={(p) => update({ ai: { ...settings.ai, consented: [...new Set([...settings.ai.consented, p])] } })}
                    initial={{ title: viewing.title, lines: versionLines(viewing) }}
                    titlePlaceholder={titleOf({ title: '', createdAt: exercise.createdAt })}
                    checkOnOpen
                    onChange={() => {}}
                    onChecked={() => {}}
                  />
                ) : (
                  <Editor
                    key={`${exercise.id}:${reload}`}
                    flagged={flagged}
                    onUnflag={() => void store.flag(exercise.id, false)}
                    toolbar={toolbar}
                    autoCheck={settings.autoCheck}
                    practice={settings.practice}
                    setPractice={(practice) => update({ practice })}
                    ai={settings.ai}
                    onAiConsent={(p) => update({ ai: { ...settings.ai, consented: [...new Set([...settings.ai.consented, p])] } })}
                    initial={{ title: snap.title, lines: [...snap.lines] }}
                    titlePlaceholder={titleOf({ title: '', createdAt: exercise.createdAt })}
                    checkOnOpen={exercise.status !== ''}
                    focusTitle={fresh === exercise.id}
                    onChange={onChange}
                    onChecked={onChecked}
                    showTimings={settings.showTimings}
                    onExport={() => setExportFor(exercise.id)}
                  />
                )}
              </div>
              {historyOpen && (
                <HistoryDrawer
                  exercise={exercise.id}
                  versions={state.versions}
                  currentMark={parseStatus(snap.status).mark}
                  viewing={viewing?.id ?? null}
                  onPick={setPicked}
                  onClose={() => {
                    setHistoryOpen(false);
                    setPicked(null);
                  }}
                />
              )}
            </div>
          )}
          {state.openError && page !== 'settings' && page !== 'debug' && (
            <div className="empty" role="alert">
              <h2>Your library could not be opened</h2>
              <p>Your exercises are still in the library file; nothing in it was changed. Another program may be using it, or the disk may be full.</p>
              <p className="note">{state.openError}</p>
              <button className="primary" onClick={() => void store.load(trashDays)}>
                Try again
              </button>
            </div>
          )}
          {page === 'editor' && state.ready && !exercise && (
            <div className="welcome">
              <h2>Start an exercise</h2>
              <p>
                Each exercise is saved on this computer. Sort them into folders for your courses and chapters in the
                sidebar.
              </p>
              <div className="welcome-actions">
                <button className="primary" onClick={() => newExercise(null)}>
                  <Icon name="plus" /> New exercise
                </button>
                <button className="link" onClick={() => newExercise(null, { title: 'Example: expand and simplify', lines: EXAMPLE })}>
                  Try an example
                </button>
              </div>
            </div>
          )}
          {page === 'settings' && (
            <SettingsPage
              settings={settings}
              update={update}
              openTests={() => setPage('debug')}
              library={{ exercises: lib.exercises.size, versions: state.versions, bytes: state.bytes, native: backend.native }}
              mistakesSince={lib.mistakesSince}
            />
          )}
          {page === 'debug' && (
            <Suspense fallback={<div className="loading">Loading the test suite…</div>}>
              <DebugPage />
            </Suspense>
          )}
          {page === 'mistakes' && state.ready && (
            <MistakesPage lib={lib} folder={mistakesIn} setFolder={setMistakesIn} versionCount={state.versions} openVersion={openVersion} />
          )}
          {page === 'trash' && state.ready && <TrashPage lib={lib} trashDays={settings.trashDays} openSettings={() => setPage('settings')} />}
        </main>
      </div>

      {state.error && (
        <div className="toast error" role="alert">
          {state.error}
          <button className="link" onClick={() => store.clearError()}>
            Dismiss
          </button>
        </div>
      )}

      {exportFor && <ExportDialog lib={lib} id={exportFor} onClose={() => setExportFor(null)} onPrint={setPrintJob} />}
      {printJob && <PrintDoc job={printJob} />}

      {leaving && (
        <Dialog
          title={`Save changes to “${titleOf(lib.exercises.get(leaving.id) ?? { title: '', createdAt: 0 })}”?`}
          onCancel={() => setLeaving(null)}
          buttons={[
            {
              label: 'Don’t save',
              onClick: () => {
                store.discard(leaving.id);
                setLeaving(null);
                leaving.then();
              },
            },
            { label: 'Cancel', onClick: () => setLeaving(null) },
            {
              label: 'Save',
              kind: 'primary',
              onClick: () => {
                setLeaving(null);
                void store.save(leaving.id).then(leaving.then);
              },
            },
          ]}
        >
          Autosave is off. If you don’t save, the changes since the last save are lost.
        </Dialog>
      )}

      {closing && (
        <Dialog
          title="Save your changes before closing?"
          onCancel={() => setClosing(false)}
          buttons={[
            { label: 'Don’t save', onClick: closeWindow },
            { label: 'Cancel', onClick: () => setClosing(false) },
            {
              label: 'Save',
              kind: 'primary',
              onClick: () => {
                void (async () => {
                  for (const id of state.unsaved) await store.save(id);
                  if ((await store.flush()) || !store.hasUnsaved()) closeWindow();
                  else setClosing(false);
                })();
              },
            },
          ]}
        >
          {settings.autosave
            ? 'Some changes could not be saved. Save tries once more; if you close without saving, they are lost.'
            : 'Autosave is off. If you don’t save, the changes since the last save are lost.'}
        </Dialog>
      )}
    </div>
  );
}

function SaveState({ autosave, unsaved, saving, failed }: { autosave: boolean; unsaved: boolean; saving: boolean; failed: boolean }) {
  if (failed)
    return (
      <span className="save-state unsaved" title="The last change could not be saved. Margin keeps it and tries again.">
        <i /> Not saved
      </span>
    );
  if (!autosave && unsaved)
    return (
      <span className="save-state unsaved">
        <i /> Unsaved changes
      </span>
    );
  if (autosave && (unsaved || saving)) return <span className="save-state">Saving…</span>;
  return (
    <span className="save-state" title="Saved">
      <Icon name="check" size={14} />
      <span className="sr-only">Saved</span>
    </span>
  );
}
