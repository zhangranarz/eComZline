// The country an API path is for: a whole part of it that is a country code (/spl/sg/payment), and whether the
// code behind it is for that country only (a fixed /sg/) or for all of them (/{country}/).
// Pure functions, shared by the browser page and the Node tests.
(function () {
  'use strict';

  const DEFAULT = 'sg=Singapore, vn=Vietnam, my=Malaysia, id=Indonesia, th=Thailand';
  const names = typeof Intl === 'object' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;

  // 'SG' -> 'Singapore'; '' for a code that is no country.
  function nameOf(code) {
    try { const n = names.of(code); return n && n !== code ? n : ''; } catch { return ''; }
  }

  // A list typed by the user, "sg=Singapore, vn=Vietnam" or just "sg, vn" (the usual name is used):
  // { codes: Map of 'SG' -> 'Singapore', bad: [what has no two-letter code] }.
  function parseCodes(text) {
    const codes = new Map(), bad = [];
    for (const entry of String(text || '').split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)) {
      const named = /^([^=]*)=(.*)$/.exec(entry);
      for (const [raw, name] of named ? [[named[1], named[2].trim()]] : entry.split(/\s+/).map(x => [x, ''])) {
        const code = raw.trim().replace(/^\/+|\/+$/g, '').toUpperCase();
        if (/^[A-Z]{2}$/.test(code)) codes.set(code, name || nameOf(code));
        else bad.push(raw.trim() || entry);
      }
    }
    return { codes, bad };
  }

  const segments = path => String(path || '').trim().replace(/^https?:\/\/[^/?#]*/i, '').split(/[?#]/)[0].split('/').filter(Boolean);
  const variable = seg => (/^\{\s*([^:}]+?)\s*(?::.*)?\}$/.exec(seg) || [])[1] || '';
  const countryVariable = name => /country|ctry|region|market|nation/i.test(name) || /^cc$/i.test(name);
  const codeOf = (seg, codes) => (codes.has(seg.toUpperCase()) ? seg.toUpperCase() : '');

  // The country in an API path as typed: { code, name } or null.
  function inApi(api, codes) {
    const code = segments(api).map(s => codeOf(s, codes)).find(Boolean);
    return code ? { code, name: codes.get(code) } : null;
  }

  // A path in the code: { scope: 'only', code, name } with a fixed country, { scope: 'shared', variable } with a
  // country variable, or null.
  function ofPath(path, codes) {
    if (!codes.size) return null;  // turned off
    const fixed = inApi(path, codes);
    if (fixed) return { scope: 'only', ...fixed };
    const v = segments(path).map(variable).find(countryVariable);
    return v ? { scope: 'shared', variable: v } : null;
  }

  // The country of an API, as the code path that matches it (or the end of it) has it: { scope, code, name, … } or null.
  //   'only':    the path has the country as fixed text
  //   'several': the same, but the same method also has paths for other countries (others: their codes)
  //   'shared':  the path has a variable there (variable: its name)
  //   'prefix':  the country is in the part before the code's path, so the code does not say
  // paths: all paths of the same method. An API without a country: what the path itself says (ofPath).
  function ofMatch(api, path, codes, paths = []) {
    const severalOr = only => {
      const others = [...new Set(paths.map(p => inApi(p, codes)).filter(c => c && c.code !== only.code).map(c => c.code))];
      return others.length ? { ...only, scope: 'several', others } : only;
    };
    const a = segments(api), p = segments(path);
    const found = [];
    a.forEach((seg, i) => {
      const code = codeOf(seg, codes);
      if (!code) return;
      const at = p[i - (a.length - p.length)];
      const c = { code, name: codes.get(code) };
      if (at == null) found.push({ scope: 'prefix', ...c });
      else if (!variable(at)) found.push({ scope: 'only', ...c });
      else if (!/id$/i.test(variable(at))) found.push({ scope: 'shared', ...c, variable: variable(at) });  // {accountId}: a value that looks like a country
    });
    const best = found.find(f => f.scope !== 'shared' || countryVariable(f.variable)) || found[0];
    if (best) return best.scope === 'only' ? severalOr(best) : best;
    if (a.some(s => codeOf(s, codes))) return null;
    const own = ofPath(path, codes);
    return own && own.scope === 'only' ? severalOr(own) : own;
  }

  // A folder named after a country, by its code or its name (sg, singapore, hong-kong): the code, or ''.
  function folderCode(folder, codes) {
    const plain = x => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    return codeOf(folder, codes) || ([...codes].find(([, name]) => name && plain(name) === plain(folder)) || [])[0] || '';
  }

  // The country an Endpoint file is for, by its path: the nearest folder named after one
  // (com/acme/endpoint/sg/PaymentEndpoint.java): { code, name, folder } or null.
  function ofFolder(path, codes) {
    const folder = String(path || '').split('/').slice(0, -1).reverse().find(f => folderCode(f, codes));
    const code = folder && folderCode(folder, codes);
    return code ? { code, name: codes.get(code), folder } : null;
  }

  // ofMatch, also looking at the path of the Endpoint file:
  //   'file':     the API's path has no country of its own, or the same: the file is for that country only
  //   'mismatch': the file is for another country (file: { code, name, folder }) than the API
  // A fixed country in the code's path says more than the folder.
  function ofEndpoint(api, path, codes, paths, file) {
    const c = ofMatch(api, path, codes, paths);
    const f = ofFolder(file, codes);
    if (!f || (c && (c.scope === 'only' || c.scope === 'several'))) return c;
    return c && c.code && c.code !== f.code ? { scope: 'mismatch', code: c.code, name: c.name, file: f } : { scope: 'file', ...f };
  }

  // The countries a route file is for, by its name: payment-id-v2.xml -> ['ID'], payment-sg-my.xml -> ['SG', 'MY'];
  // else by the nearest folder under resources that is a code (resources/routes/id/payment.xml). [] for every country.
  function ofFile(path, codes) {
    const folders = String(path || '').split('/');
    const name = folders.pop().replace(/\.[A-Za-z]+$/, '');
    const inName = [...new Set(name.split(/[^A-Za-z0-9]+/).map(t => codeOf(t, codes)).filter(Boolean))];
    const folder = folders.slice(folders.lastIndexOf('resources') + 1 || folders.length).reverse().map(f => folderCode(f, codes)).find(Boolean);
    return inName.length ? inName : folder ? [folder] : [];
  }

  // How well a file suits an API of a country: 0 made for it, 1 regional (no country in its name), 2 for others only.
  // code '': a regional API, 0 for regional files and 2 for those of a country; null: no API, 0 for all.
  function fileRank(path, code, codes) {
    if (code == null) return 0;
    const own = ofFile(path, codes);
    if (!code) return own.length ? 2 : 0;
    return own.includes(code) ? 0 : own.length ? 2 : 1;
  }

  // The same for a Java file, by its folders (ofFolder).
  function folderRank(path, code, codes) {
    if (code == null) return 0;
    const own = (ofFolder(path, codes) || {}).code;
    return !own ? (code ? 1 : 0) : own === code ? 0 : 2;
  }

  // A class name's word (sgpayment) without the country of its file at the start or the end: payment.
  function plainWord(word, path, codes) {
    const c = ofFolder(path, codes);
    for (const x of c ? [c.name, c.code].map(n => String(n || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean) : []) {
      if (word.length > x.length && word.startsWith(x)) return word.slice(x.length);
      if (word.length > x.length && word.endsWith(x)) return word.slice(0, -x.length);
    }
    return word;
  }

  // The items (routes) of a country, by their file (pathOf): those of its own files, then the regional ones, each in the order
  // given. left: those for other countries only (reference); with nothing else, they are used after all (others: true).
  function pickFiles(items, pathOf, code, codes) {
    const by = [0, 1, 2].map(n => items.filter(x => fileRank(pathOf(x), code, codes) === n));
    const use = [...by[0], ...by[1]];
    return use.length || !by[2].length ? { use, left: by[2], others: false } : { use: by[2], left: [], others: true };
  }

  // The text of a tag for any of the above.
  function label(c) {
    const country = [c.code, c.name].filter(Boolean).join(' ');
    return c.scope === 'only' || c.scope === 'file' ? `${country} only` : c.scope === 'shared' ? (country ? `${country} · shared` : 'Shared') : c.scope === 'several' ? `${country} + ${c.others.join(', ')}` : country;
  }
  // What it means, in a sentence.
  function meaning(c) {
    const country = c.name || c.code;
    return {
      only: `${country} only: the code has a fixed /${(c.code || '').toLowerCase()}/ path.`,
      several: `Not for ${country} only: the same method also has a path for ${(c.others || []).join(', ')}.`,
      shared: `Shared: the code has {${c.variable}} there, so one Endpoint serves every country; its route files can still differ.`,
      file: `${country} only: the Endpoint file is in the folder "${c.folder}".`,
      mismatch: c.file && `The Endpoint file is for ${c.file.name || c.file.code}, not ${country}: it is in the folder "${c.file.folder}".`,
      prefix: `The code's path starts after /${(c.code || '').toLowerCase()}/, so the code does not say whether it is for ${country} only.`,
    }[c.scope] || `The API path has /${(c.code || '').toLowerCase()}/. Find Endpoint or Pull shows whether the code is for ${country} only.`;
  }

  const api = { DEFAULT, nameOf, parseCodes, inApi, ofPath, ofMatch, ofFolder, ofEndpoint, ofFile, fileRank, folderRank, plainWord, pickFiles, label, meaning };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.eComZCountry = api;
})();
