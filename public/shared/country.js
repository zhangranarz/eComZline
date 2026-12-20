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

  // The text of a tag for any of the above.
  function label(c) {
    const country = [c.code, c.name].filter(Boolean).join(' ');
    return c.scope === 'only' ? `${country} only` : c.scope === 'shared' ? (country ? `${country} · shared` : 'Shared') : c.scope === 'several' ? `${country} + ${c.others.join(', ')}` : country;
  }
  // What it means, in a sentence.
  function meaning(c) {
    const country = c.name || c.code;
    return {
      only: `${country} only: the code has a fixed /${(c.code || '').toLowerCase()}/ path.`,
      several: `Not for ${country} only: the same method also has a path for ${(c.others || []).join(', ')}.`,
      shared: `Shared: the code has {${c.variable}} there, the same code for every country.`,
      prefix: `The code's path starts after /${(c.code || '').toLowerCase()}/, so the code does not say whether it is for ${country} only.`,
    }[c.scope] || `The API path has /${(c.code || '').toLowerCase()}/. Find Endpoint or Pull shows whether the code is for ${country} only.`;
  }

  const api = { DEFAULT, nameOf, parseCodes, inApi, ofPath, ofMatch, label, meaning };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.eComZCountry = api;
})();
