'use strict';

const $ = id => document.getElementById(id);
const Loc = window.eComZLocation;
const Java = window.eComZJava;
const XL = window.eComZExcel;
const Diagram = window.eComZDiagram;
const Camel = window.eComZCamel;
const Mappings = window.eComZMappings;
const Family = window.eComZFamily;
const Country = window.eComZCountry;
const Template = window.eComZTemplate;
const Natures = window.eComZNatures;
const Logic = window.eComZLogic;
const Off = window.eComZOffline;
// The offline copy loaded in Settings (see shared/offline.js): "project/repo" in lower case -> its repository.
const offline = { repos: new Map(), bitbucket: '', exported: '', name: '', keys: [] };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The tool was called StoryZLine before: what that version saved in this browser moves to the new names, once.
try {
  for (const old of Object.keys(localStorage).filter(k => k.startsWith('storyzline.'))) {
    const key = 'ecomzline.' + old.slice('storyzline.'.length);
    const value = localStorage.getItem(old);
    localStorage.removeItem(old);  // first, as there may be no room for both
    try { if (localStorage.getItem(key) === null) localStorage.setItem(key, value); } catch { localStorage.setItem(old, value); }
  }
} catch { /* storage unavailable */ }

// Remember the last inputs per browser, purely as a convenience.
const store = {
  get(k) { try { return localStorage.getItem('ecomzline.' + k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem('ecomzline.' + k, v); return true; } catch { return false; /* unavailable, or full */ } },
  remove(k) { try { localStorage.removeItem('ecomzline.' + k); } catch { /* storage unavailable */ } },
  json(k) { try { return JSON.parse(this.get(k) || 'null'); } catch { return null; } },
};
// Login fields remembered between visits. The password is deliberately not in this list.
const CONN_FIELDS = { baseUrl: 'conn-url', user: 'conn-user' };
for (const [k, id] of Object.entries(CONN_FIELDS)) $(id).value = store.get(k);

// ---- Tabs: "Repository" (lists of a repository), "eComm Trace" (pull and match files) and "Settings" (Bitbucket login, Excel list) ----

const TABS = ['repo', 'api', 'settings'];  // in the order shown

function showTab(name, focusTab = false) {
  for (const t of TABS) {
    const on = t === name;
    $('tab-' + t).setAttribute('aria-selected', String(on));
    $('tab-' + t).tabIndex = on ? 0 : -1;
    $('panel-' + t).hidden = !on;
  }
  if (focusTab) $('tab-' + name).focus();
}

for (const t of TABS) $('tab-' + t).addEventListener('click', () => showTab(t));
// Arrow keys switch tabs, as in a native tab bar.
$('tab-api').parentElement.addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const now = TABS.findIndex(t => $('tab-' + t).getAttribute('aria-selected') === 'true');
  showTab(TABS[(now + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length], true);
});
// Links such as "Open Settings" in the eComm Trace tab.
document.addEventListener('click', e => {
  const link = e.target.closest('[data-tab]');
  if (link) showTab(link.dataset.tab);
});

// Start in Settings until a Bitbucket server and user ID have been entered once.
showTab($('conn-url').value && $('conn-user').value ? 'api' : 'settings');

// ---- Login ----

let loggedIn = false;

function connection() {
  const c = { password: $('conn-pass').value };
  for (const [k, id] of Object.entries(CONN_FIELDS)) c[k] = $(id).value.trim();
  return c;
}

function updateState() {
  const c = connection();
  const el = $('conn-state');
  if (loggedIn) { el.textContent = `✓ logged in as ${c.user}`; el.className = 'state ok'; }
  else if (!c.baseUrl || !c.user || !c.password) { el.textContent = 'not logged in'; el.className = 'state'; }
  else { el.textContent = 'not checked yet'; el.className = 'state'; }

  // One-line summary of the Settings at the top of the eComm Trace tab.
  const settingsLink = label => ` <button type="button" class="link" data-tab="settings">${label}</button>`;
  if (!c.baseUrl) {
    $('login-summary').innerHTML = '<span class="warn">No Bitbucket server set yet.</span>' + settingsLink('Open Settings');
    return;
  }
  const login = loggedIn ? `logged in as <b>${esc(c.user)}</b>`
    : !c.user || !c.password ? '<span class="warn">not logged in</span>'
    : 'login not checked yet';
  const n = offline.repos.size;
  const copy = !n ? '' : ` · <b>offline copy</b>: ${n} repositor${n === 1 ? 'y' : 'ies'}, ${offlineOnly() ? 'working offline' : !c.password ? 'used (no password)' : 'used when Bitbucket can\'t be reached'}`;
  $('login-summary').innerHTML = `Bitbucket: <b>${esc(c.baseUrl)}</b> · ${login}${copy} ·` + settingsLink('Settings');
}

function setConnStatus(text, isError = false) {
  $('conn-status').textContent = text;
  $('conn-status').className = isError ? 'error' : '';
}

function setStatus(text, isError = false) {
  $('status').textContent = text;
  $('status').className = isError ? 'error' : '';
}

for (const id of ['conn-url', 'conn-user', 'conn-pass']) {
  $(id).addEventListener('input', () => { loggedIn = false; updateState(); });
}
// Remember the URL and user ID as they are typed (never the password).
$('conn-url').addEventListener('input', () => store.set('baseUrl', $('conn-url').value.trim()));
$('conn-user').addEventListener('input', () => store.set('user', $('conn-user').value.trim()));

async function post(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

$('conn').addEventListener('submit', async e => {
  e.preventDefault();
  const c = connection();
  for (const [k, id] of Object.entries(CONN_FIELDS)) store.set(k, c[k]);
  setConnStatus('Checking login…');
  $('login').disabled = true;
  try {
    const reply = await post('/api/get', { url: Loc.loginCheckUrl(c), connection: c });
    const problem = Loc.responseProblem(reply, 'No Bitbucket REST API at this URL. Check the Bitbucket URL (include any context path such as /bitbucket).');
    if (problem) throw new Error(problem);
    loggedIn = true;
    setConnStatus('');
    showTab('api');
    showTraceTab('pull');
    $('go').focus();
  } catch (err) {
    loggedIn = false;
    setConnStatus(err.message, true);
  } finally {
    $('login').disabled = false;
    updateState();
  }
});

// ---- The Endpoint and APIController boxes ----
// Each joins Bitbucket URL (Settings) / Project / Repository / Path / File / Extension into a
// file URL, with no ?at= branch (Bitbucket then shows the default branch). With an Excel list
// loaded, Project and Repository become dropdowns (plus "Other…" to type a value).

const OTHER = '__other__';
const LEVELS = ['project', 'repo'];  // narrowed in this order
const EXTENSIONS = ['.java', '.xml', '.properties', '.yml', '.yaml', '.json', '.sql', '.wsdl', '.xsd',
  '.kt', '.groovy', '.gradle', '.jsp', '.txt'];
let pickEntries = [];

const sameUrl = (a, b) => String(a || '').trim().replace(/\/+$/, '').toLowerCase() ===
  String(b || '').trim().replace(/\/+$/, '').toLowerCase();

// A box: shared URL / Project / Repository / Path, then one File + Extension pair per file.
class Part {
  // files: [{ key, title, label, placeholder }]: title heads the File box, label names the file elsewhere.
  // opts.ownPath (several files): each file row has its own Path instead of one Path for the box.
  constructor(key, legend, files, opts = {}) {
    this.key = key;
    this.el = $('part-template').content.firstElementChild.cloneNode(true);
    this.el.querySelector('legend').textContent = legend;
    // One file: URL, Project, Repository, Path, File, Extension on one line, the joined URL below.
    // Several files: URL, Project, Repository, Path on the first line, then a row per file with
    // its File, Extension and joined URL (and its own Path first, with opts.ownPath).
    const multi = files.length > 1;
    const ownPath = multi && !!opts.ownPath;
    this.multi = multi;
    this.ownPath = ownPath;
    // Files with repeat: true can have more rows (+ button), each with a × to remove it.
    this.defs = files;
    this.repeatable = multi && files.some(f => f.repeat);
    this.addRows = {};
    // No files (the Repository tab): just URL, Project, Repository and Path.
    this.el.querySelector('.parts').style.setProperty('--cols',
      'minmax(6rem, 1.4fr) minmax(6rem, .7fr) minmax(8.5rem, 1fr)' + (ownPath ? '' : ' minmax(8rem, 2fr)') +
      (multi || !files.length ? '' : ' minmax(7rem, 1.3fr) minmax(5.5rem, .7fr)'));
    if (ownPath) this.$('path').closest('label').remove();  // no Path for the whole box
    if (multi) this.el.append(this.$('msg'));
    this.files = [];
    for (const f of files) {
      this.files.push(this.makeFile(f));
      if (f.repeat) {
        const add = document.createElement('div');
        add.className = 'file-add';
        add.innerHTML = `<button type="button" class="file-add-btn">+ ${esc(f.title)}</button>`;
        add.firstElementChild.addEventListener('click', () => this.addFile(f.key).path.focus());
        this.$('urls').append(add);
        this.addRows[f.key] = add;
      }
    }
    (opts.container || $('sections')).append(this.el);

    for (const k of LEVELS) {
      this.$(k + '-select').addEventListener('change', e => {
        const input = this.$(k);
        if (e.target.value === OTHER) {
          e.target.dataset.other = '1';
          input.value = '';
          input.hidden = false;
          input.focus();
        } else {
          delete e.target.dataset.other;
          input.value = e.target.value;
        }
        this.resetAfter(k);
        this.refresh();
      });
      this.$(k).addEventListener('input', () => this.refresh());
    }
    if (this.$('path')) this.$('path').addEventListener('input', () => this.update());
  }

  // Another row for a repeatable file, after its last row. quiet: don't rebuild/save yet.
  addFile(key, quiet = false) {
    const def = this.defs.find(d => d.key === key);
    const file = this.makeFile(def, true);
    const last = this.files.map(x => x.key).lastIndexOf(key);
    if (!quiet && last >= 0 && file.path) file.path.value = this.files[last].path.value;  // often the same folder
    this.files.splice(last + 1, 0, file);
    if (!quiet) this.update();
    return file;
  }

  removeFile(file, quiet = false) {
    file.row.remove();
    this.files.splice(this.files.indexOf(file), 1);
    if (!quiet) this.update();
  }

  // The inputs of one file. extra: an added row of a repeatable file (it gets a ×).
  makeFile(f, extra = false) {
    const { multi, ownPath } = this;
    {
      const pair = $('file-template').content.cloneNode(true);
      const file = { ...f, name: pair.querySelector('.p-file'), extSelect: pair.querySelector('.p-ext-select'), ext: pair.querySelector('.p-ext') };
      file.titleEl = pair.querySelector('.p-file-title');
      file.titleEl.textContent = f.title;
      file.from = null;  // { project, repo } when the file is in another repository than the box (a base)
      file.name.placeholder = f.placeholder;
      file.extSelect.innerHTML = EXTENSIONS.map(x => `<option value="${x}">${x}</option>`).join('') +
        `<option value="">(no extension)</option><option value="${OTHER}">Other…</option>`;
      file.ext.value = f.extension || '.java';  // the default until the user picks another
      file.extSelect.value = file.ext.value;
      file.url = document.createElement('input');
      file.url.className = 'p-url endpoint-url';
      file.url.autocomplete = 'off';
      file.url.title = `${f.label} file URL, joined from the parts; you can edit it`;
      file.url.placeholder = `Bitbucket file URL, or a path such as src/main/java/…/${f.placeholder}.java`;
      if (multi) {
        const row = document.createElement('div');
        row.className = 'file-row' + (ownPath ? ' with-path' : '');
        const urlLabel = document.createElement('label');
        urlLabel.innerHTML = `<span>${esc(f.label)} URL</span>`;
        urlLabel.append(file.url);
        if (ownPath) {
          const pathLabel = document.createElement('label');
          pathLabel.innerHTML = `<span>${esc(f.pathTitle || 'Path')}</span>`;
          file.path = document.createElement('input');
          file.path.className = 'p-file-path';
          file.path.autocomplete = 'off';
          file.path.placeholder = f.pathPlaceholder || 'src/main/…';
          file.path.addEventListener('input', () => this.update());
          pathLabel.append(file.path);
          row.append(pathLabel);
        }
        row.append(pair, urlLabel);
        if (this.repeatable) {
          // A last, narrow column: × on added rows, empty on the others (so the rows line up).
          row.classList.add('with-x');
          const cell = document.createElement('div');
          cell.className = 'file-x';
          if (extra) {
            cell.innerHTML = `<button type="button" class="file-remove" title="Remove this ${esc(f.title)}" aria-label="Remove this ${esc(f.title)}">×</button>`;
            cell.firstElementChild.addEventListener('click', () => this.removeFile(file));
          }
          row.append(cell);
        }
        file.row = row;
        if (extra) this.addRows[f.key].before(row);
        else this.$('urls').append(row);
      } else {
        file.url.setAttribute('aria-label', `${f.label} file URL`);
        this.el.querySelector('.parts').append(pair);
        this.$('urls').append(file.url);
      }

      file.extSelect.addEventListener('change', e => {
        if (e.target.value === OTHER) {
          e.target.dataset.other = '1';
          file.ext.value = '';
          file.ext.hidden = false;
          file.ext.focus();
        } else {
          delete e.target.dataset.other;
          file.ext.value = e.target.value;
          file.ext.hidden = true;
        }
        this.update();
      });
      for (const input of [file.name, file.ext]) input.addEventListener('input', () => this.update());
      return file;
    }
  }

  // Saved-value keys of the files, in order: the first row of a file is its key, more rows key#2, key#3, …
  savedKeys() {
    const seen = {};
    return this.files.map(f => {
      seen[f.key] = (seen[f.key] || 0) + 1;
      return seen[f.key] === 1 ? f.key : `${f.key}#${seen[f.key]}`;
    });
  }

  $(name) { return this.el.querySelector('.p-' + name); }

  // The files to pull: those whose URL is filled in.
  fileUrls() { return this.files.filter(f => f.url.value.trim()).map(f => ({ key: f.key, label: f.label, url: f.url.value.trim(), part: this })); }

  // The settings used to read this box's URLs (its own project and repository).
  cfg(conn) { return { ...conn, project: this.$('project').value.trim(), repo: this.$('repo').value.trim() }; }

  restore(saved) {
    this.$('project').value = saved.project || '';
    this.$('repo').value = saved.repo || '';
    if (this.$('path')) this.$('path').value = saved.path || '';
    const files = saved.files || {};
    // As many rows of each repeatable file as were saved.
    for (const def of this.defs.filter(d => d.repeat)) {
      const want = 1 + Object.keys(files).filter(k => k.startsWith(def.key + '#')).length;
      while (this.files.filter(x => x.key === def.key).length < want) this.addFile(def.key, true);
      let rows;
      while ((rows = this.files.filter(x => x.key === def.key)).length > want) this.removeFile(rows[rows.length - 1], true);
    }
    const keys = this.savedKeys();
    for (const [i, f] of this.files.entries()) {
      const s = files[keys[i]] || {};
      f.name.value = s.fileName || '';
      f.from = s.from && s.from.repo ? s.from : null;
      // Its own Path; saved before the boxes had one per file: the box's Path.
      if (f.path) f.path.value = typeof s.path === 'string' ? s.path : saved.path || '';
      if (typeof s.extension === 'string') f.ext.value = s.extension;
      // Show the extension in the dropdown, or under "Other…" when it isn't listed.
      let v = f.ext.value.trim().toLowerCase();
      if (v && !v.startsWith('.')) v = '.' + v;
      f.extSelect.value = v === '' || EXTENSIONS.includes(v) ? v : OTHER;
      f.ext.hidden = f.extSelect.value !== OTHER;
    }
  }

  save() {
    store.set('part.' + this.key, JSON.stringify({
      project: this.$('project').value.trim(), repo: this.$('repo').value.trim(), ...(this.$('path') ? { path: this.$('path').value } : {}),
      files: Object.fromEntries(this.files.map((f, i, all, keys = this.savedKeys()) => [keys[i], { fileName: f.name.value, extension: f.ext.value, ...(f.path ? { path: f.path.value } : {}), ...(f.from ? { from: f.from } : {}) }])),
    }));
  }

  // Clears the levels after `key`, so they fall back to the first value that fits.
  resetAfter(key) {
    for (const k of LEVELS.slice(LEVELS.indexOf(key) + 1)) {
      this.$(k).value = '';
      delete this.$(k + '-select').dataset.other;
    }
  }

  // Fills Project and Repository from the Excel rows for the Bitbucket URL, then rebuilds the URLs.
  refresh() {
    this.$('base').value = $('conn-url').value.trim();
    this.$('base').title = this.$('base').value;  // the box is narrow: show the whole URL on hover
    let rows = pickEntries.filter(e => sameUrl(e.baseUrl, $('conn-url').value));
    for (const k of LEVELS) {
      const sel = this.$(k + '-select');
      const input = this.$(k);
      const values = [...new Set(rows.map(e => e[k]).filter(Boolean))];
      const v = input.value.trim();
      if (values.length) {
        sel.innerHTML = values.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('') +
          `<option value="${OTHER}">Other…</option>`;
        if (values.includes(v)) {
          sel.value = v;
          delete sel.dataset.other;
        } else if (v || sel.dataset.other) {
          sel.value = OTHER;
        } else {
          input.value = values[0];
          sel.value = values[0];
        }
        sel.hidden = false;
        input.hidden = sel.value !== OTHER;
        rows = rows.filter(e => e[k] === input.value.trim());
      } else {
        sel.hidden = true;
        input.hidden = false;
      }
    }
    this.update();
  }

  // Rebuilds each file's URL. It stays as it is (and can be edited) until a part changes.
  update() {
    for (const f of this.files) {
      if (!f.name.value.trim()) f.from = null;
      f.titleEl.innerHTML = esc(f.title) + (f.from ? ` <span class="rf-tag base" title="This file is in ${esc(Family.nameOf(f.from))}">${esc(f.from.repo)}</span>` : '');
    }
    this.save();
    if (this.key === 'repoScan') drawBase();
    const problems = [];
    for (const f of this.files) {
      const parts = {
        baseUrl: $('conn-url').value.trim(), project: f.from ? f.from.project : this.$('project').value, repo: f.from ? f.from.repo : this.$('repo').value,
        path: f.path ? f.path.value : this.$('path').value, fileName: f.name.value, extension: f.ext.value,
      };
      if (!parts.fileName.trim()) { f.url.value = ''; continue; }  // no file: nothing to pull
      try {
        f.url.value = Loc.buildFileUrl(parts);
      } catch (err) {
        problems.push(this.files.length > 1 ? `${f.title}: ${err.message}` : err.message);
      }
    }
    this.$('msg').textContent = problems.join(' ');
    this.$('msg').hidden = !problems.length;
    drawFilesSummary();
  }
}

// The Files section (Endpoint, Route, APIController, Command): Expand / Hide, remembered in this
// browser; its heading lists the files filled in, so a hidden section still shows what will be pulled.
function drawFilesSummary() {
  const boxes = [...document.querySelectorAll('#sections fieldset')].map(fs => {
    const names = [...fs.querySelectorAll('.p-file')].map(i => i.value.trim()).filter(Boolean);
    return names.length ? `${fs.querySelector('legend').textContent}: ${names.join(', ')}` : '';
  }).filter(Boolean);
  $('files-summary').textContent = boxes.length ? boxes.join(' · ') : 'no files filled in';
}
$('files-section').open = store.get('filesSection') !== 'hidden';
$('files-section').addEventListener('toggle', () => store.set('filesSection', $('files-section').open ? 'open' : 'hidden'));

// Saved values from earlier versions: the single-file Endpoint box, and the Controller box.
for (const [from, to, fileKey] of [['part.endpoint', 'part.endpoint', 'endpoint'], ['part.controller', 'part.apictl', 'controller']]) {
  const old = store.json(from);
  if (old && !old.files && !(from !== to && store.json(to))) {
    store.set(to, JSON.stringify({ project: old.project, repo: old.repo, path: old.path, files: { [fileKey]: { fileName: old.fileName, extension: old.extension } } }));
  }
}
if (!store.json('part.endpoint') && (store.json('endpointParts') || store.get('project'))) {
  const old = store.json('endpointParts') || {};
  store.set('part.endpoint', JSON.stringify({ project: store.get('project'), repo: store.get('repo'), path: old.path, files: { endpoint: { fileName: old.fileName, extension: old.extension } } }));
}
for (const k of ['endpointParts', 'project', 'repo', 'location', 'branch', 'pickChoice', 'part.api', 'part.controller', 'part.builder', 'part.validator']) store.remove(k);

// The eComm API path picks the Endpoint method(s) to follow.
$('api').value = store.get('api');
$('api').addEventListener('input', () => store.set('api', $('api').value.trim()));

// ---- The country of an API path (/spl/sg/payment), with the codes in Settings ----

const countryCodes = () => Country.parseCodes(store.get('countries') || Country.DEFAULT).codes;
const countryTag = (c, text = c && Country.label(c)) => (c ? `<span class="ctry ${c.scope || 'unknown'}" title="${esc(Country.meaning(c))}">${esc(text)}</span>` : '');
// Route files can be for a country too: payment-id.xml, payment-id-v2.xml (Country.ofFile).
// The country to trace for: that of the API, else that of the file in the Endpoint box (Country.ofFolder): its code,
// '' for a regional one, null without an API.
const apiCode = api => (String(api || '').trim() ? (Country.inApi(api, countryCodes()) || Country.ofFolder(endpointPath(), countryCodes()) || {}).code || '' : null);
function endpointPath() {
  const c = parts.find(p => p.key === 'endpoint').fileUrls()[0];
  try { return c ? Loc.resolveLocation(c.url, c.part.cfg(connection())).path : ''; } catch { return ''; }
}
// Two mappings of a family are the same one only for the same country.
const endpointKeysOf = r => Family.endpointKeys(r).map(k => `${(Country.ofFolder(plainPath(r.file), countryCodes()) || {}).code || ''} ${k}`);
const regionalTag = title => (countryCodes().size ? `<span class="ctry regional" title="${title}">Regional</span>` : noValue('No country codes in Settings'));
const fileCountries = path => Country.ofFile(path, countryCodes());
// code: the API's (apiCode), when the tag is about a file used for it.
function fileCountryTag(path, code = null) {
  const own = fileCountries(path);
  if (!own.length) return '';
  const wrong = code != null && !own.includes(code);
  const names = own.map(c => countryCodes().get(c) || c).join(', ');
  return `<span class="ctry ${wrong ? 'other' : 'only'}" title="${esc(`For ${names}, by its file or folder name${wrong ? `; the API is ${code ? `for ${countryCodes().get(code) || code}` : 'regional'}` : ''}`)}">${esc(own.join(', '))}</span>`;
}
// The same for a Java file (Endpoint, API, Controller): by a folder named after the country (Country.ofFolder).
function folderTag(path, code = null) {
  const c = Country.ofFolder(path, countryCodes());
  const wrong = c && code != null && c.code !== code;
  return c ? `<span class="ctry ${wrong ? 'other' : 'only'}" title="${esc(`For ${c.name || c.code}: the file is in the folder "${c.folder}"${wrong ? `; the API is ${code ? `for ${countryCodes().get(code) || code}` : 'regional'}` : ''}`)}">${esc(c.code)}</span>` : '';
}
// What makes two routes of a family the same one (Family.routeKeys): only in files for the same countries.
const routeKeysOf = (r, path) => Family.routeKeys(r).map(k => `${[...fileCountries(path)].sort().join(',')} ${k}`);
// For messages: there were only files for (other) countries.
const othersOnlyText = code => (code ? `Only route files for other countries have this method: none is for ${code}, and none is regional.` : 'Only route files for a country have this method: none is regional.');
// Under the API: its country. found: what the code says about it (Country.ofMatch, null: no country);
// left out while the code is not known.
function showApiCountry(found) {
  const c = found === undefined ? Country.inApi($('api').value, countryCodes()) : found;
  const regional = !c && !!$('api').value.trim() && countryCodes().size > 0;
  $('api-country').innerHTML = c ? `${countryTag(c)} ${esc(Country.meaning(c))}` : regional ? `${regionalTag('No country code in the API path')} No country in the API path${found === undefined ? '' : ' or the path of the Endpoint file'}: regional route files first, those for a country as reference.` : '';
  $('api-country').hidden = !c && !regional;
}
// The same, from the Endpoint index: m is the mapping found.
function showIndexCountry(m) {
  const same = epIndexes($('conn-url').value).filter(ix => Family.sameRepo(ix, m)).flatMap(ix => ix.rows).filter(r => r.file === m.file && r.cls === m.cls && r.method === m.method);
  showApiCountry(Country.ofEndpoint($('api').value, m.path, countryCodes(), same.map(r => r.path), m.file));
}
$('api').addEventListener('input', () => showApiCountry());
$('countries').placeholder = Country.DEFAULT;
$('countries').value = store.get('countries') || Country.DEFAULT;
function showCountries() {
  const { codes, bad } = Country.parseCodes($('countries').value.trim() || Country.DEFAULT);
  $('countries-note').textContent = (codes.size ? `${[...codes].map(([c, name]) => `${c} ${name || '(no name)'}`).join(', ')}. ` : 'No country is marked. ') +
    (bad.length && codes.size ? `Left out, no two-letter code: ${bad.join(', ')}. ` : '') +
    'An API path with one of these as a whole part, e.g. /sg/, is marked with the country. Write sg=Singapore, or just sg; separate with commas; empty: the usual list.';
}
showCountries();
showApiCountry();
$('countries').addEventListener('input', () => {
  store.set('countries', $('countries').value.trim());
  showCountries();
  showApiCountry();
  if (repoScan && epRows.length) drawEndpointTable(repoScan);
  if (repoScan && rmRows.length) drawRouteTable(repoScan);
  apiFileList.draw();
  controllerFileList.draw();
  processorList.draw();
  utilList.draw();
  drawTemplates();
});

// ---- Settings › File natures: what a file is by its name (shared/natures.js), shown in Repository › Folders ----

const natureRules = () => Natures.parseRules(store.get('natures')).rules;
function showNatures() {
  const { rules, bad } = Natures.parseRules($('natures').value);
  $('natures-note').textContent = `${rules.length} nature${rules.length === 1 ? '' : 's'}: ${rules.map(r => r.name).join(', ')}. ` +
    (bad.length ? `Not a rule, left out: ${bad.join(' · ')}. ` : '') +
    'Write Nature=pattern, pattern: *Processor.java is a file name (* for any characters), routes/*.xml an .xml file anywhere under a folder routes. Upper or lower case does not matter. A file that no rule fits is Other. Empty: the usual rules.';
}
$('natures').value = store.get('natures') || Natures.DEFAULT;
showNatures();
const saveNatures = () => {
  const text = $('natures').value.trim();
  store.set('natures', text === Natures.DEFAULT ? '' : text);
  showNatures();
  if (repoScan) drawRepoTree();
};
$('natures').addEventListener('input', saveNatures);
$('natures-reset').addEventListener('click', () => { $('natures').value = Natures.DEFAULT; saveNatures(); });

const parts = [
  new Part('endpoint', 'Endpoint', [{ key: 'endpoint', title: 'File', label: 'Endpoint', placeholder: 'CustomerPortfolioEndpoint' }]),
  // Endpoint File: searched for the Endpoint method's route. Reference File: the base routes the
  // routes call (by <from uri> or route id), used to follow and check those references.
  // Each has its own Path: base routes often live in another folder.
  new Part('route', 'Route', [
    { key: 'route', title: 'Endpoint File', label: 'Route', placeholder: 'portfolio-routes', extension: '.xml', repeat: true, pathPlaceholder: 'src/main/resources/routes' },
    { key: 'routeRef', title: 'Reference File', label: 'Reference Route', placeholder: 'base-routes', extension: '.xml', repeat: true, pathPlaceholder: 'src/main/resources/routes/base' },
  ], { ownPath: true }),
  // Each has its own Path: the interface and the class implementing it can be in different folders.
  new Part('apictl', 'APIController', [
    { key: 'api', title: 'API File', label: 'API', placeholder: 'CustomerPortfolioApi', pathPlaceholder: 'src/main/java/…' },
    { key: 'controller', title: 'Controller File', label: 'Controller', placeholder: 'CustomerPortfolioController', pathPlaceholder: 'src/main/java/…' },
  ], { ownPath: true }),
  new Part('command', 'Command', [{ key: 'command', title: 'File', label: 'Command', placeholder: 'CustomerPortfolioCommand' }]),
  // The Repository tab: which repository to scan (no files; Path is an optional folder).
  new Part('repoScan', 'Repository', [], { container: $('repo-box') }),
];
// A new box starts with the Endpoint's project and repository.
const endpointSaved = store.json('part.endpoint') || {};
for (const p of parts) p.restore(store.json('part.' + p.key) || { project: endpointSaved.project, repo: endpointSaved.repo });
const refreshAll = () => parts.forEach(p => p.refresh());

// ---- Excel list (Settings) ----

function setPickStatus(text, isError = false) {
  $('pick-status').textContent = text;
  $('pick-status').className = isError ? 'error' : '';
}

function setLoginUrl(url) {
  if (sameUrl(url, $('conn-url').value)) return;
  $('conn-url').value = url;
  store.set('baseUrl', url);
  loggedIn = false;
  updateState();
}

// Shows the Excel's Bitbucket URLs as a dropdown in Settings, with "Other URL…" for typing one.
// fromNewFile: a freshly loaded list replaces a URL that isn't in it.
function showUrlChoices(fromNewFile) {
  const urls = [...new Set(pickEntries.map(e => e.baseUrl))];
  const sel = $('conn-url-select');
  sel.innerHTML = urls.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join('') +
    `<option value="${OTHER}">Other URL…</option>`;
  let match = urls.find(u => sameUrl(u, $('conn-url').value));
  if (!match && (fromNewFile || !$('conn-url').value.trim())) {
    match = urls[0];
    setLoginUrl(match);
  }
  sel.value = match || OTHER;
  sel.hidden = false;
  $('conn-url').hidden = Boolean(match);
}

function loadPickList(list, fromNewFile = false) {
  pickEntries = list.entries;
  $('pick-clear').hidden = false;
  $('pick-state').textContent = `${list.entries.length} row${list.entries.length === 1 ? '' : 's'} from ${list.source}`;
  $('pick-state').className = 'state ok';
  showUrlChoices(fromNewFile);
  if (fromNewFile) parts.forEach(p => p.resetAfter('url'));
  refreshAll();
}

// Rows (header first) as tab-separated text, which pastes into Excel.
const tsv = table => table.map(cols => cols.join('\t')).join('\n');
function saveFile(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

$('pick-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  setPickStatus(`Reading ${file.name}…`);
  try {
    if (!/\.(csv|txt)$/i.test(file.name) && typeof DecompressionStream === 'undefined') {
      throw new Error('This browser is too old to read .xlsx files. Save the sheet as CSV in Excel, or use a current Edge or Chrome.');
    }
    const rows = await XL.readTable(file.name, await file.arrayBuffer());
    const list = { ...XL.toEntries(rows), source: file.name };
    store.set('pickList', JSON.stringify(list));
    loadPickList(list, true);
    setPickStatus('');
  } catch (err) {
    setPickStatus(err.message, true);
  }
});

$('conn-url-select').addEventListener('change', e => {
  if (e.target.value === OTHER) {
    $('conn-url').hidden = false;
    $('conn-url').value = '';
    $('conn-url').focus();
  } else {
    $('conn-url').hidden = true;
    setLoginUrl(e.target.value);
  }
  parts.forEach(p => p.resetAfter('url'));  // a new server: start again from its first project and repository
  refreshAll();
});
$('conn-url').addEventListener('input', refreshAll);

$('pick-template').addEventListener('click', () => saveFile('ecomzline-list.csv', XL.TEMPLATE_CSV, 'text/csv'));

$('pick-clear').addEventListener('click', () => {
  store.remove('pickList');
  pickEntries = [];
  $('pick-clear').hidden = true;
  $('pick-state').textContent = '';
  $('conn-url-select').hidden = true;
  $('conn-url').hidden = false;
  refreshAll();
  setPickStatus('List forgotten. Load another Excel file any time.');
});

// ---- Repository tab: list every file of a repository and show its folders ----

// The results in sub-tabs (Folders, Endpoints, Routes, Components, Template): one shows at a time; the choice is
// remembered in this browser. Each sub-tab shows its count, taken from its card's state line.
const REPO_SUBS = ['folders', 'endpoints', 'routes', 'beans', 'templates'];
function showRepoSub(name, focus = false) {
  if (!REPO_SUBS.includes(name)) name = 'folders';
  for (const k of REPO_SUBS) {
    const on = k === name;
    $('sub-' + k).setAttribute('aria-selected', String(on));
    $('sub-' + k).tabIndex = on ? 0 : -1;
  }
  for (const card of document.querySelectorAll('#repo-subs .repo-sub')) card.hidden = card.dataset.sub !== name;
  store.set('repoSub', name);
  if (focus) $('sub-' + name).focus();
}
$('repo-subtabs').addEventListener('click', e => {
  const b = e.target.closest('.subtab');
  if (b) showRepoSub(b.dataset.sub);
});
$('repo-subtabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  const now = REPO_SUBS.findIndex(k => $('sub-' + k).getAttribute('aria-selected') === 'true');
  showRepoSub(REPO_SUBS[(now + (e.key === 'ArrowRight' ? 1 : REPO_SUBS.length - 1)) % REPO_SUBS.length], true);
});
// The count on each sub-tab follows its card's state line ("17 files, …", "reading 2 of 6 files…").
for (const [k, id] of [['folders', 'repo-state'], ['endpoints', 'ep-state'], ['epfile', 'ep-state'], ['apis', 'af-state'], ['controllers', 'cf-state'], ['routes', 'rm-state'], ['beans', 'bm-state'], ['templates', 'tm-state']]) {
  const update = () => {
    const text = $(id).textContent;
    const n = /reading/.test(text) ? '…' : ((text.match(/\d[\d,]*/) || [''])[0]);
    $(`sub-${k}-count`).textContent = n;
    $(`sub-${k}-count`).hidden = !n;
  };
  new MutationObserver(update).observe($(id), { childList: true, characterData: true, subtree: true });
  update();
}

const repoBox = parts.find(p => p.key === 'repoScan');

// ---- Base repositories: the ones a repository extends, in priority order, remembered as
// { "url|PROJECT/repo": "spl-core, PROJ/spl-common" } (one row each on the page) ----

const baseKey = r => `${$('conn-url').value.trim().replace(/\/+$/, '').toLowerCase()}|${Family.nameOf(r)}`;
const baseTexts = () => store.json('bases') || {};
function baseOf(r) {
  return Family.parseRepos(baseTexts()[baseKey(r)], r.project);
}
const familyOf = r => Family.familyOf(r, baseOf);

// The family to trace in, for a file of a repository: when that is a base, the repository extending it
// that was traced last, else the one in the Repository tab, else the only one; else just the base.
function familyFor(where) {
  const has = r => familyOf(r).some(x => Family.sameRepo(x, where));
  const last = store.json('topRepo');
  if (last && last.repo && has(last)) return familyOf(last);
  const url = baseKey({ project: '', repo: '' }).slice(0, -1);
  const tops = Object.keys(baseTexts()).filter(k => k.startsWith(url)).map(k => Family.parseRepo(k.slice(url.length), '')).filter(r => r && has(r));
  const now = { project: repoBox.$('project').value.trim(), repo: repoBox.$('repo').value.trim() };
  return familyOf(tops.find(r => Family.sameRepo(r, now)) || (tops.length === 1 ? tops[0] : where));
}
const levelIn = (family, where) => { const i = family.findIndex(r => Family.sameRepo(r, where)); return i < 0 ? family.length : i; };

let baseShown = null;
const ownRepo = () => ({ project: repoBox.$('project').value.trim(), repo: repoBox.$('repo').value.trim() });
const baseInputs = () => [...$('base-list').querySelectorAll('.base-input')];
const splitBases = text => String(text || '').split(',').map(t => t.trim()).filter(Boolean);
// One row per base: the name (picked from the Excel list or typed), Move up / down (the first wins) and Remove.
function baseItem(text) {
  const d = document.createElement('div');
  d.className = 'base-item';
  d.innerHTML = '<input class="base-input" list="base-repos" autocomplete="off" placeholder="none; e.g. spl-core or PROJECT/spl-core" title="A repository this one extends. Whatever is not found here is looked up there; what both have, this one wins. With several bases, the one above wins.">' +
    '<button type="button" class="file-remove base-up" title="Move up: looked up before the one above" aria-label="Move up">↑</button>' +
    '<button type="button" class="file-remove base-down" title="Move down: looked up after the one below" aria-label="Move down">↓</button>' +
    '<button type="button" class="file-remove base-del" title="Remove this base" aria-label="Remove this base">×</button>';
  d.querySelector('input').value = text;
  return d;
}
function drawBaseItems(texts) {
  $('base-list').replaceChildren(...(texts.length ? texts : ['']).map(baseItem));
}
// Each row checked: a name, not the repository itself, not twice. Returns the good ones, as typed.
function checkBases(own) {
  const good = [], wrongs = [];
  const inputs = baseInputs();
  inputs.forEach((input, i) => {
    const text = input.value.trim();
    const b = text ? Family.parseRepo(text, own.project) : null;
    const wrong = !text ? '' : text.includes(',') ? 'One repository per row.' : !b || !b.repo ? 'Type a repository, or PROJECT/repository.'
      : Family.sameRepo(b, own) ? 'A repository can\'t be its own base.' : good.some(g => Family.sameRepo(g.repo, b)) ? `${b.repo} is there twice.` : '';
    if (wrong) wrongs.push(wrong);
    else if (text) good.push({ text, repo: b });
    input.classList.toggle('bad', !!wrong);
    input.setAttribute('aria-label', inputs.length > 1 ? `Base repository ${i + 1}` : 'Base repository');
    const item = input.closest('.base-item');
    item.querySelector('.base-up').disabled = i === 0;
    item.querySelector('.base-down').disabled = i === inputs.length - 1;
    item.querySelector('.base-up').hidden = item.querySelector('.base-down').hidden = inputs.length < 2;
    item.querySelector('.base-del').hidden = inputs.length < 2 && !text;
  });
  return { good, wrongs };
}
function drawBase() {
  const own = ownRepo();
  if (baseShown !== baseKey(own)) {
    baseShown = baseKey(own);
    drawBaseItems(splitBases(baseTexts()[baseShown]));
  }
  const known = pickEntries.filter(e => sameUrl(e.baseUrl, $('conn-url').value) && e.project && e.repo && !Family.sameRepo(e, own));
  $('base-repos').innerHTML = [...new Set(known.map(e => (e.project === own.project ? e.repo : Family.nameOf(e))))].map(x => `<option value="${esc(x)}"></option>`).join('');
  const { good, wrongs } = checkBases(own);
  const several = baseInputs().length > 1;
  $('base-label').textContent = several ? 'Base repositories' : 'Base repository';
  $('base-order').hidden = !several;
  $('base-scan-label').hidden = !good.length;
  $('base-scan-text').textContent = good.length > 1 ? 'Scan the bases first' : 'Scan the base first';
  const family = good.length && own.repo ? familyOf(own) : [];
  $('base-note').textContent = wrongs[0] || (family.length === 2 ? `${family[0].repo} extends ${family[1].repo}`
    : family.length > 2 ? `Looked up in this order: ${family.map(r => r.repo).join(' → ')}` : '');
  $('base-note').className = 'note' + (wrongs.length ? ' error' : '');
}
// The good rows are saved, in their order; a row with a problem is left out until it is right.
function saveBases() {
  const all = baseTexts();
  const own = ownRepo();
  const { good } = checkBases(own);
  if (good.length) all[baseKey(own)] = good.map(g => g.text).join(', ');
  else delete all[baseKey(own)];
  store.set('bases', JSON.stringify(all));
  drawBase();
}
$('base-list').addEventListener('input', saveBases);
// Names pasted with commas: a row each.
$('base-list').addEventListener('change', e => {
  if (!e.target.matches('.base-input') || !e.target.value.includes(',')) return;
  drawBaseItems(baseInputs().flatMap(i => splitBases(i.value)));
  saveBases();
});
$('base-list').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const item = b.closest('.base-item');
  if (b.matches('.base-del')) {
    const next = item.nextElementSibling || item.previousElementSibling;
    if (next) item.remove(); else item.querySelector('input').value = '';
    saveBases();
    (next || item).querySelector('input').focus();
    return;
  }
  const other = b.matches('.base-up') ? item.previousElementSibling : item.nextElementSibling;
  if (!other) return;
  if (b.matches('.base-up')) other.before(item); else other.after(item);
  saveBases();
  const same = item.querySelector(b.matches('.base-up') ? '.base-up' : '.base-down');
  (same.disabled ? item.querySelector('input') : same).focus();
});
$('base-add').addEventListener('click', () => {
  const empty = baseInputs().find(i => !i.value.trim());
  const input = empty || $('base-list').appendChild(baseItem('')).querySelector('input');
  drawBase();
  input.focus();
});
$('base-scan').checked = store.get('baseScan') !== 'no';
$('base-scan').addEventListener('change', () => store.set('baseScan', $('base-scan').checked ? 'yes' : 'no'));
repoBox.$('path').placeholder = 'optional: a folder, e.g. src/main';
let repoScan = null;  // { project, repo, folder, files: [paths], cfg }
const MAX_REPO_FILES = 50000;

// The status line, under the Pull button and at the top of the Results tab (only the one in the tab shown is seen).
function setRepoStatus(text, isError = false) {
  for (const id of ['repo-status', 'pulled-status']) {
    $(id).textContent = text;
    $(id).className = isError ? 'error' : '';
  }
  $('pulled-status').hidden = !text;
}

// ---- The eComm Trace tab's own tabs, as in the Repository tab: Source (pull: the API, the Files, Pull from Bitbucket) and
// Results (pulled) ----
const TRACE_TABS = ['pull', 'pulled'];
function showTraceTab(name, focus = false) {
  if (!TRACE_TABS.includes(name)) name = 'pull';
  for (const k of TRACE_TABS) {
    $('ttab-' + k).setAttribute('aria-selected', String(k === name));
    $('ttab-' + k).tabIndex = k === name ? 0 : -1;
  }
  for (const el of document.querySelectorAll('#panel-api .trace-tab')) el.hidden = el.dataset.ttab !== name;
  if (focus) $('ttab-' + name).focus();
}
$('panel-api').addEventListener('click', e => {
  const b = e.target.closest('[data-ttab]:not(.trace-tab)');
  if (b) showTraceTab(b.dataset.ttab, b.matches('.subtab'));
});
$('trace-tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  const now = TRACE_TABS.findIndex(k => $('ttab-' + k).getAttribute('aria-selected') === 'true');
  showTraceTab(TRACE_TABS[(now + 1) % TRACE_TABS.length], true);
});
// Results: what was traced and how the Pull went (its status), and the number of files on its tab.
function setPulled(api, text, isError, files) {
  $('trace-none').hidden = !!text;
  $('trace-pulled-status').hidden = !text;
  $('trace-pulled-status').innerHTML = text ? `${api ? `<code>${esc(api)}</code> · ` : ''}${esc(text)}` : '';
  $('trace-pulled-status').className = isError ? 'error' : '';
  $('ttab-pulled-count').textContent = files || '';
  $('ttab-pulled-count').hidden = !files;
}

// ---- The Repository tab's own tabs: Source (pull) and Results (pulled) ----
const REPO_TABS = ['pull', 'pulled'];
function showRepoTab(name, focus = false) {
  if (!REPO_TABS.includes(name)) name = 'pull';
  for (const k of REPO_TABS) {
    $('rtab-' + k).setAttribute('aria-selected', String(k === name));
    $('rtab-' + k).tabIndex = k === name ? 0 : -1;
  }
  for (const el of document.querySelectorAll('#panel-repo .repo-tab')) el.hidden = el.dataset.rtab !== name;
  if (focus) $('rtab-' + name).focus();
}
$('panel-repo').addEventListener('click', e => {
  const b = e.target.closest('[data-rtab]:not(.repo-tab)');
  if (b) showRepoTab(b.dataset.rtab, b.matches('.subtab'));
});
$('repo-tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  const now = REPO_TABS.findIndex(k => $('rtab-' + k).getAttribute('aria-selected') === 'true');
  showRepoTab(REPO_TABS[(now + 1) % REPO_TABS.length], true);
});

// A GET to Bitbucket through the local server. Too many requests (429) or busy (503): waits, longer each
// time, and asks again; the other requests wait along.
let busyUntil = 0;
async function getFromBitbucket(url, conn) {
  for (let attempt = 0; ; attempt++) {
    while (Date.now() < busyUntil) await new Promise(r => setTimeout(r, busyUntil - Date.now() + Math.random() * 300));
    const reply = await post('/api/get', { url, connection: conn });
    if ((reply.status !== 429 && reply.status !== 503) || attempt >= 5) return reply;
    busyUntil = Math.max(busyUntil, Date.now() + 1000 * 2 ** attempt);
  }
}

// Every file of a repository, or of a folder in it: { files, capped }. Throws an Error (with .status
// for a Bitbucket reply) when it can't be listed.
async function listFiles({ project, repo, ref = '', folder = '' }, conn, onPage = () => {}) {
  const cfg = { ...conn, project, repo };
  const off = copyOf({ project, repo });
  const fromCopy = () => ({ files: Off.filesIn(off.files, folder), capped: false, offline: true });
  if (off && offlineFirst(conn)) return fromCopy();
  if (offlineFirst(conn)) throw Object.assign(new Error(notInCopy({ project, repo }, conn)), { status: 404 });
  const files = [];
  let url = Loc.fileListUrl({ project, repo, ref, folder }, cfg);
  while (url && files.length < MAX_REPO_FILES) {
    onPage(files.length);
    let reply;
    try {
      reply = await getFromBitbucket(url, conn);
    } catch (err) {
      if (off) return fromCopy();  // Bitbucket can't be reached
      throw err;
    }
    const problem = Loc.responseProblem(reply, `Not found: ${project}/${repo}${folder ? '/' + folder : ''}. Check Project, Repository and Path.`);
    if (problem) throw Object.assign(new Error(problem), { status: reply.status });
    const page = Loc.parseFileList(reply.body, url, Loc.isCloud(cfg), folder);
    files.push(...page.files);
    url = page.next;
  }
  return { files, capped: files.length >= MAX_REPO_FILES };
}

// Finds classes anywhere in a repository: { files, find (see Loc.javaFinder), complete }. The file list is
// fetched once and kept until that repository is scanned again; complete is false when it is cut
// off or could not be fetched.
// A list that failed or was cut off is kept too (asking again for every class would read it again each time, and
// can hang the page): forgetIncomplete() drops those, at the next Pull.
const finders = new Map();
const finderKey = (conn, project, repo, ref) => [conn.baseUrl, conn.user, project, repo, ref || ''].join('|');
// The file lists being read for class and template lookups: "PROJECT/repo" -> files so far. Shown next to "pulling…".
const listing = new Map();
function showListing() {
  const text = listing.size ? `listing the files of ${[...listing].map(([name, n]) => `${name}${n ? ` (${n.toLocaleString()} so far)` : ''}`).join(', ')} to find it` : '';
  for (const el of document.querySelectorAll('.rf-note.pulling')) el.textContent = text ? `pulling… ${text}` : 'pulling…';
}
const pullingNote = () => ` <span class="rf-note pulling">pulling…${listing.size ? ` listing the files of ${esc([...listing.keys()].join(', '))} to find it` : ''}</span>`;
function classFinder(where, conn) {
  const key = finderKey(conn, where.project, where.repo, where.ref);
  if (!finders.has(key)) {
    const name = Family.nameOf(where);
    listing.set(name, 0);
    showListing();
    const done = () => { listing.delete(name); showListing(); };
    finders.set(key, keeping(listFiles({ ...where, folder: '' }, conn, n => { if (listing.has(name)) { listing.set(name, n); showListing(); } })
      .then(r => { done(); return { files: r.files, find: Loc.javaFinder(r.files), complete: !r.capped }; })
      .catch(() => { done(); return { files: [], find: () => null, complete: false, failed: true }; })));
  }
  return finders.get(key);
}
// Before a Pull: lists that failed or were cut off are read again when needed (those still being read are left).
function forgetIncomplete() {
  for (const cache of [finders, familyFinders]) for (const [k, p] of [...cache]) if (p.result && !p.result.complete) cache.delete(k);
}
// A promise that keeps its result, to tell later whether it is done and complete.
const keeping = p => { const kept = p.then(r => { kept.result = r; return r; }); return kept; };

// The same for a repository and its base(s): files and paths are named as in shared/family.js. loc: a pulled
// file, whose branch is used for its repository.
const familyFinders = new Map();
async function familyFinder(family, conn, loc = null) {
  const where = family.map(r => ({ ...r, ref: (loc && Family.sameRepo(loc, r) && loc.ref) || '' }));
  if (where.length === 1) return classFinder(where[0], conn);
  const key = where.map(w => finderKey(conn, w.project, w.repo, w.ref)).join(' ');
  if (!familyFinders.has(key)) {
    // Kept also when not complete: merging and indexing large lists for every class can hang the page.
    familyFinders.set(key, keeping(Promise.all(where.map(w => classFinder(w, conn))).then(lists => {
      const files = Family.mergeFiles(lists.map((l, i) => ({ ...family[i], files: l.files })));
      return { files, find: Loc.javaFinder(files), complete: lists.every(l => l.complete) };
    })));
  }
  return familyFinders.get(key);
}

$('repo-form').addEventListener('submit', async e => {
  e.preventDefault();
  const conn = connection();
  if (!conn.baseUrl || (!offline.repos.size && (!conn.user || !conn.password))) {
    setRepoStatus('');
    showTab('settings');
    setConnStatus(`Fill in the ${!conn.baseUrl ? 'Bitbucket URL' : !conn.user ? 'user ID' : 'password'} to pull from Bitbucket.`, true);
    return;
  }
  const project = repoBox.$('project').value.trim();
  const repo = repoBox.$('repo').value.trim();
  const folder = repoBox.$('path').value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!project || !repo) { setRepoStatus('Fill in Project and Repository.', true); return; }
  // Its base first (all its lists), so that this repository's lists can use them.
  const family = familyOf({ project, repo });
  const bases = $('base-scan').checked ? family.slice(1).reverse() : [];
  const problems = [];
  $('repo-go').disabled = true;
  try {
    for (const b of bases) {
      const error = await scanRepository({ ...b, folder: '' }, conn, 'Base repository first: ', true);
      if (!error) continue;
      problems.push(`Base repository ${Family.nameOf(b)}: ${error.message}`);
      if (error.status === 401) { setRepoStatus(error.message, true); return; }
    }
    await scanRepository({ project, repo, folder }, conn, '', false, problems);
  } finally {
    $('repo-go').disabled = false;
  }
});

// The repositories scanned since the page was loaded, with the files read: "PROJECT/repo" -> scan.
const scans = new Map();

// Lists a repository's files and makes its lists. wait: until these are done. Returns an error, or null.
async function scanRepository({ project, repo, folder }, conn, before, wait, problems = []) {
  const cfg = { ...conn, project, repo };
  const where = `${project}/${repo}${folder ? '/' + folder : ''}`;
  let files, capped, fromCopy;
  try {
    ({ files, capped, offline: fromCopy } = await listFiles({ project, repo, folder }, conn, n => setRepoStatus(`${before}scanning ${where}… ${n} files`)));
  } catch (err) {
    if (err.status === 401) { loggedIn = false; updateState(); }
    setRepoStatus([...problems, err.message].join(' '), true);
    return err;
  }
  if (!fromCopy) loggedIn = true;
  updateState();
  const scan = { project, repo, folder, files, cfg, open: new Set(), pulled: Date.now() };
  // Read from the offline copy (Bitbucket down, no password, or working offline): its files too.
  if (fromCopy) scan.copy = copyOf(scan);
  await prepare(scan, conn);
  if (!folder) scans.set(`${conn.baseUrl}|${Family.nameOf(scan)}`, scan);
  familyFinders.clear();
  repoScan = scan;
  remember(scan);
  // A fresh list for class lookups: this one when it is the whole repository, else fetched when needed.
  for (const k of finders.keys()) if (k.startsWith(finderKey(conn, project, repo, ''))) finders.delete(k);
  if (!folder) finders.set(finderKey(conn, project, repo, ''), Promise.resolve({ files, find: Loc.javaFinder(files), complete: !capped }));
  const base = scan.parents.length ? ` Base: ${scan.parents.map(p => `${Family.nameOf(p)}, ${p.files.length} file${p.files.length === 1 ? '' : 's'}`).join('; ')}.` : '';
  setRepoStatus(wait ? `${before}reading the lists of ${where}…`
    : [...problems, `${fromCopy ? 'From the offline copy' : 'Scanned'} ${where}: ${files.length} file${files.length === 1 ? '' : 's'}${capped ? ` (stopped at ${MAX_REPO_FILES}; scan a folder with Path)` : ''}.${base}`].join(' '), capped || problems.length > 0);
  const lists = openScan(scan);
  if (wait) await lists;
  return null;
}

// Its bases' files, to look up what is not here. names: the files of all of them (see shared/family.js).
async function prepare(scan, conn = connection()) {
  scan.family = familyOf(scan);
  scan.parents = await Promise.all(scan.family.slice(1).map(async r => {
    const key = `${conn.baseUrl}|${Family.nameOf(r)}`;
    return scans.get(key) || { ...r, files: (await classFinder({ ...r, ref: '' }, conn)).files, cfg: { ...conn, ...r } };
  }));
  scan.names = scan.parents.length ? Family.mergeFiles([scan, ...scan.parents]) : scan.files;
}

// Shows a scan in the Repository tab and makes its lists (files already read are not read again). Returns when they are done.
function openScan(scan) {
  repoScan = scan;
  familyFinders.clear();
  showRepoTab('pulled');
  $('repo-subs').hidden = false;
  showRepoSub(store.get('repoSub') || 'folders');
  drawRepoTree();
  drawPulled();
  const lists = Promise.all([mapEndpoints(), apiFileList.map(), controllerFileList.map(), mapRoutes(), processorList.map(), utilList.map()]);
  suggestFolders();
  return lists;
}

// ---- The repositories pulled this session: shown again with a click, and exported as an offline copy ----

const MAX_PULLED = 20;
const pulled = [];  // newest first
const normUrl = url => String(url || '').trim().replace(/\/+$/, '').toLowerCase();
const scanName = s => `${s.repo}${s.folder ? '/' + s.folder : ''}`;
function remember(scan) {
  const same = s => normUrl(s.cfg.baseUrl) === normUrl(scan.cfg.baseUrl) && Family.sameRepo(s, scan) && s.folder === scan.folder;
  const at = pulled.findIndex(same);
  if (at >= 0) pulled.splice(at, 1);
  pulled.unshift(scan);
  pulled.length = Math.min(pulled.length, MAX_PULLED);
  drawPulled();
}
function drawPulled() {
  $('repo-pulled').hidden = !pulled.length;
  $('repo-none').hidden = pulled.length > 0;
  $('rtab-pulled-count').textContent = pulled.length;
  $('rtab-pulled-count').hidden = !pulled.length;
  $('repo-pulled-list').innerHTML = pulled.map((s, i) => {
    const when = s.copy ? `from the offline copy ${offline.name}` : `pulled at ${new Date(s.pulled).toLocaleTimeString()}`;
    return `<button type="button" class="pulled-chip" data-pulled="${i}" aria-pressed="${s === repoScan}" title="${esc(`${s.project}/${scanName(s)}: ${s.files.length} files, ${when}. Click to show it again.`)}">${esc(scanName(s))} <span class="subtab-count">${s.files.length}</span>${s.copy ? ' <span class="rf-tag">offline</span>' : ''}</button>`;
  }).join('');
  if (!$('repo-export-box').hidden) drawExportBox();
}
$('repo-pulled-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-pulled]');
  if (!b) return;
  const scan = pulled[+b.dataset.pulled];
  if (!scan || scan === repoScan) return;
  if (!scan.family) await prepare(scan);
  setRepoStatus(`Showing ${scan.project}/${scanName(scan)}: ${scan.files.length} files, ${scan.copy ? 'from the offline copy' : `pulled at ${new Date(scan.pulled).toLocaleTimeString()}`}. Pull from Bitbucket to get it fresh.`);
  openScan(scan);
});

// Export: what the file will hold. Only the repositories of this Bitbucket URL (and the offline copy's).
const exportScans = () => pulled.filter(s => s.copy || normUrl(s.cfg.baseUrl) === normUrl(connection().baseUrl));
// The code files that were not read yet (not those under src/test, unless that is what was pulled).
function unreadCode(list) {
  const seen = new Set(), out = [];
  for (const s of list) {
    if (s.copy) continue;  // can only give what it has
    const isTest = Loc.isTestFile(s.folder + '/');
    const sameRepo = list.filter(x => Family.sameRepo(x, s));
    for (const file of s.files) {
      const k = `${Off.key(s.project, s.repo)}|${file}`;
      if (seen.has(k) || !Off.CODE_FILE.test(file) || (!isTest && Loc.isTestFile(file))) continue;
      seen.add(k);
      if (!sameRepo.some(x => x.texts && x.texts.has(file))) out.push({ scan: s, file });
    }
  }
  return out;
}
// The repositories ticked in the Export box (all at first).
const exportOff = new Set();
const exportChosen = () => exportScans().filter(s => !exportOff.has(s));
function drawExportBox() {
  const all = exportScans();
  const list = exportChosen();
  const n = unreadCode(list).length;
  $('export-what').innerHTML = all.length ? 'One Excel file per repository ticked: ' + all.map((s, i) => `<label class="check"><input type="checkbox" data-export="${i}"${exportOff.has(s) ? '' : ' checked'}> ${esc(`${s.project}/${scanName(s)}`)} <span class="subtab-count">${s.files.length}</span></label>`).join(' ')
    : 'Nothing pulled from this Bitbucket URL yet.';
  $('export-all-label').hidden = !n;
  $('export-all-text').textContent = `Also read the ${n} code file${n === 1 ? '' : 's'} not read yet (.java, .xml, .vm, .properties …), so eComm Trace can follow any class${n > 2000 ? '; this takes a while' : ''}`;
  $('export-go').disabled = !list.length;
}
$('export-what').addEventListener('change', e => {
  const s = exportScans()[+e.target.dataset.export];
  if (!s) return;
  if (e.target.checked) exportOff.delete(s); else exportOff.add(s);
  drawExportBox();
});
$('repo-export').addEventListener('click', () => {
  $('repo-export-box').hidden = !$('repo-export-box').hidden;
  $('repo-export').setAttribute('aria-expanded', String(!$('repo-export-box').hidden));
  if (!$('repo-export-box').hidden) drawExportBox();
});
// The lists saved for a repository (Endpoint, Routes, Beans, API File, Controller, Processor, Util): prefix -> list.
function listsOf(s) {
  const tail = `Index:${normUrl(s.cfg.baseUrl)}|${s.project}/${s.repo}`;
  const out = {};
  const take = (k, get) => {
    if (!k || !k.startsWith('ecomzline.') || !k.endsWith(tail)) return;
    const prefix = k.slice('ecomzline.'.length, k.length - tail.length);
    if (/^[a-z]+$/.test(prefix) && !out[prefix]) { try { out[prefix] = get(); } catch { /* skip a damaged entry */ } }
  };
  for (const [k, v] of pageIndexes) take(k, () => v);
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); take(k, () => JSON.parse(localStorage.getItem(k))); } } catch { /* storage unavailable */ }
  return out;
}
async function textsOf(s) {
  const out = new Map(s.copy ? s.copy.texts : []);
  for (const [file, read] of s.texts || []) {
    const res = await read;
    if (res && typeof res.content === 'string') out.set(file, res.content);
  }
  return out;
}
let exporting = null;
$('export-go').addEventListener('click', async () => {
  if (exporting) { exporting.stop = true; return; }
  const list = exportChosen();
  if (!list.length) return;
  const job = exporting = { stop: false };
  const say = (text, bad = false) => { $('export-status').textContent = text; $('export-status').className = bad ? 'error' : ''; };
  $('export-go').textContent = 'Stop';
  try {
    if ($('export-all').checked && !$('export-all-label').hidden) {
      const todo = unreadCode(list), queue = todo.slice(), conn = connection();
      let done = 0;
      await Promise.all(Array.from({ length: Math.min(LIST_PARALLEL, queue.length) }, async () => {
        while (queue.length && !job.stop) {
          const t = queue.shift();
          await readScanned(t.scan, t.file, conn);
          done++;
          if (done % 10 === 0 || !queue.length) say(`reading ${done} of ${todo.length} files…`);
        }
      }));
      if (job.stop) { say('Stopped: nothing was exported (the files read are kept for the next Export).'); return; }
    }
    // Each repository is shown in turn, so that its lists are made (from the files already read), and written as one Excel file.
    const back = repoScan;
    const done = [];
    for (const s of list) {
      if (job.stop) break;
      say(`Writing ${s.project}/${scanName(s)}…`);
      if (!s.family) await prepare(s);
      await openScan(s);
      await listsIdle();
      const now = new Date();
      const sheets = Off.workbook({ bitbucket: connection().baseUrl || offline.bitbucket, tables: repoTables(s), repo: {
        project: s.project, repo: s.repo, folder: s.folder, base: baseTexts()[baseKey(s)] || (s.copy ? s.copy.base : ''),
        pulled: new Date(s.pulled).toISOString(), files: s.files, texts: await textsOf(s), lists: { ...(s.copy ? s.copy.lists : {}), ...listsOf(s) } } }, now);
      const bytes = await XL.writeXlsx(sheets, now);
      const name = Off.fileName([{ repo: scanName(s).replace(/\//g, '-') }], now, '.xlsx');
      saveFile(name, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      done.push(`${name} (${bytes.length < 1048576 ? `${Math.max(1, Math.round(bytes.length / 1024))} KB` : `${(bytes.length / 1048576).toFixed(1)} MB`})`);
    }
    if (back && back !== repoScan) openScan(back);
    say(`Exported ${done.join(', ')}${job.stop ? '; stopped before the others' : ''}. Each has the sheets Summary, Folders, Endpoints, API File, Controller, Routes, Beans, Processor, Util, Template and Code. Load them in Settings › Offline copy when Bitbucket is down.`);
  } catch (err) {
    say(`Export failed: ${err.message}`, true);
  } finally {
    exporting = null;
    $('export-go').textContent = 'Download';
  }
});
// Until no list of the Repository tab is still reading.
async function listsIdle() {
  const busy = () => ['ep', 'af', 'cf', 'rm', 'pm', 'um', 'bm', 'tm'].some(p => /reading/.test($(p + '-state').textContent));
  for (let i = 0; i < 6000 && busy(); i++) await new Promise(r => setTimeout(r, 100));
}
// The lists of the scan shown, as sheets for Export: as Copy gives them, but every row (no filter).
function repoTables(scan) {
  return [
    { name: 'Folders', about: 'Every file, with its nature (Settings › File natures), the lists it is in, and Check', rows: folderTable(scan.files) },
    { name: 'Endpoints', about: 'The HTTP mappings of the Endpoint files', rows: epTable(epRows) },
    { name: 'API File', about: 'The methods of the API files', rows: apiFileList.table() },
    { name: 'Controller', about: 'The methods of the Controller files, with their Command handler', rows: controllerFileList.table() },
    { name: 'Routes', about: 'The Camel routes of the XML files', rows: rmTable() },
    { name: 'Beans', about: 'The beans of the XML files and their classes', rows: bmTable() },
    { name: 'Processor', about: 'The classes of the Processor list', rows: processorList.table() },
    { name: 'Util', about: 'The classes of the Util list', rows: utilList.table() },
    { name: 'Template', about: 'The Velocity and FreeMarker templates and the routes that use them', rows: tmTable() },
  ];
}

// ---- The offline copy (Settings): files read from a file exported above instead of Bitbucket ----

const offlineOnly = () => offline.repos.size > 0 && $('offline-only').checked;
// Read from the copy first: when working offline, or without a password.
const offlineFirst = conn => offline.repos.size > 0 && (offlineOnly() || !conn.password);
const copyOf = where => offline.repos.get(Off.key(where.project, where.repo)) || null;
const notInCopy = (where, conn) => `${where.project}/${where.repo} is not in the offline copy.` +
  (offlineOnly() ? ' Untick "Work offline" (Settings) to pull it from Bitbucket.' : !conn.password ? ' Fill in the password to pull it from Bitbucket.' : '');
// A file of the copy as fetchFile gives it (offline: true). why: Bitbucket could not be reached.
function fromCopy(c, loc, off, why = '') {
  const text = off.texts.get(loc.path);
  if (text != null) return { ...c, loc, content: text, offline: true, ...(why ? { offlineWhy: why } : {}) };
  const error = off.fileSet.has(loc.path)
    ? `${loc.path.split('/').pop()} is in the offline copy of ${off.repo}, but without its text: export again with "Also read the code files".`
    : `File not found in the offline copy: ${loc.project}/${loc.repo}/${loc.path}.`;
  return { ...c, loc, offline: true, status: 404, error: error + (why ? ` Bitbucket: ${why}` : '') };
}
// For the status line after a Pull: how many files came from the copy.
function copyNote(results) {
  const n = results.filter(r => r.offline && r.content != null).length;
  if (!n) return '';
  return `${n} file${n === 1 ? '' : 's'} from the offline copy (exported ${new Date(offline.exported).toLocaleString()})${results.some(r => r.offlineWhy) ? ', as Bitbucket could not be reached' : ''}. `;
}
function setOfflineStatus(text, bad = false) {
  $('offline-status').textContent = text;
  $('offline-status').className = bad ? 'error' : '';
}
function drawOffline() {
  const repos = [...offline.repos.values()];
  $('offline-only').disabled = !repos.length;
  $('offline-forget').hidden = !repos.length;
  $('offline-state').textContent = repos.length ? `${repos.length} repositor${repos.length === 1 ? 'y' : 'ies'} loaded` : 'none loaded';
  const names = { ep: 'Endpoint', rm: 'Routes', bm: 'Beans', af: 'API File', cf: 'Controller', pm: 'Processor', um: 'Util' };
  $('offline-list').innerHTML = repos.map(r => `<li><b>${esc(r.project)}/${esc(r.repo)}</b>${r.base ? ` (base ${esc(r.base)})` : ''}: ${r.files.length} files, ${r.texts.size} with their text; from ${esc(r.source)}, exported ${esc(new Date(r.exported).toLocaleString())}` +
    `${Object.keys(r.lists).length ? `; lists: ${esc(Object.keys(r.lists).map(k => names[k] || k).join(', '))}` : ''}</li>`).join('');
  $('offline-use').textContent = !repos.length ? '' : offlineOnly() ? 'Everything is read from this copy; Bitbucket is not asked.'
    : 'Used for these repositories when there is no password or Bitbucket can\'t be reached; tick Work offline to use only it.';
  updateState();
}
function loadCopy(copy, name) {
  if (!$('conn-url').value.trim() && copy.bitbucket) {
    $('conn-url').value = copy.bitbucket;
    store.set('baseUrl', copy.bitbucket);
  }
  Object.assign(offline, { bitbucket: copy.bitbucket, exported: copy.exported, name: offline.repos.size && offline.name && offline.name !== name ? `${offline.name}, ${name}` : name });
  const conn = connection();
  const urls = [...new Set([copy.bitbucket, conn.baseUrl].filter(Boolean))];
  const bases = baseTexts();
  for (const r of copy.repos) {
    r.fileSet = new Set(r.files);
    r.source = name;
    r.exported = copy.exported;
    offline.repos.set(Off.key(r.project, r.repo), r);
    // Its lists, as if made here: Find Endpoint, the Route flow and the rest look them up.
    for (const url of urls) {
      for (const [prefix, data] of Object.entries(r.lists)) {
        if (!data || !Array.isArray(data.rows)) continue;
        const key = 'ecomzline.' + prefix + epIndexKey(url, r.project, r.repo).slice(2);
        pageIndexes.set(key, data);
        offline.keys.push(key);
      }
    }
    if (r.base && !bases[baseKey(r)]) bases[baseKey(r)] = r.base;
  }
  store.set('bases', JSON.stringify(bases));
  // In the Repository tab as pulled repositories.
  for (const r of copy.repos.slice().reverse()) {
    const scan = { project: r.project, repo: r.repo, folder: r.folders.length === 1 ? r.folders[0] : '', files: r.files, cfg: { ...conn, project: r.project, repo: r.repo },
      open: new Set(), pulled: Date.parse(r.pulled) || Date.parse(copy.exported) || Date.now(), copy: r };
    const key = `${conn.baseUrl}|${Family.nameOf(scan)}`;
    if (!scan.folder && (!scans.has(key) || scans.get(key).copy)) scans.set(key, scan);
    remember(scan);
  }
  finders.clear();
  familyFinders.clear();
  drawOffline();
}
$('offline-file').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  setOfflineStatus('Loading…');
  const loaded = [], bad = [];
  for (const file of files) {
    try {
      const copy = /\.xlsx$/i.test(file.name) ? Off.parse(Off.fromSheets(await XL.readSheets(await file.arrayBuffer()))) : Off.parse(await file.text());
      loadCopy(copy, file.name);
      loaded.push(...copy.repos.map(r => r.repo));
    } catch (err) {
      bad.push(`${file.name}: ${err.message}`);
    }
  }
  setOfflineStatus([loaded.length ? `Loaded ${loaded.join(', ')}; also under Repository › Results.` : '', ...bad].filter(Boolean).join(' '), bad.length > 0);
});
$('offline-only').addEventListener('change', drawOffline);
$('offline-forget').addEventListener('click', () => {
  for (const k of offline.keys) pageIndexes.delete(k);
  for (let i = pulled.length - 1; i >= 0; i--) if (pulled[i].copy) pulled.splice(i, 1);
  for (const [k, s] of scans) if (s.copy) scans.delete(k);
  if (repoScan && repoScan.copy) { repoScan = null; $('repo-subs').hidden = true; }
  Object.assign(offline, { bitbucket: '', exported: '', name: '', keys: [] });
  offline.repos.clear();
  $('offline-only').checked = false;
  finders.clear();
  familyFinders.clear();
  drawPulled();
  drawOffline();
  setOfflineStatus('Forgotten.');
});

// A file of a scan or of its bases, named as in shared/family.js: its text, and its Bitbucket page.
function readNamed(scan, file, conn) {
  const w = Family.locate(file, scan);
  const home = Family.sameRepo(w, scan) ? scan : scan.parents.find(p => Family.sameRepo(p, w));
  return readScanned(home, w.path, conn);
}
function browseUrlOf(scan, file) {
  const w = Family.locate(file, scan);
  try { return Loc.resolveLocation(w.path, { ...scan.cfg, project: w.project, repo: w.repo }).browseUrl; } catch { return ''; }
}
const plainPath = file => Family.locate(file, {}).path;

// The rows of the bases' saved lists, for a list of the scan: level 1 for its base, and so on.
function baseRows(scan, indexes, convert = r => r) {
  return scan.family.slice(1).flatMap((b, i) => {
    const ix = indexes.find(x => Family.sameRepo(x, b));
    const named = (file) => { const w = Family.locate(file, b); return Family.nameFrom(scan, w, w.path); };
    return (ix ? ix.rows : []).map(r => {
      const file = named(r.file);
      return { ...convert(r), file, ...(r.chain ? { chain: r.chain.map(named) } : {}), level: i + 1, browse: browseUrlOf(scan, file) };
    });
  });
}
// For a list's state line and note: how many rows come from the bases, and bases without a saved list.
const baseCount = (scan, rows) => scan.family.slice(1).map((b, i) => { const n = rows.filter(r => r.level === i + 1).length; return n ? ` + ${n} from ${b.repo}` : ''; }).join('');
const baseMissing = (scan, indexes) => scan.family.slice(1).filter(b => !indexes.some(x => Family.sameRepo(x, b)))
  .map(b => `No saved list of the base ${b.repo}: tick "Scan the base first" and pull again.`).join(' ');
// What a row of a list has to do with the bases.
function levelTag(scan, r) {
  if (r.level) {
    const b = scan.family[r.level];
    return ` <span class="rf-tag base" title="From the base repository ${esc(Family.nameOf(b))}">${esc(b.repo)}</span>` +
      (r.overridden ? ` <span class="pill over" title="${esc(overriddenBy(scan, r))} has its own: that one is used">overridden</span>` : '');
  }
  return r.overrides && r.overrides.length ? ` <span class="rf-tag" title="Used instead of the one in the base repository">overrides ${esc(r.overrides.map(l => scan.family[l].repo).join(', '))}</span>` : '';
}
const levelText = (scan, r) => (r.level ? scan.family[r.level].repo + (r.overridden ? ` (overridden by ${overriddenBy(scan, r)})` : '') : scan.repo);
// The repository whose row wins over an overridden one: one that extends it, or a base listed before it.
function overriddenBy(scan, r) { const w = scan.family[r.by]; return w ? w.repo : 'A repository that extends it'; }

// ---- Repository tab: the Path -> Endpoint mappings of the Java files under an "endpoint" folder ----

const MAX_LIST_FILES = 10000;
const LIST_PARALLEL = 6;

// A file of the scanned repository, read once per scan: the lists share files, and mapping again with
// other folder names only reads the new ones.
function readScanned(scan, file, conn) {
  scan.texts = scan.texts || new Map();
  if (!scan.texts.has(file)) {
    const c = { key: 'list', label: 'File', url: file };
    const read = scan.copy ? Promise.resolve(fromCopy(c, { project: scan.project, repo: scan.repo, path: file, ref: '' }, scan.copy)) : fetchFile(c, scan.cfg, conn);
    scan.texts.set(file, read.then(res => {
      if (res.error) scan.texts.delete(file);
      return res;
    }));
  }
  return scan.texts.get(file);
}

// Runs each(file, i) for every file of a list, a few at a time, with the progress in the list's state
// line and its button (Map …) as a Stop button. current(): false once a newer run has started;
// failed: gets a line for a file that could not be understood, so the others go on.
// Returns how many files were read when it was stopped by the user, else null.
const reading = new Map();  // button id -> { stop }
async function readList(prefix, list, current, failed, each) {
  const button = $(prefix + '-go'), state = $(prefix + '-state');
  const queue = list.map((file, i) => ({ file, i }));
  const start = Date.now();
  let done = 0, stopped = false;
  const job = { stop() { stopped = true; queue.length = 0; } };
  reading.set(button.id, job);
  button.dataset.label = button.dataset.label || button.textContent;
  button.textContent = 'Stop';
  const progress = () => {
    const left = (Date.now() - start) / done * (list.length - done) / 1000;
    const time = Date.now() - start < 3000 || left < 5 ? '' : left < 90 ? `, about ${Math.ceil(left / 5) * 5} seconds left` : `, about ${Math.round(left / 60)} minutes left`;
    state.textContent = `reading ${done} of ${list.length} files…${time}${Date.now() < busyUntil ? ' (Bitbucket asked to slow down: waiting)' : ''}`;
  };
  const worker = async () => {
    while (queue.length) {
      const { file, i } = queue.shift();
      try {
        await each(file, i);
      } catch (err) {
        failed.push(`${file.split('/').pop()}: ${err.message}`);
      }
      if (!current()) return;
      done++;
      progress();
    }
  };
  await Promise.all(Array.from({ length: Math.min(LIST_PARALLEL, list.length) }, worker));
  if (reading.get(button.id) === job) {
    reading.delete(button.id);
    button.textContent = button.dataset.label;
  }
  return stopped ? done : null;
}

// The Map … buttons: stop the reading, or start it.
function mapButton(prefix, map) {
  $(prefix + '-go').addEventListener('click', () => { const job = reading.get(prefix + '-go'); if (job) job.stop(); else map(); });
}

// The parts of a list's note that are the same for every list.
const listNote = {
  incomplete: (all, list, stopped) => (stopped != null ? `Stopped after ${stopped} of ${list.length} files: this list is not complete.`
    : all.length > list.length ? `Only the first ${list.length} of ${all.length} files were read; use fewer folder names, or scan a folder with Path.` : ''),
  unsaved: saved => (saved ? '' : 'Too big to save in this browser: the eComm Trace tab can use it until the page is reloaded.'),
  failed: failed => (failed.length ? `Not read: ${failed.slice(0, 10).join('; ')}${failed.length > 10 ? `; and ${failed.length - 10} more` : ''}` : ''),
};
let epRows = [];
let epRun = 0;  // a newer run makes an older one stop drawing
// The usual folder names of REST classes; the old default "endpoint" alone moves to this list.
const EP_FOLDERS = 'endpoint, endpoints, controller, controllers, resource, resources, rest';
$('ep-folder').value = !store.get('epFolder') || store.get('epFolder') === 'endpoint' ? EP_FOLDERS : store.get('epFolder');
$('ep-folder').addEventListener('input', () => store.set('epFolder', $('ep-folder').value.trim()));
$('ep-folder').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); mapEndpoints(); } });
mapButton('ep', () => mapEndpoints());

// The .java files with a folder of that name (any level) in their path, e.g. .../com/bank/endpoint/AccountEndpoint.java.
// Several names can be given, separated by commas.
function endpointFiles(paths, folder) {
  return filesUnder(paths, folder, '.java');
}

// The files ending in ext that fit the entries of a folder box (comma-separated; see Loc.filesInFolders).
function filesUnder(paths, folders, ext) {
  return Loc.filesInFolders(paths, folderNames(folders), ext);
}
const folderNames = text => String(text || '').split(/[,;]/).map(s => s.trim().replace(/^\/+|\/+$/g, '')).filter(Boolean);
const quoteNames = text => folderNames(text).map(n => `"${n}"`).join(' or ');

async function mapEndpoints() {
  if (!repoScan) return;
  const scan = repoScan;
  const run = ++epRun;
  const folder = $('ep-folder').value.trim() || EP_FOLDERS;
  // In the order of the folder names, so "endpoint" files come first if there are too many.
  const all = [...new Set(folderNames(folder).flatMap(n => endpointFiles(scan.files, n)))];
  const list = all.slice(0, MAX_LIST_FILES);
  $('ep-copy').hidden = true;
  $('ep-table').hidden = true;
  $('ep-country').hidden = true;
  $('ep-state').textContent = 'reading…';
  $('ep-state').className = 'state';
  epRows = [];
  const baseIndexes = epIndexes(scan.cfg.baseUrl);
  const note = (text, bad = false) => { $('ep-note').textContent = text; $('ep-note').className = 'note' + (bad ? ' error' : ''); $('ep-note').hidden = !text; };
  if (!list.length && !scan.parents.length) {
    $('ep-state').textContent = '';
    note(`No .java file is under a folder named ${quoteNames(folder)} here. Change the folder name (several: separate with commas) and click Map endpoints.`);
    return;
  }
  note('');
  const conn = connection();
  const failed = [];
  let noMapping = 0;
  // The mapper also reads files these refer to: path constants, interfaces and parent classes.
  const mapper = Mappings.createMapper({
    files: scan.names,
    read: async file => {
      if (run !== epRun) return null;
      const res = await readNamed(scan, file, conn);
      if (res.error) failed.push(`${file.split('/').pop()}: ${res.error}`);
      return res.error ? null : res.content;
    },
  });
  const results = new Array(list.length);
  const stopped = await readList('ep', list, () => run === epRun, failed, async (file, i) => {
    results[i] = await mapper.rowsOf(file);
    if (results[i] && !results[i].rows.length) noMapping++;
  });
  if (run !== epRun) return;
  const own = mapper.merge(results).map(r => ({ ...r, level: 0, browse: browseUrlOf(scan, r.file) }));
  epRows = Family.markOverrides([...own, ...baseRows(scan, baseIndexes)], endpointKeysOf);
  const byText = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  epRows.sort((a, b) => byText(a.path, b.path) || byText(a.methods, b.methods) || byText(a.file, b.file));
  drawEndpointTable(scan);
  const files = results.filter(Boolean).length;
  const unknown = own.filter(r => /\$\{[A-Za-z_$][\w$.]*\}/.test(r.path)).length;
  $('ep-state').textContent = `${own.length} mapping${own.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}${baseCount(scan, epRows)}`;
  $('ep-state').className = 'state' + (epRows.length ? ' ok' : '');
  const saved = saveEpIndex(scan, folder, own);
  note([
    baseMissing(scan, baseIndexes),
    saved ? 'Saved as the Endpoint index: Find Endpoint in the eComm Trace tab searches it.' : listNote.unsaved(false),
    listNote.incomplete(all, list, stopped),
    noMapping ? `${noMapping} file${noMapping === 1 ? ' has' : 's have'} no Spring or JAX-RS mapping.` : '',
    unknown ? `${unknown} path${unknown === 1 ? ' has' : 's have'} a \${…} part: a constant that is not in the scanned files, or a setting filled in when the application runs.` : '',
    listNote.failed(failed),
  ].filter(Boolean).join(' '), failed.length > 0);
}

// The Country of an Endpoint File row: 'SG', 'Shared' or ''.
const epCountry = r => { const c = Country.ofEndpoint('', r.path, countryCodes(), [], plainPath(r.file)); return !c ? '' : c.code || 'Shared'; };
let epFilter = null;  // the Country shown, null: all
const epShown = () => epRows.filter(r => epFilter == null || epCountry(r) === epFilter);
$('ep-country').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || !repoScan) return;
  epFilter = b.dataset.country === 'all' ? null : b.dataset.country;
  drawEndpointTable(repoScan);
  [...$('ep-country').querySelectorAll('button')].find(x => x.getAttribute('aria-pressed') === 'true').focus();
});
function drawCountryFilter() {
  const counts = new Map();
  for (const r of epRows) counts.set(epCountry(r), (counts.get(epCountry(r)) || 0) + 1);
  if (epFilter != null && !counts.has(epFilter)) epFilter = null;
  const last = k => (k === '' ? 2 : k === 'Shared' ? 1 : 0);
  const keys = [...counts.keys()].sort((a, b) => last(a) - last(b) || a.localeCompare(b));
  const button = (key, text, title) => `<button type="button" data-country="${key == null ? 'all' : key}" aria-pressed="${epFilter === key}" title="${esc(title)}">${esc(text)}</button>`;
  $('ep-country').innerHTML = `<span>Country:</span>${button(null, `All ${epRows.length}`, 'Every mapping')}` +
    keys.map(k => button(k, `${k || 'Regional'} ${counts.get(k)}`, k === 'Shared' ? 'A country variable in the path: one Endpoint for every country' : k ? `For ${countryCodes().get(k) || k}, by the API path or the folder of the file` : 'No country in the API path or the file path')).join('');
  $('ep-country').hidden = !keys.some(Boolean);
}

function drawEndpointTable(scan) {
  drawCountryFilter();
  // The paths of each method: one with paths for several countries is not for one country only.
  const codes = countryCodes();
  const methodKey = r => `${r.file} ${r.cls}.${r.method}`;
  const pathsOf = new Map();
  for (const r of epRows) pathsOf.set(methodKey(r), [...(pathsOf.get(methodKey(r)) || []), r.path]);
  const notSaved = noValue('Not in the saved list of this base repository: scan it once more');
  const cloud = Loc.isCloud(scan.cfg);
  $('ep-table').querySelector('tbody').innerHTML = epRows.map((r, i) => (epFilter != null && epCountry(r) !== epFilter ? '' : `
    <tr${r.overridden ? ' class="overridden"' : ''}>
      <td>${esc(r.methods) || '<span class="none">—</span>'}</td>
      <td><code>${esc(r.path) || '—'}</code>${r.via ? ` <span class="rf-tag" title="${r.via.includes('constant') ? 'The path uses constants, looked up in the repository. ' : ''}${r.via.includes('inherited') ? 'The mapping is on an interface or parent class.' : ''}">${esc(r.via)}</span>` : ''}</td>
      <td>${countryTag(Country.ofEndpoint('', r.path, codes, pathsOf.get(methodKey(r)), plainPath(r.file)), epCountry(r)) || regionalTag('No country in the API path or the file path')}</td>
      <td title="${esc(`${r.cls}.${r.method}(${r.types ? requestOf(r) : ''})`)}"><b>${esc(r.method)}</b>${levelTag(scan, r)}</td>
      <td>${!r.types ? notSaved : r.types.length ? `<code>${esc(requestOf(r))}</code>` : noValue('No parameters')}</td>
      <td>${!r.types ? notSaved : r.returns ? `<code>${esc(r.returns)}</code>` : noValue('No return type found')}</td>
      <td><a href="${esc(r.browse)}${cloud ? '#lines-' : '#'}${r.line}" target="_blank" rel="noopener" title="${esc(plainPath(r.file))}">${esc(r.file.split('/').pop())}:${r.line}</a></td>
      <td><code class="file-path">${esc(plainPath(r.file).split('/').slice(0, -1).join('/')) || '/'}</code></td>
      <td><button type="button" class="ep-trace" data-row="${i}" title="Fill in the eComm Trace tab with this Endpoint and path">Trace</button></td>
    </tr>`)).join('');
  $('ep-table').hidden = !epRows.length;
  $('ep-copy').hidden = !epRows.length;
}

// ---- Endpoints › API File and Controller: the methods of the Java files found by folder and file name, e.g.
// api/*Api.java: PaymentApi.java in a folder named api or any folder under it ----

// columns: [{ copy: [[title, text of a row], …] (one or more columns in Copy), html: of a row }, …], between the method
// and the file.
// read(file, text, mapper): the methods of a file, from its text or with a mapper (shared/mappings.js).
function methodList(prefix, folders, columns, read) {
  const el = id => $(`${prefix}-${id}`);
  const key = `${prefix}Folder`;
  const folderOf = r => plainPath(r.file).split('/').slice(0, -1).join('/');
  const nameOf = r => r.file.split('/').pop();
  // A class in the base too: the one of the extending repository is used (compared without the module).
  const classPath = r => plainPath(r.file).replace(/^.*?(?:^|\/)src\/main\/java\//, '');
  let rows = [];
  let runs = 0;
  function draw() {
    if (!repoScan || !rows.length) return;
    const scan = repoScan;
    const mark = Loc.isCloud(scan.cfg) ? '#lines-' : '#';
    el('table').querySelector('tbody').innerHTML = rows.map(r => `
    <tr${r.overridden ? ' class="overridden"' : ''}>
      <td title="${esc(`${r.type}.${r.name}(${r.types.join(', ')})`)}"><b>${esc(r.name)}</b>${levelTag(scan, r)}</td>
      <td>${folderTag(plainPath(r.file)) || regionalTag('No country in the file path')}</td>
      ${columns.map(c => `<td>${c.html(r)}</td>`).join('')}
      <td><a href="${esc(browseUrlOf(scan, r.file))}${mark}${r.line}" target="_blank" rel="noopener" title="${esc(plainPath(r.file))}">${esc(nameOf(r))}:${r.line}</a></td>
      <td><code class="file-path">${esc(folderOf(r)) || '/'}</code></td>
    </tr>`).join('');
  }
  async function map() {
    if (!repoScan) return;
    const scan = repoScan;
    const run = ++runs;
    const entries = el('folder').value.trim() || folders;
    const isTest = Loc.isTestFile(scan.folder + '/');
    const files = [scan, ...scan.parents].flatMap((s, level) => Loc.filesInFolders(s.files, folderNames(entries), '.java').filter(p => isTest || !Loc.isTestFile(p))
      .map(p => ({ file: Family.nameFrom(scan, s, p), level })));
    Family.markOverrides(files, r => [classPath(r)]);
    const byText = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    files.sort((a, b) => byText(nameOf(a), nameOf(b)) || a.level - b.level || byText(a.file, b.file));
    const failed = [];
    const toRead = files.slice(0, MAX_LIST_FILES);
    const found = new Map();  // file -> its methods
    rows = [];
    el('table').hidden = el('copy').hidden = el('note').hidden = true;
    el('state').className = 'state';
    const conn = connection();
    const text = async file => {
      if (run !== runs) return null;
      const res = await readNamed(scan, file, conn);
      if (res.error) failed.push(`${file.split('/').pop()}: ${res.error}`);
      return res.error ? null : res.content;
    };
    const mapper = Mappings.createMapper({ files: scan.names, read: text });
    const stopped = await readList(prefix, toRead.map(r => r.file), () => run === runs, failed, async file => {
      const list = await read(file, text, mapper);
      if (list) found.set(file, list);
    });
    if (run !== runs || repoScan !== scan) return;
    rows = files.flatMap(r => (found.get(r.file) || []).map(m => ({ ...m, ...r })));
    const saved = saveMethodIndex(prefix, scan, rows);
    draw();
    el('table').hidden = el('copy').hidden = !rows.length;
    const own = rows.filter(r => !r.level);
    const ownFiles = new Set(own.map(r => r.file)).size;
    el('state').textContent = `${own.length} method${own.length === 1 ? '' : 's'} in ${ownFiles} file${ownFiles === 1 ? '' : 's'}${baseCount(scan, rows)}`;
    el('state').className = 'state' + (rows.length ? ' ok' : '');
    const empty = [...found.values()].filter(list => !list.length).length;
    el('note').textContent = files.length ? [
      !rows.length ? '' : saved ? 'Saved: Find Endpoint in the eComm Trace tab fills the APIController box from it.' : listNote.unsaved(false),
      empty ? `${empty} file${empty === 1 ? ' declares' : 's declare'} no method.` : '',
      listNote.incomplete(files, toRead, stopped), listNote.failed(failed),
    ].filter(Boolean).join(' ') : `No Java file fits ${quoteNames(entries)} here. Change the folder or file name (separate several with commas) and click Find files.`;
    el('note').className = 'note' + (failed.length ? ' error' : '');
    el('note').hidden = !el('note').textContent;
  }
  el('folder').value = store.get(key) || folders;
  el('folder').addEventListener('input', () => store.set(key, el('folder').value.trim()));
  el('folder').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); map(); } });
  mapButton(prefix, map);
  const table = () => [['Class', 'API Method', 'Country', ...columns.flatMap(c => c.copy.map(x => x[0])), 'File', 'Line', 'File path', 'Repository'],
      ...rows.map(r => [r.type, r.name, (Country.ofFolder(plainPath(r.file), countryCodes()) || {}).code || (countryCodes().size ? 'Regional' : ''), ...columns.flatMap(c => c.copy.map(x => x[1](r))), nameOf(r), r.line, folderOf(r), levelText(repoScan, r)])];
  el('copy').addEventListener('click', async () => {
    const text = tsv(table());
    try {
      await navigator.clipboard.writeText(text);
      setRepoStatus(`${rows.length} methods copied (tab-separated, pastes into Excel).`);
    } catch {
      setRepoStatus('Clipboard not available in this browser.', true);
    }
  });
  return { map, draw, table };
}

const noValue = title => `<span class="none" title="${title}">—</span>`;
const requestOf = r => r.types.join(', ');
const apiFileList = methodList('af', 'api/*Api.java', [
  { copy: [['Request', requestOf]], html: r => (r.types.length ? `<code>${esc(requestOf(r))}</code>` : noValue('No parameters')) },
  { copy: [['Response', r => r.returns]], html: r => `<code>${esc(r.returns)}</code>` },
], async (file, text) => { const src = await text(file); return src == null ? null : Java.declaredMethods(src); });

// The PostMapping column: the path; of another mapping (GET, …) with its HTTP method before it.
// The Handler column: its name and kind (Command, Multipart), and below it the other attributes (validator, type).
const handlerHtml = h => `<div title="${esc(h.text)}"><code><b>${esc(h.handler) || '(no name)'}</b></code>${h.kind ? ` <span class="rf-tag">${esc(h.kind)}</span>` : ''}` +
  `${h.more.map(([k, v]) => `<div class="handler-more">${esc(k)}: <code>${esc(v)}</code></div>`).join('')}</div>`;
const handlerText = part => r => r.handlers.map(part).filter(Boolean).join('; ');
const postMappingOf = r => (r.mapping ? r.mapping.paths.map(p => (r.mapping.methods.includes('POST') ? '' : `${r.mapping.methods.join(', ')} `) + (p || '(empty)')).join(', ') : '');
const controllerFileList = methodList('cf', 'api/*ApiController.java', [
  {
    copy: [['Handler', handlerText(h => h.handler)], ['Handler kind', handlerText(h => h.kind)],
      ['Validator', handlerText(h => h.more.filter(([k]) => k === 'validator').map(x => x[1]).join(', '))],
      ['Other', handlerText(h => h.more.filter(([k]) => k !== 'validator').map(x => x.join(': ')).join(', '))]],
    html: r => r.handlers.map(handlerHtml).join('') || noValue('No @CommandHandler, @MultipartHandler or other @…Handler'),
  },
  {
    copy: [['PostMapping', postMappingOf]],
    html: r => (r.mapping ? `<code title="Whole path: ${esc(r.mapping.full.join(', '))}">${esc(postMappingOf(r))}</code>` +
      (r.mapping.from ? ` <span class="rf-tag" title="The mapping is written on ${esc(r.mapping.from)}">from ${esc(r.mapping.from)}</span>` : '') : noValue('No mapping')),
  },
], (file, text, mapper) => mapper.controllerMethods(file));

// ---- The Endpoint index: the Endpoint File list, remembered in this browser per Bitbucket URL and
// repository, so Find Endpoint (eComm Trace tab) can look up an API without scanning again ----

const EP_INDEX = 'epIndex:';
const epIndexKey = (baseUrl, project, repo) => `${EP_INDEX}${baseUrl.trim().replace(/\/+$/, '').toLowerCase()}|${project}/${repo}`;

function saveEpIndex(scan, folder, rows) {
  const data = {
    project: scan.project, repo: scan.repo, scanned: scan.folder, folder, at: Date.now(),
    rows: rows.map(({ methods, path, cls, method, line, file, returns, types, via }) => ({ methods, path, cls, method, line, file, returns, types, via })),
  };
  return saveIndex(epIndexKey(scan.cfg.baseUrl, scan.project, scan.repo), data);
}

// The Routes list, saved the same way: Find Endpoint uses it to fill the Route box.
const rmIndexKey = (baseUrl, project, repo) => 'rm' + epIndexKey(baseUrl, project, repo).slice(2);
// values: those the files give their exchange properties (Camel.fileValues, with .file), see propertyValuesFor.
function saveRmIndex(scan, folder, rows, values) {
  const data = {
    project: scan.project, repo: scan.repo, scanned: scan.folder, folder, at: Date.now(),
    rows: rows.map(({ id, from, froms, calls, fixed, beans, templates, line, file }) => ({ id, from, froms, calls, ...(fixed && fixed.length ? { fixed } : {}), beans, templates, line, file })),
    values,
  };
  return saveIndex(rmIndexKey(scan.cfg.baseUrl, scan.project, scan.repo), data);
}
const rmIndexes = baseUrl => savedIndexes('ecomzline.' + rmIndexKey(baseUrl, '', '').slice(0, -1));

// The API File and Controller lists, saved the same way (afIndex, cfIndex), with the files of the bases but
// without overridden ones: Find Endpoint and Pull use them to fill the APIController box. Files are named as in shared/family.js.
const methodIndexKey = (prefix, baseUrl, project, repo) => prefix + epIndexKey(baseUrl, project, repo).slice(2);
function saveMethodIndex(prefix, scan, rows) {
  // The Controller's handlers, with the files of the class of the one that names the Command (commandFiles; which one depends on the
  // country traced, see commandOf).
  const files = new Map();
  const fileOf = (file, cls) => {
    const key = `${file} ${cls}`;
    if (!files.has(key)) files.set(key, Loc.handlerFiles(byName.get(`${cls}.java`) || [], file, cls).slice(0, 30));
    return { commandFiles: files.get(key) };
  };
  const byName = new Map();
  for (const p of prefix === 'cf' ? scan.names : []) if (p.endsWith('.java')) { const n = p.split('/').pop(); byName.set(n, [...(byName.get(n) || []), p]); }
  const handlersOf = r => {
    const main = Java.mainHandler(r.handlers);
    if (!main) return { handler: null };
    const validator = (main.more.find(([k]) => k === 'validator') || [])[1];
    return { handler: { kind: main.kind, handler: main.handler, validator }, ...fileOf(r.file, Java.handlerClass(main.handler)) };
  };
  const data = { project: scan.project, repo: scan.repo, scanned: scan.folder, at: Date.now(),
    rows: rows.filter(r => !r.overridden).map(r => ({ type: r.type, name: r.name, line: r.line, file: r.file, supers: r.supers, ...(prefix === 'cf' ? handlersOf(r) : {}) })) };
  return saveIndex(methodIndexKey(prefix, scan.cfg.baseUrl, scan.project, scan.repo), data);
}
// The rows of one of these lists for a family: those of its repositories, else of every other one; each with
// where its file is ({ project, repo, file, level }). null when there is no such list at all.
function methodRows(prefix, family) {
  const indexes = savedIndexes('ecomzline.' + methodIndexKey(prefix, $('conn-url').value, '', '').slice(0, -1));
  if (!indexes.length) return null;
  const rows = indexes.flatMap(ix => ix.rows.map(x => { const w = Family.locate(x.file, ix); return { ...x, file: w.path, project: w.project, repo: w.repo, level: levelIn(family, w), ix, listed: x.file }; }));
  return { mine: rows.filter(x => x.level < family.length), others: rows.filter(x => x.level >= family.length) };
}

// The Beans list, saved the same way: bean ids -> the XML file that defines them, for the Reference Files.
const bmIndexKey = (baseUrl, project, repo) => 'bm' + epIndexKey(baseUrl, project, repo).slice(2);
function saveBmIndex(scan, rows) {
  const data = { project: scan.project, repo: scan.repo, scanned: scan.folder, at: Date.now(), rows: rows.filter(r => r.cls).map(({ id, cls, line, file, profile, chain }) => ({ id, cls, line, file, profile, chain })) };
  return saveIndex(bmIndexKey(scan.cfg.baseUrl, scan.project, scan.repo), data);
}
const bmIndexes = baseUrl => savedIndexes('ecomzline.' + bmIndexKey(baseUrl, '', '').slice(0, -1));

// The Processor and Util lists, saved the same way (Components index): the Route flow looks a bean name up
// here when no pulled XML file defines it, and a class whose Java file is not where its XML says.
// name is null for a class without @Component; all: false/missing = saved before those were kept.
const componentIndexKey = (prefix, baseUrl, project, repo) => prefix + epIndexKey(baseUrl, project, repo).slice(2);
function saveComponentIndex(prefix, scan, rows) {
  const data = { project: scan.project, repo: scan.repo, scanned: scan.folder, at: Date.now(),
    all: true,
    rows: rows.filter(r => r.cls).map(r => ({ name: r.component ? r.component.name : null, explicit: !!r.component && r.component.explicit, annotation: r.component ? r.component.annotation : null, cls: r.pkg ? `${r.pkg}.${r.cls}` : r.cls, file: r.file, line: r.line, kind: r.kind, processor: r.processor })) };
  return saveIndex(componentIndexKey(prefix, scan.cfg.baseUrl, scan.project, scan.repo), data);
}

// The Processor and Util lists of each repository as one: a class that is in both counts once, as
// Processor. Each row has list: 'Processor' or 'Util'. all: both lists are there, of this version.
const listIndexes = (prefix, baseUrl) => savedIndexes('ecomzline.' + componentIndexKey(prefix, baseUrl, '', '').slice(0, -1));
function allComponentIndexes(baseUrl) {
  const of = prefix => listIndexes(prefix, baseUrl);
  const utils = of('um');
  const pairs = of('pm').map(p => [p, utils.find(u => u.project === p.project && u.repo === p.repo)]);
  for (const u of utils) if (!pairs.some(p => p[1] === u)) pairs.push([null, u]);
  return pairs.map(([p, u]) => {
    const rows = new Map();
    for (const [ix, list] of [[p, 'Processor'], [u, 'Util']]) for (const r of ix ? ix.rows : []) if (!rows.has(r.file + '#' + r.cls)) rows.set(r.file + '#' + r.cls, { ...r, list });
    const { project, repo } = p || u;
    return { project, repo, all: !!(p && p.all && u), rows: [...rows.values()] };
  });
}

// The Components indexes of this Bitbucket URL: the traced repository's and its bases', then the Route file's
// repository, then the others.
function componentIndexes(routeFile) {
  const host = view.routeFiles[routeFile];
  const ixs = allComponentIndexes($('conn-url').value);
  const first = view.family.length > 1 ? [...view.family] : [];
  if (host && host.loc && !first.some(r => Family.sameRepo(r, host.loc))) first.push(host.loc);
  const mine = first.flatMap(r => ixs.filter(x => Family.sameRepo(x, r)));
  return [...mine, ...ixs.filter(x => !mine.includes(x))];
}

// How well a class suits the country traced, by its folder: that of the API, else that of the route shown (flowCountry).
const componentRank = r => Country.folderRank(plainPath(r.file), view.code || view.flowCountry || '', countryCodes());
// Runs find(rows) on each index in turn: the first { row } or { several }, with its project and repo.
// Of several classes, those that suit the country best.
function searchComponents(routeFile, find) {
  for (const ix of componentIndexes(routeFile)) {
    let hit = find(ix.rows);
    if (hit && hit.several) {
      const lowest = Math.min(...hit.several.map(componentRank));
      const best = hit.several.filter(r => componentRank(r) === lowest);
      hit = best.length === 1 ? { row: best[0] } : { several: best };
    }
    if (hit) return { ...hit, project: ix.project, repo: ix.repo };
  }
  return null;
}

// A bean name with neither <bean id> nor @Component: the class of that name (submitX -> SubmitX).
// Returns a def like componentDef's with byName: true, or { several: [classes] }, or null.
function classNameDef(name, routeFile, line) {
  const hit = searchComponents(routeFile, rows => Java.findClassForBean(rows, name));
  if (!hit) return null;
  if (hit.several) return { several: hit.several.map(r => r.cls) };
  return { id: name, cls: hit.row.cls, file: routeFile, line, component: true, byName: true, list: hit.row.list, javaFile: hit.row.file, project: hit.project, repo: hit.repo };
}

// A bean name as a @Component from the Components index: the Route file's repository first.
function componentDef(name, routeFile, line) {
  if (!name) return null;
  // Several of that name: the first of those that suit the country best.
  const named = componentIndexes(routeFile).flatMap(ix => ix.rows.filter(r => r.name === name).map(c => ({ c, ix })));
  const lowest = Math.min(...named.map(x => componentRank(x.c)));
  const first = named.find(x => componentRank(x.c) === lowest);
  if (!first) return null;
  const { c, ix } = first;
  return { id: name, cls: c.cls, file: routeFile, line, component: true, annotation: c.annotation || 'Component', list: c.list, javaFile: c.file, project: ix.project, repo: ix.repo };
}

// Every saved index for a Bitbucket URL.
function epIndexes(baseUrl) {
  return savedIndexes('ecomzline.' + epIndexKey(baseUrl, '', '').slice(0, -1));
}
const pageIndexes = new Map();  // key -> the index, of the lists made since the page was loaded
function saveIndex(key, data) {
  pageIndexes.set('ecomzline.' + key, data);
  if (store.set(key, JSON.stringify(data))) return true;
  store.remove(key);  // an older one would be wrong
  return false;
}
function savedIndexes(prefix) {
  const out = [...pageIndexes.entries()].filter(([k]) => k.startsWith(prefix)).map(([, x]) => x);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(prefix) || pageIndexes.has(k)) continue;
      try { out.push(JSON.parse(localStorage.getItem(k))); } catch { /* skip a damaged entry */ }
    }
  } catch { /* storage unavailable */ }
  return out.filter(x => x && Array.isArray(x.rows));
}

// What the index knows about a pulled Endpoint file (paths from constants and parent types), for traceFlows.
function endpointRowsOf(result) {
  if (!result || !result.loc) return [];
  const { loc } = result;
  // Also in the index of a repository that extends it: the mappings inherited there.
  const family = familyFor(loc);
  const rows = epIndexes($('conn-url').value).filter(x => Family.sameRepo(x, loc) || family.some(r => Family.sameRepo(r, x)))
    .sort((a, b) => levelIn(family, a) - levelIn(family, b))
    .flatMap(x => x.rows.map(r => ({ r, w: Family.locate(r.file, x) })).filter(({ w }) => Family.sameRepo(w, loc) && w.path === loc.path).map(({ r, w }) => ({ ...r, file: w.path })));
  const key = r => [r.methods, r.path, r.method, r.line].join('|');
  return rows.filter((r, i) => rows.findIndex(x => key(x) === key(r)) === i);
}

// The mappings of every Endpoint index that fit an API, each with its file's repository and top: the
// repository of the index. One of a base that the repository extending it also has is left out.
function endpointHits(api) {
  const hits = epIndexes($('conn-url').value).flatMap(ix => Java.searchIndex(ix.rows, api).map(m => {
    const w = Family.locate(m.file, ix);
    return { ...m, file: w.path, project: w.project, repo: w.repo, top: { project: ix.project, repo: ix.repo } };
  }));
  const extendsIt = (a, b) => !Family.sameRepo(a, b) && familyOf(a).some(r => Family.sameRepo(r, b));
  const same = (a, b) => endpointKeysOf(a).some(k => endpointKeysOf(b).includes(k));
  return hits.filter(m => !hits.some(x => extendsIt(x.top, m.top) && same(x, m)));
}

// ---- Files filled in by the tool (not typed), so they can be looked up again for another API ----

// Remembered as { api, endpoint, files }: the API and Endpoint URL they were found for, and each file as
// "box|file|URL". A file whose URL is no longer the same was changed by the user: it counts as typed.
const endpointUrl = () => parts.find(p => p.key === 'endpoint').files[0].url.value.trim();
const fileMark = (box, f) => [box.key, f.key, f.url.value.trim()].join('|');

// Call after the box is refreshed: these files of it are the tool's.
function rememberFilled(box, rows) {
  const last = store.json('filled') || { files: [] };
  const mine = box.files.map(f => fileMark(box, f));
  const files = [...last.files.filter(m => !m.startsWith(box.key + '|') || mine.includes(m)), ...rows.filter(f => f.name.value.trim()).map(f => fileMark(box, f))];
  store.set('filled', JSON.stringify({ api: $('api').value.trim(), endpoint: endpointUrl(), files: [...new Set(files)] }));
}

// Rebuilds a box after some of its files changed; a URL pasted or edited in another row stays.
function refreshBox(box, changed) {
  const keep = box.files.filter(f => !changed.includes(f)).map(f => [f, f.url.value]);
  box.refresh();
  for (const [f, url] of keep) f.url.value = url;
}

// With another API or Endpoint: takes out the files the tool filled in for the one before. The
// Endpoint itself only with another API (withEndpoint: before it is looked up).
function clearFilled(withEndpoint) {
  const last = store.json('filled');
  const api = $('api').value.trim();
  if (!last || (last.api === api && last.endpoint === endpointUrl())) return;
  if (!api && last.endpoint === endpointUrl()) return;  // no API: every mapping of the same Endpoint
  for (const box of parts) {
    if (box.key === 'endpoint' && !(withEndpoint && api && last.api !== api)) continue;
    const old = box.files.filter(f => f.name.value.trim() && last.files.includes(fileMark(box, f)));
    for (const f of old) {
      if (f.row && f.row.querySelector('.file-remove')) box.removeFile(f, true);
      else f.name.value = '';
    }
    if (old.length) refreshBox(box, old);
  }
  store.remove('filled');
}

// The eComm Trace tab's Endpoint box filled in with a file of a repository.
// top: the repository being traced, when the file is in its base.
function fillEndpointBox(project, repo, file, top = null) {
  if (top && familyOf(top).length > 1) store.set('topRepo', JSON.stringify({ project: top.project, repo: top.repo }));
  const box = parts.find(p => p.key === 'endpoint');
  const segs = file.split('/');
  const name = segs.pop().replace(/\.java$/i, '');
  box.$('project').value = project;
  box.$('repo').value = repo;
  box.$('path').value = segs.join('/');
  box.files[0].name.value = name;
  box.files[0].ext.value = '.java';
  box.files[0].extSelect.value = '.java';
  box.files[0].ext.hidden = true;
  box.refresh();
  clearFilled(false);
  rememberFilled(box, box.files);
}

// Trace: the eComm Trace tab's Endpoint box and API filled in from a row, ready to pull.
$('ep-table').addEventListener('click', e => {
  const b = e.target.closest('.ep-trace');
  if (!b || !repoScan) return;
  const r = epRows[Number(b.dataset.row)];
  $('api').value = r.path;
  showApiCountry();
  store.set('api', r.path);
  const w = Family.locate(r.file, repoScan);
  fillEndpointBox(w.project, w.repo, w.path, repoScan);
  showTab('api');
  showTraceTab('pull');
  $('files-section').open = true;
  setStatus(`Endpoint ${r.cls}.${r.method}() and path ${r.path} filled in. Add the other files if needed, then Pull from Bitbucket.`);
});

// The Endpoint list as a table (header first): Copy and Export.
const epTable = (rows = epRows) => [['HTTP', 'API path', 'Country', 'Endpoint', 'Request', 'Response', 'File', 'Line', 'File path', 'Class', 'Found by', 'Repository'], ...rows.map(r => [r.methods, r.path, epCountry(r) || (countryCodes().size ? 'Regional' : ''), r.method, r.types ? requestOf(r) : '', r.returns || '', r.file.split('/').pop(), r.line, plainPath(r.file).split('/').slice(0, -1).join('/'), r.cls, r.via, levelText(repoScan, r)])];
$('ep-copy').addEventListener('click', async () => {
  const text = tsv(epTable(epShown()));
  try {
    await navigator.clipboard.writeText(text);
    setRepoStatus(`${epShown().length} mapping${epShown().length === 1 ? '' : 's'} copied (tab-separated, pastes into Excel).`);
  } catch {
    setRepoStatus('Clipboard not available in this browser.', true);
  }
});

// ---- Repository tab: the Route Id -> From URI mappings of the XML files under a "routes" folder ----

let rmRows = [];
let rmRun = 0;
// The XML files under a "routes" or a "resources" folder (any level); the old default "routes" alone moves to that.
const RM_FOLDERS = 'routes, resources';
$('rm-folder').value = !store.get('rmFolder') || store.get('rmFolder') === 'routes' ? RM_FOLDERS : store.get('rmFolder');
$('rm-folder').addEventListener('input', () => store.set('rmFolder', $('rm-folder').value.trim()));
$('rm-folder').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); mapRoutes(); } });
mapButton('rm', () => mapRoutes());

async function mapRoutes() {
  if (!repoScan) return;
  const scan = repoScan;
  const run = ++rmRun;
  const folder = $('rm-folder').value.trim() || RM_FOLDERS;
  // Beans reads the same files: say which folders.
  $('bm-from').textContent = `from the XML files under ${folderNames(folder).join(', ')} (as Routes)`;
  // "routes" folders first, in case there are too many files; test files only when the scan is of a test folder.
  const everything = Loc.filesInFolders(scan.files, folderNames(folder), '.xml');
  const all = Loc.isTestFile(scan.folder + '/') ? everything : everything.filter(p => !Loc.isTestFile(p));
  const tests = everything.length - all.length;
  const list = all.slice(0, MAX_LIST_FILES);
  $('rm-copy').hidden = true;
  $('rm-table').hidden = true;
  $('rm-state').textContent = 'reading…';
  $('rm-state').className = 'state';
  rmRows = [];
  bmRows = [];
  bmDone = false;
  rmDone = false;
  mapTemplates();  // says it is reading; it needs the routes
  $('bm-copy').hidden = true;
  $('bm-table').hidden = true;
  $('bm-state').textContent = 'reading…';
  $('bm-state').className = 'state';
  $('bm-note').hidden = true;
  const note = (text, bad = false) => { $('rm-note').textContent = text; $('rm-note').className = 'note' + (bad ? ' error' : ''); $('rm-note').hidden = !text; };
  if (!list.length && !scan.parents.length) {
    $('rm-state').textContent = '';
    $('bm-state').textContent = '';
    note(`No .xml file is under a folder named ${quoteNames(folder)} here${tests ? ` (except ${tests} under src/test)` : ''}. Change the folder names (separate them with commas) and click Map routes.`);
    $('bm-note').textContent = 'No XML files to read: see Routes.';
    $('bm-note').className = 'note';
    $('bm-note').hidden = false;
    rmDone = true;
    await mapTemplates();
    return;
  }
  note('');
  const conn = connection();
  const failed = [];
  let noRoute = 0;
  let filesRead = 0;
  const values = [];
  const stopped = await readList('rm', list, () => run === rmRun, failed, async file => {
    const res = await readScanned(scan, file, conn);
    if (run !== rmRun) return;
    if (res.error) { failed.push(`${file.split('/').pop()}: ${res.error}`); return; }
    filesRead++;
    const routes = Camel.parseRoutes(res.content);
    if (!routes.length) noRoute++;
    for (const r of routes) rmRows.push({ id: r.id, from: r.from, froms: Camel.fromUris(r), calls: Camel.routeCalls(r), fixed: Camel.propertyCalls(r), beans: Camel.routeBeans(r), templates: Camel.routeTemplates(r), line: r.line, file, browse: res.loc.browseUrl });
    values.push(...Camel.fileValues(res.content).map(v => ({ ...v, file })));
    for (const b of Camel.beanDefs(res.content)) bmRows.push({ ...b, file, browse: res.loc.browseUrl });
  });
  if (run !== rmRun) return;
  const byText = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  rmRows.sort((a, b) => byText(a.file, b.file) || a.line - b.line);
  // The same From URI in more than one route: Camel starts only one of them.
  // Files for different countries (payment-id.xml, payment-my.xml) are not loaded together.
  const seen = new Map();
  const inCountry = (r, u) => `${fileCountries(r.file).join(',')} ${u}`;
  for (const r of rmRows) for (const u of new Set(r.froms)) seen.set(inCountry(r, u), (seen.get(inCountry(r, u)) || 0) + 1);
  for (const r of rmRows) { r.dups = r.froms.filter(u => seen.get(inCountry(r, u)) > 1); r.level = 0; }
  const ownRoutes = rmRows;
  const baseIndexes = rmIndexes(scan.cfg.baseUrl);
  rmRows = Family.markOverrides([...ownRoutes, ...baseRows(scan, baseIndexes, r => ({ ...r, froms: Camel.fromUris(r), dups: [] }))], r => routeKeysOf(r, r.file));
  drawRouteTable(scan);
  // Parents and aliases can name a bean of another file, or of a base.
  const fromBase = baseRows(scan, bmIndexes(scan.cfg.baseUrl), b => ({ ...b, parent: '', aliasOf: '' }));
  const ownBeans = Camel.resolveBeans([...bmRows.map(b => ({ ...b, level: 0 })), ...fromBase]).filter(b => !b.level);
  bmRows = Family.markOverrides([...ownBeans, ...fromBase], b => [b.id], (a, b) => Camel.profilesMeet(a.profile, b.profile));
  // With a Path, classes are still looked up in the whole repository.
  scan.classes = bmRows.length ? await familyFinder(scan.family, conn) : { find: () => null, complete: true };
  if (run !== rmRun) return;
  drawBeanTable(scan, filesRead);
  bmDone = true;
  const beansSaved = saveBmIndex(scan, ownBeans);
  const files = filesRead;
  const dups = new Set(rmRows.flatMap(r => r.dups)).size;
  $('rm-state').textContent = `${ownRoutes.length} route${ownRoutes.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}${baseCount(scan, rmRows)}`;
  $('rm-state').className = 'state' + (rmRows.length ? ' ok' : '');
  const saved = saveRmIndex(scan, folder, ownRoutes, values);
  note([
    baseMissing(scan, baseIndexes),
    saved && beansSaved ? 'Saved as the Routes index: Find Endpoint in the eComm Trace tab fills the Route box from it.' : listNote.unsaved(false),
    listNote.incomplete(all, list, stopped),
    noRoute ? `${noRoute} file${noRoute === 1 ? ' has' : 's have'} no <route>.` : '',
    tests ? `${tests} test file${tests === 1 ? '' : 's'} (src/test) left out.` : '',
    dups ? `${dups} From URI${dups === 1 ? ' is' : 's are'} used by more than one route (marked).` : '',
    listNote.failed(failed),
  ].filter(Boolean).join(' '), failed.length > 0);
  rmDone = true;
  await mapTemplates();
}

// ---- Repository › Template: the Velocity (.vm) and FreeMarker (.ftl) templates, and the routes that use
// them by <to uri="velocity:templates/x.vm"/> or "freemarker:templates/x.ftl" (the routes of the Routes list). The files are read for
// their serviceVersionNumber. ----

let tmRows = [];
let tmRun = 0;
let drawTemplates = () => {};  // draws the list again, set by mapTemplates
let rmDone = false;  // the Routes list is complete
const TM_FOLDERS = 'template, templates';
const TM_FILES = ['.vm', '.ftl'];
$('tm-folder').value = store.get('tmFolder') || TM_FOLDERS;
$('tm-folder').addEventListener('input', () => store.set('tmFolder', $('tm-folder').value.trim()));
$('tm-folder').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); mapTemplates(); } });
mapButton('tm', () => mapTemplates());

// The serviceVersionNumber values of a template ([{ value, line, from }], see shared/template.js) as HTML;
// link(v): the opening tag of a link to its line, or ''.
const VERSION_FROM = {
  variable: 'Set in a variable of the template',
  default: 'The fallback in the template: the application can fill in another one',
  'run time': 'An expression: the value is only known when the application runs',
};
const versionHtml = (versions, link = () => '') => versions.map(v => {
  const a = link(v);
  return `${a}<code>${esc(v.value) || '(empty)'}</code>${a ? '</a>' : ''}${v.from ? ` <span class="rf-tag" title="${VERSION_FROM[v.from]}">${v.from}</span>` : ''}`;
}).join(', ');

// The file name of a row of the list; of one not found, that in the name the route gives.
const templateFile = r => (r.file || r.resource).split('/').pop();

async function mapTemplates() {
  if (!repoScan) return;
  const scan = repoScan;
  const run = ++tmRun;
  const folder = $('tm-folder').value.trim() || TM_FOLDERS;
  tmRows = [];
  drawTemplates = () => {};
  $('tm-table').hidden = $('tm-copy').hidden = $('tm-note').hidden = true;
  $('tm-state').textContent = 'reading the routes…';
  $('tm-state').className = 'state';
  if (!rmDone) return;  // mapRoutes calls this again
  const { files, complete } = await familyFinder(scan.family, connection());
  if (run !== tmRun || repoScan !== scan) return;

  // The template files under the folders, of this repository and its bases.
  const isTest = Loc.isTestFile(scan.folder + '/');
  const rows = [scan, ...scan.parents].flatMap((s, level) => Loc.filesInFolders(s.files, folderNames(folder), TM_FILES).filter(p => isTest || !Loc.isTestFile(p))
    .map(p => ({ resource: Loc.templateName(p), file: Family.nameFrom(scan, s, p), level, uses: [], how: '' })));
  Family.markOverrides(rows, r => [r.resource]);
  const byFile = new Map(rows.map(r => [r.file, r]));
  const listed = rows.length;

  // Each route's templates: a file of the list, a file elsewhere (added), or none (added as not found).
  const find = Loc.templateFinder(files);
  const missing = new Map();
  let dynamic = 0;
  for (const route of rmRows.filter(r => !r.overridden)) {
    for (const t of route.templates || []) {
      if (t.dynamic) { dynamic++; continue; }
      const use = { id: route.id || route.from, file: route.file, line: t.line, browse: route.browse };
      const hit = find(route.file, t.resource);
      if (hit && hit.path) {
        if (!byFile.has(hit.path)) {
          const w = Family.locate(hit.path, scan);
          const row = { resource: t.resource, file: hit.path, level: levelIn(scan.family, w), uses: [], how: '', overridden: false, overrides: [] };
          byFile.set(hit.path, row);
          rows.push(row);
        }
        byFile.get(hit.path).uses.push({ ...use, byName: hit.how === 'name' ? t.resource : '' });
      } else {
        if (!missing.has(t.resource)) missing.set(t.resource, { resource: t.resource, file: '', level: 0, uses: [], several: hit ? hit.several : null });
        missing.get(t.resource).uses.push(use);
      }
    }
  }
  const byText = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  tmRows = [...rows, ...missing.values()].sort((a, b) => byText(templateFile(a), templateFile(b)) || a.level - b.level || byText(a.file, b.file));

  const mark = Loc.isCloud(scan.cfg) ? '#lines-' : '#';
  const useHtml = u => `<code>${esc(u.id)}</code> <a href="${esc(u.browse)}${mark}${u.line}" target="_blank" rel="noopener" title="${esc(plainPath(u.file))}">${esc(u.file.split('/').pop())}:${u.line}</a>` +
    (u.byName ? ` <span class="rf-tag" title="The route says ${esc(u.byName)}: only the file name fits">by name</span>` : '');
  // Each file's serviceVersionNumber. The files of a base were mostly read with the base's own list.
  const failed = [];
  const toRead = tmRows.filter(r => r.file).slice(0, MAX_LIST_FILES);
  const rowOf = new Map(toRead.map(r => [r.file, r]));
  const conn = connection();
  const stopped = await readList('tm', [...rowOf.keys()], () => run === tmRun, failed, async file => {
    const res = await readNamed(scan, file, conn);
    if (res.error) failed.push(`${file.split('/').pop()}: ${res.error}`);
    else rowOf.get(file).versions = Template.serviceVersions(res.content, file);
  });
  if (run !== tmRun || repoScan !== scan) return;
  drawTemplates = () => { $('tm-table').querySelector('tbody').innerHTML = tmRows.map(r => `
    <tr${r.overridden ? ' class="overridden"' : ''}>
      <td>${r.file ? `<a href="${esc(browseUrlOf(scan, r.file))}" target="_blank" rel="noopener" title="${esc(plainPath(r.file))}">${esc(templateFile(r))}</a>${levelTag(scan, r)}`
        : `<code title="As named in the route">${esc(r.resource)}</code> ${r.several ? `<span class="rf-note bad" title="${esc(r.several.map(plainPath).join(', '))}">${r.several.length} files of this name, in other folders</span>`
          : `<span class="rf-note bad">${complete ? 'not in the repository' : 'not found (the file list is incomplete)'}</span>`}`}</td>
      <td>${r.file ? fileCountryTag(r.file) || regionalTag('No country in the file name or its folders') : '<span class="none">—</span>'}</td>
      <td>${r.versions && r.versions.length ? versionHtml(r.versions, v => `<a href="${esc(browseUrlOf(scan, r.file))}${mark}${v.line}" target="_blank" rel="noopener" title="serviceVersionNumber, line ${v.line}">`)
        : `<span class="none" title="${r.versions ? 'No serviceVersionNumber in this file' : r.file ? 'Not read' : 'Template not found'}">${r.versions || !r.file ? '—' : '?'}</span>`}</td>
      <td>${r.uses.map(useHtml).join('<br>') || '<span class="none">—</span>'}</td>
      <td>${r.file ? `<code class="file-path">${esc(plainPath(r.file).split('/').slice(0, -1).join('/')) || '/'}</code>` : '<span class="none">—</span>'}</td>
    </tr>`).join(''); };
  drawTemplates();
  $('tm-table').hidden = $('tm-copy').hidden = !tmRows.length;
  const own = rows.filter(r => !r.level);
  const used = own.filter(r => r.uses.length).length;
  const versioned = own.filter(r => r.versions && r.versions.length).length;
  $('tm-state').textContent = `${own.length} template${own.length === 1 ? '' : 's'}, ${used} used by a route, ${versioned} with a service version${baseCount(scan, rows)}`;
  $('tm-state').className = 'state' + (rows.length && !missing.size ? ' ok' : '');
  const text = [
    !listed ? `No .vm or .ftl file is under a folder named ${quoteNames(folder)} here. Change the folder names (separate them with commas) and click Map templates.` : '',
    missing.size ? `${missing.size} template${missing.size === 1 ? '' : 's'} named in a route ${missing.size === 1 ? 'was' : 'were'} not found.` : '',
    dynamic ? `${dynamic} template call${dynamic === 1 ? ' has' : 's have'} a name filled in when the application runs (\${…} or {{…}}), so not matched.` : '',
    own.length > used ? 'A template without a route can still be used by Java code, by a route that is not in the Routes list, or by another template.' : '',
    listNote.incomplete(toRead, toRead, stopped),
    listNote.failed(failed),
  ].filter(Boolean).join(' ');
  $('tm-note').textContent = text;
  $('tm-note').hidden = !text;
}

const tmTable = () => [['Template file', 'Country', 'Service version', 'Used by route', 'Route file', 'Line', 'File path', 'Repository'],
    ...tmRows.flatMap(r => (r.uses.length ? r.uses : [null]).map(u => [r.file ? templateFile(r) : `${r.resource} (not found)`, r.file ? fileCountries(r.file).join(', ') || (countryCodes().size ? 'Regional' : '') : '', (r.versions || []).map(v => v.value + (v.from ? ` (${v.from})` : '')).join(', ').replace(/\s+/g, ' '), u ? u.id : '', u ? plainPath(u.file) : '', u ? u.line : '',
      plainPath(r.file).split('/').slice(0, -1).join('/'), r.file ? levelText(repoScan, r) : '']))];
$('tm-copy').addEventListener('click', async () => {
  const text = tsv(tmTable());
  try {
    await navigator.clipboard.writeText(text);
    setRepoStatus(`${tmRows.length} templates copied (tab-separated, pastes into Excel).`);
  } catch {
    setRepoStatus('Clipboard not available in this browser.', true);
  }
});

function drawRouteTable(scan) {
  const cloud = Loc.isCloud(scan.cfg);
  $('rm-table').querySelector('tbody').innerHTML = rmRows.map(r => `
    <tr${r.overridden ? ' class="overridden"' : ''}>
      <td><code>${esc(r.id) || '<span class="none">(no id)</span>'}</code>${levelTag(scan, r)}</td>
      <td>${r.froms.map(u => `<code>${esc(u)}</code>${r.dups.includes(u) ? ' <span class="pill dup" title="Another route has the same From URI">duplicate</span>' : ''}`).join('<br>') || '<span class="none">(no from)</span>'}</td>
      <td>${fileCountryTag(r.file) || regionalTag('No country in the file name')}</td>
      <td><a href="${esc(r.browse)}${cloud ? '#lines-' : '#'}${r.line}" target="_blank" rel="noopener" title="${esc(plainPath(r.file))}">${esc(r.file.split('/').pop())}:${r.line}</a></td>
      <td><code class="file-path">${esc(plainPath(r.file).split('/').slice(0, -1).join('/')) || '/'}</code></td>
    </tr>`).join('');
  $('rm-table').hidden = !rmRows.length;
  $('rm-copy').hidden = !rmRows.length;
}

// ---- Repository tab: Bean Id -> class (and its Java file) in the same XML files as Routes ----

let bmRows = [];

// ---- Repository › Components › Processor and Util: the components and classes of the Java files under
// folders of some names. One list each, with the same rules. ----

// prefix: of the element ids and the saved index; folders: the default names; oldFolders: an earlier
// default, which moves to the new one; everywhere: also every Camel Processor in the other folders (Processor). Returns { rows, map } (map: reads the files and draws the list).
function componentList(prefix, folders, oldFolders = '', everywhere = false) {
  const self = { rows: [], map, draw };
  function draw() {
    if (!repoScan || !self.rows.length) return;
    const scan = repoScan;
    const cloud = Loc.isCloud(scan.cfg);
    const at = (r, line) => `${esc(r.browse)}${line ? (cloud ? '#lines-' : '#') + line : ''}`;
    $(prefix + '-table').querySelector('tbody').innerHTML = self.rows.map(r => `
      <tr${r.overridden ? ' class="overridden"' : ''}>
        <td>${r.component ? `<code>${esc(r.component.name)}</code>${r.component.explicit ? '' : ' <small>(default)</small>'}${r.component.annotation !== 'Component' ? ` <small>@${esc(r.component.annotation)}</small>` : ''}${r.dup ? ' <span class="pill dup" title="Another class has the same component name">duplicate</span>' : ''}` : '<span class="none" title="No @Component, @Service, @Named or similar on this class">N/A</span>'}</td>
        <td>${folderTag(plainPath(r.file)) || regionalTag('No country in the file path')}</td>
        <td>${r.fqcn ? `<code>${esc(r.fqcn)}</code>${r.kind !== 'class' ? ` <small>${esc(r.kind)}</small>` : ''}${r.processor ? ' <span class="rf-tag" title="Implements Camel Processor">Processor</span>' : ''}${r.where ? ` <span class="rf-tag other-folder" title="${r.where === 'util' ? 'Under a util folder: also in the Util list' : 'Not under the folders above: found by reading the other Java files'}">${r.where === 'util' ? 'in Util' : 'other folder'}</span>` : ''}` : '<span class="none">—</span>'}${levelTag(scan, r)}</td>
        <td><a href="${at(r, r.line)}" target="_blank" rel="noopener" title="${esc(plainPath(r.file))}">${esc(r.file.split('/').pop())}</a></td>
        <td><code class="file-path">${esc(plainPath(r.file).split('/').slice(0, -1).join('/')) || '/'}</code></td>
      </tr>`).join('');
  }
  let current = 0;
  const key = prefix + 'Folder';
  $(prefix + '-folder').value = !store.get(key) || store.get(key) === oldFolders ? folders : store.get(key);
  $(prefix + '-folder').addEventListener('input', () => store.set(key, $(prefix + '-folder').value.trim()));
  $(prefix + '-folder').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); map(); } });
  mapButton(prefix, () => map());

  async function map() {
    if (!repoScan) return;
    const scan = repoScan;
    const run = ++current;
    const folder = $(prefix + '-folder').value.trim() || folders;
    // The folders and every folder under them; test files only when the scan is of a test folder.
    const everything = Loc.filesInFolders(scan.files, folderNames(folder), '.java');
    const all = Loc.isTestFile(scan.folder + '/') ? everything : everything.filter(p => !Loc.isTestFile(p));
    const tests = everything.length - all.length;
    const list = all.slice(0, MAX_LIST_FILES);
    $(prefix + '-copy').hidden = true;
    $(prefix + '-table').hidden = true;
    $(prefix + '-state').textContent = 'reading…';
    $(prefix + '-state').className = 'state';
    self.rows = [];
    if (everywhere) scan.pmExtra = new Set();
    const note = (text, bad = false) => { $(prefix + '-note').textContent = text; $(prefix + '-note').className = 'note' + (bad ? ' error' : ''); $(prefix + '-note').hidden = !text; };
    if (!list.length && !scan.parents.length) {
      $(prefix + '-state').textContent = '';
      note(`No .java file is under a folder named ${quoteNames(folder)} here${tests ? ` (except ${tests} under src/test)` : ''}. Change the folder name (several: separate with commas) and click ${$(prefix + '-go').textContent}.`);
      saveComponentIndex(prefix, scan, []);
      return;
    }
    note('');
    const conn = connection();
    const failed = [];
    let filesRead = 0;
    // The mapper also reads files these refer to: constants with names, and parent classes.
    const mapper = Mappings.createMapper({
      files: scan.names,
      read: async file => {
        if (run !== current) return null;
        const res = await readNamed(scan, file, conn);
        if (res.error) failed.push(`${file.split('/').pop()}: ${res.error}`);
        return res.error ? null : res.content;
      },
    });
    const own = [];  // this repository's rows; self.rows adds the bases'
    const stopped = await readList(prefix, list, () => run === current, failed, async file => {
      const found = await mapper.componentsOf(file);
      if (run !== current || !found) return;
      filesRead++;
      noteProcessor(scan, file, found);
      const browse = browseUrlOf(scan, file);
      for (const c of found) own.push({ ...c, level: 0, browse });
    });
    if (run !== current) return;
    const byText = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    // As in Bean: by Component (like Bean Id); then Processors without one; other classes last.
    const inOrder = (a, b) => (!a.component - !b.component) || byText(a.component ? a.component.name : '', b.component ? b.component.name : '') || (!a.processor - !b.processor) || a.level - b.level || byText(a.file, b.file);
    // The same component name on two classes: Spring would refuse to start. Those of different countries are not loaded together.
    const nameKey = r => `${(Country.ofFolder(plainPath(r.file), countryCodes()) || {}).code || ''} ${r.component.name}`;
    const baseIndexes = listIndexes(prefix, scan.cfg.baseUrl);
    // The Processor list: every Camel Processor of the repository, also those in other folders (read after the folders).
    const testScan = Loc.isTestFile(scan.folder + '/');
    const inFolders = new Set(everything);
    const others = !everywhere ? [] : scan.files.filter(p => p.toLowerCase().endsWith('.java') && !inFolders.has(p) && (testScan || !Loc.isTestFile(p)));
    const more = others.slice(0, MAX_LIST_FILES);
    let otherRead = 0, otherStopped = null, otherDone = false;
    scan.pmExtra = new Set();
    const finish = () => {
      own.sort(inOrder);
      const count = new Map();
      for (const r of own) if (r.component) count.set(nameKey(r), (count.get(nameKey(r)) || 0) + 1);
      for (const r of own) {
        r.dup = !!r.component && count.get(nameKey(r)) > 1;
        r.fqcn = r.cls ? (r.pkg ? `${r.pkg}.${r.cls}` : r.cls) : '';
      }
      // The bases' classes, from their saved lists. A class or component name that is also here is overridden.
      const saved = saveComponentIndex(prefix, scan, own);
      self.rows = Family.markOverrides([...own, ...baseRows(scan, baseIndexes, r => ({
        component: r.name ? { name: r.name, explicit: r.explicit, annotation: r.annotation || 'Component' } : null,
        pkg: '', cls: r.cls, fqcn: r.cls, kind: r.kind || 'class', processor: !!r.processor, line: r.line,
      }))], r => [r.component && `name ${nameKey(r)}`, r.fqcn && `class ${r.fqcn}`].filter(Boolean)).sort(inOrder);
      draw();
      $(prefix + '-table').hidden = !self.rows.length;
      $(prefix + '-copy').hidden = !self.rows.length;
      // Bean Java files not in the repository may be found in this list: draw the Bean list again.
      if (bmDone && repoScan === scan) drawBeanTable(scan);
      const components = own.filter(r => r.component).length;
      const processors = own.filter(r => r.processor).length;
      const outside = own.filter(r => r.where).length;
      $(prefix + '-state').textContent = `${filesRead} file${filesRead === 1 ? '' : 's'}, ${components} component${components === 1 ? '' : 's'}, ${processors} Processor${processors === 1 ? '' : 's'}${outside ? ` (${outside} in other folders)` : ''}${baseCount(scan, self.rows)}`;
      $(prefix + '-state').className = 'state' + (self.rows.length ? ' ok' : '');
      const unknown = own.filter(r => r.component && r.component.name.includes('${')).length;
      const dups = new Set(self.rows.filter(r => r.dup).map(r => r.component.name)).size;
      note([
        baseMissing(scan, baseIndexes),
        listNote.unsaved(saved),
        listNote.incomplete(all, list, stopped),
        !everywhere || stopped != null || !others.length ? ''
          : !otherDone ? `Looking for Camel Processors in the ${others.length} other Java file${others.length === 1 ? '' : 's'}…`
          : otherStopped != null ? `Stopped after ${otherStopped} of the ${more.length} other Java files: Processors in other folders may be missing.`
          : `${otherRead} other Java file${otherRead === 1 ? '' : 's'} read for Processors in other folders${others.length > more.length ? ` (only the first ${more.length} of ${others.length})` : ''}.`,
        dups ? `${dups} component name${dups === 1 ? ' is' : 's are'} used by more than one class (marked).` : '',
        unknown ? `${unknown} component name${unknown === 1 ? ' is' : 's are'} in a constant that is not in the scanned files.` : '',
        tests ? `${tests} test file${tests === 1 ? '' : 's'} (src/test) left out.` : '',
        listNote.failed(failed),
      ].filter(Boolean).join(' '), failed.length > 0);
      // What was read changes the natures and lists in Folders.
      if (repoScan === scan) drawRepoTree();
    };
    finish();
    if (!more.length || stopped != null) return;
    // Then the other Java files: each class that implements Camel's Processor (not an abstract base), tagged
    // with where it is (a util folder, or another one).
    otherStopped = await readList(prefix, more, () => run === current, failed, async file => {
      const found = await mapper.componentsOf(file);
      if (run !== current || !found) return;
      otherRead++;
      noteProcessor(scan, file, found);
      const where = listsOfFile(scan, file).some(l => l.key === 'um') ? 'util' : 'other';
      const browse = browseUrlOf(scan, file);
      for (const c of found) {
        if (!c.processor || c.abstract) continue;
        own.push({ ...c, level: 0, browse, where });
        scan.pmExtra.add(file);
      }
    });
    if (run !== current) return;
    otherDone = true;
    finish();
  }

  self.table = () => [['Component', 'Default name', 'Annotation', 'Country', 'Class', 'Camel Processor', 'Java file', 'File path', 'Repository', ...(everywhere ? ['Folder'] : [])],
      ...self.rows.map(r => [r.component ? r.component.name : 'N/A', r.component && !r.component.explicit ? 'yes' : '', r.component ? r.component.annotation : '', (Country.ofFolder(plainPath(r.file), countryCodes()) || {}).code || (countryCodes().size ? 'Regional' : ''), r.fqcn, r.processor ? 'yes' : '', r.file.split('/').pop(), plainPath(r.file).split('/').slice(0, -1).join('/'), levelText(repoScan, r), ...(everywhere ? [r.where === 'util' ? 'in Util' : r.where ? 'other folder' : ''] : [])])];
  $(prefix + '-copy').addEventListener('click', async () => {
    const text = tsv(self.table());
    try {
      await navigator.clipboard.writeText(text);
      setRepoStatus(`${self.rows.length} classes copied (tab-separated, pastes into Excel).`);
    } catch {
      setRepoStatus('Clipboard not available in this browser.', true);
    }
  });

  return self;
}
const processorList = componentList('pm', 'processor, processors', 'processor', true);
const utilList = componentList('um', 'util, utils');

// ---- Camel Processors by their code: scan.isProc, file -> the class that implements Camel's Processor, or ''
// (read, and none does). Filled by the Processor and Util lists (Processor reads every Java file). ----
function noteProcessor(scan, file, found) {
  if (Family.locate(file, scan).repo !== scan.repo || file.startsWith('@base/')) return;
  const p = found.find(c => c.processor && !c.abstract) || found.find(c => c.processor);
  scan.isProc = scan.isProc || new Map();
  scan.isProc.set(file, p ? (p.pkg ? `${p.pkg}.${p.cls}` : p.cls) : '');
  // An abstract one (a base class of Processors) is not a bean of its own: not offered for the list.
  scan.abstractProc = scan.abstractProc || new Set();
  if (p && p.abstract) scan.abstractProc.add(file); else scan.abstractProc.delete(file);
}
// folder/File.java, the folder above a version or impl folder: remittance/FeeHandler.java.
function fileEntry(path) {
  const folders = path.split('/').slice(0, -1);
  while (folders.length > 1 && /^(v?\d[\d._]*|impl)$/i.test(folders[folders.length - 1])) folders.pop();
  const folder = folders.pop();
  return folder ? `${folder}/${path.split('/').pop()}` : path.split('/').pop();
}
// Under Util: the folders with …Processor.java and …Util(s).java files that are in neither list, known
// from the file names alone. A click adds the folder to Util and reads it.
const MAX_SUGGESTED = 10;
function suggestFolders() {
  const entries = [...folderNames($('pm-folder').value), ...folderNames($('um-folder').value)];
  const found = repoScan ? Loc.helperFolders(repoScan.files, entries) : [];
  const total = found.reduce((n, x) => n + x.count, 0);
  const kinds = [...new Set(found.flatMap(x => x.kinds))].sort();
  const named = kinds.map(k => k.replace('*', '…')).join(' or ');
  $('um-more').hidden = !found.length;
  $('um-more').innerHTML = !found.length ? '' : `${total} more file${total === 1 ? '' : 's'} named ${named} in other folders. Add: ` +
    found.slice(0, MAX_SUGGESTED).map(x => `<button type="button" data-folder="${esc(x.entry)}" title="Adds ${esc(x.entry)}">+ ${esc(x.name)} (${x.count})</button>`).join('') +
    (found.length > 1 ? `<button type="button" data-folder="${kinds.join(', ')}" title="Every file named ${named}, in any folder">+ all${found.length > MAX_SUGGESTED ? ` (${found.length} folders)` : ''}</button>` : '');
}
$('um-more').addEventListener('click', e => {
  const b = e.target.closest('[data-folder]');
  if (!b) return;
  $('um-folder').value = [...folderNames($('um-folder').value), b.dataset.folder].join(', ');
  store.set('umFolder', $('um-folder').value);
  suggestFolders();
  utilList.map();
});
for (const id of ['pm-folder', 'um-folder']) $(id).addEventListener('input', suggestFolders);

// The sub-sub-tabs inside a sub-tab's card: the chosen one is remembered in this browser (key).
function innerTabs(rowId, cardId, key, first) {
  const tabs = [...$(rowId).querySelectorAll('[data-bmsub]')];
  const names = tabs.map(b => b.dataset.bmsub);
  const show = (name, focus = false) => {
    if (!names.includes(name)) name = first;
    for (const b of tabs) {
      const on = b.dataset.bmsub === name;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    }
    for (const p of $(cardId).querySelectorAll('.bm-sub')) p.hidden = p.dataset.bmsub !== name;
    store.set(key, name);
  };
  $(rowId).addEventListener('click', e => {
    const b = e.target.closest('[data-bmsub]');
    if (b) show(b.dataset.bmsub);
  });
  $(rowId).addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const now = tabs.findIndex(b => b.getAttribute('aria-selected') === 'true');
    show(names[(now + (e.key === 'ArrowRight' ? 1 : names.length - 1)) % names.length], true);
  });
  show(store.get(key) || first);
}
innerTabs('ep-subtabs', 'eps-result', 'epSub', 'endpoint');
innerTabs('bm-subtabs', 'bm-result', 'bmSub', 'bean');

// Each bean's class is looked up in the whole repository, whatever its module (Loc.javaFinder), and by
// the package and class written in the files of the Processor list, for a file in an unusual folder.
let bmFilesRead = 0;
let bmDone = false;  // the Bean list is complete (so it can be drawn again when the Processor list is)
function drawBeanTable(scan, filesRead = bmFilesRead) {
  bmFilesRead = filesRead;
  const byText = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  bmRows.sort((a, b) => byText(a.id, b.id) || byText(a.file, b.file));
  const sameId = new Map();
  for (const r of bmRows) sameId.set(r.id, [...(sameId.get(r.id) || []), r]);
  const procs = [...processorList.rows, ...utilList.rows].filter(p => p.cls).map(p => ({ ...p, fqcn: p.pkg ? `${p.pkg}.${p.cls}` : p.cls }));
  const cloud = Loc.isCloud(scan.cfg);
  for (const r of bmRows) {
    r.dup = sameId.get(r.id).some(x => x !== r && x.level === r.level && Camel.profilesMeet(x.profile, r.profile));
    // found: 'yes' (how: module, repo, name or processor), 'several', 'no', 'unknown' (the file list is
    // not complete) or 'nopath' (not a class name, e.g. a placeholder).
    let hit = scan.classes.find(r.file, r.cls);
    if (!hit || hit.how === 'name' || hit.several) {
      const p = procs.find(x => x.fqcn === r.cls.split('$')[0]);
      if (p) hit = { path: p.file, how: 'processor', others: [] };
    }
    r.found = !Loc.javaPathFor(r.file, r.cls) ? 'nopath' : hit && hit.path ? 'yes' : hit ? 'several' : scan.classes.complete ? 'no' : 'unknown';
    r.how = r.found === 'yes' ? hit.how : '';
    r.java = r.found === 'yes' ? hit.path : '';
    r.others = (hit ? hit.several || hit.others : []).map(plainPath);
    r.javaUrl = r.java ? browseUrlOf(scan, r.java) : '';
    // The class in another repository than the XML file: the base's, or the extending one's.
    const [xmlAt, javaAt] = [r.file, r.java || r.file].map(f => Family.locate(f, scan));
    r.javaRepo = Family.sameRepo(xmlAt, javaAt) ? '' : javaAt.repo;
    if (r.javaRepo && r.how === 'repo') r.how = 'other repository';
    r.java = r.java && plainPath(r.java);
  }
  const tag = r => [
    r.javaRepo ? `<span class="rf-tag base" title="${esc(r.java)}">${esc(r.javaRepo)}</span>` : '',
    r.how === 'repo' ? `<span class="rf-tag" title="${esc(r.java)}">other module</span>` : '',
    r.how === 'name' ? `<span class="rf-tag" title="Only the class name fits, the package differs: ${esc(r.java)}">by name</span>` : '',
    r.how === 'processor' ? `<span class="rf-tag" title="${esc(r.java)}">from Processor</span>` : '',
    r.found === 'yes' && r.others.length ? `<span class="pill dup" title="Also: ${esc(r.others.join(', '))}">1 of ${r.others.length + 1}</span>` : '',
  ].filter(Boolean).map(x => ' ' + x).join('');
  const own = bmRows.filter(r => !r.level);
  $('bm-table').querySelector('tbody').innerHTML = bmRows.map(r => `
    <tr${r.overridden ? ' class="overridden"' : ''}>
      <td><code>${esc(r.id)}</code>${r.dup ? ' <span class="pill dup" title="Another bean has the same id">duplicate</span>' : ''}${r.profile ? ` <span class="rf-tag" title="Only with this Spring profile">profile ${esc(r.profile)}</span>` : ''}${levelTag(scan, r)}</td>
      <td>${r.cls ? `<code>${esc(r.cls)}</code>` : ''}${r.via ? ` <small>${r.cls ? '' : 'no class: '}${r.via === 'alias' ? 'alias of' : r.cls ? 'from parent' : 'parent'} <code>${esc(r.aliasOf || r.parent)}</code>${r.cls ? '' : ' is not in these files'}</small>` : ''}</td>
      <td>${!r.cls ? '<span class="none">—</span>' : r.found === 'yes' ? `<a href="${esc(r.javaUrl)}" target="_blank" rel="noopener" title="${esc(r.java)}">${esc(r.java.split('/').pop())}</a>${tag(r)}`
        : r.found === 'several' ? `<span class="rf-note bad" title="${esc(r.others.join(', '))}">${r.others.length} classes of this name, in other packages</span>`
        : r.found === 'no' ? '<span class="rf-note bad">not in the repository</span>'
        : r.found === 'unknown' ? '<span class="rf-note">not found (the file list is incomplete)</span>'
        : '<span class="rf-note">not a class name</span>'}</td>
      <td><a href="${esc(r.browse)}${cloud ? '#lines-' : '#'}${r.line}" target="_blank" rel="noopener" title="${esc(plainPath(r.file))}">${esc(r.file.split('/').pop())}:${r.line}</a></td>
    </tr>`).join('');
  $('bm-table').hidden = !bmRows.length;
  $('bm-copy').hidden = !bmRows.length;
  const missing = own.filter(r => r.found === 'no').length;
  const orphans = own.filter(r => !r.cls).length;
  const elsewhere = own.filter(r => r.how === 'repo').length;
  const dups = new Set(bmRows.filter(r => r.dup).map(r => r.id)).size;
  $('bm-state').textContent = `${own.length} bean${own.length === 1 ? '' : 's'} in ${filesRead} file${filesRead === 1 ? '' : 's'}${baseCount(scan, bmRows)}`;
  $('bm-state').className = 'state' + (bmRows.length && !missing ? ' ok' : '');
  const text = [
    !bmRows.length ? 'No <bean id="…" class="…"> in these XML files.' : '',
    orphans ? `${orphans} bean${orphans === 1 ? ' names' : 's name'} a parent or aliased bean that is not in these files.` : '',
    elsewhere ? `${elsewhere} Java file${elsewhere === 1 ? ' is' : 's are'} in another module than the XML file (marked).` : '',
    missing ? `${missing} class${missing === 1 ? ' has' : 'es have'} no Java file anywhere in this repository${scan.parents.length ? ' or its base' : ''} (a library class, or another repository).` : '',
    dups ? `${dups} bean id${dups === 1 ? ' is' : 's are'} defined more than once (marked).` : '',
  ].filter(Boolean).join(' ');
  $('bm-note').textContent = text;
  $('bm-note').className = 'note';
  $('bm-note').hidden = !text;
}

const bmTable = () => [['Bean Id', 'Profile', 'Class', 'Class from', 'Java file', 'Found', 'Defined in', 'Line', 'Repository'],
    ...bmRows.map(r => [r.id, r.profile, r.cls, r.via ? `${r.via} ${r.aliasOf || r.parent}` : '', r.java, r.how || r.found, plainPath(r.file), r.line, levelText(repoScan, r)])];
$('bm-copy').addEventListener('click', async () => {
  const text = tsv(bmTable());
  try {
    await navigator.clipboard.writeText(text);
    setRepoStatus(`${bmRows.length} beans copied (tab-separated, pastes into Excel).`);
  } catch {
    setRepoStatus('Clipboard not available in this browser.', true);
  }
});

const rmTable = () => [['Route Id', 'From URI', 'Country', 'File', 'Line', 'File path', 'Repository'], ...rmRows.map(r => [r.id, r.froms.join(', '), fileCountries(r.file).join(', ') || (countryCodes().size ? 'Regional' : ''), r.file.split('/').pop(), r.line, plainPath(r.file).split('/').slice(0, -1).join('/'), levelText(repoScan, r)])];
$('rm-copy').addEventListener('click', async () => {
  const text = tsv(rmTable());
  try {
    await navigator.clipboard.writeText(text);
    setRepoStatus(`${rmRows.length} routes copied (tab-separated, pastes into Excel).`);
  } catch {
    setRepoStatus('Clipboard not available in this browser.', true);
  }
});

// The folders as a tree: { dirs: Map(name -> node), files: [{ name, path }], count }.
function repoTreeOf(paths, base) {
  const root = { dirs: new Map(), files: [], count: 0 };
  for (const p of paths) {
    const rel = base && p.startsWith(base + '/') ? p.slice(base.length + 1) : p;
    const segs = rel.split('/');
    let node = root;
    node.count++;
    for (const s of segs.slice(0, -1)) {
      if (!node.dirs.has(s)) node.dirs.set(s, { dirs: new Map(), files: [], count: 0 });
      node = node.dirs.get(s);
      node.count++;
    }
    node.files.push({ name: segs[segs.length - 1], path: p });
  }
  return root;
}

// Folders start hidden (as in Route flow); Expand all / Hide all, and a filter that shows only the
// files whose name or path contains the text, with their folders expanded.
let natureFilter = null;  // the nature shown in Folders ('' for Other, CHECK for the files to check), null for all
const CHECK = '\u0001check';
// The lists of the Repository tab that pick files by folder, with the natures (Settings › File natures) whose files
// they are meant to have. map: reads the list again.
const repoLists = () => [
  { key: 'ep', label: 'Endpoint File', box: 'ep-folder', folders: EP_FOLDERS, ext: '.java', natures: ['Endpoint', 'Controller'], map: () => mapEndpoints() },
  { key: 'af', label: 'API File', box: 'af-folder', folders: 'api/*Api.java', ext: '.java', natures: ['API'], map: () => apiFileList.map() },
  { key: 'cf', label: 'Controller', box: 'cf-folder', folders: 'api/*ApiController.java', ext: '.java', natures: ['Controller'], map: () => controllerFileList.map() },
  { key: 'rm', label: 'Routes', box: 'rm-folder', folders: RM_FOLDERS, ext: '.xml', natures: ['Route', 'Spring beans'], map: () => mapRoutes() },
  { key: 'pm', label: 'Processor', box: 'pm-folder', folders: 'processor, processors', ext: '.java', natures: ['Processor', 'Util'], map: () => processorList.map() },
  { key: 'um', label: 'Util', box: 'um-folder', folders: 'util, utils', ext: '.java', natures: ['Util', 'Processor'], map: () => utilList.map() },
  { key: 'tm', label: 'Template', box: 'tm-folder', folders: TM_FOLDERS, ext: TM_FILES, natures: ['Template'], map: () => mapTemplates() },
];
// The lists a file is in, by the folder boxes as they are now (test files only when the scan is of a test folder).
const listsOfFile = (scan, path) => {
  const boxes = repoLists().map(l => $(l.box).value.trim() || l.folders);
  const sign = JSON.stringify(boxes);
  if (!scan.inLists || scan.inLists.sign !== sign) {
    const isTest = Loc.isTestFile(scan.folder + '/');
    const files = isTest ? scan.files : scan.files.filter(p => !Loc.isTestFile(p));
    scan.inLists = { sign, sets: repoLists().map((l, i) => ({ list: l, files: new Set(Loc.filesInFolders(files, folderNames(boxes[i]), l.ext)) })) };
  }
  const lists = scan.inLists.sets.filter(s => s.files.has(path)).map(s => s.list);
  // The Processor list also has the Processors it found in other folders.
  if (scan.pmExtra && scan.pmExtra.has(path) && !lists.some(l => l.key === 'pm')) lists.push(scan.inLists.sets.find(s => s.list.key === 'pm').list);
  return lists;
};
// A file to check: its name says it is for a list (by its nature) that does not pick it, e.g. remittance/FeeProcessor.java.
// The lists it is meant for, or null.
const missedBy = (scan, path) => {
  const n = natureOfFile(scan, path);
  if (!n || (scan.abstractProc && scan.abstractProc.has(path))) return null;  // an abstract base of Processors is no bean
  const meant = repoLists().filter(l => l.natures.includes(n.name));
  const inLists = listsOfFile(scan, path).map(l => l.key);
  if (!meant.length || meant.some(l => inLists.includes(l.key))) return null;
  // Its own list first: a Util is offered the Util list, a Controller the Controller list.
  return [...meant.filter(l => l.natures[0] === n.name), ...meant.filter(l => l.natures[0] !== n.name)];
};
const natureOfFile = (scan, path) => {
  if (!scan.natures || scan.natures.rules !== store.get('natures')) {
    const rules = natureRules();
    scan.natures = { rules: store.get('natures'), of: new Map(scan.files.map(p => [p, Natures.natureOf(p, rules)])) };
  }
  const n = scan.natures.of.get(path);
  // Read by a list: a class that implements Camel's Processor makes it a Processor, whatever its name
  // (byCode, with the name's nature as was); one named so whose classes do not is marked notCamel.
  const cls = scan.isProc && scan.isProc.get(path);
  if (cls) return n && n.name === PROCESSOR ? { ...n, camel: cls } : { name: PROCESSOR, pattern: '', camel: cls, byCode: true, was: n };
  if (cls === '' && n && n.name === PROCESSOR) return { ...n, notCamel: true };
  return n;
};
const PROCESSOR = 'Processor';
function drawNatureFilter(scan, matching) {
  const counts = new Map();
  for (const p of matching) { const n = (natureOfFile(scan, p) || {}).name || ''; counts.set(n, (counts.get(n) || 0) + 1); }
  const toCheck = matching.filter(p => missedBy(scan, p)).length;
  if (natureFilter != null && !counts.has(natureFilter) && !(natureFilter === CHECK && toCheck)) natureFilter = null;
  const order = natureRules().map(r => r.name);
  const keys = [...counts.keys()].sort((a, b) => (a ? order.indexOf(a) : 1e9) - (b ? order.indexOf(b) : 1e9));
  const button = (key, label, title, cls = '') => `<button type="button"${cls ? ` class="${cls}"` : ''} data-nature="${key == null ? '\u0000' : esc(key)}" aria-pressed="${natureFilter === key}" title="${esc(title)}">${esc(label)}</button>`;
  $('repo-nature').innerHTML = `<span>Nature:</span>${button(null, `All ${matching.length}`, 'Every file')}` +
    keys.map(k => { const rule = natureRules().find(r => r.name === k); return button(k, `${k || 'Other'} ${counts.get(k)}`, !k ? 'No rule in Settings › File natures fits these' : k === PROCESSOR && scan.isProc && scan.isProc.size ? `By the rules in Settings › File natures${rule ? `: ${rule.patterns.map(p => p.text).join(', ')}` : ''}, and every class read that implements Camel's Processor` : `By the rules in Settings › File natures${rule ? `: ${rule.patterns.map(p => p.text).join(', ')}` : ''}`); }).join('') +
    (toCheck ? button(CHECK, `Check ${toCheck}`, 'Named like the files of a list of this tab (by its nature), but not in that list: its folder is not in the list\'s folder box', 'nature-check') : '');
  $('repo-nature').hidden = !matching.length;
}
$('repo-nature').addEventListener('click', e => {
  const b = e.target.closest('button[data-nature]');
  if (!b || !repoScan) return;
  natureFilter = b.dataset.nature === '\u0000' ? null : b.dataset.nature;
  drawRepoTree();
  const again = [...$('repo-nature').querySelectorAll('button')].find(x => x.getAttribute('aria-pressed') === 'true');
  if (again) again.focus();
});

function drawRepoTree() {
  const scan = repoScan;
  const text = $('repo-filter').value.trim().toLowerCase();
  const matching = text ? scan.files.filter(p => p.toLowerCase().includes(text)) : scan.files;
  drawNatureFilter(scan, matching);
  const shown = natureFilter == null ? matching : natureFilter === CHECK ? matching.filter(p => missedBy(scan, p)) : matching.filter(p => ((natureOfFile(scan, p) || {}).name || '') === natureFilter);
  scan.shown = shown;
  const tree = repoTreeOf(shown, scan.folder);
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  const link = path => {
    try { return Loc.resolveLocation(path, scan.cfg).browseUrl; } catch { return ''; }
  };
  const draw = (node, prefix) => {
    const dirs = [...node.dirs.entries()].sort((a, b) => byName(a[0], b[0])).map(([name, child]) => {
      const key = prefix ? `${prefix}/${name}` : name;
      const open = text || natureFilter != null || scan.open.has(key);
      return `<li><details class="repo-dir" data-key="${esc(key)}"${open ? ' open' : ''}><summary><span class="repo-name">${esc(name)}/</span>` +
        ` <span class="repo-count">${child.count} file${child.count === 1 ? '' : 's'}</span></summary><ul>${draw(child, key)}</ul></details></li>`;
    });
    const files = node.files.sort((a, b) => byName(a.name, b.name)).map(f => {
      const href = link(f.path);
      const n = natureOfFile(scan, f.path);
      const tag = !n ? '' : n.byCode
        ? ` <span class="nature by-code" title="${esc(`By its code: ${n.camel} implements Camel's Processor${n.was ? ` (by its name it would be ${n.was.name})` : ''}`)}">${esc(n.name)} · by code</span>`
        : ` <span class="nature" title="${esc(`By the rule ${n.name}=${n.pattern} (Settings › File natures)${n.camel ? `; ${n.camel} implements Camel's Processor` : ''}`)}">${esc(n.name)}</span>` +
          (n.camel && scan.abstractProc && scan.abstractProc.has(f.path) ? ' <span class="in-list" title="An abstract class that implements Camel\'s Processor: the Processors that extend it are the beans">abstract</span>' : '') +
          (n.notCamel ? ' <span class="in-list not-camel" title="Named like a Processor, but none of its classes implements Camel\'s Processor (read by the Processor or Util list). It may still be called as a bean (bean:x?method=…).">not a Camel Processor</span>' : '');
      // The lists that pick it; a file that its name says is for a list it is not in: what to add to that list's box.
      const lists = listsOfFile(scan, f.path).map(l => `<span class="in-list" title="${esc(`Picked by Repository › ${l.label} (its folder box)`)}">${esc(l.label)} list</span>`).join('');
      const meant = missedBy(scan, f.path);
      const entry = meant && addEntry(f.path, n);
      const check = meant ? ` <span class="in-list missed" title="${esc(`Named like a ${n.name}, but not in the ${meant.map(l => l.label).join(' or ')} list: its folder is not in that list's folder box`)}">not in ${esc(meant.map(l => l.label).join(' or '))} list</span>` +
        (entry ? ` <button type="button" class="link add-to-list" data-list="${meant[0].key}" data-entry="${esc(entry)}" title="${esc(`Adds ${entry} to the folder box of ${meant[0].label} and reads that list again`)}">+ ${esc(meant[0].label)}: ${esc(entry)}</button>` : '') : '';
      return `<li class="repo-file">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener" title="${esc(f.path)}">${esc(f.name)}</a>` : esc(f.name)}${tag}${lists}${check}</li>`;
    });
    return dirs.join('') + files.join('');
  };
  const top = `${scan.project}/${scan.repo}${scan.folder ? '/' + scan.folder : ''}`;
  $('repo-tree').innerHTML = shown.length
    ? `<div class="repo-root">${esc(top)}/</div><ul>${draw(tree, '')}</ul>`
    : `<p class="note">${text ? `No file name or path contains “${esc(text)}”.` : 'No files in this folder.'}</p>`;
  $('repo-copy').hidden = !shown.length;
  const folders = $('repo-tree').querySelectorAll('details.repo-dir').length;
  $('repo-state').textContent = text || natureFilter != null
    ? `${shown.length} of ${scan.files.length} files match`
    : `${scan.files.length} file${scan.files.length === 1 ? '' : 's'}, ${folders} folder${folders === 1 ? '' : 's'}`;
}

// Folders opened by hand stay open when the tree is drawn again (e.g. after clearing the filter).
$('repo-tree').addEventListener('toggle', e => {
  const d = e.target;
  if (!repoScan || !d.matches || !d.matches('details.repo-dir') || $('repo-filter').value.trim()) return;
  if (d.open) repoScan.open.add(d.dataset.key); else repoScan.open.delete(d.dataset.key);
}, true);
for (const [id, open] of [['repo-expand', true], ['repo-hide', false]]) {
  $(id).addEventListener('click', () => {
    if (!repoScan) return;
    for (const d of $('repo-tree').querySelectorAll('details.repo-dir')) {
      d.open = open;
      if (open) repoScan.open.add(d.dataset.key); else repoScan.open.delete(d.dataset.key);
    }
  });
}
// What to add to a list's folder box for a file it missed: its folder (a version or impl folder counts for the one
// above) with the pattern of its nature when that is a file name: remittance/*Processor.java.
function addEntry(path, nature) {
  if (nature.byCode) return fileEntry(path);
  const folders = path.split('/').slice(0, -1);
  while (folders.length > 1 && /^(v?\d[\d._]*|impl)$/i.test(folders[folders.length - 1])) folders.pop();
  const folder = folders.pop();
  if (!folder) return '';
  return nature.pattern.includes('/') ? folder : `${folder}/${nature.pattern}`;
}
$('repo-tree').addEventListener('click', e => {
  const b = e.target.closest('button.add-to-list');
  if (!b || !repoScan) return;
  const list = repoLists().find(l => l.key === b.dataset.list);
  const box = $(list.box);
  box.value = [...folderNames(box.value.trim() || list.folders), b.dataset.entry].join(', ');
  box.dispatchEvent(new Event('input'));
  setRepoStatus(`${b.dataset.entry} added to the folders of ${list.label}; reading that list again.`);
  list.map();
  drawRepoTree();
});
// The folder boxes change which lists pick a file.
for (const id of ['ep-folder', 'af-folder', 'cf-folder', 'rm-folder', 'pm-folder', 'um-folder', 'tm-folder']) $(id).addEventListener('input', () => { if (repoScan && !$('repo-result').hidden) drawRepoTree(); });

// The files as a table (header first), with their nature: Copy (those shown) and Export (all).
function folderTable(paths) {
  const scan = repoScan;
  return [['File', 'Nature', 'In lists', 'Check', 'File path', 'Rule'],
    ...[...paths].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })).map(p => {
      const n = natureOfFile(scan, p);
      const meant = missedBy(scan, p);
      const rule = !n ? '' : n.byCode ? `by code: ${n.camel} implements Camel's Processor` : `${n.name}=${n.pattern}${n.camel ? '; Camel Processor by code' : n.notCamel ? '; not a Camel Processor' : ''}`;
      return [p.split('/').pop(), n ? n.name : 'Other', listsOfFile(scan, p).map(l => l.label).join(', '), meant ? `not in ${meant.map(l => l.label).join(' or ')}` : '', p.split('/').slice(0, -1).join('/'), rule];
    })];
}
// Copy: the files shown, with their nature.
$('repo-copy').addEventListener('click', async () => {
  if (!repoScan) return;
  const rows = folderTable(repoScan.shown).slice(1);
  const text = tsv(folderTable(repoScan.shown));
  try {
    await navigator.clipboard.writeText(text);
    setRepoStatus(`${rows.length} files copied (tab-separated, pastes into Excel).`);
  } catch {
    setRepoStatus('Clipboard not available in this browser.', true);
  }
});
let repoFilterTimer = null;
$('repo-filter').addEventListener('input', () => {
  clearTimeout(repoFilterTimer);
  repoFilterTimer = setTimeout(() => { if (repoScan) drawRepoTree(); }, 150);
});

// ---- Find Endpoint (eComm Trace tab): the API looked up in the Endpoint indexes of this Bitbucket URL ----

let findMatches = [];

const ago = t => {
  const min = Math.round((Date.now() - t) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} days ago`;
};

// The route files of Endpoint methods, from the Routes indexes: the routes whose <from uri> has
// _methodName as a whole name, or is direct:methodName (as the Route matching does): in the Endpoint's repository and its family
// (without the routes of a base that are overridden), else in the first other one that has any.
// The files for the API's country come first, then the regional ones (Country.pickFiles); left: those for other countries,
// for the Reference Files.
// Returns { project, repo, files: [{ file, ids, project, repo }], elsewhere, left: [the same], others } or { none: 'index' | 'match' }.
function routeFilesFor(methodNames, project, repo) {
  const indexes = rmIndexes($('conn-url').value);
  if (!indexes.length) return { none: 'index' };
  const names = [...new Set(methodNames.filter(Boolean))];
  if (!names.length) return { none: 'match' };
  const isFor = Java.routeUriTest(names);
  const hits = indexes.flatMap(ix => ix.rows.filter(r => Camel.fromUris(r).some(isFor)).map(r => ({ ...r, project: ix.project, repo: ix.repo })));
  if (!hits.length) return { none: 'match' };
  const family = familyFor({ project, repo });
  for (const h of hits) h.level = levelIn(family, h);
  const same = hits.filter(h => h.level < family.length);
  const found = same.length ? Family.markOverrides(same, h => routeKeysOf(h, h.file)).filter(h => !h.overridden) : hits.filter(h => Family.sameRepo(h, hits[0]));
  const { use, left, others } = Country.pickFiles(found, h => h.file, apiCode($('api').value), countryCodes());
  const asFiles = list => filesOf(list.map(h => ({ ...h, what: h.id || h.from })));
  const files = asFiles(use);
  const home = files[0];
  const rank = f => Country.fileRank(f.file, apiCode($('api').value), countryCodes());
  files.sort((a, b) => rank(a) - rank(b));
  return { project: home.project, repo: home.repo, files, routes: use, elsewhere: hits.length - (same.length || found.length), left: asFiles(left), others };
}

// The files of some rows ({ file, project, repo, level, what }), each once with what it is for in ids: those of
// the extending repository first.
function filesOf(rows) {
  const byFile = new Map();
  for (const r of rows) {
    const key = `${Family.nameOf(r)}/${r.file}`;
    if (!byFile.has(key)) byFile.set(key, { file: r.file, ids: [], project: r.project, repo: r.repo, level: r.level });
    if (!byFile.get(key).ids.includes(r.what)) byFile.get(key).ids.push(r.what);
  }
  return [...byFile.values()].sort((a, b) => a.level - b.level || a.file.localeCompare(b.file, undefined, { numeric: true }));
}

// Reference Files with those of other countries after them, each once.
const withOthers = (files, left) => [...files, ...left.filter(l => !files.some(f => f.file === l.file && Family.sameRepo(f, l)))];

// For messages: the files with what they are for, and their repository when it is not `home`.
const fileNames = (files, home) => files.map(f => `<code>${esc(f.file.split('/').pop())}</code>${fileCountries(f.file).length ? ` ${fileCountryTag(f.file, apiCode($('api').value))}` : ''} (${f.ids.map(esc).join(', ')}${Family.sameRepo(f, home) ? '' : `; in ${esc(f.repo)}`})`).join(', ');

// A file row filled in with a file { file, project, repo }; ext: its extension.
function setFileRow(box, row, { file, project, repo }, ext) {
  const segs = file.split('/');
  row.name.value = segs.pop().replace(new RegExp(`\\${ext}$`, 'i'), '');
  row.path.value = segs.join('/');
  row.ext.value = ext;
  row.extSelect.value = ext;
  row.ext.hidden = true;
  row.from = box.$('project').value.trim() === project && box.$('repo').value.trim() === repo ? null : { project, repo };
}

// The Route box with one Endpoint File row per file (rows added or removed to fit); with refFiles,
// one Reference File row per file the same way (else the Reference Files stay as they are).
function fillRouteBox(project, repo, files, refFiles = null) {
  const box = parts.find(p => p.key === 'route');
  box.$('project').value = project;
  box.$('repo').value = repo;
  setXmlRows(box, 'route', files);
  if (refFiles) setXmlRows(box, 'routeRef', refFiles);
  box.refresh();
  rememberFilled(box, box.files.filter(f => f.key === 'route' || refFiles));
}

function setXmlRows(box, key, files) {
  let rows = box.files.filter(f => f.key === key);
  while (rows.length < files.length) { box.addFile(key, true); rows = box.files.filter(f => f.key === key); }
  while (rows.length > Math.max(1, files.length)) { box.removeFile(rows[rows.length - 1], true); rows = box.files.filter(f => f.key === key); }
  if (!files.length) { rows[0].name.value = ''; return; }
  rows.forEach((f, i) => setFileRow(box, f, files[i], '.xml'));
}

// The fixed values that route files give an exchange property, for a <toD uri="direct:${exchangeProperty[X]}"/> whose own
// file has none: those in the pulled files (pulled: [{ name, value, lines, file, project, repo }]) and the Routes indexes of the
// family. As for route files, those of the country's files and the regional ones; for other countries only without any of these.
// { calls: [{ value, places: [{ file, lines, project, repo }] }], wide: true, left: number of values for other countries only,
// foreign: calls are of other countries, noValues: an index was made before values were recorded, noIndex: there is none }.
function propertyValuesFor(name, country, family, pulled) {
  const ixs = family.flatMap(r => rmIndexes($('conn-url').value).filter(x => Family.sameRepo(x, r)));
  const uid = r => `${Family.nameOf(r)}/${r.file}`;
  const have = new Set(pulled.map(uid));
  const all = [...pulled, ...ixs.flatMap(ix => (ix.values || []).map(v => ({ ...v, project: ix.project, repo: ix.repo }))).filter(v => !have.has(uid(v)))].filter(v => v.name === name);
  const { use, left, others } = Country.pickFiles(all, v => v.file, country, countryCodes());
  const calls = [];
  for (const { value, lines, file, project, repo } of use) {
    let c = calls.find(x => x.value === value);
    if (!c) calls.push(c = { value, places: [] });
    c.places.push({ file, lines, project, repo });
  }
  return { calls, wide: true, left: new Set(left.map(v => v.value).filter(v => !calls.some(c => c.value === v))).size, foreign: others, noValues: ixs.some(ix => !ix.values), noIndex: !ixs.length };
}

// The route files the found routes lead to: their direct:/seda:/vm: calls followed through the
// Routes index of that repository, then those of its bases (by <from uri>, else route id, as the Route flow
// does), and on from the routes reached. Files already pulled or among the Endpoint Files are left out.
// Returns { files: [{ file, ids, project, repo }], missing: [names], old: true when the index has no calls yet,
// noIndex: the repositories of the family without a Routes index, noValues: as in propertyValuesFor }.
// have: [{ file, project, repo }], those files. pulledRows: routes of files already pulled ({ id, from,
// calls, line, file, project, repo }), looked up first in their repository; pulledValues: see propertyValuesFor.
function referenceFilesFor(startRoutes, project, repo, have, pulledRows = [], pulledValues = []) {
  const family = familyFor({ project, repo });
  const ofFamily = indexes => family.flatMap(r => indexes.filter(x => Family.sameRepo(x, r)));
  const ixs = ofFamily(rmIndexes($('conn-url').value));
  const indexRows = ixs.flatMap(ix => ix.rows.map(r => ({ ...r, project: ix.project, repo: ix.repo })));
  const old = indexRows.some(r => !Array.isArray(r.calls) || !Array.isArray(r.beans));
  if (old && !pulledRows.length) return { old: true, files: [], missing: [], noIndex: [] };
  const all = [...pulledRows, ...indexRows].map(r => ({ ...r, level: levelIn(family, r) })).sort((a, b) => a.level - b.level);
  const uid = r => `${Family.nameOf(r)}/${r.file}`;
  const byFrom = new Map();
  const byId = new Map();
  const put = (map, n, r) => { if (n) map.set(n, [...(map.get(n) || []), r]); };
  for (const r of all) {
    for (const n of new Set(Camel.fromUris(r).map(Camel.internalName))) put(byFrom, n, r);
    put(byId, r.id, r);
  }
  // Of several routes of that name, the first one for the country: the API's, else that of the file of the first route.
  const codes = countryCodes();
  const api = apiCode($('api').value);
  // On a tie, the one in the calling file.
  const best = (list, country, from) => (list ? [...list].sort((a, b) => Country.fileRank(a.file, country, codes) - Country.fileRank(b.file, country, codes) || (uid(b) === uid(from)) - (uid(a) === uid(from)))[0] : null);
  const seen = new Set();
  const queue = startRoutes.map(s => ({ r: all.find(r => uid(r) === uid(s) && r.line === s.line) || s, country: api || fileCountries(s.file)[0] || '' }));
  const reached = [];
  const visited = [];
  const missing = [];
  let noValues = false;
  while (queue.length && seen.size < 1000) {
    const { r, country } = queue.shift();
    const key = `${country} ${uid(r)}:${r.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    visited.push({ r, country });
    // A name with a property in it: the routes that the values from the other files lead to.
    const calls = (r.calls || []).flatMap(name => {
      const property = Camel.propertyIn(name);
      if (!property) return [name];
      const found = propertyValuesFor(property, country, family, pulledValues);
      if (found.noValues) noValues = true;
      if (!found.calls.length) return [name];
      return found.calls.map(c => Camel.withValue(name, c.value)).map(n => Camel.internalName(n) || (/^[a-z-]+:/i.test(n) ? '' : n)).filter(Boolean);
    });
    const fixed = r.fixed || [];
    const here = (map, name) => (fixed.includes(name) || !(r.calls || []).includes(name) ? (map.get(name) || []).find(x => uid(x) === uid(r)) : null);
    for (const name of new Set(calls)) {
      const t = here(byFrom, name) || here(byId, name) || best(byFrom.get(name), country, r) || best(byId.get(name), country, r);
      if (!t) { if (!missing.includes(name)) missing.push(name); continue; }
      reached.push(t);
      queue.push({ r: t, country });
    }
  }
  const skip = new Set([...have, ...pulledRows].map(uid));
  const rows = [];
  // The beans those routes use (bean:x, <bean ref>, <process ref>): the XML file defining each, from
  // the Beans index. A bean without an XML definition (e.g. an annotated @Component) is skipped.
  const beans = ofFamily(bmIndexes($('conn-url').value)).flatMap(ix => ix.rows.map(b => ({ ...b, ix })));
  for (const use of new Set(visited.flatMap(({ r, country }) => (r.beans || []).map(b => JSON.stringify([b, country]))))) {
    const [name, country] = JSON.parse(use);
    // The first definition, and those of other profiles; with the files of their parents.
    const named = Country.pickFiles(beans.filter(b => b.id === name), b => b.file, country, codes).use;
    const defs = named.filter((b, i) => b.profile || named.findIndex(x => !x.profile) === i || i === 0);
    for (const d of defs) {
      for (const f of [d.file, ...(d.chain || [])]) {
        const w = Family.locate(f, d.ix);
        rows.push({ file: w.path, project: w.project, repo: w.repo, level: levelIn(family, w), what: `bean ${name}` });
      }
    }
  }
  for (const t of reached) rows.push({ ...t, what: t.id || t.from });
  return { files: filesOf(rows.filter(r => !skip.has(uid(r)))), missing, old, noValues, noIndex: family.filter(r => !ixs.some(x => Family.sameRepo(x, r))) };
}

// Adds Reference File rows for files not in the Route box yet (empty rows are used first).
function addReferenceRows(files) {
  const box = parts.find(p => p.key === 'route');
  const pathOf = f => [f.path.value.trim().replace(/^\/+|\/+$/g, ''), f.name.value.trim() + (f.name.value.trim().toLowerCase().endsWith('.xml') ? '' : '.xml')].filter(Boolean).join('/');
  const boxRepo = { project: box.$('project').value.trim(), repo: box.$('repo').value.trim() };
  const have = new Set(box.files.filter(f => f.key === 'routeRef' && f.name.value.trim()).map(f => `${Family.nameOf(f.from || boxRepo)}/${pathOf(f)}`));
  const added = [];
  for (const f of files) {
    if (have.has(`${Family.nameOf(f)}/${f.file}`)) continue;
    let row = box.files.find(x => x.key === 'routeRef' && !x.name.value.trim() && !x.url.value.trim());
    if (!row) row = box.addFile('routeRef', true);
    setFileRow(box, row, f, '.xml');
    have.add(`${Family.nameOf(f)}/${f.file}`);
    added.push(row);
  }
  refreshBox(box, added);
  rememberFilled(box, added);
}

// The property values in pulled route files, for propertyValuesFor.
const pulledValuesOf = files => files.filter(f => f.content != null && f.loc).flatMap(f => Camel.fileValues(f.content).map(v => ({ ...v, file: f.loc.path, project: f.loc.project, repo: f.loc.repo })));

// During Pull: the route files the pulled Endpoint Files' routes call (for the API's Endpoint
// methods), added as Reference Files and pulled into `results`. Returns { html, bad } or null.
async function addCalledRouteFiles(results, apiPath, conn) {
  const pulled = results.filter(r => (r.key === 'route' || r.key === 'routeRef') && r.content != null && r.loc);
  const endpoint = results.find(r => r.key === 'endpoint' && r.content != null);
  if (!pulled.some(r => r.key === 'route') || !endpoint) return null;
  const names = [...new Set(Java.traceFlows({ endpoint: endpoint.content, endpointRows: endpointRowsOf(endpoint), apiPath }).rows.map(r => r.endpoint.name))];
  if (!names.length) return null;
  const rows = pulled.flatMap(f => Camel.parseRoutes(f.content).map(rt => ({ id: rt.id, from: rt.from, froms: Camel.fromUris(rt), calls: Camel.routeCalls(rt), fixed: Camel.propertyCalls(rt), beans: Camel.routeBeans(rt), line: rt.line, file: f.loc.path, project: f.loc.project, repo: f.loc.repo, key: f.key })));
  const isFor = Java.routeUriTest(names);
  const start = Country.pickFiles(rows.filter(r => r.key === 'route' && Camel.fromUris(r).some(isFor)), r => r.file, apiCode(apiPath), countryCodes()).use;
  if (!start.length) return null;
  const { project, repo, ref } = pulled.find(r => r.key === 'route').loc;
  const refs = referenceFilesFor(start, project, repo, pulled.map(f => ({ file: f.loc.path, project: f.loc.project, repo: f.loc.repo })), rows, pulledValuesOf(pulled));
  // Those for other countries with a route for the same method, from the Routes index.
  const same = routeFilesFor(names, project, repo);
  const here = familyFor({ project, repo });
  const others = (same.left || []).filter(l => here.some(x => Family.sameRepo(x, l)) && !refs.files.some(f => f.file === l.file && Family.sameRepo(f, l)) &&
    !pulled.some(f => f.loc.path === l.file && Family.sameRepo(f.loc, l)));
  const missing = refs.missing.length ? ` Not found in the pulled files or the Routes index: ${refs.missing.map(n => `<code>${esc(n)}</code>`).join(', ')}.` : '';
  if (!refs.files.length && !others.length) {
    if (!refs.missing.length) return null;
    const hint = refs.noIndex.length ? ` Scan ${refs.noIndex.map(r => esc(Family.nameOf(r))).join(' and ')} in the <a href="#" data-tab="repo">Repository</a> tab (Routes) to find them.`
      : refs.old ? ' Click Map routes in the <a href="#" data-tab="repo">Repository</a> tab again (this Routes index has no route calls and beans yet).'
      : refs.noValues ? ' Click Map routes in the <a href="#" data-tab="repo">Repository</a> tab again (this Routes index has no property values yet).' : '';
    return { html: `Reference:${missing}${hint}`, bad: true };
  }
  const all = [...refs.files, ...others];
  addReferenceRows(all);
  const added = await Promise.all(all.map(f => fetchFile({ key: 'routeRef', label: 'Reference Route', url: f.file },
    { ...conn, project: f.project, repo: f.repo, branch: Family.sameRepo(f, { project, repo }) ? ref : '' }, conn)));
  results.push(...added);
  const failed = added.filter(a => a.error).length;
  return {
    html: `Reference: ${all.length} Reference File${all.length === 1 ? '' : 's'} added from the Routes and Beans indexes and pulled${refs.files.length ? `, the route files that the routes call and the files defining the beans they use: ${fileNames(refs.files, { project, repo })}` : ''}${others.length ? `${refs.files.length ? ';' : ','} for ${apiCode(apiPath) ? 'other countries' : 'a country'}: ${fileNames(others, { project, repo })}` : ''}.${failed ? ` ${failed} could not be pulled.` : ''}${missing}`,
    bad: failed > 0,
  };
}

// ---- The APIController box, filled in from the Endpoint during Pull ----

const apictlRows = () => parts.find(p => p.key === 'apictl').files;
const emptyApictl = () => apictlRows().filter(f => !f.name.value.trim() && !f.url.value.trim());

// The empty API and Controller Files filled in from the API File and Controller lists: the files with a method of
// the Endpoint method's name (Java.findApiFiles). endpoint: { project, repo, file, cls }. Files filled in stay.
// sureOnly: not those that fit by the method name only.
// Returns { html, filled: [{ f, at: { path, project, repo } }] }.
function fillFromLists(names, endpoint, sureOnly = false) {
  const none = { html: '', filled: [] };
  const empty = emptyApictl();
  if (!empty.length || !names.length) return none;
  const box = parts.find(p => p.key === 'apictl');
  const family = familyFor(endpoint);
  const boxRepo = { project: box.$('project').value.trim(), repo: box.$('repo').value.trim() };
  const partly = empty.length < apictlRows().length;
  if (partly && !family.some(r => Family.sameRepo(r, boxRepo))) return none;
  const lists = { api: methodRows('af', family), controller: methodRows('cf', family) };
  if (!lists.api && !lists.controller) return { ...none, noList: true };
  // A file in the folder of a country (api/sg/PaymentApi.java) is for that country: its own first, then the regional ones.
  const code = apiCode($('api').value);
  const codes = countryCodes();
  const notEndpoint = r => !(Family.sameRepo(r, endpoint) && r.file === endpoint.file);
  const rowsOf = list => { const fits = rows => rows.filter(r => names.includes(r.name) && notEndpoint(r)); return list ? (fits(list.mine).length ? fits(list.mine) : fits(list.others)) : []; };
  const found = Java.findApiFiles(rowsOf(lists.api), rowsOf(lists.controller), names, endpoint.cls, {
    rank: r => Country.folderRank(r.file, code, codes), plain: (word, r) => Country.plainWord(word, r ? r.file : endpoint.file, codes),
  });
  const hits = empty.filter(f => found[f.key] && found[f.key].row && (found[f.key].sure || !sureOnly));
  const home = family[0];
  if (!partly && hits.length) {
    box.$('project').value = home.project;
    box.$('repo').value = home.repo;
  }
  const filled = hits.map(f => {
    const { row } = found[f.key];
    setFileRow(box, f, { file: row.file, project: row.project, repo: row.repo }, '.java');
    return { f, at: { path: row.file, project: row.project, repo: row.repo }, row, sure: found[f.key].sure };
  });
  if (filled.length) {
    refreshBox(box, filled.map(x => x.f));
    rememberFilled(box, filled.map(x => x.f));
  }
  const method = esc(names.join(', '));
  const several = empty.filter(f => found[f.key] && found[f.key].several).map(f => ` ${f.title}: ${found[f.key].several.length} files have ${method}(), so none was chosen: ${found[f.key].several.slice(0, 8).map(r => `<code>${esc(r.file.split('/').pop())}</code> ${folderTag(r.file, code)}`.trim()).join(', ')}.`).join('');
  const missing = empty.filter(f => !found[f.key]).map(f => f.title);
  return {
    filled,
    html: (filled.length ? `APIController: ${filled.map(({ f }) => f.title).join(' and ')} filled in from the Repository lists, by the method ${method}(): ${filled.map(({ at, row, sure }) =>
      `<code>${esc(at.path.split('/').pop())}</code>${Country.ofFolder(at.path, codes) ? ` ${folderTag(at.path, code)}` : ''} (line ${row.line}${
      Country.folderRank(at.path, code, codes) === 2 ? `; for ${esc(Country.ofFolder(at.path, codes).name)}, there is none ${code ? `for ${esc(codes.get(code) || code)} or regional` : 'that is regional'}: check it` : sure ? '' : '; only the method name fits: check it'}${Family.sameRepo(at, home) ? '' : `; in ${esc(at.repo)}`})`).join(', ')}.` : `APIController: nothing filled in from the Repository lists.`) + several +
      (missing.length ? ` No ${missing.join(' or ')} in the lists has ${method}().` : ''),
  };
}

// The rows of the Controller list for a Controller file, at: { project, repo, path }.
function controllerRows(at) {
  const list = at && methodRows('cf', familyFor(at));
  return list ? [...list.mine, ...list.others].filter(r => r.file === at.path && Family.sameRepo(r, at)) : [];
}
// How well a Java file suits the country traced (Country.folderRank): that of the API, else that of the Controller file.
function commandRank(controllerPath) {
  const codes = countryCodes();
  const api = apiCode($('api').value);
  const code = api || (api == null ? null : (Country.ofFolder(controllerPath, codes) || {}).code || '');
  return { code, rank: p => Country.folderRank(plainPath(p), code, codes) };
}
// The Command file of a row of the Controller list: { at: { project, repo, path } }, { several: [files] } or null.
// old: the list was made before all files of the class were saved, and there may be one for the country.
function commandOf(row) {
  const { code, rank } = commandRank(row.file);
  const files = row.commandFiles || (row.commandFile ? [row.commandFile] : row.commandSeveral || []);
  const hit = row.handler ? Loc.handlerFile(files, row.listed, Java.handlerClass(row.handler.handler), rank) : null;
  const old = !row.commandFiles && !!code && !(hit && hit.file && rank(hit.file) === 0);
  return old ? { old } : hit && hit.file ? { at: Family.locate(hit.file, row.ix) } : hit;
}
// A method's handler in the Controller list, for Java.traceFlows.
function listedHandlers(at) {
  const rows = controllerRows(at);
  return name => (rows.find(r => r.name === name && r.handler) || {}).handler || null;
}

// Puts a Java file in the Command box. at: { project, repo, path }.
function fillCommandBox(at) {
  const box = parts.find(p => p.key === 'command');
  const segs = at.path.split('/');
  box.$('project').value = at.project;
  box.$('repo').value = at.repo;
  box.files[0].name.value = segs.pop().replace(/\.java$/i, '');
  box.$('path').value = segs.join('/');
  box.files[0].ext.value = '.java';
  box.files[0].extSelect.value = '.java';
  box.files[0].ext.hidden = true;
  box.refresh();
  rememberFilled(box, box.files);
}

// For Find Endpoint: the empty Command box, from the Handler of the API Method in the Controller list, for the Controller
// File in the APIController box. Returns a line of HTML, or ''.
function fillCommand(names) {
  const box = parts.find(p => p.key === 'command');
  if (box.files[0].name.value.trim() || box.files[0].url.value.trim()) return '';
  const controller = parts.find(p => p.key === 'apictl').fileUrls().find(c => c.key === 'controller');
  if (!controller) return '';
  let at;
  try { at = Loc.resolveLocation(controller.url, controller.part.cfg(connection())); } catch { return ''; }
  const rows = controllerRows(at).filter(r => names.includes(r.name));
  if (!rows.length) return '';
  const line = html => `<div class="find-route">Command: ${html}</div>`;
  if (rows.every(r => r.handler === undefined)) return line('the saved Controller list has no handlers yet. Scan the repository in the <a href="#" data-tab="repo">Repository</a> tab once more to fill the Command box too.');
  const row = rows.find(r => r.handler && (commandOf(r) || {}).at) || rows.find(r => r.handler);
  if (!row) return line(`nothing filled in: <code>${esc(rows[0].name)}()</code> in <code>${esc(at.path.split('/').pop())}</code> has no @CommandHandler or @MultipartHandler.`);
  const named = `@${row.handler.kind}Handler of ${esc(row.name)}() in <code>${esc(at.path.split('/').pop())}</code>`;
  const cls = esc(Java.handlerClass(row.handler.handler));
  const hit = commandOf(row);
  const { code, rank } = commandRank(at.path);
  if (!hit || !hit.at) {
    return line(hit && hit.old ? `the saved Controller list does not say which <code>${cls}.java</code> files are for a country. Pull looks for it; or scan the repository in the <a href="#" data-tab="repo">Repository</a> tab once more.`
      : hit ? `${hit.several.length} files are named <code>${cls}.java</code> (${named}), so none was chosen: ${hit.several.slice(0, 8).map(p => `<code>${esc(plainPath(p))}</code> ${folderTag(plainPath(p), code)}`.trim()).join(', ')}.`
      : `<code>${cls}.java</code> (${named}) is not in the scanned repository.`);
  }
  fillCommandBox(hit.at);
  const tag = folderTag(hit.at.path, code);
  return line(`<code>${cls}.java</code>${tag ? ` ${tag}` : ''} filled in from the Controller list, by the ${named}${Family.sameRepo(hit.at, at) ? '' : `; in ${esc(hit.at.repo)}`}.` +
    (rank(hit.at.path) === 2 ? ` It is for ${esc(Country.ofFolder(hit.at.path, countryCodes()).name)}; there is none ${code ? `for ${esc(countryCodes().get(code) || code)} or regional` : 'that is regional'}: check it.` : ''));
}

// For Find Endpoint: the lines about the API and Controller Files, and the Command. m: the Endpoint's row.
function applyApiFiles(names, m) {
  const api = applyApiLists(names, m);
  return api + fillCommand(names);
}
function applyApiLists(names, m) {
  const r = fillFromLists([...new Set(names)], m);
  if (r.noList) return '<div class="find-route">APIController: no API File or Controller list yet. Scan the repository in the <a href="#" data-tab="repo">Repository</a> tab to fill the APIController box too.</div>';
  return r.html ? `<div class="find-route">${r.html}</div>` : '';
}

// After the Endpoint and Route files are pulled: the empty API and Controller Files, found from the
// Endpoint's code (Mappings.behindEndpoint), filled in and pulled into `results`. Returns a line of HTML, or ''.
async function addApiController(results, apiPath, conn) {
  const endpoint = results.find(r => r.key === 'endpoint' && r.content != null && r.loc);
  if (!endpoint || !emptyApictl().length) return '';
  const names = [...new Set(Java.traceFlows({ endpoint: endpoint.content, endpointRows: endpointRowsOf(endpoint), apiPath }).rows.map(r => r.endpoint.name))];
  if (!names.length || !apiPath) return '';
  // The API File and Controller lists first, then the Endpoint's code, then what fits in the lists by the method name only.
  const apictl = parts.find(p => p.key === 'apictl');
  const cfgOf = w => ({ ...conn, project: w.project, repo: w.repo, branch: Family.sameRepo(w, endpoint.loc) ? endpoint.loc.ref : '' });
  const { project, repo, path } = endpoint.loc;
  const fromLists = async sureOnly => {
    const list = fillFromLists(names, { project, repo, file: path, cls: path.split('/').pop().replace(/\.java$/i, '') }, sureOnly);
    results.push(...await Promise.all(list.filled.map(({ f, at }) => fetchFile({ key: f.key, label: f.label, url: at.path, part: apictl }, cfgOf(at), conn))));
    return list.filled.length ? list.html : '';
  };
  const sure = await fromLists(true);
  const before = emptyApictl().length;
  const code = before ? await addFromCode(results, names, endpoint, cfgOf, conn) : '';
  const codeFound = emptyApictl().length < before;
  const unsure = await fromLists(false);
  return [sure, codeFound || !(sure || unsure) ? code : '', unsure].filter(Boolean).join(' ');
}

// The API and Controller Files still empty, from the code: see Mappings.behindEndpoint.
async function addFromCode(results, names, endpoint, cfgOf, conn) {
  const empty = emptyApictl();
  // One box, one repository: a file typed in from another one stays alone.
  const box = parts.find(p => p.key === 'apictl');
  const family = familyFor(endpoint.loc);
  const home = family[0];
  const boxRepo = { project: box.$('project').value.trim(), repo: box.$('repo').value.trim() };
  const partly = empty.length < apictlRows().length;
  if (partly && !family.some(r => Family.sameRepo(r, boxRepo))) return '';

  // The beans the methods' routes call with such a method, e.g. bean:paymentController?method=processSubmitApi.
  const routes = results.filter(r => (r.key === 'route' || r.key === 'routeRef') && r.content != null);
  const defs = new Map(Camel.resolveBeans(routes.flatMap(f => Camel.beanDefs(f.content).map(d => ({ ...d, file: f.loc.path })))).map(d => [d.id, d.cls]));
  const beans = [];
  const walk = list => { for (const s of list) { const b = Camel.beanRef(s); if (b && names.includes(b.method)) beans.push({ name: b.name || '', cls: b.cls || defs.get(b.name) || '' }); walk(s.children); } };
  for (const f of routes) for (const r of Camel.parseRoutes(f.content)) walk(r.steps);

  // Files named as in shared/family.js, seen from the repository being traced.
  const start = Family.nameFrom(home, endpoint.loc, endpoint.loc.path);
  const { files, complete } = await familyFinder(family, conn, endpoint.loc);
  const mapper = Mappings.createMapper({
    files: files.filter(p => !Loc.isTestFile(p)),
    read: async p => {
      if (p === start) return endpoint.content;
      const w = Family.locate(p, home);
      return (await fetchFile({ key: 'x', label: 'Java', url: w.path }, cfgOf(w), conn)).content ?? null;
    },
  });
  const found = await mapper.behindEndpoint(start, names, beans.filter(b => b.name || b.cls), p => Country.folderRank(plainPath(p), apiCode($('api').value), countryCodes()));
  const HOW = { calls: 'from the Endpoint\'s calls', route: 'from the bean in its route', name: 'by name only: check it' };
  const filled = [];
  if (!partly && (found.api || found.controller)) {
    box.$('project').value = home.project;
    box.$('repo').value = home.repo;
  }
  for (const f of empty) {
    const hit = found[f.key];
    if (!hit) continue;
    const at = Family.locate(hit.path, home);
    setFileRow(box, f, { file: at.path, project: at.project, repo: at.repo }, '.java');
    filled.push({ f, hit, at });
  }
  const several = !found.controller && found.several.length ? ` More than one class fits, so none was chosen: ${found.several.map(x => `<code>${esc(x)}</code>`).join(', ')}.` : '';
  if (!filled.length) {
    return `APIController: no API or Controller file found for ${esc(names.join(', '))}().${several || (complete ? ' Fill them in if there are any.' : ' The file list of the repository could not be read completely.')}`;
  }
  refreshBox(box, filled.map(x => x.f));
  rememberFilled(box, filled.map(x => x.f));
  results.push(...await Promise.all(filled.map(({ f, at }) => fetchFile({ key: f.key, label: f.label, url: at.path, part: box }, cfgOf(at), conn))));
  return `APIController: ${filled.map(({ f }) => f.title).join(' and ')} filled in and pulled: ${filled.map(({ hit, at }) => `<code>${esc(hit.path.split('/').pop())}</code> (${HOW[hit.how]}${Family.sameRepo(at, home) ? '' : `; in ${esc(at.repo)}`})`).join(', ')}.${several}`;
}

const routeBoxEmpty = () => parts.find(p => p.key === 'route').files.filter(f => f.key === 'route').every(f => !f.name.value.trim());

// After an Endpoint is found: its route files into the Route box, and a line saying what happened.
// replace: false keeps Endpoint Files the user has filled in.
function applyRoutes(methodNames, project, repo, replace = true) {
  if (!replace && !routeBoxEmpty()) return '';
  const r = routeFilesFor(methodNames, project, repo);
  const names = [...new Set(methodNames)].flatMap(n => [`_${n}`, `direct:${n}`]).join(' or ');
  if (r.none === 'index') return '<div class="find-route">Route: no Routes index yet. Scan the repository in the <a href="#" data-tab="repo">Repository</a> tab to fill the Route box too.</div>';
  if (r.none) return `<div class="find-route">Route: no route in the Routes index has a From URI with <code>${esc(names)}</code>; the Route box is unchanged.</div>`;
  // The route files the found routes call (direct:/seda:/vm:): the Reference Files.
  const refs = referenceFilesFor(r.routes, r.project, r.repo, r.files);
  fillRouteBox(r.project, r.repo, r.files, refs.old && !r.left.length ? null : withOthers(refs.files, r.left));
  const fileList = files => fileNames(files, r);
  const refLine = refs.old
    ? 'Reference: this Routes index was made before route calls and beans were recorded; click Map routes in the <a href="#" data-tab="repo">Repository</a> tab again to fill the Reference Files too.'
    : refs.files.length
      ? `Reference: ${refs.files.length} Reference File${refs.files.length === 1 ? '' : 's'} filled in, the route files these routes call and the files defining the beans they use: ${fileList(refs.files)}.`
      : `Reference: these routes call no route, and use no bean, defined in another file${r.left.length ? '' : '; the Reference Files are cleared'}.`;
  const leftLine = r.left.length ? ` For ${apiCode($('api').value) ? 'other countries' : 'a country'}, also as Reference File${r.left.length === 1 ? '' : 's'}: ${fileList(r.left)}.` : '';
  const missing = refs.missing.length ? ` Not in the Routes index: ${refs.missing.map(n => `<code>${esc(n)}</code>`).join(', ')}.${refs.noValues ? ' Click Map routes in the <a href="#" data-tab="repo">Repository</a> tab again: this Routes index has no property values yet.' : ''}` : '';
  return `<div class="find-route">Route: ${r.files.length} Endpoint File${r.files.length === 1 ? '' : 's'} filled in the Route box (${esc(r.project)}/${esc(r.repo)}): ${fileList(r.files)}.` +
    `${r.others ? ` <b>${esc(othersOnlyText(apiCode($('api').value)))}</b>` : ''}${r.elsewhere ? ` ${r.elsewhere} more route${r.elsewhere === 1 ? ' is' : 's are'} in other repositories.` : ''}</div>` +
    `<div class="find-route">${refLine}${leftLine}${missing}</div>`;
}

// The message under API (Find Endpoint, and what Pull added): a heading line with the gist of each
// part, and Expand / Hide for the whole text. Hidden at first, then as the user last left it;
// problems (bad) and choices to make (a table) always open.
let findOpen = false;
function showFindResult(html, bad = false) {
  const out = $('find-ep-result');
  const body = document.createElement('div');
  body.innerHTML = html;
  // The gist of a part: its first sentence or clause ("Found /x (GET)", "Route: 4 Endpoint Files filled in …").
  const gist = text => {
    const t = text.replace(/\s+/g, ' ').trim();
    const m = t.match(/^((?:Route|Reference|APIController):\s*)?(.*?)(?::\s|;\s|\.(?:\s|$)|$)/);
    return ((m[1] || '') + m[2]).replace(/, the .*$/, '').slice(0, 140);
  };
  const blocks = [...body.childNodes].filter(n => !(n.nodeType === 1 && n.classList.contains('find-route')));
  const lead = blocks.map(n => n.textContent).join('');
  const parts = [lead, ...[...body.querySelectorAll('.find-route')].map(d => d.textContent)].filter(t => t.trim()).map(gist);
  const open = bad || !!body.querySelector('table') || findOpen;
  out.innerHTML = `<details${open ? ' open' : ''}><summary><span class="find-gist">${esc(parts.join(' · '))}</span> <span class="rf-toggle" aria-hidden="true"></span></summary><div class="find-body">${html}</div></details>`;
  out.className = 'find-result' + (bad ? ' bad' : '');
  out.hidden = false;
}
$('find-ep-result').addEventListener('toggle', e => {
  if (e.target.tagName === 'DETAILS' && !$('find-ep-result').classList.contains('bad') && !e.target.querySelector('table')) findOpen = e.target.open;
}, true);

// Searches, then: one Endpoint file -> fills the Endpoint box (true); several -> a list to pick from;
// none, or no index -> says so. auto: called by Pull with an empty Endpoint File.
function findEndpoint(auto = false) {
  const show = showFindResult;
  const api = $('api').value.trim();
  if (!api) { show('Type the API first.', true); return false; }
  const indexes = epIndexes($('conn-url').value);
  if (!indexes.length) {
    show('No Endpoint index yet for this Bitbucket URL. In the <a href="#" data-tab="repo">Repository</a> tab, scan the repository: its Endpoint File list becomes the index.', true);
    return false;
  }
  const where = indexes.map(ix => `${ix.project}/${ix.repo}${ix.scanned ? '/' + ix.scanned : ''} (${ago(ix.at)})`).join(', ');
  findMatches = endpointHits(api)
    .sort((a, b) => (a.match === b.match ? Java.pathRank(b.path) - Java.pathRank(a.path) : a.match === 'exact' ? -1 : 1));
  if (!findMatches.length) {
    show(`No mapping in the Endpoint index matches <code>${esc(api)}</code>. Searched: ${esc(where)}. Rescan in the <a href="#" data-tab="repo">Repository</a> tab if the code has changed.`, true);
    return false;
  }
  // The best matches: of the exact ones, else of the end-of-path ones, those that fit best (pathRank). One file among them: use it.
  const top = findMatches.filter(m => m.match === findMatches[0].match && Java.pathRank(m.path) === Java.pathRank(findMatches[0].path));
  // Several: those in an endpoint folder before the same path elsewhere (e.g. a controller).
  const inEndpoint = top.filter(m => filesUnder([m.file], 'endpoint, endpoints', '.java').length);
  const folder = inEndpoint.length ? inEndpoint : top;
  const others = top.length - folder.length;
  // Several: those for the country of the API (by the folder of the file, or a fixed country in the path), then the regional
  // ones; a regional API: the regional ones first.
  const codes = countryCodes();
  const want = (Country.inApi(api, codes) || {}).code || '';
  const rank = m => { const c = Country.ofEndpoint('', m.path, codes, [], m.file); return !c || !c.code ? (want ? 1 : 0) : c.code === want ? 0 : 2; };
  const first = Math.min(...folder.map(rank));
  const best = folder.filter(m => rank(m) === first);
  const otherCountries = folder.filter(m => rank(m) === 2 && first < 2);
  const files = [...new Set(best.map(m => `${m.project}/${m.repo}/${m.file}`))];
  if (files.length === 1) {
    const m = best[0];
    fillEndpointBox(m.project, m.repo, m.file, m.top);
    showIndexCountry(m);
    const verbs = [...new Set(best.map(x => x.methods).filter(Boolean))].join(', ');
    const methods = [...new Set(best.map(x => `${x.cls}.${x.method}()`))].map(esc).join(', ');
    const routes = applyRoutes(best.map(x => x.method), m.project, m.repo, !auto) + applyApiFiles(best.map(x => x.method), m);
    show(`Found <code>${esc(m.path)}</code>${verbs ? ` (${esc(verbs)})` : ''}: <b>${methods}</b> in <code>${esc(m.project)}/${esc(m.repo)}/${esc(m.file)}</code>` +
      ` (${m.match === 'exact' ? 'exact match' : 'matches end of API'}). The Endpoint box is filled in${auto ? '' : '; Pull from Bitbucket when ready'}.${others ? ` ${others} more mapping${others === 1 ? '' : 's'} of this path outside an endpoint folder: ${esc([...new Set(top.filter(x => !best.includes(x)).map(x => `${x.cls}.${x.method}()`))].join(', '))}.` : ''}${otherCountries.length ? ` For ${want ? 'other countries' : 'a country'}: ${otherCountries.map(x => `${esc(x.cls)}.${esc(x.method)}() ${findCountry(x)}`).join(', ')}.` : ''}${routes}`);
    return true;
  }
  show(`<div>${findMatches.length} mappings match <code>${esc(api)}</code> in ${files.length} files. Pick the Endpoint:</div>` +
    `<div class="table-wrap"><table><thead><tr><th>Match</th><th>HTTP</th><th>Path</th><th>Country</th><th>Endpoint</th><th>File</th><th></th></tr></thead><tbody>` +
    findMatches.map((m, i) => `<tr><td><span class="pill ${m.match}">${m.match === 'exact' ? 'Exact' : 'End of API'}</span></td><td>${esc(m.methods) || '—'}</td>` +
      `<td><code>${esc(m.path)}</code></td><td>${findCountry(m) || regionalTag('No country in the API path or the file path')}</td><td>${esc(m.cls)}.<b>${esc(m.method)}</b>()</td><td title="${esc(m.file)}">${esc(m.project)}/${esc(m.repo)} · ${esc(m.file.split('/').pop())}</td>` +
      `<td><button type="button" class="find-use" data-i="${i}">Use</button></td></tr>`).join('') +
    '</tbody></table></div>');
  return false;
}

// The country of a mapping found, as in the Endpoint File list.
const findCountry = m => countryTag(Country.ofEndpoint('', m.path, countryCodes(), [], m.file), epCountry(m));

$('find-ep').addEventListener('click', () => findEndpoint());
$('find-ep-result').addEventListener('click', e => {
  const b = e.target.closest('.find-use');
  if (!b) return;
  const m = findMatches[Number(b.dataset.i)];
  fillEndpointBox(m.project, m.repo, m.file, m.top);
  showIndexCountry(m);
  const routes = applyRoutes([m.method], m.project, m.repo) + applyApiFiles([m.method], m);
  showFindResult(`Using <b>${esc(m.cls)}.${esc(m.method)}()</b> in <code>${esc(m.project)}/${esc(m.repo)}/${esc(m.file)}</code>. The Endpoint box is filled in; Pull from Bitbucket when ready.${routes}`);
  $('files-section').open = true;
});
// A new API: the last result no longer applies.
$('api').addEventListener('input', () => { $('find-ep-result').hidden = true; });

// ---- Pull the files and follow API path -> Endpoint -> API -> Controller ----

const FILE_ORDER = ['route', 'processor', 'template', 'endpoint', 'api', 'controller', 'command'];
let view = null;  // { files, flows, selected, panes, whole }

// Pulls one file from Bitbucket: c.url is a file URL or a path inside cfg's project and repository.
async function fetchFile(c, cfg, conn) {
  let loc;
  try {
    loc = Loc.resolveLocation(c.url, cfg);
    const off = copyOf(loc);
    if (off && offlineFirst(conn)) return fromCopy(c, loc, off);
    if (offlineFirst(conn)) return { ...c, loc, error: notInCopy(loc, conn), status: 404 };
    let reply;
    try {
      reply = await getFromBitbucket(loc.rawUrl, conn);
    } catch (err) {
      if (off) return fromCopy(c, loc, off, err.message);  // Bitbucket can't be reached
      throw err;
    }
    const problem = Loc.responseProblem(reply,
      `File not found: ${loc.project}/${loc.repo}/${loc.path}${loc.ref ? ` at ${loc.ref}` : ''}.`);
    if (problem) return { ...c, loc, error: problem, status: reply.status };
    return { ...c, loc, content: reply.body };
  } catch (err) {
    return { ...c, loc, error: err.message };
  }
}

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const conn = connection();
  if (!conn.baseUrl || (!offline.repos.size && (!conn.user || !conn.password))) {
    setStatus('');
    showTab('settings');
    setConnStatus(`Fill in the ${!conn.baseUrl ? 'Bitbucket URL' : !conn.user ? 'user ID' : 'password'} to pull files.`, true);
    $(!conn.baseUrl ? ($('conn-url').hidden ? 'conn-url-select' : 'conn-url') : !conn.user ? 'conn-user' : 'conn-pass').focus();
    return;
  }
  clearFilled(true);
  forgetIncomplete();
  // An API but no Endpoint File: look it up in the Endpoint index first (stops if not one clear file).
  const epBox = parts.find(p => p.key === 'endpoint');
  let said = false;  // this Pull has shown a message: what comes later is added to it
  if ($('api').value.trim() && !epBox.files[0].name.value.trim()) {
    if (!findEndpoint(true)) {
      setStatus('No Endpoint File: see the Endpoint search under API.', true);
      return;
    }
    said = true;
  } else if ($('api').value.trim() && routeBoxEmpty()) {
    // An Endpoint File but no Route Endpoint File: the API's Endpoint method(s) from the index, then their routes.
    const hits = endpointHits($('api').value);
    const fits = hits.filter(m => m.match === (hits.find(h => h.match === 'exact') ? 'exact' : 'suffix'));
    // Those of the file in the Endpoint box, when it is in the index: another country's Endpoint can have the same path.
    const here = fits.filter(m => m.file === endpointPath());
    const best = here.length ? here : fits;
    if (best.length) {
      const routes = applyRoutes(best.map(m => m.method), best[0].project, best[0].repo);
      if (routes) { showFindResult(routes); said = true; }
    }
  }
  const chosen = parts.flatMap(p => p.fileUrls()).filter(c => c.part.key !== 'repoScan');
  if (!chosen.length) {
    setStatus('Fill in the API, or the Endpoint File.', true);
    $('files-section').open = true;
    parts[0].files[0].name.focus();
    return;
  }
  setStatus(`Pulling ${chosen.length} file${chosen.length === 1 ? '' : 's'}…`);
  $('go').disabled = true;
  const pull = (c, cfg) => fetchFile(c, cfg, conn);
  // An Endpoint File with "*" (e.g. payment*.xml): list its folder and pull every file that fits.
  const MAX_MATCHES = 50;
  const expand = async (c, cfg) => {
    let loc;
    try {
      loc = Loc.resolveLocation(c.url, cfg);
    } catch (err) {
      return [{ ...c, error: err.message }];
    }
    const pattern = loc.path.split('/').pop();
    if ((c.key !== 'route' && c.key !== 'routeRef') || !Loc.hasWildcard(pattern)) return [await pull(c, cfg)];
    const folder = loc.path.split('/').slice(0, -1).join('/');
    const where = `${loc.project}/${loc.repo}/${folder}`;
    const names = [];
    const off = copyOf(loc);
    if (off && offlineFirst(conn)) names.push(...Off.namesInFolder(off.files, folder));
    else if (offlineFirst(conn)) return [{ ...c, loc, error: notInCopy(loc, conn), status: 404 }];
    else try {
      let url = Loc.folderListUrl({ ...loc, folder }, cfg);
      for (let page = 0; url && page < 50; page++) {
        const reply = await post('/api/get', { url, connection: conn });
        const problem = Loc.responseProblem(reply, `Folder not found: ${where}${loc.ref ? ` at ${loc.ref}` : ''}.`);
        if (problem) return [{ ...c, loc, error: problem, status: reply.status }];
        const list = Loc.parseFolderListing(reply.body, url, Loc.isCloud(cfg));
        names.push(...list.files);
        url = list.next;
      }
    } catch (err) {
      if (!off) return [{ ...c, loc, error: err.message }];
      names.push(...Off.namesInFolder(off.files, folder));  // Bitbucket can't be reached
    }
    const rx = Loc.globToRegExp(pattern);
    const hits = names.filter(n => rx.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!hits.length) return [{ ...c, loc, error: `No file in ${where} matches ${pattern}.` }];
    if (hits.length > MAX_MATCHES) return [{ ...c, loc, error: `${hits.length} files in ${where} match ${pattern}; make the pattern narrower (at most ${MAX_MATCHES}).` }];
    const one = { ...cfg, project: loc.project, repo: loc.repo, branch: loc.ref };
    return Promise.all(hits.map(n => pull({ ...c, url: folder ? `${folder}/${n}` : n, pattern }, one)));
  };
  try {
    const results = (await Promise.all(chosen.map(c => expand(c, c.part.cfg(conn))))).flat();
    const apiPath = $('api').value.trim();

    // Reference Files from the pulled Endpoint Files: the routes of the API's Endpoint method(s)
    // (from "…_method" or "direct:method"), their direct:/seda:/vm: calls followed through the pulled files and the
    // Routes index; each route file reached that is not pulled yet is added as a Reference File and pulled.
    const refNote = await addCalledRouteFiles(results, apiPath, conn);
    setStatus('Looking for the API and Controller files…');
    const ctlNote = await addApiController(results, apiPath, conn);
    const notes = [refNote && refNote.html, ctlNote].filter(Boolean).map(h => `<div class="find-route">${h}</div>`).join('');
    if (notes) showFindResult((said ? $('find-ep-result').querySelector('.find-body').innerHTML : '') + notes, !!(refNote && refNote.bad));

    // Second round: the Command classes named by the Controller methods' @CommandHandler or @MultipartHandler. Each is
    // looked for as the file in the Command box, the file in the Controller list, in the Controller's project and
    // repository in the folder = Controller folder - last "api" + processing/impl, and then by its name in the repository and its bases.
    // Those in a folder of the country traced come first, then the regional ones.
    const handlers = {};
    const byKey = Object.fromEntries(results.map(r => [r.key, r]));
    const content = k => (byKey[k] && byKey[k].content != null ? byKey[k].content : null);
    const controller = byKey.controller;
    if (content('endpoint') != null && content('controller') != null && controller.loc) {
      const first = Java.traceFlows({ endpoint: content('endpoint'), endpointRows: endpointRowsOf(byKey.endpoint), api: content('api'), controller: content('controller'), apiPath, handlerOf: listedHandlers(controller.loc) });
      const names = [...new Set(first.rows.map(r => r.commandHandler && r.commandHandler.command).filter(Boolean))];
      if (names.length) setStatus(`Pulling ${names.join(', ')} named by the Controller's handler…`);
      const at = controller.loc;
      const listed = controllerRows(at);
      const pullAt = w => pull({ key: 'command', label: 'Command', url: w.path, part: parts.find(p => p.key === 'command') },
        { ...conn, project: w.project, repo: w.repo, branch: Family.sameRepo(w, at) ? at.ref : '' });
      const find = async name => {
        const inBox = results.find(r => r.key === 'command' && r.content != null && r.loc && r.loc.path.split('/').pop() === `${name}.java`);
        if (inBox) return inBox;
        const row = listed.find(r => r.handler && Java.handlerClass(r.handler.handler) === name && commandOf(r));
        const known = row ? commandOf(row) : null;
        const { code, rank } = commandRank(at.path);
        const none = several => ({ key: 'command', label: 'Command', url: `${name}.java`, several: true, error: `${several.length} files are named ${name}.java, so none was chosen: ${several.slice(0, 8).map(plainPath).join(', ')}.` });
        const search = async () => {
          const family = familyFor(at);
          const { files } = await familyFinder(family, conn, at);
          const hit = Loc.handlerFile(files, Family.nameFrom(family[0], at, at.path), name, rank);
          return hit && hit.file ? { at: Family.locate(hit.file, family[0]) } : hit;
        };
        if (known && known.several) return none(known.several);
        // For a country, without a list that tells: look at all files of that name before the usual folder.
        const early = code && !(known && known.at) ? await search() : null;
        if (early && early.several) return none(early.several);
        const usual = { project: at.project, repo: at.repo, path: `${Loc.commandPathFrom(at.path)}/${name}.java` };
        const first = await pullAt((known && known.at) || (early && early.at) || usual);
        if (first.status !== 404 || early) return first;
        const hit = await search();
        if (hit && hit.several) return none(hit.several);
        const w = hit && hit.at;
        return w && !(Family.sameRepo(w, first.loc) && w.path === first.loc.path) ? pullAt(w) : first;
      };
      await Promise.all(names.map(async name => { handlers[name] = await find(name); }));
      // A Command box file that was not there (an old list): replaced by the one found, or by its message.
      for (let i = results.length - 1; i >= 0; i--) {
        const r = results[i];
        if (r.key === 'command' && r.status === 404 && r.loc && names.some(n => handlers[n] !== r && r.loc.path.endsWith(`/${n}.java`))) results.splice(i, 1);
      }
      // Show where the (first) Command came from in the Command box.
      const shown = names.length && handlers[names[0]];
      if (shown && shown.loc && !results.includes(shown)) fillCommandBox(shown.loc);
    }

    const all = [...results, ...Object.values(handlers).filter(h => !results.includes(h))];
    const ok = all.filter(r => r.content != null);
    if (ok.some(r => !r.offline)) loggedIn = true;
    if (all.some(r => r.status === 401)) loggedIn = false;
    updateState();
    render(results, apiPath, handlers);
    const failed = all.filter(r => r.error);
    setStatus(copyNote(all) + (failed.length
      ? `Pulled ${ok.length} of ${all.length} files. ${failed.map(r => `${r.label}: ${r.error}`).join(' ')}`
      : `Pulled ${ok.length} file${ok.length === 1 ? '' : 's'}.`), failed.length > 0);
    // The results are in Results: it opens (Source keeps the status and how the files were found).
    setPulled($('api').value.trim(), $('status').textContent, failed.length > 0 || !all.length, ok.length);
    if (all.length) showTraceTab('pulled');
  } finally {
    $('go').disabled = false;
  }
});

function render(results, apiPath, handlers = {}) {
  // Several Route files when the Endpoint File has "*": each is searched, and shown in its own tab.
  // The Reference Route files come after them, in tabs of the same pane (marked "ref"): they are
  // not searched for the Endpoint method, only used to follow and check route references.
  const isRoute = r => r.key === 'route' || r.key === 'routeRef';
  const routeFiles = [...results.filter(r => r.key === 'route'), ...results.filter(r => r.key === 'routeRef')];
  const mainFiles = routeFiles.filter(r => r.key === 'route');
  const files = Object.fromEntries(results.filter(r => !isRoute(r)).map(r => [r.key, r]));
  if (routeFiles.length) files.route = mainFiles.find(f => f.content != null) || routeFiles.find(f => f.content != null) || routeFiles[0];
  const src = k => (files[k] && files[k].content != null ? files[k].content : null);
  const flows = Java.traceFlows({
    endpoint: src('endpoint'), endpointRows: endpointRowsOf(files.endpoint), api: src('api'), controller: src('controller'), command: src('command'), apiPath,
    handlerOf: listedHandlers(files.controller && files.controller.loc),
  });
  // A Controller method's @CommandHandler(command = "X") (or @MultipartHandler) names the row's Command class, pulled as
  // X.java: it replaces the calls found into the Command box's file.
  for (const r of flows.rows) {
    const h = r.commandHandler;
    const file = h && handlers[h.command];
    if (!file) continue;
    const classLine = file.content != null
      ? file.content.split(/\r?\n/).findIndex(l => new RegExp(`\\b(class|interface|record|enum)\\s+${h.command}\\b`).test(l)) + 1 || 1
      : 1;
    r.commandAuto = { ...file, handler: h, classLine };
    r.command = [];
    r.edges = r.edges.filter(e => e.to.layer !== 'command');
    r.edges.push({
      from: { layer: 'controller', name: h.method, declLine: h.declLine },
      to: { layer: 'command', name: h.command, declLine: `class-${h.command}`, label: h.command, refLine: classLine },
      kind: 'call',
      call: `@${h.kind}Handler(${h.kind === 'Command' ? 'command' : 'handler'} = "${h.name}"${h.validator ? `, validator = "${h.validator}"` : ''})`,
    });
  }
  // Each row's route: the <route> whose <from uri="…_name"/> or "direct:name" names its Endpoint method.
  // In every Route file; each route found remembers its file (its index in routeFiles).
  const multi = routeFiles.length > 1;
  const allOk = routeFiles.map((f, i) => ({ f, i })).filter(x => x.f.content != null);
  const routeOk = allOk.filter(x => x.f.key === 'route');
  let byName = false;
  if (routeOk.length) {
    for (const r of flows.rows) r.routes = [];
    for (const { f, i } of routeOk) {
      const sections = Java.findRouteSections(f.content, flows.rows.map(r => r.endpoint.name));
      for (const r of flows.rows) r.routes.push(...(sections[r.endpoint.name] || []).map(x => ({ ...x, file: multi ? i : undefined })));
    }
    // The same route in several releases (R1.1_submit…, R1.2_submit…): newest first, the latest marked.
    const pathOf = x => { const f = routeFiles[x.file != null ? x.file : routeOk[0].i]; return f.loc ? f.loc.path : ''; };
    // Files for a country (payment-id.xml): those for other countries than the API's are only for reference. The routes of each
    // country's files are sorted on their own, so each has its latest: the API's country, then the regional files.
    for (const r of flows.rows) {
      const { use, left, others } = Country.pickFiles(r.routes.map(x => ({ ...x, path: pathOf(x) })), x => x.path, apiCode(apiPath), countryCodes());
      const groups = new Map();
      for (const x of use) { const k = fileCountries(x.path).join(', '); groups.set(k, [...(groups.get(k) || []), x]); }
      r.routes = [...groups].flatMap(([country, list]) => Camel.sortByRelease(list).map(x => ({ ...x, country })));
      r.otherRoutes = left.map(x => x.path);
      r.othersOnly = others;
    }
    // An Endpoint File with routes for other countries only becomes a Reference File.
    const used = new Set(flows.rows.flatMap(r => r.routes.map(x => x.path)));
    const others = new Set(flows.rows.flatMap(r => r.otherRoutes));
    for (const { f } of routeOk) if (f.loc && others.has(f.loc.path) && !used.has(f.loc.path)) f.key = 'routeRef';
    byName = flows.rows.some(r => r.routes.length);
  }
  // Without any such route: the lines with a path matching the API (the same for every row), per file.
  const routeHits = {};
  if (routeOk.length && !byName) {
    for (const { f, i } of routeOk) routeHits[i] = Java.findRouteLines(f.content, apiPath, [flows.classes.endpoint]);
  }
  // For the process diagram, each matching route line comes with the lines after it (up to the
  // next match), which may name the Endpoint method it routes to.
  const routeLines = [];
  for (const { f, i } of routeOk.filter(x => routeHits[x.i])) {
    const lines = f.content.split(/\r?\n/);
    const hit = routeHits[i].lines;
    routeLines.push(...hit.map((n, k) => ({ n, file: multi ? i : undefined, text: lines.slice(n - 1, Math.min(n + 3, hit[k + 1] ? hit[k + 1] - 1 : n + 3)).join('\n') })));
  }
  const route = routeOk.length && !byName ? routeHits[routeOk[0].i] : null;  // for the notes
  // The country of each path, also looking at the other paths of the same Endpoint method.
  const codes = countryCodes();
  const everyPath = src('endpoint') != null ? Java.traceFlows({ endpoint: src('endpoint'), endpointRows: endpointRowsOf(files.endpoint) }).rows : [];
  const endpointAt = files.endpoint && files.endpoint.loc ? files.endpoint.loc.path : '';
  const countryOf = (r, path) => Country.ofEndpoint(apiPath, path, codes, everyPath.filter(x => r.endpoint && x.endpoint.declLine === r.endpoint.declLine).flatMap(x => x.paths), endpointAt);
  const apiCountry = flows.rows.length && apiPath ? countryOf(flows.rows[0], flows.rows[0].paths[0]) : undefined;
  showApiCountry(apiCountry);
  const graph = Diagram.flowGraph({ rows: flows.rows, apiPath, routeLines, country: apiCountry ? Country.label(apiCountry) : '' });
  view = { files, routeFiles, routeHits, routeTab: 0, flows, byName, graph, apiPath, code: apiCode(apiPath), selected: 0, panes: {}, whole: {} };
  // The repository traced and its bases. What the first defines comes first, so it is found before a base's.
  const traced = [files.endpoint, ...routeFiles].find(f => f && f.loc);
  view.family = traced ? familyFor(traced.loc) : [];
  // With an API for a country, its files before those for every country, and those for others last.
  const inCountry = f => Country.fileRank(f.loc ? f.loc.path : '', apiCode(apiPath), countryCodes());
  const inOrder = [...allOk].sort((a, b) => inCountry(a.f) - inCountry(b.f) || levelIn(view.family, a.f.loc) - levelIn(view.family, b.f.loc));
  view.baseRoutes = new Map();  // what the bases' routes define -> the base
  for (const b of view.family.slice(1).reverse()) {
    for (const ix of rmIndexes($('conn-url').value).filter(x => Family.sameRepo(x, b))) for (const r of ix.rows) for (const k of routeKeysOf(r, r.file)) view.baseRoutes.set(k, b.repo);
  }
  // For the Route flow: every <route> of every Route file, and the methods a bean step can lead to.
  view.camel = inOrder.flatMap(({ f, i }) => Camel.parseRoutes(f.content).map(route => ({ route, file: i, ref: f.key === 'routeRef' })));
  // Spring <bean id class> definitions in any Route or Reference File: bean names -> classes, whose
  // Java files (Processors) are pulled when the selected row's Route flow uses them.
  view.values = pulledValuesOf(allOk.map(x => x.f));
  view.beans = new Map();
  // Definitions of other profiles with another class are kept as alts.
  for (const b of Camel.resolveBeans(inOrder.flatMap(({ f, i }) => Camel.beanDefs(f.content).map(d => ({ ...d, file: i }))))) {
    if (!b.cls) continue;
    const first = view.beans.get(b.id);
    if (!first) view.beans.set(b.id, { ...b, alts: [] });
    else if (!Camel.profilesMeet(first.profile, b.profile) && ![first, ...first.alts].some(x => x.cls === b.cls)) first.alts.push(b);
  }
  view.procs = new Map();  // by project/repo/path: { cls, simple, path, def, methods, state, file? }
  view.rowProcs = [];      // the selected row's, one tab each in the Processor pane
  view.procTab = 0;
  view.templates = new Map();  // templates the routes use: { key, resource, name, state, file?, via }
  view.rowTemplates = [];      // the selected row's, one tab each in the Template pane
  view.templateTab = 0;
  view.linkable = [['controller', 'Controller'], ['api', 'API']].flatMap(([key, label]) =>
    (src(key) != null ? Java.findMethods(src(key)).map(m => ({ key, label, name: m.name, declLine: m.declLine })) : []));
  $('result').hidden = false;
  showEc(store.get('ecTab') || 'process');

  const none = '<span class="none">—</span>';
  const notPulled = '<span class="none">not pulled</span>';
  const names = list => list.map(m => `${esc(m.name)}()`).join(', ') || none;
  // How an API/Controller method was found: by the Endpoint method's name, or by following its calls.
  const by = (r, k) => (r.linkedBy && r.linkedBy[k] === 'name' ? ' <small>(same name)</small>' : '');
  const ofCountry = k => (files[k].loc && Country.ofFolder(files[k].loc.path, codes) ? ` ${folderTag(files[k].loc.path, apiCode(apiPath))}` : '');
  const match = r => (r.match ? `<span class="pill ${r.match}">${r.match === 'exact' ? 'Exact match' : 'Matches end of API'}</span>` : none);
  // The Command: the class named by the Controller's handler (with its validator), else the calls found.
  const commandCell = r => {
    if (r.commandAuto) {
      const h = r.commandAuto.handler;
      const v = h.validator ? `; validator <code>${esc(h.validator)}</code>` : '';
      return `<code>${esc(h.command)}</code>${r.commandAuto.error ? ` <span class="none">(${r.commandAuto.several ? 'several files' : 'not found'})</span>` : ''}${r.commandAuto.loc ? ` ${folderTag(r.commandAuto.loc.path, apiCode(apiPath))}`.trimEnd() : ''} <small>(@${h.kind}Handler${h.name === h.command ? '' : ` <code>${esc(h.name)}</code>`}${v})</small>`;
    }
    return src('command') != null ? names(r.command) : notPulled;
  };
  // A route id, with its file when there are several Route files.
  const fileName = f => (f.loc ? f.loc.path.split('/').pop() : f.url);
  const routeCell = x => `<code>${esc(x.id || `line ${x.start}`)}</code>${x.country ? ` ${fileCountryTag(x.path, apiCode(apiPath))}` : ''}${x.latest ? ` ${releaseTag(x)}` : ''}${x.file != null ? `<br><small>${esc(fileName(routeFiles[x.file]))}</small>` : ''}`;
  $('flow').querySelector('tbody').innerHTML = flows.rows.map((r, i) => `
    <tr data-row="${i}" tabindex="0">
      <td>${esc(r.methods.join(', ')) || none}</td>
      <td>${r.paths.map(p => `<code>${esc(p)}</code> ${countryTag(countryOf(r, p))}`).join('<br>') || none}</td>
      <td>${match(r)}</td>
      <td>${r.endpoint ? `${esc(r.endpoint.name)}()` : none}</td>
      <td>${src('route') != null ? (r.routes && r.routes.length ? r.routes.map(routeCell).join('<br>') : none) : notPulled}</td>
      <td>${src('api') != null ? names(r.api) + by(r, 'api') + ofCountry('api') : notPulled}</td>
      <td>${src('controller') != null ? names(r.controller) + by(r, 'controller') + ofCountry('controller') : notPulled}</td>
      <td>${commandCell(r)}</td>
    </tr>`).join('') ||
    `<tr><td colspan="8" class="none">${src('endpoint') == null ? 'The Endpoint file was not pulled.' : apiPath ? 'No Endpoint mapping matches this API.' : 'No mappings found in the Endpoint.'}</td></tr>`;

  const linked = flows.rows.filter(r => r.api.length || r.controller.length || r.command.length || r.commandAuto).length;
  $('flow-state').textContent = flows.rows.length ? `${flows.rows.length} row${flows.rows.length === 1 ? '' : 's'}, ${linked} linked past the Endpoint` : '';
  $('flow-state').className = 'state' + (linked ? ' ok' : '');
  const notes = [];
  if (!apiPath && src('endpoint') != null) notes.push('No API given: listing every mapping in the Endpoint.');
  if (apiPath && src('endpoint') != null && !flows.rows.length) notes.push('Showing the whole Endpoint file.');
  const called = [flows.classes.api, flows.classes.controller].filter(Boolean);
  if (called.length && flows.rows.length && !flows.rows.some(r => r.api.length || r.controller.length)) {
    notes.push(`No calls to ${called.join(' or ')} were found in the Endpoint methods.`);
  }
  if (flows.classes.command && flows.rows.length && !flows.rows.some(r => r.command.length || r.commandAuto)) {
    notes.push(`No calls to ${flows.classes.command} were found in the ${src('controller') != null ? 'Controller' : 'Endpoint'} methods.`);
  }
  const inFiles = mainFiles.length > 1 ? ` in ${routeOk.length} Route files${mainFiles[0].pattern ? ` matching ${mainFiles[0].pattern}` : ''}` : '';
  if (byName) {
    const left = flows.rows.flatMap(r => r.otherRoutes || []);
    const leftText = left.length ? ` As reference, for ${apiCode(apiPath) ? 'other countries' : 'a country'}: ${[...new Set(left)].map(p => `${p.split('/').pop()} (${fileCountries(p).join(', ')})`).join(', ')}.` : '';
    const othersText = flows.rows.some(r => r.othersOnly) ? ` ${othersOnlyText(apiCode(apiPath))}` : '';
    const missing = flows.rows.filter(r => !r.routes.length).map(r => `${r.endpoint.name}()`);
    notes.push(`Route: found by the Endpoint method name in <from uri="…_name"/> or "direct:name"${inFiles}.${missing.length ? ` No route for ${missing.join(', ')}.` : ''}${leftText}${othersText}`);
  } else if (route) {
    const n = Object.values(routeHits).reduce((sum, h) => sum + h.lines.length, 0);
    notes.push(!n ? `Route: no <from uri> is for ${flows.rows.map(r => `_${r.endpoint.name} or direct:${r.endpoint.name}`).join(' or ') || 'an Endpoint method name'}, and no line matches this API.`
      : `Route: ${n} line${n === 1 ? '' : 's'} ${route.how === 'path' ? 'with a path matching the API' : route.how === 'text' ? 'mentioning the API path' : `mentioning ${flows.classes.endpoint}`}${inFiles}.`);
  }
  $('flow-note').textContent = notes.join(' ');
  $('flow-note').hidden = !notes.length;

  // Each code pane goes in its slot in the sub-tabs (Route file, Processor, Endpoint, API, Controller, Command).
  for (const slot of document.querySelectorAll('#result .ec-slot')) slot.innerHTML = '';
  for (const key of FILE_ORDER) {
    if (!files[key] && !(key === 'command' && flows.rows.some(r => r.commandAuto)) && !((key === 'processor' || key === 'template') && view.camel.length)) continue;
    const pane = $('pane-template').content.firstElementChild.cloneNode(true);
    pane.dataset.pane = key;
    $('slot-' + key).append(pane);
    view.panes[key] = pane;
  }
  select(0);
}

// ---- eComm Trace results in sub-tabs: Process (Diagram, Flow), Route (Flow, File, Processor, Template),
// Endpoint, APIController (API, Controller, Command). The choices are remembered in this browser. ----

const EC_SUBS = { process: ['diagram', 'flow'], route: ['routeflow', 'routefile', 'processor', 'template'], endpoint: ['endpoint'], apictl: ['api', 'controller', 'command'] };
// Where each code pane is: [sub-tab, sub-sub-tab].
const PANE_TAB = { route: ['route', 'routefile'], processor: ['route', 'processor'], template: ['route', 'template'], endpoint: ['endpoint', 'endpoint'], api: ['apictl', 'api'], controller: ['apictl', 'controller'], command: ['apictl', 'command'] };

function showEc(sub, subsub, focus = false) {
  if (!EC_SUBS[sub]) sub = 'process';
  if (!EC_SUBS[sub].includes(subsub)) subsub = store.get('ecSub.' + sub) || EC_SUBS[sub][0];
  if (!EC_SUBS[sub].includes(subsub)) subsub = EC_SUBS[sub][0];
  for (const b of document.querySelectorAll('#ec-tabs [data-ec]')) {
    const on = b.dataset.ec === sub;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  for (const p of document.querySelectorAll('#result .ec-sub')) p.hidden = p.dataset.ec !== sub;
  const panel = $('ec-' + sub);
  for (const b of panel.querySelectorAll('[data-ecsub][role=tab]')) {
    const on = b.dataset.ecsub === subsub;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const p of panel.querySelectorAll('.ec-subsub')) p.hidden = p.dataset.ecsub !== subsub;
  store.set('ecTab', sub);
  store.set('ecSub.' + sub, subsub);
}

// Shows the tab that holds a code pane (for links that jump to code).
function revealPane(key) {
  const t = PANE_TAB[key];
  if (t) showEc(t[0], t[1]);
}

$('result').addEventListener('click', e => {
  const top = e.target.closest('#ec-tabs [data-ec]');
  if (top) { showEc(top.dataset.ec); return; }
  const sub = e.target.closest('.ec-sub [data-ecsub][role=tab]');
  if (sub) showEc(sub.closest('.ec-sub').dataset.ec, sub.dataset.ecsub);
});
// Arrow keys move along a tab bar, as in the main tabs.
$('result').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const tab = e.target.closest('[role=tab][data-ec], [role=tab][data-ecsub]');
  if (!tab) return;
  e.preventDefault();
  const step = e.key === 'ArrowRight' ? 1 : -1;
  if (tab.dataset.ec) {
    const keys = Object.keys(EC_SUBS);
    showEc(keys[(keys.indexOf(tab.dataset.ec) + step + keys.length) % keys.length], undefined, true);
  } else {
    const sub = tab.closest('.ec-sub').dataset.ec;
    const keys = EC_SUBS[sub];
    const next = keys[(keys.indexOf(tab.dataset.ecsub) + step + keys.length) % keys.length];
    showEc(sub, next);
    $('ec-' + sub).querySelector(`[data-ecsub="${next}"][role=tab]`).focus();
  }
});

function select(i) {
  if (!view) return;
  view.selected = i;
  view.whole = {};
  view.rfTab = 0;  // a new row starts on its first route
  view.routeForce = null;
  // The Route tab: the file of the row's first route, so of its latest release (else the first file with matching lines).
  if (view.routeFiles.length > 1) {
    const counts = view.routeFiles.map((f, k) => routeCount(k));
    const own = view.byName && view.flows.rows[i] ? view.flows.rows[i].routes : [];
    const first = own.length ? own[0].file : counts.findIndex(n => n > 0);
    view.routeTab = first >= 0 ? first : Math.max(0, view.routeFiles.findIndex(f => f.content != null));
  }
  view.procTab = 0;
  view.templateTab = 0;
  for (const tr of $('flow').querySelectorAll('tbody tr[data-row]')) tr.classList.toggle('sel', Number(tr.dataset.row) === i);
  drawRouteFlow();  // first: it finds the row's Processors for the Processor pane
  for (const key of Object.keys(view.panes)) drawPane(key);
  drawDiagram();
}

// The Processor of a bean definition: its Java file, worked out from the XML file that defines the
// bean (same module, project and repository) and pulled once. A file already pulled (e.g. the
// Controller) is linked to its own pane instead.
// A def from the Components index (def.component) already knows its Java file and repository.
function procFor(def, method) {
  const host = view.routeFiles[def.file];
  const simple = def.cls.split('.').pop().split('$')[0];
  const where = def.component ? { project: def.project, repo: def.repo, ref: host && host.loc && host.loc.project === def.project && host.loc.repo === def.repo ? host.loc.ref : '' } : host && host.loc ? host.loc : null;
  const path = def.component ? def.javaFile : host && host.loc ? Loc.javaPathFor(host.loc.path, def.cls) : null;
  const key = path ? `${where.project}/${where.repo}/${path}` : `class:${def.cls}`;
  let p = view.procs.get(key);
  if (!p) {
    p = { key, cls: def.cls, simple, path, def, methods: new Set(), state: path ? 'loading' : 'nopath' };
    const same = path && Object.entries(view.files).find(([, f]) => f && f.loc && f.loc.path === path && f.loc.repo === where.repo);
    if (same) { p.pane = same[0]; p.state = 'pane'; }
    view.procs.set(key, p);
    if (p.state === 'loading') loadProc(p, where);
  }
  p.methods.add(method || 'process');
  return p;
}

async function loadProc(p, loc) {
  const procs = view.procs;
  const conn = connection();
  const get = (path, at) => fetchFile({ key: 'processor', label: 'Processor', url: path }, { ...conn, project: at.project, repo: at.repo, branch: at.ref }, conn);
  // With a base, the class can be in the other repository, or in both (then the extending one's is used).
  const xml = view.routeFiles[p.def.file];
  let there = loc;
  if (view.family.length > 1 && !p.def.component && xml && xml.loc && view.family.some(r => Family.sameRepo(r, xml.loc))) {
    const home = view.family[0];
    const hit = (await familyFinder(view.family, conn, xml.loc)).find(Family.nameFrom(home, xml.loc, xml.loc.path), p.cls);
    if (!view || view.procs !== procs) return;
    if (hit && hit.path && hit.how !== 'name') {
      const w = Family.locate(hit.path, home);
      if (Family.sameRepo(w, loc) && w.path !== p.path) p.via = 'repo';
      there = { ...w, ref: Family.sameRepo(w, loc) ? loc.ref : '' };
      p.path = w.path;
    }
  }
  let res = await get(p.path, there);
  if (!view || view.procs !== procs) return;  // pulled again meanwhile
  let several = false;
  if (res.status === 404 && !p.def.component) {
    // Not in the XML's module: the class anywhere in that repository.
    const host = view.routeFiles[p.def.file];
    const found = (await classFinder(loc, conn)).find(host.loc.path, p.cls);
    if (!view || view.procs !== procs) return;
    if (found && found.path) {
      const again = await get(found.path, loc);
      if (!view || view.procs !== procs) return;
      if (!again.error) {
        res = again;
        p.path = found.path;
        p.via = found.how === 'name' ? 'name' : 'repo';
      }
    } else if (found) {
      several = true;
      res = { ...res, error: `${p.cls} is not in this repository, but ${found.several.length} classes are named ${p.simple}: ${found.several.join(', ')}.` };
    }
  }
  if (res.status === 404 && !p.def.component && !several) {
    // Else the Components index, which can be of another repository.
    const hit = searchComponents(p.def.file, rows => Java.findClass(rows, p.cls));
    if (hit && hit.several) {
      res = { ...res, error: `${res.error} The Components index has ${hit.several.length} classes named ${p.simple}: ${hit.several.map(r => r.file).join(', ')}.` };
    } else if (hit) {
      const there = { project: hit.project, repo: hit.repo, ref: hit.project === loc.project && hit.repo === loc.repo ? loc.ref : '' };
      const again = await get(hit.row.file, there);
      if (!view || view.procs !== procs) return;
      if (!again.error) {
        res = again;
        p.path = hit.row.file;
        p.via = hit.exact ? 'class' : 'name';
        p.list = hit.row.list;
      }
    }
  }
  p.file = res;
  p.state = res.error ? 'error' : 'ok';
  redrawFlowSoon('processor');
}
// Processor classes and templates arrive one by one: the Route flow (and their pane) is drawn again once for those that
// arrive together, not for each.
let flowRedraw = null;
const flowPanes = new Set();
function redrawFlowSoon(pane) {
  flowPanes.add(pane);
  if (flowRedraw) return;
  const drawn = view;
  flowRedraw = setTimeout(() => {
    flowRedraw = null;
    const panes = [...flowPanes];
    flowPanes.clear();
    if (view !== drawn || !view) return;
    drawRouteFlow();
    for (const k of panes) if (view.panes[k]) drawPane(k);
  }, 120);
}

// The template of a velocity: or freemarker: step, pulled once: found by its name in the XML file's module, then in the
// whole repository (and its family, see familyFor).
function templateFor({ scheme, resource }, file, line) {
  const { loc } = view.routeFiles[file];
  const key = `${loc ? `${Family.nameOf(loc)}/${loc.path}` : file}|${resource}`;
  if (!view.templates.has(key)) {
    const t = { key, scheme, resource, name: resource.split('/').pop(), from: { file, line }, state: loc ? 'loading' : 'error', error: loc ? '' : 'can\'t tell its repository', file: null, via: '' };
    view.templates.set(key, t);
    if (loc) loadTemplate(t, loc);
  }
  return view.templates.get(key);
}

async function loadTemplate(t, loc) {
  const { templates } = view;
  const conn = connection();
  const family = view.family.some(r => Family.sameRepo(r, loc)) ? view.family : [{ project: loc.project, repo: loc.repo }];
  const finder = await familyFinder(family, conn, loc);
  const { files, complete } = finder;
  // The index of the file names, made once per file list (not for every template).
  finder.templates = finder.templates || Loc.templateFinder(files);
  const hit = finder.templates(Family.nameFrom(family[0], loc, loc.path), t.resource);
  if (hit && hit.path) {
    const w = Family.locate(hit.path, family[0]);
    t.file = await fetchFile({ key: 'template', label: 'Template', url: w.path }, { ...conn, project: w.project, repo: w.repo, branch: Family.sameRepo(w, loc) ? loc.ref : '' }, conn);
    t.via = hit.how === 'name' ? 'name' : hit.how === 'repo' && Family.sameRepo(w, loc) ? 'repo' : '';
    t.others = hit.others.map(p => Family.locate(p, family[0]).path);
    t.error = t.file.error || '';
    t.versions = t.file.error ? [] : Template.serviceVersions(t.file.content, w.path);
  } else {
    t.error = hit ? `${hit.several.length} files are named ${t.name}, none in that folder: ${hit.several.map(p => Family.locate(p, family[0]).path).join(', ')}`
      : complete ? `no ${t.resource} in ${family.map(r => r.repo).join(' or ')}` : 'the file list of the repository could not be read completely';
  }
  t.state = t.error ? 'error' : 'ok';
  if (!view || view.templates !== templates) return;  // pulled again meanwhile
  redrawFlowSoon('template');
}
const templateTags = t => `${repoTag(t.file && t.file.loc)}${t.via === 'repo' ? ' <span class="rf-tag" title="In another module than the Route file">other module</span>' : t.via === 'name' ? ' <span class="rf-tag" title="Only the file name fits, the folder differs: check it is the right file">by name</span>' : ''}${t.versions && t.versions.length ? ` <span class="tpl-version" title="serviceVersionNumber in the template">service version ${versionHtml(t.versions)}</span>` : ''}`;

// The line of a Processor's class declaration (1 if not found).
function procClassLine(p) {
  if (!p.file || p.file.content == null) return 1;
  const rx = new RegExp(`\\b(class|interface|enum|record)\\s+${p.simple.replace(/\$/g, '\\$')}\\b`);
  return p.file.content.split(/\r?\n/).findIndex(l => rx.test(l)) + 1 || 1;
}

// A route's release (see Camel.sortByRelease); the latest of the row's routes stands out.
function releaseTag(x) {
  if (!x.release) return '';
  return x.latest
    ? `<span class="release latest" title="The highest release number of this row's routes, among the files for the same country">★ Latest ${esc(x.release)}</span>`
    : `<span class="release" title="Release number, from the route id, From URI, file or folder name">${esc(x.release)}</span>`;
}

// For a file of a base repository: its name.
function repoTag(loc) {
  return loc && view.family.slice(1).some(r => Family.sameRepo(r, loc)) ? ` <span class="rf-tag base" title="In the base repository ${esc(Family.nameOf(loc))}">${esc(loc.repo)}</span>` : '';
}
// For a route { id, from, file }: the base it comes from, or the base whose route it replaces.
function routeRepoTag(r) {
  const loc = view.routeFiles[r.file].loc;
  if (!loc || !Family.sameRepo(loc, view.family[0])) return repoTag(loc);
  const base = routeKeysOf(r, loc.path).map(k => view.baseRoutes.get(k)).find(Boolean);
  return base ? ` <span class="rf-tag" title="${esc(base)} has this route too: this one is used instead">overrides ${esc(base)}</span>` : '';
}

// The Route flow of the selected row: each of its routes step by step, with direct:/seda:/vm: calls
// followed into the routes they start (in any pulled Route file), and bean calls linked to methods.
function drawRouteFlow() {
  const row = view.flows.rows[view.selected];
  const starts = view.byName && row ? row.routes : [];
  const found = starts.map(x => {
    const c = view.camel.find(y => y.file === (x.file != null ? x.file : 0) && y.route.line === x.start);
    return c && { ...c, release: x.release, latest: x.latest, path: x.path };
  }).filter(Boolean);
  view.rowProcs = [];
  view.rowTemplates = [];
  $('route-flow-card').hidden = !found.length;
  if (!found.length) return;
  const multi = view.routeFiles.length > 1;
  const fileName = k => { const f = view.routeFiles[k]; return f.loc ? f.loc.path.split('/').pop() : f.url; };
  const at = (file, line) => `<a href="#" class="rf-line" data-file="${file}" data-line="${line}" title="Show in the Route pane">${multi ? `${esc(fileName(file))}:` : 'line '}${line}</a>`;
  const link = b => {
    const m = b && b.method && view.linkable.find(x => x.name === b.method);
    return m ? ` <a href="#" class="rf-link" data-pane="${m.key}" data-line="${m.declLine}">→ ${m.label} ${esc(m.name)}()</a>` : '';
  };
  let steps = 0, followed = 0, missing = 0;
  // Reference list: every route reference (direct:/seda:/vm: call) and bean once, with where it was found.
  const refs = new Map();
  const check = (s, hit) => {
    const uri = s.target.split('?')[0];
    if (!refs.has(uri) || (refs.get(uri).missing && hit)) refs.set(uri, { uri, from: s, hit, missing: !hit });
  };
  const how = h => [h.ref ? 'Reference Route' : '', h.by === 'id' ? 'by route id' : ''].filter(Boolean).join(', ');
  // A bean step (bean:x, <bean ref>, <process ref>, class:a.b.C): the class from <bean id="x" class>
  // in the pulled files, with a link to its Java file (the Processor pane, or the pane that has it).
  const beanHtml = s => {
    const r = Camel.beanRef(s);
    const methodLink = link(s.bean);
    if (!r) return methodLink;
    // No <bean id> in the pulled files: a @Component of that name from the Repository tab's Components index.
    let def = r.cls ? { id: r.cls, cls: r.cls, file: s.file, line: s.line } : view.beans.get(r.name) || componentDef(r.name, s.file, s.line);
    const uri = r.cls ? `class:${r.cls}` : `bean:${r.name}`;
    if (!def && methodLink) return methodLink;  // e.g. a Controller found by its method's name
    if (!def) def = classNameDef(r.name, s.file, s.line);  // last resort: a class of that name
    if (!def || def.several) {
      if (!refs.has(uri)) refs.set(uri, { uri, kind: 'bean', from: s, hit: null, missing: true, several: def && def.several });
      if (def) return ` <span class="rf-note bad">no &lt;bean id&gt; or @Component named ${esc(r.name)}, and ${def.several.length} classes fit the name: ${esc(def.several.join(', '))}</span>`;
      const ixs = componentIndexes(s.file);
      const hint = !ixs.length || ixs.some(x => !x.all) ? '; scan the repository in the Repository tab (Components) to search its classes' : ', nor a class of that name';
      return ` <span class="rf-note bad">no &lt;bean id="${esc(r.name)}" class="…"&gt; in the pulled files, nor a @Component of that name in the Components index${hint}</span>`;
    }
    // The same id in other profiles, with another class: each gets its link too.
    const profile = d => (d.profile ? ` <span class="rf-tag" title="Only with this Spring profile">profile ${esc(d.profile)}</span>` : '');
    const others = (def.alts || []).map(d => {
      const q = procFor(d, r.method);
      if (q.pane) return ` <a href="#" class="rf-link" data-pane="${q.pane}" data-line="1">→ ${esc(q.simple)}</a>${profile(d)}`;
      if (q.path && !view.rowProcs.includes(q)) view.rowProcs.push(q);
      return ` <a href="#" class="rf-proc" data-proc="${esc(q.key)}" title="${esc(q.cls)}">→ class ${esc(q.simple)}</a>${repoTag(q.file && q.file.loc)}${profile(d)}${q.state === 'error' ? ` <span class="rf-note bad">${esc(q.file.error)}</span>` : ''}`;
    }).join('');
    const p = procFor(def, r.method);
    if (!refs.has(uri) || refs.get(uri).missing) refs.set(uri, { uri, kind: 'bean', from: s, hit: { ...def, p }, missing: p.state === 'error' || p.state === 'nopath' });
    if (p.pane) return (methodLink || ` <a href="#" class="rf-link" data-pane="${p.pane}" data-line="1">→ ${esc(p.simple)}</a>`) + profile(def) + others;
    if (p.path && !view.rowProcs.includes(p)) view.rowProcs.push(p);
    const state = p.state === 'loading' ? pullingNote()
      : p.state === 'error' ? ` <span class="rf-note bad">${esc(p.file.error)}</span>`
      : p.state === 'nopath' ? ' <span class="rf-note bad">can\'t tell where its Java file is</span>' : '';
    return `${methodLink} <a href="#" class="rf-proc" data-proc="${esc(p.key)}" title="${esc(p.cls)}">→ class ${esc(p.simple)}</a>${repoTag(p.file && p.file.loc)}${p.path && Country.ofFolder(plainPath(p.path), countryCodes()) ? ` ${folderTag(plainPath(p.path), view.flowCountry)}` : ''}${def.byName || p.via === 'name' ? ' <span class="rf-tag" title="Matched by class name only: check it is the right class">by name</span>' : ''}${profile(def)}${state}${others}${logicHtml(p, r.method || 'process')}`;
  };
  // A velocity: or freemarker: step: a link to its template (the Template pane).
  const templateHtml = s => {
    const r = Camel.templateRef(s);
    if (!r) return '';
    if (r.dynamic) return ' <span class="rf-note">the template\'s name is filled in when the application runs</span>';
    const t = templateFor(r, s.file, s.line);
    const uri = `${r.scheme}:${r.resource}`;
    if (!refs.has(uri) || (refs.get(uri).missing && t.state !== 'error')) refs.set(uri, { uri, kind: 'template', from: s, hit: t, missing: t.state === 'error' });
    if (!view.rowTemplates.includes(t)) view.rowTemplates.push(t);
    return t.state === 'error' ? ` <span class="rf-note bad">template not found: ${esc(t.error)}</span>`
      : ` <a href="#" class="rf-tpl" data-tpl="${esc(t.key)}" title="${esc(t.file && t.file.loc ? t.file.loc.path : t.resource)}">→ template ${esc(t.name)}</a>${templateTags(t)}${t.state === 'loading' ? pullingNote() : ''}`;
  };
  const stepHtml = s => {
    steps++;
    let html = `<li><span class="rf-kind">${esc(s.kind)}</span>${s.target ? ` <code>${esc(s.target)}</code>` : ''}` +
      `${s.detail ? ` <span class="rf-detail">${esc(s.detail)}</span>` : ''} ${at(s.file, s.line)}${beanHtml(s)}${templateHtml(s)}`;
    if (s.property) html += propertyHtml(s);
    const { note, sub } = callHtml(s);
    html += note;
    if (s.children.length) html += `<ol>${s.children.map(stepHtml).join('')}</ol>`;
    return html + sub + '</li>';
  };
  // Where a call leads: note, next to it, and sub, the route it starts.
  const callHtml = s => {
    let note = '', sub = '';
    const unset = s.property && !s.property.calls.length;  // propertyHtml tells why
    if (s.missing) {
      missing += unset ? 0 : 1;
      check(s, null);
      if (!unset) note += ` <span class="rf-note bad">not found in the Route or Reference Route files</span>`;
    }
    if (s.loop) { check(s, s.loop); note += ` <span class="rf-note">back to route ${esc(s.loop.id)}, shown above</span>`; }
    if (s.again) { check(s, s.again); note += ` <span class="rf-note">route ${esc(s.again.id)}: see the same call above</span>`; }
    if (s.deep) note += ' <span class="rf-note">not followed further</span>';
    if (s.follow) {
      followed++;
      check(s, s.follow);
      const tag = how(s.follow);
      // Collapsible: Hide / Expand (remembered per route, by its file and line).
      const key = routeKey(s.follow);
      sub += `<details class="rf-sub${s.follow.ref ? ' rf-ref' : ''}" data-key="${esc(key)}"${shownRoutes.has(key) ? ' open' : ''}>` +
        `<summary class="rf-head">↳ route <code>${esc(s.follow.id || s.follow.from)}</code> ${at(s.follow.file, s.follow.line)}` +
        `${tag ? ` <span class="rf-tag">${esc(tag)}</span>` : ''}${routeRepoTag(s.follow)} ${view.routeFiles[s.follow.file].loc ? fileCountryTag(view.routeFiles[s.follow.file].loc.path, view.code) : ''} <span class="rf-toggle" aria-hidden="true"></span>` +
        ` <span class="rf-count">${s.follow.steps.length} step${s.follow.steps.length === 1 ? '' : 's'}</span></summary>` +
        `<ol>${s.follow.steps.map(stepHtml).join('')}</ol></details>`;
    }
    return { note, sub };
  };
  // <toD uri="direct:${exchangeProperty[X]}"/>: each value the file gives the property, with the route it leads to.
  const propertyHtml = s => {
    const p = s.property;
    const name = `<code>${esc(p.name)}</code>`;
    const other = p.others.length ? ` <span class="rf-note">${p.calls.length ? 'also ' : ''}set when the application runs: ${p.others.map(o => `${esc(o.text) || '(empty)'} ${at(s.file, o.line)}`).join(', ')}</span>` : '';
    if (!p.calls.length) {
      const hint = p.noIndex ? '; scan the repository in the Repository tab (Routes) to search its other files' : p.noValues ? '; click Map routes in the Repository tab again to search its other files' : ', nor in those of the Routes list';
      return ` <span class="rf-note bad">no &lt;setProperty name="${esc(p.name)}"&gt; with a fixed value in this file${hint}</span>${other}`;
    }
    // From other files: a link to the pulled one, else to Bitbucket.
    const wide = p.wide ? ` <span class="rf-note">not given a fixed value in this file; ${p.calls.length === 1 ? 'this value is' : `these ${p.calls.length} values are`} from other route files of the repository${p.foreign ? ', all for other countries' : ''}${p.left ? ` (${p.left} more for other countries only)` : ''}</span>` : '';
    const placeHtml = x => {
      const k = view.routeFiles.findIndex(f => f.loc && f.loc.path === x.file && Family.sameRepo(f.loc, x));
      if (k >= 0) return x.lines.map(l => at(k, l)).join(', ');
      const conn = connection();
      let url = '';
      try { url = Loc.resolveLocation(x.file, { ...conn, project: x.project, repo: x.repo }).browseUrl; } catch { /* no link */ }
      return x.lines.map(l => `<a href="${esc(url)}${Loc.isCloud(conn) ? '#lines-' : '#'}${l}" target="_blank" rel="noopener" title="${esc(x.file)} (in Bitbucket)">${esc(x.file.split('/').pop())}:${l}</a>`).join(', ') + ` ${fileCountryTag(x.file, view.code)}`;
    };
    return `${other}${wide}<ul class="rf-values">${p.calls.map(c => {
      const { note, sub } = callHtml({ ...c, file: s.file, line: s.line });
      return `<li>${name} = <code>${esc(c.value)}</code> <span class="rf-note">set at</span> ${c.places ? c.places.map(placeHtml).join(', ') : c.lines.map(l => at(s.file, l)).join(', ')}${note}${sub}</li>`;
    }).join('')}</ul>`;
  };
  const code = view.code;
  // Several routes for the row: a tab each (route id and file), one shown at a time.
  if (!(view.rfTab >= 0 && view.rfTab < found.length)) view.rfTab = 0;
  const tabs = found.length > 1
    ? `<div class="subtabs subsubtabs rf-tabs" role="tablist" aria-label="Routes of this row">${found.map(({ route, file, release, latest, path }, i) =>
      `<button type="button" class="subtab subsubtab rf-tab${latest ? ' latest' : ''}" role="tab" data-rf="${i}" aria-selected="${i === view.rfTab}" tabindex="${i === view.rfTab ? 0 : -1}">` +
      `<code>${esc(route.id || route.from)}</code> <small>${esc(fileName(file))}</small>${repoTag(view.routeFiles[file].loc)} ${fileCountryTag(path, code)} ${releaseTag({ release, latest })}</button>`).join('')}</div>`
    : '';
  $('route-flow').innerHTML = tabs + found.map(({ route, file, release, latest, path }, i) => {
    // Its calls go to the routes of the same country: the API's, else that of its file.
    const country = code || fileCountries(path)[0] || '';
    view.flowCountry = country;
    const pathOf = x => { const loc = view.routeFiles[x.file].loc; return loc ? loc.path : ''; };
    const flow = Camel.followRoutes(route, view.camel, file, undefined, x => Country.fileRank(pathOf(x), country, countryCodes()), name => propertyValuesFor(name, country, view.family, view.values));
    return `<div class="rf-route" data-rf="${i}"${found.length > 1 && i !== view.rfTab ? ' hidden' : ''}><div class="rf-head">route <code>${esc(route.id || route.from)}</code> ${at(file, route.line)}${routeRepoTag({ id: route.id, from: route.from, froms: Camel.fromUris(route), file })} ${fileCountryTag(path, code)} ${found.length > 1 ? releaseTag({ release, latest }) : ''}</div>` +
      `<ol>${(route.froms.length ? route.froms : [{ uri: route.from, line: route.fromLine }]).map(f => `<li><span class="rf-kind">from</span> <code>${esc(f.uri)}</code> ${at(file, f.line)}</li>`).join('')}${flow.steps.map(stepHtml).join('')}</ol></div>`;
  }).join('') + referenceCheck([...refs.values()], at, how) +
    (missing ? `<p class="note">Only routes in the pulled files are followed. ${view.routeFiles.some(f => f.key === 'routeRef')
      ? 'Add more base route files with a pattern in Reference File (e.g. <code>base*</code>).'
      : 'Put the base routes file in Reference File, or widen the Endpoint File pattern (e.g. <code>*</code>).'}</p>` : '');
  const bad = [...refs.values()].filter(r => r.missing).length;
  $('route-flow-state').textContent = `${steps} step${steps === 1 ? '' : 's'}${followed ? `, ${followed} route${followed === 1 ? '' : 's'} followed` : ''}` +
    (refs.size ? `, ${refs.size - bad} of ${refs.size} reference${refs.size === 1 ? '' : 's'} found` : '');
  $('route-flow-state').className = 'state' + (refs.size && !bad ? ' ok' : '');
  drawRouteFlowButtons();
}

// ---- Processor Logic: what a Processor's method does, read from its code by fixed rules (shared/logic.js) ----

// What the user hid (the rules of a method) and opened (those after the first ones), kept while the page is open.
const logicHidden = new Set();
const logicMore = new Set();
function logicHtml(p, method) {
  if (p.state !== 'ok') return '';
  if (!p.logic) p.logic = new Map();
  if (!p.logic.has(method)) {
    let found = null;
    try { found = Logic.processorLogic(p.file.content, method); } catch { /* code it cannot read: says so below */ }
    p.logic.set(method, found);
  }
  const l = p.logic.get(method);
  const title = `<span class="pl-title">Processor Logic</span> <code>${esc(l && l.method ? l.method : method)}()</code>`;
  if (!l || l.missing) return `<div class="pl">${title} <span class="rf-note">${l ? `there is no ${esc(method)}() in ${esc(p.simple)}${l.parent ? `: it may be in its parent class ${esc(l.parent)}` : ''}` : `${esc(p.simple)} cannot be read`}</span></div>`;
  const key = `${p.key} ${method}`;
  const line = r => `<a href="#" class="pl-line" data-logic="${esc(p.key)}" data-at="${r.line}" title="Show in the Processor pane">line ${r.line}</a>`;
  const item = (r, whole) => `<li class="pl-${r.kind}"><span${!whole && r.text !== r.full ? ` title="${esc(r.full)}"` : ''}>${esc(whole ? r.full : r.text)}</span> ${line(r)}</li>`;
  const first = l.rules.slice(0, Logic.MAX_RULES), rest = l.rules.slice(Logic.MAX_RULES);
  // Under "more": the other rules, after those above that were shortened, in full.
  const cut = first.filter(r => r.text !== r.full);
  const more = [rest.length ? `+ ${rest.length} more` : '', cut.length || l.summary !== l.full ? 'shortened text in full' : ''].filter(Boolean).join(', ');
  const from = l.from === 'comment' ? '<span class="rf-tag" title="The first sentence of the Javadoc: check that it still fits the code">from comment</span>'
    : '<span class="rf-tag" title="Made from the class name and the rules below: there is no Javadoc">from code</span>';
  return `<details class="pl" data-logic-key="${esc(key)}"${logicHidden.has(key) ? '' : ' open'}><summary>${title} <span class="pl-summary"${l.summary !== l.full ? ` title="${esc(l.full)}"` : ''}>${esc(l.summary)}</span> ${from} <span class="rf-toggle" aria-hidden="true"></span></summary>` +
    (l.note ? `<p class="rf-note">${esc(l.note)}</p>` : '') +
    (first.length ? `<ul>${first.map(r => item(r, false)).join('')}</ul>` : `<p class="rf-note">No rule recognised in ${esc(l.method)}(): read the code.</p>`) +
    (more ? `<details class="pl-more" data-more-key="${esc(key)}"${logicMore.has(key) ? ' open' : ''}><summary>${more}</summary>${l.summary !== l.full ? `<p>${esc(l.full)}</p>` : ''}<ul>${[...cut, ...rest].map(r => item(r, true)).join('')}</ul></details>` : '') +
    '</details>';
}
document.addEventListener('toggle', e => {
  const d = e.target.dataset || {};
  if (d.logicKey) { if (e.target.open) logicHidden.delete(d.logicKey); else logicHidden.add(d.logicKey); }
  if (d.moreKey) { if (e.target.open) logicMore.add(d.moreKey); else logicMore.delete(d.moreKey); }
}, true);
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-logic]');
  if (!a || !view) return;
  e.preventDefault();
  const i = view.rowProcs.findIndex(p => p.key === a.dataset.logic);
  if (i < 0) return;
  view.procTab = i;
  jumpTo('processor', Number(a.dataset.at));
});

// The reference check under the Route flow: each route reference, and the route it leads to (or not).
function referenceCheck(refs, at, how) {
  if (!refs.length) return '';
  const rows = refs.map(r => {
    const h = r.hit;
    let where;
    if (r.kind === 'template') {
      where = h.state === 'error' ? `<span class="rf-note bad">${esc(h.error)}</span>` : `template <a href="#" class="rf-tpl" data-tpl="${esc(h.key)}">${esc(h.file && h.file.loc ? h.file.loc.path : h.name)}</a>${templateTags(h)}`;
    } else if (r.kind === 'bean') {
      // The bean: its <bean> definition, its class, and whether the class's Java file was pulled.
      const p = h && h.p;
      const file = !p ? '' : p.state === 'ok' ? ` <span class="rf-tag">${esc(p.path.split('/').pop())}</span>${repoTag(p.file && p.file.loc)}`
        : p.state === 'loading' ? pullingNote()
        : p.state === 'pane' ? ` <span class="rf-tag">${esc(p.pane)}</span>`
        : p.state === 'error' ? ` <span class="rf-note bad">Java file not found: ${esc(p.path)}</span>`
        : ' <span class="rf-note bad">can\'t tell where its Java file is</span>';
      where = h ? `class <code>${esc(h.cls)}</code>${h.component ? ` <span class="rf-tag" title="From Repository › Components › ${esc(h.list)}">${h.byName ? 'by name' : '@' + esc(h.annotation)}</span>` : h.id !== h.cls ? ` (&lt;${h.via === 'alias' ? 'alias' : 'bean'}&gt; ${at(h.file, h.line)}${h.via === 'parent' ? `, class from parent <code>${esc(h.parent)}</code>` : ''})` : ''}${(h.alts || []).map(d => `; profile ${esc(d.profile)}: class <code>${esc(d.cls)}</code>`).join('')}${p.via ? ` <span class="rf-tag" title="Not in the module of the XML file: ${esc(p.path)}">${p.via === 'repo' ? 'other module' : p.via === 'name' ? 'by name' : 'from ' + esc(p.list)}</span>` : ''}${file}`
        : r.several ? `<span class="rf-note bad">${r.several.length} classes fit the name: ${esc(r.several.join(', '))}</span>`
        : '<span class="rf-note bad">no &lt;bean&gt; with this id in the pulled files, nor a @Component or class of that name</span>';
    } else {
      where = h ? `route <code>${esc(h.id || '')}</code> ${at(h.file, h.line)}${how(h) ? ` <span class="rf-tag">${esc(how(h))}</span>` : ''}${routeRepoTag(h)}` : '<span class="rf-note bad">not found</span>';
    }
    const ok = h && !r.missing;
    return `<tr class="${ok ? 'ok' : 'bad'}"><td>${ok ? '✓' : '✗'}</td><td><code>${esc(r.uri)}</code></td><td>${at(r.from.file, r.from.line)}</td><td>${where}</td></tr>`;
  });
  // Collapsible like the followed routes (hidden at first); the heading keeps the count in view.
  const found = refs.filter(r => r.hit && !r.missing).length;
  return `<details class="rf-check"${referenceOpen ? ' open' : ''}><summary class="rf-head">Reference ` +
    `<span class="rf-toggle" aria-hidden="true"></span> <span class="rf-found${found === refs.length ? ' ok' : ' bad'}">${found} of ${refs.length} found</span></summary>` +
    `<div class="table-wrap"><table><thead><tr><th></th><th>Reference</th><th>Called at</th><th>Found</th></tr></thead><tbody>${rows.join('')}</tbody></table></div></details>`;
}
let referenceOpen = false;  // the Reference list: hidden until the user expands it (kept while the page is open)

// Shows a line in a code pane (the whole file if the line is outside the found sections) and flashes it.
function jumpTo(key, line, file) {
  const pane = view.panes[key];
  if (!pane) return;
  revealPane(key);
  if (key === 'route' && file != null && view.routeFiles.length > 1) {
    view.routeTab = file;
    view.routeForce = file;  // shown even when "Hide files without a route" would hide it
  }
  view.whole[key] = false;
  const { ranges } = rowParts(key, view.flows.rows[view.selected]);
  if (ranges.length && !ranges.some(([s, e]) => s <= line && line <= e)) view.whole[key] = true;
  drawPane(key);
  pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const el = pane.querySelector(`.ln[data-n="${line}"]`);
  if (el) {
    pane.querySelector('.pane-code').scrollTop = el.offsetTop - 40;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1200);
  }
}
// A route's tab in Flow (several routes for the row): show that route.
function showRouteTab(i, focus = false) {
  view.rfTab = i;
  for (const t of $('route-flow').querySelectorAll('.rf-tab')) {
    const on = Number(t.dataset.rf) === i;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
  }
  for (const r of $('route-flow').querySelectorAll('.rf-route')) r.hidden = Number(r.dataset.rf) !== i;
}
$('route-flow').addEventListener('keydown', e => {
  const t = e.target.closest('.rf-tab');
  if (!t || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  const n = $('route-flow').querySelectorAll('.rf-tab').length;
  showRouteTab((Number(t.dataset.rf) + (e.key === 'ArrowRight' ? 1 : n - 1)) % n, true);
});

$('route-flow').addEventListener('click', e => {
  const rfTab = e.target.closest('.rf-tab');
  if (rfTab && view) { showRouteTab(Number(rfTab.dataset.rf)); return; }
  // → class X: its tab in the Processor pane, at the class declaration.
  const proc = e.target.closest('a.rf-proc');
  if (proc && view) {
    e.preventDefault();
    const i = view.rowProcs.findIndex(p => p.key === proc.dataset.proc);
    if (i < 0) return;
    view.procTab = i;
    jumpTo('processor', procClassLine(view.rowProcs[i]));
    return;
  }
  // → template x.vm: its tab in the Template pane.
  const tpl = e.target.closest('a.rf-tpl');
  if (tpl && view) {
    e.preventDefault();
    const i = view.rowTemplates.findIndex(t => t.key === tpl.dataset.tpl);
    if (i < 0) return;
    view.templateTab = i;
    const { versions } = view.rowTemplates[i];
    jumpTo('template', versions && versions.length ? versions[0].line : 1);
    return;
  }
  const a = e.target.closest('a[data-line]');
  if (!a || !view) return;
  e.preventDefault();  // also keeps a link in a route's heading from hiding/expanding it
  if (a.classList.contains('rf-link')) jumpTo(a.dataset.pane, Number(a.dataset.line));
  else jumpTo('route', Number(a.dataset.line), Number(a.dataset.file));
});

// Followed routes start hidden. The ones the user expanded (by file and line, as file names can
// repeat across rows) are kept while the page is open, so they stay open on other rows and after pulling again.
const shownRoutes = new Set();
const routeKey = r => `${view.routeFiles[r.file] ? (view.routeFiles[r.file].loc || {}).path || r.file : r.file}:${r.line}`;
// "toggle" doesn't bubble: listen while it goes down.
$('route-flow').addEventListener('toggle', e => {
  const d = e.target;
  if (d.matches && d.matches('details.rf-check')) { referenceOpen = d.open; drawRouteFlowButtons(); return; }
  if (!d.matches || !d.matches('details.rf-sub')) return;
  for (const same of $('route-flow').querySelectorAll(`details.rf-sub[data-key="${CSS.escape(d.dataset.key)}"]`)) {
    if (same.open !== d.open) same.open = d.open;  // the same route followed from elsewhere
  }
  if (d.open) shownRoutes.add(d.dataset.key); else shownRoutes.delete(d.dataset.key);
  drawRouteFlowButtons();
}, true);

// Expand all / Hide all, in the card's title: the followed routes and the Reference list.
function drawRouteFlowButtons() {
  const subs = [...$('route-flow').querySelectorAll('details.rf-sub, details.rf-check')];
  $('rf-expand-all').hidden = $('rf-hide-all').hidden = !subs.length;
  $('rf-expand-all').disabled = subs.every(d => d.open);
  $('rf-hide-all').disabled = subs.every(d => !d.open);
}
for (const [id, open] of [['rf-expand-all', true], ['rf-hide-all', false]]) {
  $(id).addEventListener('click', () => {
    for (const d of $('route-flow').querySelectorAll('details.rf-sub, details.rf-check')) d.open = open;
  });
}

// The process diagram, with the selected row's path highlighted.
function drawDiagram() {
  const { graph, flows, files } = view;
  if (!graph.nodes.length) {
    $('diagram').innerHTML = `<p class="diagram-empty">Nothing to draw: ${files.endpoint && files.endpoint.content != null
      ? (view.apiPath ? 'no Endpoint mapping matches this API.' : 'no mappings found in the Endpoint.') : 'the Endpoint file was not pulled.'}</p>`;
    $('diagram-state').textContent = '';
    return;
  }
  const mains = view.routeFiles.filter(f => f.key === 'route');
  const routeFile = mains.length > 1 ? `${mains[0].pattern} (${mains.length} files)`
    : files.route && files.route.loc ? files.route.loc.path.split('/').pop() : '';
  const lanes = {
    route: routeFile, endpoint: flows.classes.endpoint, api: flows.classes.api, controller: flows.classes.controller,
    // The Command classes named by @CommandHandler, else the Command box's class.
    command: [...new Set(flows.rows.filter(r => r.commandAuto).map(r => r.commandAuto.handler.command))].join(', ') || flows.classes.command,
  };
  $('diagram').innerHTML = Diagram.toSvg(graph, { lanes, selected: flows.rows.length > 1 ? view.selected : null });
  const row = flows.rows[view.selected];
  $('diagram-state').textContent = flows.rows.length > 1 && row
    ? `highlighted: ${row.methods.join(' ')} ${row.endpoint.name}() (select another row in Flow, or click a box)`
    : '';
}

// Clicking a box selects its row (unless it is already on the selected path) and shows its code.
function openNode(node) {
  const rows = node.dataset.rows.split(',').map(Number);
  if (!rows.includes(view.selected)) select(rows[0]);
  // A route box from one of several Route files opens that file's tab.
  jumpTo(node.dataset.pane, Number(node.dataset.line), node.dataset.file != null ? Number(node.dataset.file) : undefined);
}
$('diagram').addEventListener('click', e => {
  const node = e.target.closest('.dg-node[data-pane]');
  if (node && view) openNode(node);
});
$('diagram').addEventListener('keydown', e => {
  const node = e.target.closest('.dg-node[data-pane]');
  if (node && view && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openNode(node); }
});

// Merges [start, end] ranges that overlap or touch.
function mergeRanges(list) {
  const out = [];
  for (const [s, e] of list.sort((a, b) => a[0] - b[0])) {
    const prev = out[out.length - 1];
    if (prev && s <= prev[1] + 1) prev[1] = Math.max(prev[1], e);
    else out.push([s, e]);
  }
  return out;
}

// The line ranges and highlighted lines of a row in one pane.
function rowParts(key, row) {
  if (key === 'route') {
    // The row's own <route> section(s) in the file of the Route tab, marking the <route id> and <from uri> lines.
    if (view.byName) {
      const routes = routesInTab(row, view.routeTab);
      return { ranges: mergeRanges(routes.map(x => [x.start, x.end])), marks: routes.flatMap(x => [x.start, x.fromLine]) };
    }
    // Else the lines with a path matching the API, with two lines of context; the same for every row.
    const hits = view.routeHits[view.routeTab];
    const marks = hits ? hits.lines : [];
    const last = paneFile('route').content.split(/\r?\n/).length;
    return { ranges: mergeRanges(marks.map(n => [Math.max(1, n - 2), Math.min(last, n + 2)])), marks };
  }
  if (key === 'processor') {
    // The class declaration and the methods the routes call on it ('process' for a Processor).
    const p = view.rowProcs[view.procTab];
    if (!p || !p.file || p.file.content == null) return { ranges: [], marks: [] };
    const classLine = procClassLine(p);
    const ms = Java.findMethods(p.file.content).filter(m => p.methods.has(m.name));
    if (!ms.length) return { ranges: [], marks: [classLine] };
    return { ranges: mergeRanges([[classLine, classLine], ...ms.map(m => [m.startLine, m.endLine])]), marks: [classLine, ...ms.map(m => m.declLine)] };
  }
  if (key === 'template') {  // shown whole, with its serviceVersionNumber marked
    const t = view.rowTemplates[view.templateTab];
    return { ranges: [], marks: ((t && t.versions) || []).map(v => v.line) };
  }
  if (!row) return { ranges: [], marks: [] };
  // A Command named by @CommandHandler: the whole class, its declaration marked.
  if (key === 'command' && row.commandAuto) return { ranges: [], marks: [row.commandAuto.classLine] };
  const found = (key === 'endpoint' ? [row.endpoint] : row[key]).filter(Boolean);
  const ranges = [];
  for (const [s, e] of found.map(m => [m.startLine, m.endLine]).sort((a, b) => a[0] - b[0])) {
    const prev = ranges[ranges.length - 1];
    if (prev && s <= prev[1] + 1) prev[1] = Math.max(prev[1], e);
    else ranges.push([s, e]);
  }
  // Also mark the call lines: the Endpoint's calls onward, and the Command calls where they are.
  const marks = found.map(m => m.declLine)
    .concat(key === 'endpoint' ? row.callLines : [])
    .concat(key === row.commandFrom ? row.commandCallLines : [])
    .concat(key === 'controller' && row.commandAuto ? [row.commandAuto.handler.line] : []);
  return { ranges, marks };
}

// The file a pane shows for the selected row: the Command named by its @CommandHandler, if any.
function paneFile(key) {
  const row = view.flows.rows[view.selected];
  if (key === 'command' && row && row.commandAuto) return row.commandAuto;
  if (key === 'route' && view.routeFiles.length > 1) return view.routeFiles[view.routeTab];
  if (key === 'processor') {
    const p = view.rowProcs[view.procTab];
    return p && p.file ? { ...p.file, label: 'Processor' } : null;
  }
  if (key === 'template') return (view.rowTemplates[view.templateTab] || {}).file || null;
  return view.files[key];
}

// The tabs of the Processor pane, one per class the selected row's Route flow uses, and of the Template pane.
function drawProcTabs(pane, key) {
  const [items, current, data, label] = key === 'processor' ? [view.rowProcs, view.procTab, 'proc-tab', 'Processor classes'] : [view.rowTemplates, view.templateTab, 'tpl-tab', 'Templates'];
  let bar = pane.querySelector('.pane-tabs');
  if (items.length < 2) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'pane-tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', label);
    pane.querySelector('.pane-head').after(bar);
  }
  bar.innerHTML = items.map((p, k) => {
    const badge = p.state === 'error' ? '<span class="tab-count bad">!</span>' : p.state === 'loading' ? '<span class="tab-count zero">…</span>' : '';
    return `<button type="button" class="pane-tab" role="tab" data-${data}="${k}" aria-selected="${k === current}" title="${esc(p.cls || p.resource)}">${esc(p.simple || p.name)} ${badge}</button>`;
  }).join('');
}

// A row's routes in Route file number `tab` (all of them with a single Route file).
function routesInTab(row, tab) {
  const routes = row && row.routes ? row.routes : [];
  return view.routeFiles.length > 1 ? routes.filter(x => x.file === tab) : routes;
}

// What the selected row found in Route file number `tab`: its routes, else its matching lines.
function routeCount(tab) {
  if (view.byName) return routesInTab(view.flows.rows[view.selected], tab).length;
  return view.routeHits[tab] ? view.routeHits[tab].lines.length : 0;
}

// The Route pane's tabs, one per Route file, with what the selected row found in each.
function drawRouteTabs(pane) {
  let bar = pane.querySelector('.pane-tabs');
  if (view.routeFiles.length < 2) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'pane-tabs';
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', 'Route files');
    pane.querySelector('.pane-head').after(bar);
  }
  // "Hide files without a route": leaves out the files where the selected row found nothing
  // (files that failed to pull stay, so their error is seen). Remembered in this browser.
  const counts = view.routeFiles.map((f, k) => (f.content != null ? routeCount(k) : 0));
  const any = counts.some(n => n > 0);
  const hide = store.get('routeHideEmpty') !== 'no';
  const isRef = k => view.routeFiles[k].key === 'routeRef';  // Reference Route files always keep their tab
  const shown = k => !hide || !any || counts[k] > 0 || isRef(k) || view.routeFiles[k].error || k === view.routeForce;
  if (!shown(view.routeTab)) view.routeTab = counts.findIndex(n => n > 0);
  const hidden = view.routeFiles.filter((f, k) => !shown(k)).length;
  // Files in the order of the row's routes (newest release first), then the others.
  const own = view.byName && view.flows.rows[view.selected] ? view.flows.rows[view.selected].routes : [];
  const order = [...new Set([...own.map(x => x.file), ...view.routeFiles.keys()])];
  bar.innerHTML = order.map(k => {
    const f = view.routeFiles[k];
    if (!shown(k)) return '';
    const latest = own.find(x => x.file === k && x.latest);
    const n = counts[k];
    const badge = f.error ? '<span class="tab-count bad">!</span>'
      : isRef(k) ? '<span class="tab-count ref" title="Reference Route file">ref</span>'
      : `<span class="tab-count${n ? '' : ' zero'}">${n}</span>`;
    return `<button type="button" class="pane-tab${n || isRef(k) ? '' : ' empty'}" role="tab" data-file="${k}" aria-selected="${k === view.routeTab}"` +
      ` title="${esc(f.loc ? f.loc.path : f.url)}">${esc(f.loc ? f.loc.path.split('/').pop() : f.url)} ${badge}${repoTag(f.loc)}${f.loc && fileCountries(f.loc.path).length ? ` ${fileCountryTag(f.loc.path, view.code)}` : ''}${latest ? releaseTag(latest) : ''}</button>`;
  }).join('') +
    `<label class="tab-filter" title="Hide the Route files where this row has no route"><input type="checkbox" class="route-hide"${hide ? ' checked' : ''}>` +
    ` Hide files without a route${hidden ? ` (${hidden} hidden)` : !any ? ' (none has one)' : ''}</label>`;
}

function drawPane(key) {
  const f = paneFile(key);
  const pane = view.panes[key];
  const q = cls => pane.querySelector('.' + cls);
  const logic = q('pane-logic');
  logic.hidden = true;
  if (key === 'processor' || key === 'template') drawProcTabs(pane, key);
  if (!f && key === 'template') {
    const t = view.rowTemplates[view.templateTab];
    q('pane-label').textContent = 'Template';
    q('pane-file').textContent = t ? t.name : '—';
    q('pane-where').textContent = t ? t.resource : '';
    q('pane-msg').textContent = !t ? 'No step of this row\'s Route flow uses a template (<to uri="velocity:templates/….vm"/> or "freemarker:templates/….ftl").' : t.state === 'loading' ? `Pulling ${t.resource}…` : `Template not found: ${t.error}.`;
    q('pane-msg').className = 'pane-msg note' + (t && t.state === 'error' ? ' error' : '');
    q('pane-msg').hidden = false;
    q('pane-code').innerHTML = '';
    q('pane-open').hidden = q('pane-toggle').hidden = q('pane-copy').hidden = true;
    return;
  }
  if (!f) {
    // Only @CommandHandler Commands were pulled, and this row has none; or no Processor (yet).
    const p = key === 'processor' && view.rowProcs[view.procTab];
    q('pane-label').textContent = key === 'processor' ? 'Processor' : 'Command';
    q('pane-file').textContent = p ? `${p.simple}.java` : '—';
    q('pane-where').textContent = p ? p.path : '';
    q('pane-open').hidden = true;
    q('pane-msg').textContent = key !== 'processor' ? 'The Controller method of this row has no @CommandHandler.'
      : p ? `Pulling ${p.cls}…`
      : 'No step of this row\'s Route flow uses a bean whose class was found (a <bean id="…" class="…"> in the pulled files, or the Components index).';
    q('pane-msg').className = 'pane-msg note';
    q('pane-msg').hidden = false;
    q('pane-code').innerHTML = '';
    q('pane-toggle').hidden = true;
    q('pane-copy').hidden = true;
    return;
  }
  if (key === 'route') drawRouteTabs(pane);
  q('pane-label').textContent = f.label;
  q('pane-file').textContent = f.loc ? f.loc.path.split('/').pop() : f.url;
  q('pane-where').textContent = f.loc ? `${f.loc.project}/${f.loc.repo} · ${f.loc.path}` : '';
  q('pane-open').hidden = !f.loc;
  if (f.loc) q('pane-open').href = f.loc.browseUrl;
  const msg = q('pane-msg');

  if (f.error) {
    msg.textContent = f.error;
    msg.className = 'pane-msg note error';
    msg.hidden = false;
    q('pane-code').innerHTML = '';
    q('pane-toggle').hidden = true;
    q('pane-copy').hidden = true;
    return;
  }

  const row = view.flows.rows[view.selected];
  const { ranges, marks } = rowParts(key, row);
  const whole = view.whole[key] || !ranges.length;
  msg.className = 'pane-msg note';
  msg.textContent = key === 'command' && row && row.commandAuto
    ? `From @${row.commandAuto.handler.kind}Handler on ${row.commandAuto.handler.method}() in the Controller${row.commandAuto.handler.validator ? ` (validator ${row.commandAuto.handler.validator})` : ''}: the whole class.`
    : key === 'route' && f.key === 'routeRef' ? 'Reference Route file: the base routes that the routes call. Its routes are not matched to the Endpoint; see the reference check in Route flow.'
    : key === 'processor' ? procMessage(view.rowProcs[view.procTab], ranges.length)
    : key === 'template' ? templateMessage(view.rowTemplates[view.templateTab])
    : ranges.length ? ''
    : key === 'route' ? (view.byName && row
      ? `No <route>${view.routeFiles.length > 1 ? ' in this file' : ''} has a <from uri> with _${row.endpoint.name} or direct:${row.endpoint.name}: showing the whole file.`
      : `No line in ${view.routeFiles.length > 1 ? 'this' : 'the'} Route file matches this API: showing the whole file.`)
    : row ? `No ${f.label} method for this row: showing the whole file.` : '';
  msg.hidden = !msg.textContent;
  if (key === 'processor') {
    const p = view.rowProcs[view.procTab];
    logic.innerHTML = [...p.methods].map(m => logicHtml(p, m)).join('');
    logic.hidden = !logic.innerHTML;
  }

  const lines = f.content.split(/\r?\n/);
  const markSet = new Set(marks);
  const line = n => `<span class="ln${markSet.has(n) ? ' match' : ''}" data-n="${n}">${esc(lines[n - 1]) || ' '}</span>`;
  const range = (s, e) => Array.from({ length: e - s + 1 }, (_, i) => line(s + i)).join('');
  q('pane-code').innerHTML = whole ? range(1, lines.length) : ranges.map(([s, e]) => range(s, e)).join('<span class="gap">⋯</span>');
  q('pane-code').scrollTop = 0;
  q('pane-toggle').hidden = !ranges.length;
  q('pane-toggle').textContent = whole ? 'Show found section only' : 'Show whole file';
  q('pane-copy').hidden = false;
  // Scroll the whole file to the first highlighted line.
  if (whole && marks.length) {
    const el = q('pane-code').querySelector(`[data-n="${Math.min(...marks)}"]`);
    if (el) q('pane-code').scrollTop = el.offsetTop - 40;
  }
}

function templateMessage(t) {
  const { loc } = view.routeFiles[t.from.file];
  return `From ${t.scheme}:${t.resource} in ${loc.path.split('/').pop()}:${t.from.line}.` +
    (t.versions && t.versions.length ? ` serviceVersionNumber: ${t.versions.map(v => `${v.value || '(empty)'}${v.from ? ` (${v.from})` : ''}, line ${v.line}`).join('; ')}.` : ' No serviceVersionNumber in it.') +
    (t.via === 'name' ? ' Found by file name only: the folder differs, so check it is the right file.' : t.via === 'repo' ? ' It is in another module than that Route file.' : '') +
    (t.others && t.others.length ? ` Also: ${t.others.join(', ')}.` : '');
}

// Where a Processor came from: the <bean> that names its class, and which methods are shown.
function procMessage(p, found) {
  const host = view.routeFiles[p.def.file];
  const where = host && host.loc ? `${host.loc.path.split('/').pop()}:${p.def.line}` : `line ${p.def.line}`;
  const from = p.def.byName ? `By name only: no <bean id> or @Component is named "${p.def.id}" (used in ${where}), but this class fits the name`
    : p.def.component ? `From @${p.def.annotation} "${p.def.id}" (Repository › Components › ${p.def.list}), used in ${where}`
    : p.def.id !== p.cls ? `From <bean id="${p.def.id}"> in ${where}` : `Named in ${where}`;
  const methods = [...p.methods].map(m => `${m}()`).join(', ');
  const moved = p.via === 'repo' ? ' It is in another module than that XML file.'
    : p.via === 'name' ? ' Found by class name only: the package differs, so check it is the right class.'
    : p.via ? ` Not in that repository; found in Repository › Components › ${p.list}.` : '';
  return `${from}: class ${p.cls}.${moved} ${found ? `Showing the class line and ${methods}.` : `No ${methods} in it: showing the whole file.`}`;
}

// The text a pane shows: its found sections, or the whole file.
function shownText(key) {
  const f = paneFile(key);
  const { ranges } = rowParts(key, view.flows.rows[view.selected]);
  if (view.whole[key] || !ranges.length) return f.content;
  const lines = f.content.split(/\r?\n/);
  return ranges.map(([s, e]) => lines.slice(s - 1, e).join('\n')).join('\n\n');
}

$('flow').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-row]');
  if (tr) select(Number(tr.dataset.row));
});
$('flow').addEventListener('keydown', e => {
  const tr = e.target.closest('tr[data-row]');
  if (!tr) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(Number(tr.dataset.row)); }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
    if (next && next.dataset.row) { next.focus(); select(Number(next.dataset.row)); }
  }
});

$('result').addEventListener('click', async e => {
  const pane = e.target.closest('.pane');
  if (!pane || !view) return;
  const key = pane.dataset.pane;
  const tab = e.target.closest('.pane-tab');
  if (e.target.closest('.route-hide')) {
    store.set('routeHideEmpty', e.target.checked ? 'yes' : 'no');
    drawPane('route');
  } else if (tab && tab.dataset.procTab != null) {
    view.procTab = Number(tab.dataset.procTab);
    view.whole.processor = false;
    drawPane('processor');
  } else if (tab && tab.dataset.tplTab != null) {
    view.templateTab = Number(tab.dataset.tplTab);
    drawPane('template');
  } else if (tab) {
    view.routeTab = Number(tab.dataset.file);
    view.whole.route = false;
    drawPane('route');
  } else if (e.target.closest('.pane-toggle')) {
    const { ranges } = rowParts(key, view.flows.rows[view.selected]);
    view.whole[key] = !(view.whole[key] || !ranges.length);
    drawPane(key);
  } else if (e.target.closest('.pane-copy')) {
    try {
      await navigator.clipboard.writeText(shownText(key));
      setStatus(`${paneFile(key).label} copied.`);
    } catch {
      setStatus('Clipboard not available in this browser.', true);
    }
  }
});

// ---- Start-up ----

updateState();
// Fill any empty login fields from .env defaults, if the server has them.
fetch('/api/config').then(r => r.json()).then(c => {
  for (const [k, id] of Object.entries(CONN_FIELDS)) if (!$(id).value && c[k]) $(id).value = c[k];
  updateState();
  refreshAll();
}).catch(() => setConnStatus('Server not reachable. Is eComZline running?', true));

const savedList = store.json('pickList');
if (savedList && Array.isArray(savedList.entries) && savedList.entries.length) loadPickList(savedList);
else refreshAll();
