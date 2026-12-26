// The offline copy: the Repository tab's pulled repositories, each in an Excel file (sheets per list, the
// code, and a hidden data sheet), so the eComm Trace tab can work from it when Bitbucket is down. The older JSON
// form (.ecomz.json, below) is still read. Pure functions; the page does the reading and the download.
//
// The file:
// { "format": "eComZline offline copy", "version": 1, "exported": "2026-12-26T10:00:00.000Z",
//   "bitbucket": "https://bitbucket.example.com",
//   "repositories": [ { "project": "PAY", "repo": "payment-api", "folders": [""], "base": "PAY/spl-core",
//       "pulled": "…", "files": ["src/…/A.java", …], "texts": { "src/…/A.java": "…" },
//       "lists": { "ep": { …the Endpoint list as saved… }, "rm": {…}, … } } ] }
// files: every file listed; texts: those that were read (or all code files, when chosen at export).
(function () {
  const FORMAT = 'eComZline offline copy';
  const VERSION = 1;
  // The files worth keeping the text of: code, configuration and templates.
  const CODE_FILE = /\.(java|xml|vm|ftl|properties|ya?ml|json|sql|xsd|wsdl|groovy|kt)$/i;

  const key = (project, repo) => `${String(project || '').toLowerCase()}/${String(repo || '').toLowerCase()}`;
  const plain = x => (x instanceof Map ? Object.fromEntries(x) : { ...(x || {}) });

  // One file from repositories { project, repo, folder, base, pulled, files, texts (Map or object), lists }:
  // the parts of the same repository (a folder pulled, then all of it) become one.
  function build({ bitbucket, repos }, now = new Date()) {
    const byKey = new Map();
    for (const r of repos) {
      const k = key(r.project, r.repo);
      const out = byKey.get(k) || { project: r.project, repo: r.repo, folders: [], base: '', pulled: '', files: [], texts: {}, lists: {} };
      if (!out.folders.includes(r.folder || '')) out.folders.push(r.folder || '');
      out.base = out.base || r.base || '';
      out.pulled = [out.pulled, r.pulled || ''].sort().pop();
      out.files = [...new Set([...out.files, ...(r.files || [])])];
      Object.assign(out.texts, plain(r.texts));
      Object.assign(out.lists, r.lists || {});
      byKey.set(k, out);
    }
    for (const r of byKey.values()) {
      if (r.folders.includes('')) r.folders = [''];
      r.files.sort();
    }
    return { format: FORMAT, version: VERSION, exported: now.toISOString(), bitbucket: bitbucket || '', repositories: [...byKey.values()] };
  }

  // A loaded file: { bitbucket, exported, repos: [{ project, repo, folders, base, pulled, files, texts: Map, lists }] }.
  // Throws an Error that says what is wrong.
  function parse(text) {
    let data;
    try {
      data = typeof text === 'string' ? JSON.parse(text) : text;
    } catch {
      throw new Error('This is not an offline copy: it is not JSON.');
    }
    if (!data || data.format !== FORMAT) throw new Error('This is not an eComZline offline copy (exported from Repository › Export).');
    if (!(data.version <= VERSION)) throw new Error(`This offline copy is of a newer eComZline (version ${data.version}); update eComZline.`);
    if (!Array.isArray(data.repositories)) throw new Error('This offline copy has no repositories.');
    const repos = data.repositories.filter(r => r && r.project && r.repo && Array.isArray(r.files)).map(r => ({
      project: String(r.project), repo: String(r.repo), folders: Array.isArray(r.folders) ? r.folders : [''], base: r.base || '', pulled: r.pulled || '',
      files: r.files.map(String),
      texts: new Map(Object.entries(r.texts || {}).filter(([, v]) => typeof v === 'string')),
      lists: r.lists && typeof r.lists === 'object' ? r.lists : {},
    }));
    if (!repos.length) throw new Error('This offline copy has no repositories.');
    return { bitbucket: String(data.bitbucket || ''), exported: data.exported || '', repos };
  }

  // The files under a folder ('' for all), as a file list of Bitbucket would give them.
  function filesIn(files, folder) {
    const f = String(folder || '').replace(/^\/+|\/+$/g, '');
    return f ? files.filter(p => p.startsWith(f + '/')) : files.slice();
  }

  // The names of the files right in a folder (not in its subfolders), as a folder listing would give them.
  function namesInFolder(files, folder) {
    const f = String(folder || '').replace(/^\/+|\/+$/g, '');
    return files.filter(p => p.slice(0, p.lastIndexOf('/') + 1) === (f ? f + '/' : '')).map(p => p.split('/').pop());
  }

  // The name of an exported file: eComZline-payment-api-20261226-1030.ecomz.json, or -3-repositories- for several.
  function fileName(repos, now = new Date(), ext = '.ecomz.json') {
    const names = [...new Set(repos.map(r => r.repo))];
    const what = names.length === 1 ? names[0].replace(/[^\w.-]+/g, '_') : `${names.length}-repositories`;
    const p = n => String(n).padStart(2, '0');
    return `eComZline-${what}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${ext}`;
  }

  // ---- One repository as an Excel workbook (Repository › Export) ----
  // Sheets: Summary, one per list (tables from the page), Code (each file's text; a long file over several rows) and a
  // hidden sheet with what the page needs to load it back (file list, the lists as saved).
  const DATA_SHEET = 'eComZline data';
  const CODE_SHEET = 'Code';
  const CHUNK = 30000;  // below Excel's 32,767 characters a cell
  const chunks = text => { const out = []; for (let i = 0; i < text.length; i += CHUNK) out.push(text.slice(i, i + CHUNK)); return out.length ? out : ['']; };

  // r: { project, repo, folders | folder, base, pulled, files, texts, lists }; tables: [{ name, about, rows (header first) }].
  function workbook({ bitbucket, repo: r, tables = [] }, now = new Date()) {
    const texts = [...(r.texts instanceof Map ? r.texts : new Map(Object.entries(r.texts || {})))].sort((a, b) => a[0].localeCompare(b[0]));
    const code = [['File path', 'Part', 'Lines', 'Text']];
    for (const [file, text] of texts) {
      const parts = chunks(text);
      parts.forEach((part, i) => code.push([file, parts.length > 1 ? `${i + 1} of ${parts.length}` : '', i ? '' : text.split('\n').length, part]));
    }
    const folders = r.folders || [r.folder || ''];
    const data = JSON.stringify({ format: FORMAT, version: VERSION, exported: now.toISOString(), bitbucket: bitbucket || '',
      repository: { project: r.project, repo: r.repo, folders, base: r.base || '', pulled: r.pulled || '', files: r.files || [], lists: r.lists || {} } });
    const summary = [
      ['eComZline export', ''],
      ['Repository', `${r.project}/${r.repo}`],
      ['Folder pulled', folders.map(f => f || '(all of it)').join(', ')],
      ['Base repository', r.base || ''],
      ['Bitbucket', bitbucket || ''],
      ['Pulled', r.pulled ? new Date(r.pulled).toLocaleString() : ''],
      ['Exported', now.toLocaleString()],
      ['Files', (r.files || []).length],
      ['Files with their text (sheet Code)', texts.length],
      [],
      ['Sheet', 'Rows', 'What it is'],
      ...tables.map(t => [t.name, Math.max(0, t.rows.length - 1), t.about || '']),
      [CODE_SHEET, texts.length, 'The text of each file read, for eComm Trace without Bitbucket. A file longer than 30,000 characters takes several rows (Part).'],
      [],
      ['Offline use', 'Load this file in eComZline › Settings › Offline copy when Bitbucket is down (several files at once for a repository and its base). Keep it as safe as a checkout of the repository.'],
    ];
    return [
      { name: 'Summary', rows: summary, header: false, widths: [34, 24, 100] },
      ...tables.map(t => ({ name: t.name, rows: t.rows })),
      { name: CODE_SHEET, rows: code, widths: [70, 9, 7, 100] },
      { name: DATA_SHEET, rows: chunks(data).map(c => [c]), header: false, hidden: true },
    ];
  }

  // The sheets of a workbook made by workbook() ([{ name, rows }]) as the JSON form, for parse.
  function fromSheets(sheets) {
    const find = name => sheets.find(s => s.name === name);
    const dataSheet = find(DATA_SHEET);
    if (!dataSheet) throw new Error('This Excel file is not an eComZline export (Repository › Export): it has no eComZline data sheet.');
    let data;
    try {
      data = JSON.parse(dataSheet.rows.map(row => row[0] || '').join(''));
    } catch {
      throw new Error('The eComZline data sheet of this Excel file is damaged: export it again.');
    }
    const texts = {};
    const codeRows = (find(CODE_SHEET) || { rows: [] }).rows.slice(1);
    for (const [file, , , text] of codeRows) if (file) texts[file] = (texts[file] || '') + (text || '');
    return { format: data.format, version: data.version, exported: data.exported, bitbucket: data.bitbucket,
      repositories: data.repository ? [{ ...data.repository, texts }] : [] };
  }

  const api = { FORMAT, VERSION, CODE_FILE, DATA_SHEET, CODE_SHEET, key, build, parse, filesIn, namesInFolder, fileName, workbook, fromSheets };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.eComZOffline = api;
})();
