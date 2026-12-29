// Repositories that extend others (spl-payments extends spl-core and spl-common): a family is such a repository
// and its bases, [{ project, repo }, …], in lookup order, the extending one first. What comes first wins.
// A file of the first is named by its path; one of a base by "@base/PROJECT/repo/path", so the files of a
// family can be looked up together. Pure functions, shared by the browser page and the Node tests.
(function () {
  'use strict';

  const MARK = '@base/';
  const sameRepo = (a, b) => !!a && !!b && a.project === b.project && a.repo === b.repo;
  const nameOf = r => `${r.project}/${r.repo}`;

  // "spl-core" (in the same project) or "PROJ/spl-core" -> { project, repo }; null when empty or not a name.
  function parseRepo(text, project) {
    const parts = String(text || '').trim().replace(/^\/+|\/+$/g, '').split(/\s*\/\s*/);
    if (!parts[0] || parts.length > 2) return null;
    return parts.length === 2 ? { project: parts[0], repo: parts[1] } : { project, repo: parts[0] };
  }

  // "spl-core, PROJ/spl-common" -> [{ project, repo }, …], in that order, without what is not a name or is there twice.
  function parseRepos(text, project) {
    const out = [];
    for (const part of String(text || '').split(',')) {
      const r = parseRepo(part, project);
      if (r && r.repo && !out.some(x => sameRepo(x, r))) out.push(r);
    }
    return out;
  }

  // The family of a repository, in lookup order. basesOf(repository): its bases in priority order (an array,
  // one repository, or null). Each base comes after every repository of the family that extends it, so a base
  // shared by two (a diamond) comes after both; otherwise a base and its own bases come before the next base
  // listed (as Python orders classes). A circle ends where it began.
  function familyOf(first, basesOf) {
    const listOf = r => { const b = basesOf(r); return (Array.isArray(b) ? b : b ? [b] : []).filter(x => x && x.repo); };
    const seen = [], repoOf = new Map(), basesBy = new Map(), onPath = new Set();
    (function visit(r) {
      const k = nameOf(r);
      seen.push(k);
      repoOf.set(k, { project: r.project, repo: r.repo });
      onPath.add(k);
      const out = [];
      for (const b of listOf(r)) {
        const bk = nameOf(b);
        if (onPath.has(bk) || out.includes(bk)) continue;  // back to one that extends it: a circle
        out.push(bk);
        if (!repoOf.has(bk)) visit(b);
      }
      basesBy.set(k, out);
      onPath.delete(k);
    })(first);
    // Each repository once all that extend it are placed; of those ready, the one met first.
    const waiting = new Map(seen.map(k => [k, 0]));
    for (const out of basesBy.values()) for (const b of out) waiting.set(b, waiting.get(b) + 1);
    const ready = new Set(seen.filter(k => !waiting.get(k)));
    const order = [];
    while (ready.size) {
      const k = seen.find(x => ready.has(x));
      ready.delete(k);
      order.push(repoOf.get(k));
      for (const b of basesBy.get(k)) { waiting.set(b, waiting.get(b) - 1); if (!waiting.get(b)) ready.add(b); }
    }
    return order;
  }

  // A file's name as seen from `home`, and back: { project, repo, path }.
  function nameFrom(home, where, path) {
    return sameRepo(home, where) ? path : `${MARK}${encodeURIComponent(where.project)}/${encodeURIComponent(where.repo)}/${path}`;
  }
  function locate(file, home) {
    if (!file.startsWith(MARK)) return { project: home.project, repo: home.repo, path: file };
    const [project, repo, ...path] = file.slice(MARK.length).split('/');
    return { project: decodeURIComponent(project), repo: decodeURIComponent(repo), path: path.join('/') };
  }

  // package/Class.java of a file of the application, or templates/x.vm (.ftl), whatever its module; '' for other files.
  const classPath = p => (/(?:^|\/)src\/main\/(?:java\/(?=.+\.java$)|resources\/(?=.+\.(?:vm|ftl)$))(.+)$/.exec(p) || [])[1] || '';

  // Every file of a family (lists: [{ project, repo, files }], the extending one first), without the
  // classes and templates of a base that are also in a repository before it.
  function mergeFiles(lists) {
    const out = [];
    const classes = new Set();
    for (const list of lists) {
      const own = [];
      for (const p of list.files) {
        const cls = classPath(p);
        if (cls && classes.has(cls)) continue;
        if (cls) own.push(cls);
        out.push(nameFrom(lists[0], list, p));
      }
      for (const c of own) classes.add(c);
    }
    return out;
  }

  // Rows of a list of the whole family, each with its level (0: the extending repository, 1: its base, …).
  // keysOf(row): what it defines; a row that defines something a lower level also does is overridden (true),
  // by: the level that wins; the winning row gets overrides: the levels it replaces. same(a, b): a further condition, if any.
  function markOverrides(rows, keysOf, same = () => true) {
    const byKey = new Map();
    for (const r of rows) {
      r.overridden = false;
      r.by = undefined;
      r.overrides = [];
      for (const k of keysOf(r)) byKey.set(k, [...(byKey.get(k) || []), r]);
    }
    for (const list of byKey.values()) {
      for (const r of list) {
        const winner = list.filter(x => x.level < r.level && same(x, r)).sort((a, b) => a.level - b.level)[0];
        if (!winner) continue;
        r.overridden = true;
        if (r.by === undefined || winner.level < r.by) r.by = winner.level;
        if (!winner.overrides.includes(r.level)) winner.overrides = [...winner.overrides, r.level].sort();
      }
    }
    return rows;
  }

  // What the rows of each list define.
  const routeKeys = r => [r.id && `id ${r.id}`, ...(r.froms && r.froms.length ? r.froms : [r.from]).filter(Boolean).map(u => `from ${u.split('?')[0]}`)].filter(Boolean);
  const endpointKeys = r => (r.methods || 'ANY').split(/,\s*/).map(m => `${m} ${r.path.replace(/\{[^}]*\}/g, '{}')}`);

  const api = { sameRepo, nameOf, parseRepo, parseRepos, familyOf, nameFrom, locate, mergeFiles, markOverrides, routeKeys, endpointKeys };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.eComZFamily = api;
})();
