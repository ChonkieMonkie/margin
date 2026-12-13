// Margin's installer and uninstaller (SetupBuilder web UI, API version 4).
// Written by TheBlueBurger (https://github.com/TheBlueBurger) for Margin.
'use strict';

const S = window.setup;
const info = S.info;
const SITE = 'https://github.com/ChonkieMonkie/margin';
// Where Margin keeps its data (Tauri's folders for app.margin.desktop).
const DATA_DIRS = ['{appdata}\\app.margin.desktop', '{localappdata}\\app.margin.desktop'];
const ARP = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

// ---- small helpers -------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e[k] = v;
  }
  e.append(...kids.flat().filter((c) => c != null && c !== false));
  return e;
}
const button = (cls, text, onclick) => el('button', { class: cls, type: 'button', textContent: text, onclick });
const MARKS = { ok: 'M5 12.5l4.5 4.5L19 7.5', bad: 'M6.5 6.5l11 11M17.5 6.5l-11 11' };
function mark(kind) {
  const s = el('span', { class: 'm' });
  if (MARKS[kind]) s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="${kind === 'ok' ? 'Done' : 'Failed'}"><path d="${MARKS[kind]}"/></svg>`;
  return s;
}
const samePath = (a, b) => a.replace(/\\+$/, '').toLowerCase() === b.replace(/\\+$/, '').toLowerCase();
const brand = () => el('div', { class: 'brand' }, el('img', { src: 'margin.webp', alt: '' }), el('b', { textContent: 'Margin' }), el('span', { textContent: info.appVersion }));

let primary = null;  // the button Enter presses
function show(...kids) {
  const stage = el('div', { class: 'stage' }, ...kids);
  $('view').replaceChildren(stage);
  primary = stage.querySelector('button.primary');
}

// With /S and /P setup starts this page without a window. Anything that needs a
// person shows it first; where nobody could see it (a service), setup gives up.
let visible = !info.unattended;
async function reveal() {
  if (visible) return;
  visible = await S.show();
  if (visible) return;
  S.log('An answer is needed, but no window can be shown here');
  S.close({ exitCode: 1 });
  await new Promise(() => {});
}

// ---- dialog ----------------------------------------------------------------------------
let modalOpen = false;
async function ask(title, text, yes = 'OK', no = 'Cancel') {
  await reveal();
  return new Promise((resolve) => {
    $('modal-title').textContent = title;
    $('modal-text').textContent = text;
    $('modal-yes').textContent = yes;
    $('modal-no').textContent = no || '';
    $('modal-no').hidden = !no;
    $('modal').hidden = false;
    modalOpen = $('view').inert = true;  // nothing behind the dialog can be reached
    (no ? $('modal-no') : $('modal-yes')).focus();
    const done = (v) => { $('modal').hidden = true; modalOpen = $('view').inert = false; resolve(v); };
    $('modal-yes').onclick = () => done(true);
    $('modal-no').onclick = () => done(false);
  });
}

function showLicense() {
  $('license-text').textContent = info.license.text;
  $('license-close').onclick = () => $('license').close();
  $('license').showModal();
  $('license-text').scrollTop = 0;
}

// ---- Margin's earlier installers ----------------------------------------------------------
// Up to 0.6.0 Margin came as an MSI (for all users) and as a setup.exe (for one
// user). They know nothing about this setup, so it takes their copy over, in the
// same folder. Exercises are not in those folders and stay.
//   setup.exe: the new files replace the old ones (setup puts those back if that
//              fails), then only the old entry in Settings > Apps is left to delete.
//   MSI:       Windows Installer keeps track of it, so it must be uninstalled, and
//              that deletes margin.exe: it goes first, then the new copy comes.
// A copy in another folder than the new one is uninstalled afterwards.
const takesOver = (o) => !!o.dir && samePath(o.dir, inst.dir);
const str = (r) => (r.ok && r.exists && typeof r.data === 'string' ? r.data.trim() : '');
const unquote = (s) => s.replace(/^"([^"]*)".*$/, '$1');
async function findOld() {
  const found = [];
  const read = async (root, key) => {
    const get = async (name) => str(await S.getRegistryValue({ root, key, name }));
    return { name: await get('DisplayName'), publisher: await get('Publisher'), version: await get('DisplayVersion'),
             dir: unquote(await get('InstallLocation')), uninstall: await get('UninstallString') };
  };
  const exe = await read('HKCU', `${ARP}\\Margin`);
  if (exe.name === 'Margin' && exe.publisher === 'margin' && exe.uninstall) found.push({ kind: 'exe', ...exe, program: unquote(exe.uninstall) });
  // The MSI's key is its product code, which differs per version.
  const q = await S.exec({ file: '{sys}\\reg.exe', args: `query HKLM\\${ARP} /s /f Margin /d /e /reg:64`, capture: true, timeout: 15000 });
  for (const code of new Set((q.output || '').match(/\{[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}\}/gi) || [])) {
    const msi = await read('HKLM', `${ARP}\\${code}`);
    if (msi.name === 'Margin' && msi.publisher === 'margin' && /msiexec/i.test(msi.uninstall)) found.push({ kind: 'msi', ...msi, code });
  }
  return found;
}

// The new copy has replaced a setup.exe copy's files: delete what it registered.
async function forgetOld() {
  for (const key of [`${ARP}\\Margin`, 'Software\\margin\\Margin'])
    await S.exec({ file: '{sys}\\reg.exe', args: `delete "HKCU\\${key}" /f`, capture: true, timeout: 15000 });
  // Its desktop shortcut still works, but is ours only if it was asked for.
  if (!inst.tasks.size) await S.deletePath('{desktop}\\Margin.lnk').catch(() => {});
  const r = await S.getRegistryValue({ root: 'HKCU', key: `${ARP}\\Margin`, name: 'UninstallString' });
  return r.exists ? 'Its entry couldn’t be deleted.' : null;
}

// Uninstalls one old copy. Returns an error text, or null.
async function removeOld(old) {
  if (old.kind === 'msi') {
    if (!info.elevated) await reveal();  // Windows is about to ask for permission
    const r = await S.exec({ file: '{sys}\\msiexec.exe', args: `/x ${old.code} /qn /norestart`, elevate: true });
    // Its desktop shortcut had the same place as ours for everyone, and went with it.
    if (r.ok && info.scope === 'global' && inst.tasks.size && !(await S.pathExists('{commondesktop}\\Margin.lnk')).exists) {
      await S.exec({ file: '{sys}\\cmd.exe', args: '/c copy /y "{commonprograms}\\Margin.lnk" "{commondesktop}\\Margin.lnk"' });
    }
    old.restart = r.exitCode === 1641 || r.exitCode === 3010;  // Windows deletes its files at the next start
    if (r.ok && [0, 1605, 1614, 1641, 3010].includes(r.exitCode)) return null;
    S.log(`Removing the MSI failed: ${JSON.stringify(r)}`);
    return 'Windows didn’t get permission to remove it.';
  }
  // asUser: users can change that folder, so never run it with administrator rights.
  const r = await S.exec({ file: old.program, args: '/S', asUser: true });
  if (r.ok) {  // this uninstaller continues in a copy of itself, so wait for the result
    for (let i = 0; i < 60; i++) {
      if (!(await S.pathExists(old.program)).exists) return null;
      await sleep(500);
    }
  }
  S.log(`Removing the old setup.exe version failed: ${JSON.stringify(r)}`);
  return 'Its uninstaller didn’t finish.';
}

async function marginIsOpen() {
  const r = await S.exec({ file: '{sys}\\tasklist.exe', args: '/fi "imagename eq margin.exe" /fo csv /nh', capture: true, timeout: 10000 });
  return r.ok && r.output.toLowerCase().includes('"margin.exe"');
}

// ======================================================================================
// Install
// ======================================================================================
const inst = {
  dir: info.installDir,
  tasks: new Set(info.tasks.filter((t) => t.checked).map((t) => t.id)),
  old: [],
  scope: info.scope,   // 'user' or 'global'
  auto: false,         // /S or /P: goes through by itself
  note: null,
  after: [],           // old copies to deal with once the new one is in
  oldGone: false,      // the MSI had to go first, so there is no way back
  options: false,
  busy: false,       // from pressing Install until the result is shown
  copying: false,    // setup itself is working (it can be cancelled)
  noReturn: false,
  cancelled: false,
  steps: [],
};
let dirHint, bar, checkTimer;
// For everyone, setup starts again with administrator rights and continues there (info.state).
const needsPermission = () => inst.scope === 'global' && info.scope !== 'global';
const dirs = { user: info.installDir, global: info.installDir };

const verb = () => {
  if (info.installed) return { upgrade: 'Update', same: 'Reinstall', downgrade: 'Install older version' }[info.installed.relation] || 'Install';
  return inst.old.length ? 'Update' : 'Install';
};

// setup's own check, and whether the drive exists at all (setup would only notice while copying).
async function validate(path) {
  const r = await S.validateDir(path);
  const drive = r.ok && /^[a-z]:/i.exec(r.dir);
  if (drive && !(await S.pathExists(drive[0] + '\\')).exists) return { ...r, ok: false, error: `There is no drive ${drive[0].toUpperCase()} on this computer.` };
  return r;
}

function checkFolder(delay = 250) {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    const want = inst.dir;
    const r = await validate(want);
    if (want !== inst.dir || !dirHint) return;
    dirHint.className = r.ok ? 'hint' : 'hint error';
    dirHint.textContent = r.ok ? `Needs ${info.requiredText}.` + (r.freeText ? ` ${r.freeText} free on this drive.` : '') : r.error;
  }, delay);
}

function optionsView() {
  const parts = [];
  if (info.allowChangeDir && !info.installed) {  // an update stays where it is
    const input = el('input', { type: 'text', id: 'dir', value: inst.dir, spellcheck: false, oninput: () => { inst.dir = input.value; checkFolder(); } });
    dirHint = el('div', { class: 'hint' });
    parts.push(el('label', { class: 'field', htmlFor: 'dir', textContent: 'Install folder' }),
      el('div', { class: 'row' }, input, button('quiet', 'Browse…', async () => {
        const d = await S.browseForFolder(inst.dir);
        if (d) { inst.dir = input.value = d; checkFolder(0); }
      })), dirHint);
    checkFolder(0);
  }
  for (const t of info.tasks) {
    const box = el('input', { type: 'checkbox', checked: inst.tasks.has(t.id), onchange: () => (box.checked ? inst.tasks.add(t.id) : inst.tasks.delete(t.id)) });
    parts.push(el('label', { class: 'check' }, box, el('span', { textContent: t.text.replace(/&/g, '') })));
  }
  return el('div', { class: 'options' }, ...parts);
}

// The folders to suggest: where the old copy for the same people is.
async function planFolders() {
  if (info.installed || !samePath(info.installDir, info.defaultDir)) return;  // updates stay, and /DIR= decides
  const pf = await S.expand('{pf}');
  const exe = inst.old.find((o) => o.kind === 'exe' && o.dir), msi = inst.old.find((o) => o.kind === 'msi' && o.dir);
  if (info.scope === 'global' || info.canSwitchScope)
    // For everyone only in Program Files: setup refuses folders that others can change.
    dirs.global = msi && msi.dir.toLowerCase().startsWith(pf.toLowerCase() + '\\') ? msi.dir.replace(/\\+$/, '') : `${pf}\\Margin`;
  if (info.scope !== 'global' && exe) dirs.user = exe.dir.replace(/\\+$/, '');
  inst.dir = dirs[inst.scope];
}

function setScope(scope) {
  if (inst.dir === dirs[inst.scope]) inst.dir = dirs[scope];  // unless another folder was typed
  inst.scope = scope;
}
function scopeView() {
  const choice = (scope, title, text) => el('label', { class: inst.scope === scope ? 'on' : null },
    el('input', { type: 'radio', name: 'scope', checked: inst.scope === scope, onchange: () => { setScope(scope); welcome(); document.querySelector('.scope input:checked').focus(); } }),
    el('b', { textContent: title }), el('small', { textContent: text }));
  return el('div', { class: 'scope', role: 'radiogroup', ariaLabel: 'Who to install for' },
    choice('user', 'Only for me', 'No questions asked'),
    choice('global', 'For everyone', 'Windows will ask you'));
}

function welcome() {
  const have = info.installed ? info.installed.version : inst.old[0] && inst.old[0].version;
  let lead = 'Write your solution one step per line. Margin checks each line against the one before and shows where it goes wrong, and why.';
  if (have) {
    lead = have === info.appVersion ? `Margin ${have} is already on this computer.` : `You have Margin ${have}.`;
    lead += ' Your exercises and settings stay as they are.';
    if (inst.old.length) {
      lead += ' It was installed with an older setup program, which this one replaces.';
      if (inst.scope === 'user' && inst.old.some((o) => o.kind === 'msi')) lead += ' Windows asks for permission to remove it.';
    }
  }
  show(
    brand(),
    el('h1', { textContent: have ? (have === info.appVersion ? 'Set up Margin again' : `Update to ${info.appVersion}`) : 'Find the line where it goes wrong' }),
    inst.options ? null : el('p', { class: 'lead', textContent: lead }),  // makes room
    inst.note ? el('p', { class: 'note', textContent: inst.note }) : null,
    info.canSwitchScope ? scopeView() : null,
    el('div', { class: 'actions' },
      button('primary', verb(), startInstall),
      inst.options ? null : button('quiet', 'Options', () => { inst.options = true; welcome(); })),
    inst.options ? optionsView()
      : el('p', { class: 'small', textContent: `Takes ${info.requiredText} on this computer.` }),
    inst.options ? null : el('div', { class: 'foot' }, 'Free and open source. ', button('link', 'View on GitHub', () => S.openUrl(SITE)),
      info.license ? [' · ', button('link', 'License (GPL-3.0)', showLicense)] : null),
  );
}

function drawSteps() {
  return el('ol', { class: 'lines' }, inst.steps.map((s, i) => el('li', { class: [s.state, s.fresh && 'fresh'].filter(Boolean).join(' ') },
    el('span', { class: 'n', textContent: i + 1 }), mark(s.state), el('span', { textContent: s.text }),
    s.why ? el('div', { class: 'why', textContent: s.why }) : null)));
}
function progress(title, note) {
  bar = el('div', { class: 'bar indeterminate' }, el('i'));
  show(brand(), el('h1', { textContent: title }), drawSteps(), bar, el('p', { class: 'small', textContent: note || ' ' }));
}
// Copying takes about a second; give each line long enough to be read.
const beat = () => sleep(!visible || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420);
async function step(id, state, why) {
  const s = inst.steps.find((x) => x.id === id);
  Object.assign(s, { state, why, fresh: true });  // only this one is animated
  const list = document.querySelector('.lines');
  if (list) list.replaceWith(drawSteps());
  s.fresh = false;
  if (state !== 'now') await beat();
}

async function startInstall() {
  if (inst.busy) return;
  inst.busy = true;
  if (primary) primary.disabled = true;
  inst.note = null;
  const back = async () => { inst.busy = inst.auto = false; await reveal(); welcome(); };

  const r = await validate(inst.dir);
  // Before an MSI goes, be sure that the new copy fits.
  const problem = !r.ok ? r.error : r.freeBytes && r.freeBytes < r.requiredBytes * 2 ? 'There isn’t enough free space on this drive.' : null;
  if (problem) {
    inst.options = true;
    await back();
    await ask('Choose another folder', problem, 'OK', null);
    return;
  }
  inst.dir = r.dir;
  if (r.existsNonEmpty && !info.installed && !inst.old.some(takesOver) &&
      !(await ask('This folder isn’t empty', `${r.dir}\nalready has files in it. Install Margin there anyway?`, 'Install'))) return back();
  // An update is started by Margin itself, which is just closing.
  for (let i = 0; inst.auto && i < 20 && await marginIsOpen(); i++) await sleep(500);
  while (await marginIsOpen()) {
    if (!(await ask('Margin is open', 'Save your work and close Margin, then continue.', 'Continue'))) return back();
  }
  if (needsPermission()) {
    await reveal();
    show(brand(), el('h1', { textContent: 'Waiting for permission' }),
      el('p', { class: 'lead', textContent: 'Windows asks if Margin’s setup may make changes to this computer. Choose Yes to install it for everyone.' }),
      el('div', { class: 'bar indeterminate' }, el('i')));
    const s = await S.switchScope('global', { dir: inst.dir, tasks: [...inst.tasks], auto: inst.auto,
      old: inst.old.filter((o) => o.kind === 'exe').map(({ kind, version, dir, program }) => ({ kind, version, dir, program })) });
    // Only reached when that did not work; otherwise the other setup takes over.
    inst.note = s.declined ? 'Nothing has changed. Without permission, Margin can only be installed for you.' : `Setup couldn’t continue: ${s.error}`;
    return back();
  }
  inst.cancelled = inst.noReturn = false;
  const first = inst.old.filter((o) => o.kind === 'msi' && takesOver(o));
  inst.after = inst.old.filter((o) => !first.includes(o));
  inst.steps = [first.length && { id: 'first', text: 'Remove the old version' },
    { id: 'copy', text: 'Copy Margin to this computer' }, { id: 'menu', text: 'Add it to the Start menu' },
    inst.after.length && { id: 'after', text: inst.after.every(takesOver) ? 'Tidy up after the old version' : 'Remove the old version' }].filter(Boolean);
  inst.steps[0].state = 'now';
  progress(info.installed || inst.old.length ? 'Updating Margin' : 'Installing Margin');

  for (const o of first) {
    const why = await removeOld(o);
    if (why) {  // still there, nothing has changed
      await reveal();
      inst.note = `${why} Nothing has changed.`;
      return back();
    }
    inst.oldGone = true;
    inst.old = inst.old.filter((x) => x !== o);
    // Its files are still in use and go at the next start, which would hit a new margin.exe there.
    if (o.restart) inst.dir = await S.expand('{pf}\\ChonkieMonkie\\Margin');
  }
  if (first.length) { await step('first', 'ok'); await step('copy', 'now'); }

  inst.copying = true;
  const started = await S.install({ dir: inst.dir, tasks: [...inst.tasks] }).catch((e) => ({ ok: false, error: String(e.message || e) }));
  if (!started.ok) {
    inst.copying = false;
    if (!visible) { S.log(started.error); return S.close({ exitCode: 1 }); }
    await back();
    await ask('Margin can’t be installed', started.error, 'OK', null);
  }
}

async function installDone(d) {
  inst.copying = false;
  if (d.canRetry) { inst.busy = false; return welcome(); }   // cancelled in the files-in-use dialog
  if (d.cancelled) return S.close();
  if (!d.success) {
    if (!visible && !inst.oldGone) return S.close({ exitCode: 1 });  // /S: setup has logged why
    await reveal();
    inst.busy = false;
    Object.assign(inst.steps.find((s) => s.id === 'copy'), { state: 'bad', fresh: true, why: (d.error || 'Something went wrong.').replace(/\n+/g, '\n') });
    return show(brand(), el('h1', { textContent: 'Margin wasn’t installed' }),
      el('p', { class: 'lead', textContent: inst.oldGone ? 'The old version is already removed. Your exercises are safe. Run this setup again to install Margin.' : 'Everything setup changed has been put back.' }), drawSteps(),
      el('div', { class: 'actions' }, button('primary', 'Close', () => S.close())));
  }
  await beat();
  await step('copy', 'ok');
  await step('menu', 'now'); await beat();
  await step('menu', 'ok');

  let leftBehind = false;
  if (inst.after.length) {
    await step('after', 'now');
    let why = null;
    for (const o of inst.after) why = (await (takesOver(o) ? forgetOld() : removeOld(o))) || why;
    leftBehind = !!why;
    await step('after', why ? 'bad' : 'ok', why && `${why} Margin ${info.appVersion} works, but the old copy is still listed in Settings > Apps, where you can uninstall it.`);
  }
  const launch = info.postInstall.find((x) => d.postInstall.includes(x.id));
  if (inst.auto && !leftBehind) { await beat(); return S.finish({ run: launch ? [launch.id] : [] }); }
  inst.busy = false;
  if (inst.auto) await reveal();
  show(brand(),
    el('h1', { textContent: info.installed || inst.old.length || inst.oldGone ? 'Margin is up to date' : 'Margin is installed' }),
    drawSteps(),
    d.warnings && d.warnings.length ? el('div', { class: 'details', textContent: d.warnings.join('\n') }) : null,
    el('div', { class: 'actions' },
      launch ? button('primary', 'Open Margin', () => S.finish({ run: [launch.id] })) : null,
      button(launch ? 'quiet' : 'primary', 'Close', () => S.finish({ run: [] }))),
    leftBehind ? null : el('p', { class: 'small', textContent: 'You’ll find Margin in the Start menu.' }));
}

async function installClose() {
  if (modalOpen) return;
  if (!inst.busy) return S.close();
  if (!inst.copying || inst.noReturn || inst.oldGone) return;   // almost done, or the old version is gone
  if (await ask('Stop installing?', 'Setup puts everything back as it was.', 'Stop', 'Keep going')) {
    if (inst.copying) await S.cancel();
  }
}

async function installer() {
  document.body.className = 'install';
  document.title = 'Margin Setup';
  S.on('progress', (p) => {
    if (!bar) return;
    bar.classList.toggle('indeterminate', p.indeterminate);
    bar.firstChild.style.width = p.indeterminate ? '' : p.percent + '%';
  });
  S.on('noreturn', () => { inst.noReturn = true; });
  S.on('done', installDone);
  S.on('closerequest', installClose);
  try {
    inst.old = await findOld();
    // Keep the desktop shortcut for someone who has one.
    for (const desk of [info.installed || inst.old.length ? '{desktop}' : null, inst.old.some((o) => o.kind === 'msi') ? '{commondesktop}' : null]) {
      if (desk && (await S.pathExists(desk + '\\Margin.lnk')).exists) info.tasks.filter((t) => t.location === 'desktop').forEach((t) => inst.tasks.add(t.id));
    }
  } catch (e) { S.log(`Looking for older versions failed: ${e}`); }

  await planFolders();
  const passed = info.state;  // from the setup that asked for permission
  if (passed) {
    for (const o of passed.old || []) if (!inst.old.some((x) => x.kind === 'exe')) inst.old.push(o);
    inst.tasks = new Set(passed.tasks || []);
    if (passed.dir) inst.dir = passed.dir;
    inst.auto = !!passed.auto;
    if (info.unattended !== 'silent' || !inst.auto) await reveal();
    return startInstall();
  }
  if (info.canSwitchScope) {
    setScope(inst.old.some((o) => o.kind === 'msi') ? 'global' : inst.old.length ? 'user' : info.preferredScope);  // as the old copy
  }
  if (!info.unattended) return welcome();
  if (info.update && !info.installed && !inst.old.length) return S.close({ exitCode: 3 });  // nothing to update
  inst.auto = true;
  if (info.unattended === 'passive') await reveal();
  startInstall();
}

// ======================================================================================
// Uninstall
// ======================================================================================
const unin = { data: [], remove: false, busy: false };

function confirmUninstall() {
  let data = null;
  if (unin.data.length) {
    const box = el('input', { type: 'checkbox', id: 'remove-data', checked: unin.remove, onchange: () => { unin.remove = box.checked; confirmUninstall(); $('remove-data').focus(); } });
    data = el('div', { class: 'box' }, el('label', { class: 'check' }, box, el('span', {}, 'Also delete my exercises and settings',
      el('small', { class: unin.remove ? 'error' : null, textContent: unin.remove
        ? 'Every exercise, folder and saved version is deleted. This can’t be undone.'
        : 'Leave this off to keep them in case you install Margin again.' }))));
  }
  show(brand(), el('h1', { textContent: 'Uninstall Margin?' }),
    el('p', { class: 'lead', textContent: 'This removes the app and its shortcuts from this computer.' }), data,
    el('div', { class: 'actions' },
      button('primary danger', unin.remove ? 'Uninstall and delete' : 'Uninstall', startUninstall),
      button('quiet', 'Cancel', () => S.close())));
}

async function startUninstall() {
  if (unin.busy) return;
  unin.busy = true;
  if (primary) primary.disabled = true;
  while (await marginIsOpen()) {
    if (!(await ask('Margin is open', 'Save your work and close Margin, then continue.', 'Continue'))) { unin.busy = false; return confirmUninstall(); }
  }
  show(brand(), el('h1', { textContent: 'Removing Margin' }), el('div', { class: 'bar indeterminate' }, el('i')));
  const r = await S.uninstall();
  if (!r.ok) uninstallDone({ success: false, error: r.error });
}

async function uninstallDone(d) {
  unin.busy = false;
  if (d.cancelled) return confirmUninstall();
  const close = el('div', { class: 'actions' }, button('primary', 'Close', () => S.close()));
  if (!d.success) {
    return show(brand(), el('h1', { textContent: 'Some parts couldn’t be removed' }),
      el('p', { class: 'lead error', textContent: d.error || 'These are still on this computer:' }),
      d.failed && d.failed.length ? el('div', { class: 'details', textContent: d.failed.join('\n') }) : null, close);
  }
  const kept = [];
  if (unin.remove) {
    for (const dir of unin.data) if (!(await S.deletePath(dir, { recursive: true })).ok) kept.push(dir);
  }
  show(brand(), el('h1', { textContent: 'Margin is uninstalled' }),
    el('p', { class: 'lead', textContent: kept.length ? 'Some of your data couldn’t be deleted:'
      : unin.remove ? 'Your exercises and settings were deleted too.'
      : unin.data.length ? 'Your exercises and settings are still here if you install it again.' : 'Nothing is left on this computer.' }),
    kept.length ? el('div', { class: 'details', textContent: kept.join('\n') }) : null, close);
}

async function uninstaller() {
  document.body.className = 'uninstall';
  document.title = 'Uninstall Margin';
  S.on('done', uninstallDone);
  S.on('closerequest', () => { if (!unin.busy) S.close(); });
  for (const d of DATA_DIRS) {
    const r = await S.pathExists(d);
    if (r.exists && r.isDir) unin.data.push(r.path);
  }
  confirmUninstall();
}

// ---- keyboard ----------------------------------------------------------------------------
document.addEventListener('keydown', (e) => {
  if ($('license').open) return;  // Escape closes it by itself
  if (modalOpen) {
    if (e.key === 'Escape') { e.preventDefault(); ($('modal-no').hidden ? $('modal-yes') : $('modal-no')).click(); }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (info.mode === 'uninstall') { if (!unin.busy) S.close(); } else installClose();
  } else if (e.key === 'Enter' && primary && !primary.disabled && primary.isConnected && e.target.tagName !== 'BUTTON') {
    e.preventDefault();
    primary.click();
  }
});
document.addEventListener('contextmenu', (e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); });

(info.mode === 'uninstall' ? uninstaller : installer)();
