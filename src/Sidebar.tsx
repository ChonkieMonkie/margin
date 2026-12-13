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

// The sidebar: courses and chapters as folders (folders inside folders), each exercise with the
// mark from its last check (and its parts' letters and marks), Unsorted for quick exercises,
// the bookmarked exercises ("Come back to"), search, Trash and Settings. ⌘-click and ⇧-click
// select several exercises, to move, trash or combine them together.

import { useEffect, useRef, useState } from 'react';
import {
  canMove,
  children,
  countIn,
  folderPath,
  foldersToShow,
  partsOf,
  search,
  titleOf,
  uniqueName,
  type Exercise,
  type Folder,
  type Library,
} from '@margin/library';
import { UpdateCard } from './UpdateBar';
import { Icon, Logo, Mark } from './Marks';
import { store } from './library/store';
import { keys } from './platform';

export const UNSORTED = 'unsorted';

interface Props {
  lib: Library;
  current: string | null;
  open: ReadonlySet<string>;
  setOpen: (id: string, open: boolean) => void;
  page: string;
  trashCount: number;
  searchBox: React.RefObject<HTMLInputElement | null>;
  onOpen: (id: string) => void;
  onNewExercise: (folder: string | null) => void;
  openTrash: () => void;
  openSettings: () => void;
  /** The error profile: every course (null), or one folder from its menu (M6). */
  openMistakes: (folder: string | null) => void;
  /** Export a folder or an exercise to PDF or LaTeX (M6). */
  onExport: (id: string) => void;
  /** Saves the open work and restarts into an installed update (the update card). */
  restartForUpdate?: () => void;
  hide: () => void;
  /** Asks before moving an exercise to the Trash with unsaved changes, etc. */
  onTrash: (id: string) => void;
  /** Combine exercises as parts of the first. */
  onCombine: (ids: string[]) => void;
}

export const FLAGGED = 'flagged';
/** More parts than this, and the row shows one mark for the exercise instead of the letters. */
const MAX_LETTERS = 6;

/** The row's marks: one tick when every part is right, else each part's letter and mark. */
function RowMarks({ x }: { x: Exercise }) {
  const parts = partsOf(x.lines);
  const all = parts.length > 0 && parts.every((_, i) => x.partMarks[i] === 'ok');
  if (!parts.length || all || parts.length > MAX_LETTERS || x.partMarks.length !== parts.length) return x.status ? <Mark status={x.status} size={14} /> : null;
  return (
    <>
      <span className="part-marks" aria-label={parts.map((p, i) => `${p.label}: ${x.partMarks[i] || 'not checked'}`).join(', ')}>
        {parts.map((p, i) => (
          <span key={i} className={`pm ${x.partMarks[i] || 'none'}`}>
            {p.label}
            {x.partMarks[i] && <Mark status={x.partMarks[i]} size={13} />}
          </span>
        ))}
      </span>
      {/* when the sidebar is too narrow for the letters (CSS), one mark */}
      {x.status && (
        <span className="worst-only">
          <Mark status={x.status} size={14} />
        </span>
      )}
    </>
  );
}

interface Menu {
  id: string;
  x: number;
  y: number;
  moving: boolean;
}

export function Sidebar({ searchBox, ...p }: Props) {
  const { lib } = p;
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  /**
   * Exercises and folders selected with ⌘-click, or exercises with ⇧-click (the open one counts
   * when you ⌘-click another). Folders since M6.
   */
  const [picked, setSelected] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  // what was trashed or deleted since is no longer selected
  const alive = (id: string) => (lib.exercises.get(id) ?? lib.folders.get(id))?.trashedAt === null;
  const selected: ReadonlySet<string> = new Set([...picked].filter(alive));
  useEffect(() => {
    if (!picked.size) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(new Set());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked]);

  const matches = query.trim() ? search(lib, query) : null;
  const shown = matches ? foldersToShow(lib, matches) : null;
  const isOpen = (id: string) => (shown ? shown.has(id) || id === UNSORTED : p.open.has(id));

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const newFolder = async (parent: string | null) => {
    const names = children(lib, parent).folders.map((f) => f.name);
    const id = await store.createFolder(parent, uniqueName(names, 'New folder'));
    if (parent) p.setOpen(parent, true);
    setEditing(id);
  };

  // Drag an exercise or a folder onto a folder, onto Unsorted, or below the tree (top level).
  // Pointer events, not HTML drag and drop, which the app's web view keeps for dropping files.
  const press = useRef<{ id: string; x: number; y: number } | null>(null);
  const justDragged = useRef(false);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const dropProps = (target: string | null) => ({
    'data-drop': target ?? UNSORTED,
  });
  const dragProps = (id: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button === 0 && editing !== id) press.current = { id, x: e.clientX, y: e.clientY };
    },
  });
  useEffect(() => {
    const targetAt = (x: number, y: number): string | null | undefined => {
      const el = document.elementFromPoint(x, y)?.closest('[data-drop]');
      if (!el) return undefined;
      const v = el.getAttribute('data-drop');
      return v === UNSORTED ? null : v;
    };
    const parentOf = (id: string) => lib.folders.get(id)?.parent ?? lib.exercises.get(id)?.folder ?? null;
    const valid = (id: string, t: string | null | undefined): t is string | null => t !== undefined && t !== parentOf(id) && canMove(lib, id, t);
    const stop = () => {
      press.current = null;
      setDragging(null);
      setGhost(null);
      setDropTarget(null);
    };
    const onMove = (e: PointerEvent) => {
      const p0 = press.current;
      if (!p0) return;
      if (!dragging) {
        if (Math.hypot(e.clientX - p0.x, e.clientY - p0.y) < 5) return;
        setDragging(p0.id);
      }
      setGhost({ x: e.clientX, y: e.clientY });
      const t = targetAt(e.clientX, e.clientY);
      setDropTarget(valid(p0.id, t) ? (t ?? UNSORTED) : null);
    };
    const onUp = (e: PointerEvent) => {
      const p0 = press.current;
      if (p0 && dragging) {
        const t = targetAt(e.clientX, e.clientY);
        if (valid(p0.id, t)) {
          const live = [...picked].filter((id) => (lib.exercises.get(id) ?? lib.folders.get(id))?.trashedAt === null);
          const many = live.includes(p0.id) && live.length > 1 ? live : [p0.id];
          for (const id of many) if (canMove(lib, id, t) && parentOf(id) !== t) void store.move(id, t);
          if (t) p.setOpen(t, true);
        }
        justDragged.current = true;
        setTimeout(() => (justDragged.current = false), 0);
      }
      stop();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dragging && stop();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }, [dragging, lib, p, picked]);
  const openMenu = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    if (!selected.has(id)) setSelected(new Set());
    setMenu({
      id,
      x: Math.min(e.clientX, window.innerWidth - 220),
      y: Math.min(e.clientY, window.innerHeight - 220),
      moving: false,
    });
  };

  // the exercise rows in the order they are shown, for ⇧-click ranges; and every row, for the menu
  const order: string[] = [];
  const rows: string[] = [];
  /** ⌘-click: adds a row to the selection, or takes it out. */
  const toggle = (id: string) => {
    const next = new Set(selected.size ? selected : p.current && lib.exercises.has(p.current) && p.page === 'editor' ? [p.current] : []);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    anchor.current = id;
  };
  const click = (x: Exercise) => (e: React.MouseEvent) => {
    if (justDragged.current || editing === x.id) return;
    if (e.metaKey || e.ctrlKey) return toggle(x.id);
    if (e.shiftKey) {
      const from = order.indexOf(anchor.current ?? p.current ?? x.id);
      const to = order.indexOf(x.id);
      if (from >= 0 && to >= 0) {
        setSelected(new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)));
        return;
      }
    }
    setSelected(new Set());
    anchor.current = x.id;
    p.onOpen(x.id);
  };

  const renderExercise = (x: Exercise, depth: number, key = x.id) => {
    if (matches && !matches.has(x.id)) return null;
    order.push(x.id);
    rows.push(x.id);
    const isSel = selected.has(x.id);
    return (
      <div
        key={key}
        className={`tree-row exercise ${p.current === x.id && p.page === 'editor' && !selected.size ? 'selected' : ''} ${isSel ? 'multi' : ''}`}
        style={{ paddingLeft: 10 + depth * 16 + 18 }}
        role="treeitem"
        aria-selected={selected.size ? isSel : p.current === x.id}
        tabIndex={0}
        onClick={click(x)}
        onKeyDown={(e) => e.key === 'Enter' && editing !== x.id && p.onOpen(x.id)}
        onDoubleClick={() => setEditing(x.id)}
        onContextMenu={openMenu(x.id)}
        {...dragProps(x.id)}
        {...dropProps(x.folder)}
      >
        {editing === x.id ? (
          <RenameBox
            value={x.title}
            placeholder={titleOf({ title: '', createdAt: x.createdAt })}
            onDone={(v) => (setEditing(null), v !== null && v !== x.title && store.rename(x.id, v))}
          />
        ) : (
          <span className="tree-label">{titleOf(x)}</span>
        )}
        {x.flagged && <Icon name="bookmark" size={13} className="flag-mark" />}
        <RowMarks x={x} />
      </div>
    );
  };

  const renderFolder = (f: Folder, depth: number): React.ReactNode => {
    if (shown && !shown.has(f.id)) return null;
    const open = isOpen(f.id);
    const kids = children(lib, f.id);
    rows.push(f.id);
    return (
      <div key={f.id} role="group">
        <div
          className={`tree-row folder ${dropTarget === f.id ? 'drop' : ''} ${selected.has(f.id) ? 'multi' : ''}`}
          style={{ paddingLeft: 10 + depth * 16 }}
          role="treeitem"
          aria-expanded={open}
          aria-selected={selected.size ? selected.has(f.id) : undefined}
          tabIndex={0}
          onClick={(e) => {
            if (justDragged.current || editing === f.id) return;
            if (e.metaKey || e.ctrlKey) return toggle(f.id);
            setSelected(new Set());
            p.setOpen(f.id, !open);
          }}
          onKeyDown={(e) => e.key === 'Enter' && p.setOpen(f.id, !open)}
          onDoubleClick={() => setEditing(f.id)}
          onContextMenu={openMenu(f.id)}
          {...dragProps(f.id)}
          {...dropProps(f.id)}
        >
          <Icon name="chevron" size={12} className={`chev ${open ? 'open' : ''}`} />
          <Icon name="folder" />
          {editing === f.id ? (
            <RenameBox value={f.name} placeholder="Folder name" onDone={(v) => (setEditing(null), v && v !== f.name && store.rename(f.id, v))} />
          ) : (
            <span className="tree-label">{f.name}</span>
          )}
          {!open && <span className="count">{countIn(lib, f.id) || ''}</span>}
        </div>
        {open && (
          <>
            {kids.folders.map((c) => renderFolder(c, depth + 1))}
            {kids.exercises.map((x) => renderExercise(x, depth + 1))}
          </>
        )}
      </div>
    );
  };

  const top = children(lib, null);
  const unsortedOpen = isOpen(UNSORTED);
  const empty = top.folders.length === 0 && top.exercises.length === 0;
  const menuItem = menu ? (lib.folders.get(menu.id) ?? lib.exercises.get(menu.id)) : undefined;
  const menuIsFolder = menu ? lib.folders.has(menu.id) : false;
  // A right-click on one of several selected exercises acts on all of them.
  // (the rows are rendered above the menu, so `order` is complete when the menu reads it)
  const many = () => (menu && selected.has(menu.id) && selected.size > 1 ? [...new Set(rows)].filter((id) => selected.has(id)) : null);
  const flagged = [...lib.exercises.values()]
    .filter((x) => x.flagged && x.trashedAt === null)
    .sort((a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true }));
  const flaggedOpen = isOpen(FLAGGED) || (shown !== null && flagged.some((x) => matches?.has(x.id)));

  return (
    <aside className={`sidebar ${dragging ? 'dragging' : ''}`} aria-label="Exercises">
      <div className="side-head">
        <Logo size={20} />
        <span className="app-name">Margin</span>
        <button className="tool icon" onClick={p.hide} title={`Hide the sidebar (${keys('⌘\\')})`} aria-label="Hide the sidebar">
          <Icon name="sidebar" />
        </button>
      </div>
      <div className="side-actions">
        <button className="primary new-exercise" onClick={() => p.onNewExercise(null)} title={`New exercise (${keys('⌘N')})`}>
          <Icon name="plus" /> New exercise
        </button>
        <button className="quiet icon-button" onClick={() => void newFolder(null)} title="New folder" aria-label="New folder">
          <Icon name="newFolder" />
        </button>
      </div>
      <label className="side-search">
        <Icon name="search" />
        <input
          ref={searchBox}
          value={query}
          placeholder="Search"
          aria-label="Search exercises"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setQuery('');
              e.currentTarget.blur();
            }
          }}
        />
        <kbd>{keys('⌘K')}</kbd>
      </label>

      <div className="tree" role="tree" {...dropProps(null)}>
        {empty ? (
          <div className="side-empty">
            <Icon name="folder" size={20} />
            <strong>No exercises yet</strong>
            <span>Make a folder for a course, or start an exercise.</span>
          </div>
        ) : (
          <>
            {flagged.length > 0 && !(matches && !flagged.some((x) => matches.has(x.id))) && (
              <div role="group" className="flagged-group">
                <div
                  className="tree-row folder flagged-head"
                  style={{ paddingLeft: 10 }}
                  role="treeitem"
                  aria-expanded={flaggedOpen}
                  tabIndex={0}
                  onClick={() => p.setOpen(FLAGGED, !flaggedOpen)}
                  onKeyDown={(e) => e.key === 'Enter' && p.setOpen(FLAGGED, !flaggedOpen)}
                >
                  <Icon name="chevron" size={12} className={`chev ${flaggedOpen ? 'open' : ''}`} />
                  <Icon name="bookmark" className="flag-mark" />
                  <span className="tree-label">Come back to</span>
                  <span className="count">{flagged.length}</span>
                </div>
                {flaggedOpen && flagged.map((x) => renderExercise(x, 1, `flag-${x.id}`))}
              </div>
            )}
            {top.folders.map((f) => renderFolder(f, 0))}
            {(top.exercises.length > 0 || dragging !== null) && !(matches && !top.exercises.some((x) => matches.has(x.id))) && (
              <div role="group">
                <div
                  className={`tree-row folder unsorted ${dropTarget === UNSORTED ? 'drop' : ''}`}
                  style={{ paddingLeft: 10 }}
                  role="treeitem"
                  aria-expanded={unsortedOpen}
                  tabIndex={0}
                  onClick={() => p.setOpen(UNSORTED, !unsortedOpen)}
                  onKeyDown={(e) => e.key === 'Enter' && p.setOpen(UNSORTED, !unsortedOpen)}
                  {...dropProps(null)}
                >
                  <Icon name="chevron" size={12} className={`chev ${unsortedOpen ? 'open' : ''}`} />
                  <Icon name="inbox" />
                  <span className="tree-label">Unsorted</span>
                  {!unsortedOpen && <span className="count">{top.exercises.length || ''}</span>}
                </div>
                {unsortedOpen && top.exercises.map((x) => renderExercise(x, 1))}
              </div>
            )}
            {matches && matches.size === 0 && <div className="side-none">No exercise matches “{query}”.</div>}
          </>
        )}
      </div>

      {p.restartForUpdate && <UpdateCard restart={p.restartForUpdate} />}

      <div className="side-foot">
        <button className={`side-link ${p.page === 'mistakes' ? 'on' : ''}`} onClick={() => p.openMistakes(null)}>
          <Icon name="chart" />
          <span>Mistakes</span>
        </button>
        <button className={`side-link ${p.page === 'trash' ? 'on' : ''}`} onClick={p.openTrash}>
          <Icon name="trash" />
          <span>Trash</span>
          <span className="count">{p.trashCount || ''}</span>
        </button>
        <button className={`side-link ${p.page === 'settings' || p.page === 'debug' ? 'on' : ''}`} onClick={p.openSettings}>
          <Icon name="gear" />
          <span>Settings</span>
        </button>
      </div>

      {dragging && ghost && (
        <div className="drag-ghost" style={{ left: ghost.x + 12, top: ghost.y + 8 }}>
          <Icon name={lib.folders.has(dragging) ? 'folder' : 'doc'} />
          {selected.has(dragging) && selected.size > 1
            ? countText(lib, [...selected])
            : (lib.folders.get(dragging)?.name ?? titleOf(lib.exercises.get(dragging) ?? { title: '', createdAt: 0 }))}
        </div>
      )}

      {menu &&
        menuItem &&
        (() => {
          const menuMany = many();
          return (
            <div className="menu" style={{ left: menu.x, top: menu.y }} role="menu" onMouseDown={(e) => e.stopPropagation()}>
              {menu.moving ? (
                <MoveTargets
                  lib={lib}
                  id={menu.id}
                  onPick={(t) => {
                    for (const id of menuMany ?? [menu.id]) if (canMove(lib, id, t)) void store.move(id, t);
                    if (t) p.setOpen(t, true);
                    setMenu(null);
                  }}
                />
              ) : menuMany ? (
                <>
                  <div className="menu-title">{countText(lib, menuMany)}</div>
                  <button role="menuitem" onClick={() => setMenu({ ...menu, moving: true })}>
                    Move to…
                  </button>
                  {menuMany.every((id) => lib.exercises.has(id)) && (
                    <button
                      role="menuitem"
                      title="The others become parts a, b, c … of this exercise, in the order shown, and go to the Trash"
                      onClick={() => {
                        p.onCombine([menu.id, ...menuMany.filter((id) => id !== menu.id)]);
                        setSelected(new Set());
                        setMenu(null);
                      }}
                    >
                      Combine as parts of “{titleOf(lib.exercises.get(menu.id) ?? { title: '', createdAt: 0 })}”
                    </button>
                  )}
                  <hr />
                  <button
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      for (const id of menuMany) p.onTrash(id);
                      setSelected(new Set());
                      setMenu(null);
                    }}
                  >
                    Move {menuMany.length} to Trash
                  </button>
                </>
              ) : (
                <>
                  {menuIsFolder && (
                    <>
                      <button role="menuitem" onClick={() => (p.onNewExercise(menu.id), setMenu(null))}>
                        New exercise here
                      </button>
                      <button role="menuitem" onClick={() => (void newFolder(menu.id), setMenu(null))}>
                        New folder inside
                      </button>
                      <hr />
                      <button role="menuitem" onClick={() => (p.openMistakes(menu.id), setMenu(null))}>
                        Mistakes in this folder
                      </button>
                      <button
                        role="menuitem"
                        title="For a folder you test in: its exercises are not counted on the Mistakes page"
                        onClick={() => (void store.setLeftOut(menu.id, !lib.folders.get(menu.id)?.leftOut), setMenu(null))}
                      >
                        {lib.folders.get(menu.id)?.leftOut ? 'Count in Mistakes again' : 'Leave out of Mistakes'}
                      </button>
                      <hr />
                    </>
                  )}
                  <button role="menuitem" onClick={() => (setEditing(menu.id), setMenu(null))}>
                    Rename
                  </button>
                  <button role="menuitem" onClick={() => setMenu({ ...menu, moving: true })}>
                    Move to…
                  </button>
                  {!menuIsFolder && (
                    <>
                      <button role="menuitem" onClick={() => (void store.duplicate(menu.id).then((id) => id && p.onOpen(id)), setMenu(null))}>
                        Duplicate
                      </button>
                      <button role="menuitem" onClick={() => (void store.flag(menu.id, !lib.exercises.get(menu.id)?.flagged), setMenu(null))}>
                        {lib.exercises.get(menu.id)?.flagged ? 'Remove the bookmark' : 'Bookmark to come back to'}
                      </button>
                    </>
                  )}
                  <button role="menuitem" onClick={() => (p.onExport(menu.id), setMenu(null))}>
                    Export…
                  </button>
                  <hr />
                  <button role="menuitem" className="danger" onClick={() => (p.onTrash(menu.id), setMenu(null))}>
                    Move to Trash
                  </button>
                </>
              )}
            </div>
          );
        })()}
    </aside>
  );
}

/** "3 exercises", "2 folders and 1 exercise". */
function countText(lib: Library, ids: readonly string[]): string {
  const f = ids.filter((id) => lib.folders.has(id)).length;
  const x = ids.length - f;
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (!f) return part(x, 'exercise', 'exercises');
  if (!x) return part(f, 'folder', 'folders');
  return `${part(f, 'folder', 'folders')} and ${part(x, 'exercise', 'exercises')}`;
}

function MoveTargets({ lib, id, onPick }: { lib: Library; id: string; onPick: (target: string | null) => void }) {
  const isFolder = lib.folders.has(id);
  const targets: { id: string | null; label: string; depth: number }[] = [{ id: null, label: isFolder ? 'Top level' : 'Unsorted', depth: 0 }];
  const walk = (parent: string | null, depth: number) => {
    for (const f of children(lib, parent).folders) {
      if (f.id === id) continue;
      targets.push({ id: f.id, label: f.name, depth });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  const item = lib.folders.get(id) ?? lib.exercises.get(id);
  const here = item ? ('parent' in item ? item.parent : item.folder) : null;
  return (
    <div className="move-targets">
      <div className="menu-title">Move to</div>
      {targets.map((t) => (
        <button
          key={t.id ?? 'top'}
          role="menuitem"
          disabled={t.id === here || !canMove(lib, id, t.id)}
          style={{ paddingLeft: 10 + t.depth * 14 }}
          onClick={() => onPick(t.id)}
        >
          {t.id === null ? <Icon name={isFolder ? 'folder' : 'inbox'} /> : <Icon name="folder" />}
          {t.label}
        </button>
      ))}
    </div>
  );
}

function RenameBox({ value, placeholder, onDone }: { value: string; placeholder: string; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value);
  const done = useRef(false);
  const finish = (r: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(r === null ? null : r.trim());
  };
  return (
    <input
      className="rename"
      autoFocus
      value={v}
      placeholder={placeholder}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(v);
        if (e.key === 'Escape') finish(null);
      }}
      onBlur={() => finish(v)}
    />
  );
}

/** "Calculus I / Chapter 6" for the breadcrumb. */
export function crumbs(lib: Library, folder: string | null): string[] {
  return folder === null ? ['Unsorted'] : folderPath(lib, folder).map((f) => f.name);
}
