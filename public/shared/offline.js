// The offline copy: the Repository tab's pulled repositories in one JSON file (.ecomz.json), so the
// eComm Trace tab can work from it when Bitbucket is down. Pure functions; the page does the reading and the download.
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
  function fileName(repos, now = new Date()) {
    const names = [...new Set(repos.map(r => r.repo))];
    const what = names.length === 1 ? names[0].replace(/[^\w.-]+/g, '_') : `${names.length}-repositories`;
    const p = n => String(n).padStart(2, '0');
    return `eComZline-${what}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.ecomz.json`;
  }

  const api = { FORMAT, VERSION, CODE_FILE, key, build, parse, filesIn, namesInFolder, fileName };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.eComZOffline = api;
})();
