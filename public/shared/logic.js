// "Processor Logic": what a Java method does, as a one-line summary and a list of rules ("If amount > DAILY_LIMIT → throws
// LimitExceededException"), worked out from its code by fixed patterns. It reports what the code does, not why, and reads
// only this file: a call to another class is named, not followed. Shared by the browser page and the Node tests.
(function () {
'use strict';

const Java = typeof module === 'object' && module.exports ? require('./java') : window.eComZJava;

const MAX_SUMMARY = 120, MAX_RULE = 100, MAX_RULES = 5;

// Classes and methods whose calls say nothing about the rules.
const PLAIN_TYPES = /^(?:String|StringBuilder|Objects?|Optional|Math|Boolean|Integer|Long|Double|Float|Short|Byte|Character|BigDecimal|BigInteger|Collections?|Collectors|Arrays|List|Map|Set|Stream|LocalDate|LocalDateTime|LocalTime|ZonedDateTime|OffsetDateTime|Instant|Duration|ChronoUnit|DateTimeFormatter|ZoneId|Date|Calendar|UUID|System|Thread|TimeUnit|Pattern|LoggerFactory|LogFactory|MDC|\w*(?:String|Collection|Object|Map|Array|Number|Boolean|List)Utils|Strings|Lists|Maps|Sets)$/;
const PLAIN_CALLS = /^(?:of|valueOf|builder|from|getInstance|values|name|toString|equals|hashCode|getClass)$/;
const DATA_FIELDS = /^(?:Map|HashMap|ConcurrentHashMap|ConcurrentMap|List|ArrayList|Set|HashSet|Collection|String|int|long|boolean|double|Integer|Long|Boolean|BigDecimal|Pattern|DateTimeFormatter|SimpleDateFormat|Logger|Log)\b/;
const isLogger = name => /^(?:log|logger|\w+Logger)$/i.test(name);

const lowerFirst = s => s.charAt(0).toLowerCase() + s.slice(1);
const upperFirst = s => s.charAt(0).toUpperCase() + s.slice(1);

// Text shortened to max characters, at a space when there is one near the end.
function clip(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.7 ? cut.slice(0, space) : cut).replace(/[\s,;:(→]+$/, '') + '…';
}

// ---- Reading: positions, strings and statements ----

// The index just after the string or character literal at i.
function afterString(s, i) {
  const q = s[i];
  if (s.startsWith('"""', i)) { const end = s.indexOf('"""', i + 3); return end < 0 ? s.length : end + 3; }
  for (i++; i < s.length && s[i] !== q && s[i] !== '\n'; i++) if (s[i] === '\\') i++;
  return i + 1;
}
// The index of the bracket that closes the one at i.
function closing(s, i) {
  let depth = 0;
  while (i >= 0 && i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'") { i = afterString(s, i); continue; }
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c) && --depth === 0) return i;
    i++;
  }
  return s.length;
}
// The first index from i where test(index) holds outside brackets and strings, or end.
function scanTo(s, i, end, test) {
  while (i < end) {
    if (test(i)) return i;
    if (s[i] === '"' || s[i] === "'") i = afterString(s, i);
    else if ('({['.includes(s[i])) i = closing(s, i) + 1;
    else i++;
  }
  return end;
}
// Splits at an operator (one or more characters) outside brackets and strings.
function splitOn(s, op) {
  const out = [];
  let from = 0;
  while (from <= s.length) {
    const at = scanTo(s, from, s.length, i => s.startsWith(op, i));
    out.push(s.slice(from, at).trim());
    if (at >= s.length) break;
    from = at + op.length;
  }
  return out;
}

// The statements between two offsets: { kind: 'if', cond, then, else } | 'loop' (isFor, head, body) | 'try' (body, catches:
// [{ type, body }]) | 'switch' (expr, cases: [{ labels, body }], null for default) | 'plain' (text), each with at, its offset.
function statements(code, from, to) {
  const out = [];
  let i = from;
  const space = () => { while (i < to && /[\s;]/.test(code[i])) i++; };
  const word = w => code.startsWith(w, i) && !/[\w$]/.test(code[i + w.length] || '');
  const parens = () => {  // the text in the next ( ), and on after it
    const open = code.indexOf('(', i);
    const close = closing(code, open);
    i = close + 1;
    return code.slice(open + 1, close).trim();
  };
  const body = () => {  // a block, or the one statement there
    while (i < to && /\s/.test(code[i])) i++;
    if (i >= to) return [];
    if (code[i] === ';') { i++; return []; }
    if (code[i] === '{') { const end = closing(code, i); const list = statements(code, i + 1, end); i = end + 1; return list; }
    return one();
  };
  const readSwitch = at => {
    const expr = parens();
    while (i < to && /\s/.test(code[i])) i++;
    const end = closing(code, i);
    const cases = [];
    i++;
    while (i < end) {
      while (i < end && /[\s;]/.test(code[i])) i++;
      if (i >= end) break;
      const start = i;
      const stop = scanTo(code, i, end, k => code.startsWith('->', k) || (code[k] === ':' && code[k + 1] !== ':' && code[k - 1] !== ':'));
      const m = /^(?:case\b([\s\S]*)|default\s*)$/.exec(code.slice(i, stop));
      if (!m) break;
      const labels = m[1] == null ? [null] : splitOn(m[1].trim(), ',');
      const arrow = code[stop] === '-';
      i = stop + (arrow ? 2 : 1);
      if (arrow) { cases.push({ at: start, labels, body: body() }); continue; }
      const next = scanTo(code, i, end, k => /^(?:case\b|default\s*:)/.test(code.slice(k, k + 12)) && !/[\w$.]/.test(code[k - 1]));
      const list = statements(code, i, next);
      i = next;
      const last = cases[cases.length - 1];
      if (last && !last.body.length) { last.labels.push(...labels); last.body = list; } else cases.push({ at: start, labels, body: list });
    }
    i = end + 1;
    return [{ kind: 'switch', at, expr, cases }];
  };
  const one = () => {
    const at = i;
    if (word('if')) {
      const cond = parens();
      const then = body();
      const back = i;
      space();
      let other = null;
      if (word('else')) { i += 4; other = body(); } else i = back;
      return [{ kind: 'if', at, cond, then, else: other }];
    }
    if (word('for') || word('while')) {
      const isFor = word('for');
      const head = parens();
      return [{ kind: 'loop', at, isFor, head, body: body() }];
    }
    if (word('do')) { i += 2; const list = body(); space(); if (word('while')) parens(); return [{ kind: 'loop', at, isFor: false, head: '', body: list }]; }
    if (word('synchronized')) { parens(); return body(); }
    if (word('try')) {
      i += 3;
      space();
      if (code[i] === '(') parens();
      const st = { kind: 'try', at, body: body(), catches: [] };
      for (space(); i < to && (word('catch') || word('finally')); space()) {
        if (word('finally')) { i += 7; st.body.push(...body()); continue; }
        const where = i;
        const what = parens().replace(/^final\s+/, '');
        st.catches.push({ at: where, type: what.replace(/\s+[\w$]+$/, '').split('|').map(x => x.trim().split('.').pop()).join(' or '), body: body() });
      }
      return [st];
    }
    if (word('switch')) return readSwitch(at);
    if (code[i] === '{') return body();
    const end = scanTo(code, i, to, k => code[k] === ';');
    i = end + 1;
    return [{ kind: 'plain', at, text: code.slice(at, end).trim() }];
  };
  for (space(); i < to; space()) out.push(...one());
  return out;
}

// ---- Expressions as short text ----

const literal = t => /^"(?:[^"\\]|\\.)*"$|^'(?:[^'\\]|\\.)*'$|^-?\d[\w.]*$|^(?:true|false|null)$/.test(t);

// env: { consts: Map, exchange: Set of the variables that are the exchange or a message, from: Map variable -> text, cls, depth }.
function simplify(expr, env) {
  const strings = [];
  let t = '';
  for (let i = 0; i < expr.length;) {
    if (expr[i] === '"' || expr[i] === "'") { const e = afterString(expr, i); strings.push(expr.slice(i, e)); t += `\u0001${strings.length - 1}\u0001`; i = e; } else t += expr[i++];
  }
  t = t.replace(/\s+/g, ' ').replace(/ ?\. ?(?=[A-Za-z_$])/g, '.').trim();
  t = t.replace(/\((?:final )?[A-Z][\w.]*(?:<[\w\s,<>?.]*>)?(?:\[\])*\) ?(?=[\w(\u0001])/g, '');  // casts
  t = t.replace(/\bthis\./g, '').replace(/\bBoolean\.(TRUE|FALSE)\b/g, (m, v) => v.toLowerCase()).replace(/\bBigDecimal\.ZERO\b/g, '0').replace(/\bnew BigDecimal\(([^()]*)\)/g, '$1');
  // What is read from the exchange: header amount, property X, body.
  t = t.replace(/(?<![\w.])([\w$]+)(?:\.get(?:In|Message|Out)\(\))?\.get(Header|Property|ExchangeProperty|Variable)\(([^(),]+)(?:,[^()]*)?\)/g,
    (m, v, what, key) => (env.exchange.has(v) ? `${what === 'Header' ? 'header' : what === 'Variable' ? 'variable' : 'property'} ${keyText(key, env, strings)}` : m));
  t = t.replace(/(?<![\w.])([\w$]+)(?:\.get(?:In|Message|Out)\(\))?\.get(?:Mandatory)?Body\([^()]*\)/g, (m, v) => (env.exchange.has(v) ? 'body' : m));
  t = t.replace(/(?<![\w.$\u0001])([A-Za-z_$][\w$]*)(?![\w$(\u0001])/g, (m, v) => (env.from.has(v) ? env.from.get(v) : m));
  t = t.replace(/(?<![\w.$])([A-Z][A-Z0-9_]+)(?![\w$(.])/g, (m, v) => {
    if (!env.consts.has(v)) return m;
    const value = env.consts.get(v);
    return /^["']/.test(value) ? value : `${v} (${value})`;
  });
  t = t.replace(/(?<![\w.$])(?:[A-Za-z_]\w*\.)*[A-Z]\w*\.([A-Z][A-Z0-9_]+)(?![\w$(])/g, '$1');  // Status.ACTIVE -> ACTIVE
  t = t.replace(/\.(?:trim|strip|toString|toUpperCase|toLowerCase|intValue|longValue)\(\)/g, '').replace(/\.get([A-Z]\w*)\(\)/g, (m, n) => `.${lowerFirst(n)}`);
  return t.replace(/\u0001(\d+)\u0001/g, (m, n) => strings[n]).trim();
}
// The name of a header or property: "x" -> x, DEST -> its value here, Constants.DEST_ROUTE -> DEST_ROUTE.
function keyText(key, env, strings = []) {
  const k = key.trim().replace(/\u0001(\d+)\u0001/g, (m, n) => strings[n]);
  const lit = /^"(.*)"$/.exec(k);
  if (lit) return lit[1];
  const value = env.consts.get(k);
  return value && /^"/.test(value) ? value.slice(1, -1) : k.split('.').pop();
}

const OPPOSITE = { '>': '<=', '<': '>=', '>=': '<', '<=': '>' };
const both = (yes, no) => ({ yes, no });
const turned = c => both(c.no, c.yes);

// A condition as { yes, no }: its text, and that of its opposite.
function condition(expr, env) {
  let e = expr.trim();
  while (e[0] === '(' && closing(e, 0) === e.length - 1) e = e.slice(1, -1).trim();
  for (const [op, joined, opposite] of [['||', 'or', 'and'], ['&&', 'and', 'or']]) {
    const list = splitOn(e, op);
    if (list.length < 2) continue;
    const parts = list.map(x => condition(x, env));
    const join = (key, w) => parts.map(p => p[key]).map(x => ((w === 'and' && / or /.test(x)) || (w === 'or' && / and /.test(x)) ? `(${x})` : x)).join(` ${w} `)
      .replace(/(\S+(?: \S+)?) is missing or \1 is empty/, '$1 is missing or empty').replace(/(\S+(?: \S+)?) is present and \1 is not empty/, '$1 is not empty');
    return both(join('yes', joined), join('no', opposite));
  }
  if (e[0] === '!' && e[1] !== '=') return turned(condition(e.slice(1), env));
  // A one-line method of this class: what it returns.
  const own = /^(?:this\s*\.\s*)?([\w$]+)\s*\(/.exec(e);
  if (own && env.cls.methods.has(own[1]) && closing(e, e.indexOf('(')) === e.length - 1 && env.depth < 4) {
    const m = env.cls.methods.get(own[1]);
    const st = statements(env.cls.code, m.bodyStart + 1, m.bodyEnd);
    const ret = st.length === 1 && st[0].kind === 'plain' && /^return\b([\s\S]+)$/.exec(st[0].text);
    if (ret) return condition(ret[1], envOf(m, env, splitOn(e.slice(e.indexOf('(') + 1, -1), ',')));
  }
  return atom(simplify(e, env));
}

const equal = (a, b) => {
  if (literal(a) || /^[A-Z][A-Z0-9_]+$/.test(a)) [a, b] = [b, a];
  return both(`${a} = ${b}`, `${a} ≠ ${b}`);
};
const METHODS = {
  equals: equal, equalsIgnoreCase: equal,
  contains: (a, b) => (/^"/.test(b) ? both(`${a} contains ${b}`, `${a} does not contain ${b}`) : both(`${b} is in ${a}`, `${b} is not in ${a}`)),
  containsKey: (a, b) => both(`${b} is in ${a}`, `${b} is not in ${a}`),
  startsWith: (a, b) => both(`${a} starts with ${b}`, `${a} does not start with ${b}`),
  endsWith: (a, b) => both(`${a} ends with ${b}`, `${a} does not end with ${b}`),
  matches: (a, b) => both(`${a} matches ${b}`, `${a} does not match ${b}`),
};
// A condition without && and ||, as simplified text.
function atom(t) {
  let m;
  // A comparison: outside every bracket.
  const at = scanTo(t, 0, t.length, i => /[=!<>]/.test(t[i]));
  if (at === t.length && t.endsWith(')')) {
    // receiver.method(args): the bracket that the last one closes.
    let open = -1;
    for (let i = 0; i < t.length && open < 0; i++) {
      if (t[i] === '"' || t[i] === "'") i = afterString(t, i) - 1;
      else if (t[i] === '(' && closing(t, i) === t.length - 1) open = i;
    }
    const call = /^(.*?)\.?([\w$]+)$/.exec(t.slice(0, Math.max(open, 0)));
    if (call) {
      const [, on, name] = call;
      const args = t.slice(open + 1, -1).trim();
      const list = splitOn(args, ',');
      if (/(?:Utils?|Strings|Objects)$/.test(on) && args) {
        if (/^(?:isBlank|isEmpty|isNullOrEmpty)$/.test(name)) return both(`${args} is empty`, `${args} is not empty`);
        if (/^(?:isNotBlank|isNotEmpty|hasText|hasLength)$/.test(name)) return both(`${args} is not empty`, `${args} is empty`);
        if (name === 'isNull') return both(`${args} is missing`, `${args} is present`);
        if (name === 'nonNull') return both(`${args} is present`, `${args} is missing`);
        if (METHODS[name] && list.length === 2) return METHODS[name](...list);
      }
      if (on && !args && /^(?:isEmpty|isBlank)$/.test(name)) return both(`${on} is empty`, `${on} is not empty`);
      if (on && !args && name === 'isPresent') return both(`${on} is present`, `${on} is missing`);
      if (on && args && Object.hasOwn(METHODS, name)) return METHODS[name](on, args);
    }
    return both(t, `not ${t}`);
  }
  if ((m = /^(.+?) instanceof (?:final )?([\w.]+)/.exec(t))) return both(`${m[1]} is a ${m[2]}`, `${m[1]} is not a ${m[2]}`);
  const op = (/^(?:==|!=|>=|<=|>|<)/.exec(t.slice(at)) || [])[0];
  if (!op || !at) return both(t, `not ${t}`);
  let a = t.slice(0, at).trim(), b = t.slice(at + op.length).trim();
  if (a === 'null') [a, b] = [b, a];
  if (b === 'null') { const c = both(`${a} is missing`, `${a} is present`); return op === '==' ? c : turned(c); }
  const compared = /^(.+)\.compareTo\((.+)\)$/.exec(a);
  if (compared && b === '0') [, a, b] = compared;
  if (op === '==') return equal(a, b);
  if (op === '!=') return turned(equal(a, b));
  return both(`${a} ${op} ${b}`, `${a} ${OPPOSITE[op]} ${b}`);
}

// ---- The rules of a method ----

// The variables of a method called with these arguments (its parameters: what is passed), or of the start method (args null).
function envOf(m, caller, args) {
  const { cls } = caller;
  const env = { consts: cls.consts, exchange: new Set(), from: new Map(), cls, depth: (caller.depth || 0) + 1 };
  splitOn(m.params.replace(/<[^<>]*(?:<[^<>]*>[^<>]*)*>/g, ''), ',').forEach((p, i) => {
    const [, type, name] = /([\w.$]+(?:\[\])*|\.\.\.)\s+([\w$]+)$/.exec(p.trim()) || [];
    if (!name) return;
    if (/(?:^|\.)(?:Exchange|Message)$/.test(type)) { env.exchange.add(name); return; }
    // A bean method's parameter that Camel fills in: @Header("amount") BigDecimal amount.
    const bound = !args && /@(?:[\w.]+\.)?(Header|ExchangeProperty|Property|Variable)\s*\(\s*(?:(?:value|name)\s*=\s*)?("[^"]*"|[\w.$]+)/.exec(p);
    if (bound) { env.from.set(name, `${bound[1] === 'Header' ? 'header' : bound[1] === 'Variable' ? 'variable' : 'property'} ${keyText(bound[2], env)}`); return; }
    if (!args || args[i] == null) return;
    const text = simplify(args[i], caller);
    if (text !== name && text.length <= 40 && !/[?:]/.test(text)) env.from.set(name, text);
  });
  // Local variables: messages, and those that are a header or a property (given one value only).
  const body = cls.code.slice(m.bodyStart, m.bodyEnd);
  for (const x of body.matchAll(/(?:^|[;{}(])\s*(?:final\s+)?([\w.$]+(?:<[^;=()]*>)?(?:\[\])*)\s+([\w$]+)\s*=(?!=)/g)) {
    const from = m.bodyStart + x.index + x[0].length;
    const value = cls.code.slice(from, scanTo(cls.code, from, m.bodyEnd, k => cls.code[k] === ';')).trim();
    const name = x[2];
    if (/(?:^|\.)Message$/.test(x[1]) || (x[1] === 'var' && /\.get(?:In|Message|Out)\(\)$/.test(value))) { env.exchange.add(name); continue; }
    if ([...body.matchAll(new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}\\s*[-+*/]?=(?!=)`, 'g'))].length > 1) continue;
    const text = simplify(value, env);
    if (/^(?:header|property|variable) [\w.-]+$/.test(text)) env.from.set(name, text);
  }
  return env;
}

// The fixed values and fields of a class, and its methods with a body.
function classOf(src) {
  const code = Java.stripComments(src);
  const all = Java.findMethods(src).filter(m => code[m.bodyStart] === '{');
  let outside = code;
  for (const m of all) outside = outside.slice(0, m.bodyStart) + outside.slice(m.bodyStart, m.bodyEnd).replace(/[^\n]/g, ' ') + outside.slice(m.bodyEnd);
  const consts = new Map();
  const fields = new Map();
  for (const m of outside.matchAll(/((?:\b(?:public|protected|private|static|final|volatile|transient)\s+)*)([\w.$]+(?:<[^;=(){}]*>)?(?:\[\])*)\s+([\w$]+)\s*(?==(?!=)|;)/g)) {
    if (/^(?:return|package|import|throw|static)$/.test(m[2])) continue;
    fields.set(m[3], m[2]);
    const at = m.index + m[0].length;
    if (/final/.test(m[1]) && outside[at] === '=') {
      const raw = simplify(outside.slice(at + 1, scanTo(outside, at, outside.length, k => outside[k] === ';')), { consts, exchange: new Set(), from: new Map() });
      const value = /^new BigDecimal/.test(outside.slice(at + 1).trim()) ? raw.replace(/^"(.*)"$/, '$1') : raw;
      if (literal(value)) consts.set(m[3], /^-?\d/.test(value) ? value.replace(/[lLfFdD]$/, '').replace(/_/g, '') : value);
    }
  }
  // Of methods with the same name, the one that gets the exchange, else the first.
  const methods = new Map();
  for (const m of all) if (!methods.has(m.name) || (/\bExchange\b/.test(m.params) && !/\bExchange\b/.test(methods.get(m.name).params))) methods.set(m.name, m);
  return { code, consts, fields, methods };
}

// A message: its fixed parts, with … for the others.
const messageOf = (arg, env) => splitOn(arg, '+').map(x => (/^"/.test(x) ? x.slice(1, -1) : env.consts.has(x) && /^"/.test(env.consts.get(x)) ? env.consts.get(x).slice(1, -1) : '…')).join('').replace(/…+/g, '…').trim();

// "throws X: message" for new X(args).
function thrown(type, args, env) {
  const parts = splitOn(args, ',');
  const text = parts.map(p => messageOf(p, env)).find(x => x.replace(/…/g, '').trim());
  const code = !text && parts.map(p => simplify(p, env)).find(p => /^[A-Z][A-Z0-9_]+$/.test(p));  // an error code
  return `throws ${type.split('.').pop()}${text ? `: "${text}"` : code ? ` (${code})` : ''}`;
}

const ORDER = { throw: 0, if: 1, set: 2, call: 3 };
const SETS = /(?<![\w$.])([\w$]+)(?:\s*\.\s*get(?:In|Message|Out)\(\))?\s*\.\s*(set(?:Header|Property|Variable|Body|Exception|RouteStop)|remove(?:Headers?|Property|Properties)|get(?:Headers|Properties)\(\)\s*\.\s*put)\s*\(/g;

function rulesOf(cls, method) {
  const rules = [];            // { order, kind, text, at }
  const lineAt = offset => cls.code.slice(0, offset).split('\n').length;
  const branches = new Map();  // a branch (the last of a ctx) -> its rule
  // ctx: the conditions, loops and catches around a statement: [{ type: 'if' | 'else' | 'each' | 'on', text }].
  const lead = ctx => {
    const ifs = ctx.filter(c => c.type === 'if').map(c => c.text);
    const cond = ifs.length ? `if ${ifs.map(x => (ifs.length > 1 && / or /.test(x) ? `(${x})` : x)).join(' and ')}` : '';
    return upperFirst([...ctx.filter(c => c.type === 'on').map(c => `on ${c.text}`), ...ctx.filter(c => c.type === 'each').map(c => c.text), cond,
      ...ctx.filter(c => c.type === 'else').map(c => c.text)].filter(Boolean).join(', '));
  };
  const add = (ctx, kind, text, at) => {
    if (!ctx.length) {
      const same = rules.find(r => r.text === upperFirst(text));
      const rule = same || { order: ORDER[kind], kind, text: upperFirst(text), at };
      if (!same) rules.push(rule);
      return rule;
    }
    const branch = ctx[ctx.length - 1];
    let r = branches.get(branch);
    if (!r) { branches.set(branch, r = { order: ORDER.if, kind: 'if', lead: lead(ctx), acts: [], at }); rules.push(r); }
    if (kind === 'throw') { r.order = ORDER.throw; r.kind = 'throw'; }
    if (!r.acts.includes(text)) r.acts.push(text);
    r.text = `${r.lead} → ${r.acts.join('; ')}`;
    return r;
  };

  const walk = (list, ctx, env, open) => {
    for (const s of list) {
      if (s.kind === 'plain') plain(s.text, s.at, ctx, env, open);
      else if (s.kind === 'if') {
        // else if: its own condition; the last else: the opposite of a single condition, else it says where they start.
        let st = s, chain = 0, c;
        for (; st; chain++) {
          c = condition(st.cond, env);
          helpers(st.cond, st.at, ctx, env, open);
          walk(st.then, [...ctx, { type: 'if', text: c.yes }], env, open);
          const other = st.else;
          if (other && other.length === 1 && other[0].kind === 'if') { st = other[0]; continue; }
          if (other) walk(other, [...ctx, chain ? { type: 'else', text: `if no condition from line ${lineAt(s.at)} on applies` } : { type: 'if', text: c.no }], env, open);
          st = null;
        }
      } else if (s.kind === 'loop') {
        const each = s.isFor && /^(?:final\s+)?[\w.$<>,\s?[\]]+\s+([\w$]+)\s*:\s*([\s\S]+)$/.exec(s.head);
        walk(s.body, [...ctx, { type: 'each', text: each ? `for each ${each[1]} in ${simplify(each[2], env)}` : 'in a loop' }], env, open);
      } else if (s.kind === 'switch') {
        const on = simplify(s.expr, env);
        for (const c of s.cases) walk(c.body, [...ctx, c.labels.includes(null) ? { type: 'if', text: `${on} is anything else` } : { type: 'if', text: `${on} = ${c.labels.map(x => simplify(x, env)).join(' or ')}` }], env, open);
      } else if (s.kind === 'try') {
        walk(s.body, ctx, env, open);
        for (const c of s.catches) {
          const on = [...ctx, { type: 'on', text: c.type }];
          const before = rules.length;
          walk(c.body, on, env, open);
          if (rules.length === before) add(on, 'if', 'goes on (the error is only logged or ignored)', c.at);
        }
      }
    }
  };

  // Methods of this class called in a text: their rules, as if written there.
  const helpers = (text, at, ctx, env, open) => {
    for (const m of text.matchAll(/(?<![\w$.]|\bnew\s)(?:this\s*\.\s*)?([a-z_$][\w$]*)\s*\(/g)) {
      const target = cls.methods.get(m[1]);
      if (!target || open.includes(target) || open.length > 5) continue;
      const from = m.index + m[0].length - 1;
      const inner = envOf(target, env, splitOn(text.slice(from + 1, closing(text, from)), ','));
      walk(statements(cls.code, target.bodyStart + 1, target.bodyEnd), ctx, inner, [...open, target]);
    }
  };

  const plain = (full, at, ctx, env, open) => {
    // The body of a lambda: its statements, for each element with forEach.
    let text = full;
    for (let k; (k = text.search(/->\s*\{/)) >= 0;) {
      const brace = text.indexOf('{', k);
      const end = closing(text, brace);
      const each = /([\w$.()]+)\.forEach\(\s*\(?[\w$\s,]+\)?\s*$/.exec(text.slice(0, k));
      const inner = text.slice(brace + 1, end);
      // Read where it is in the file, so the lines are right.
      const base = at + full.indexOf(inner);
      walk(statements(cls.code, base, base + inner.length), each ? [...ctx, { type: 'each', text: `for each of ${simplify(each[1], env)}` }] : ctx, env, [...open, null]);
      text = text.slice(0, k) + text.slice(end + 1);
    }
    let m;
    const inside = i => text.slice(i + 1, closing(text, i));
    const value = v => clip(simplify(v || '', env), 60);
    if ((m = /^throw\s+new\s+([\w.$]+)\s*(?:<[^>]*>)?\s*\(/.exec(text))) { add(ctx, 'throw', thrown(m[1], inside(m[0].length - 1), env), at); return; }
    if (/^throw\b/.test(text)) {
      helpers(text, at, ctx, env, open);
      add(ctx, 'throw', /^throw\s+[\w$]+$/.test(text) && ctx.some(c => c.type === 'on') ? 'throws it again' : `throws ${value(text.slice(5))}`, at);
      return;
    }
    if (/^(?:break|continue|yield)\b/.test(text)) return;
    if ((m = /\.orElseThrow\s*\(\s*\(\)\s*->\s*new\s+([\w.$]+)\s*\(/.exec(text))) add(ctx, 'throw', `${thrown(m[1], inside(m.index + m[0].length - 1), env)} when nothing is found`, at);
    // What is set on the exchange.
    for (const x of text.matchAll(SETS)) {
      if (!env.exchange.has(x[1])) continue;
      const a = splitOn(inside(x.index + x[0].length - 1), ',');
      const what = /Header/.test(x[2]) ? 'header' : /Variable/.test(x[2]) ? 'variable' : 'property';
      const key = keyText(a[0] || '', env);
      if (x[2] === 'setBody') add(ctx, 'set', `sets the body to ${value(a[0])}`, at);
      else if (x[2] === 'setException') add(ctx, 'throw', `sets the exception ${value(a[0])}`, at);
      else if (x[2] === 'setRouteStop' || key === 'ROUTE_STOP') { if (!/false/i.test(a[a.length - 1])) add(ctx, 'if', 'stops the route', at); }
      else if (/^remove/.test(x[2])) add(ctx, 'set', `removes ${what} ${key}`, at);
      else add(ctx, 'set', `sets ${what} ${key} = ${value(a[1])}`, at);
    }
    // Setters of other objects, outside conditions those of one object together.
    for (const x of text.matchAll(/(?<![\w$.])([a-z_$][\w$]*)\s*\.\s*set([A-Z]\w*)\s*\(/g)) {
      if (env.exchange.has(x[1])) continue;
      const field = lowerFirst(x[2]);
      if (ctx.length) { add(ctx, 'set', `sets ${x[1]}.${field} = ${value(inside(x.index + x[0].length - 1))}`, at); continue; }
      const same = rules.find(r => r.object === x[1]);
      if (!same) { Object.assign(add(ctx, 'set', `sets on ${x[1]}: ${field}`, at), { object: x[1], set: [field] }); continue; }
      if (!same.set.includes(field)) same.set.push(field);
      same.text = `Sets on ${x[1]}: ${same.set.join(', ')}`;
    }
    // Calls of the fields (services, DAOs, mappers) and of other classes.
    for (const [whole, on, name] of text.matchAll(/(?<![\w$.)]|\bnew\s)(?:this\s*\.\s*)?([A-Za-z_$][\w$]*)\s*\.\s*([\w$]+)\s*\(/g)) {
      if (!whole || env.exchange.has(on) || isLogger(on)) continue;
      if (on === 'super') { add(ctx, 'call', `calls ${name}() of the parent class`, at); continue; }
      const type = cls.fields.get(on);
      const skip = type ? DATA_FIELDS.test(type.split('.').pop()) || /^set[A-Z]/.test(name) : !/^[A-Z]/.test(on) || /^[A-Z0-9_]+$/.test(on) || PLAIN_TYPES.test(on) || PLAIN_CALLS.test(name);
      if (!skip) add(ctx, 'call', `calls ${on}.${name}()`, at);
    }
    helpers(text, at, ctx, env, open);
    if (open.length === 1 && (m = /^return\b([\s\S]*)$/.exec(text))) {
      if (m[1].trim()) add(ctx, 'set', `returns ${value(m[1])}`, at);
      else if (ctx.length) add(ctx, 'if', 'does nothing more', at);
    }
  };

  walk(statements(cls.code, method.bodyStart + 1, method.bodyEnd), [], envOf(method, { cls }, null), [method]);
  // A call that another rule shows (Sets property score = FraudRules.score(body)) is not listed again.
  const said = r => r.kind === 'call' && rules.some(x => x !== r && x.kind !== 'call' && x.text.includes(`${r.text.slice(6, -2)}(`));
  return rules.filter(r => !said(r)).map((r, i) => ({ ...r, i })).sort((a, b) => a.order - b.order || a.i - b.i);
}

// ---- The summary ----

// The first sentence of the Javadoc just before a line (1-based), or ''.
function commentBefore(src, line) {
  const before = src.split(/\r?\n/).slice(0, line - 1).join('\n');
  const start = before.lastIndexOf('/**');
  const end = start < 0 ? -1 : before.indexOf('*/', start);
  // Only annotations and modifiers may follow it.
  if (end < 0 || /[;{}]/.test(before.slice(end + 2).replace(/"(?:[^"\\]|\\.)*"/g, '').replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, ''))) return '';
  const text = before.slice(start + 3, end).split('\n').map(l => l.replace(/^\s*\*? ?/, '')).join('\n').split(/^\s*@\w/m)[0]
    .replace(/\{@inheritDoc\}/g, '').replace(/\{@\w+\s+([^}]*)\}/g, '$1').replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
  const first = (/^[\s\S]*?[.!?](?=\s|$)/.exec(text) || [text])[0].trim();
  // Text that an editor or a template wrote says nothing.
  return first.length < 8 || /^(?:the (?:class|interface)\b|created (?:by|on)\b|author\b|todo\b|auto-?generated|\(non-javadoc\)|copyright)/i.test(first) ? '' : first;
}

const wordsOf = name => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[\s_$]+/).map(w => (/^[A-Z\d]{2,}$/.test(w) ? w : w.toLowerCase())).join(' ');

function summaryFromCode(type, method, rules) {
  // The words of a method that is named, else those of the class.
  const name = upperFirst(wordsOf(/^(?:process|handle|execute|invoke|run)$/.test(method) ? type.replace(/(?:Camel)?(?:Processor|Utils?|Bean|Impl|Component)$/, '') || type : method));
  const found = rx => [...new Set(rules.flatMap(r => [...r.full.matchAll(rx)].map(m => m[1])))];
  const listed = (list, n) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
  const says = [
    ['can stop with ', found(/(?:^|[→;] )[Tt]hrows ([A-Z]\w*)/g), 1],
    ['sets ', found(/(?:^|[→;] )[Ss]ets (?:header|property) ([\w.-]+)/g), 2],
    ['calls ', found(/(?:^|[→;] )[Cc]alls ([\w$]+)\./g), 2],
  ].filter(([, list]) => list.length).map(([verb, list, n]) => verb + listed(list, n));
  // Those that fit.
  while (says.length > 1 && `${name}: ${says.join('; ')}.`.length > MAX_SUMMARY) says.pop();
  return `${name}${says.length ? `: ${says.join('; ')}` : ''}.`;
}

// What a method of a class does: { summary, full, from: 'comment' | 'code', method, line, note,
// rules: [{ text, full, line, kind: 'throw' | 'if' | 'set' | 'call' }] }; { missing: true, parent } when the class has no such
// method (parent: the class it extends, or ''), null when the file has no class.
// name: the method the route names (bean:x?method=name), else process.
// summary has at most MAX_SUMMARY characters and the text of a rule MAX_RULE; full is the whole one. rules has them all, in the
// order throws, conditions, values set, calls; MAX_RULES are meant to be shown at first.
// note: why another method than the one asked for was read.
function processorLogic(src, name = 'process') {
  const text = String(src || '');
  const cls = classOf(text);
  const type = (/\b(?:class|enum|record)\s+([\w$]+)/.exec(cls.code) || [])[1];
  if (!type) return null;
  let method = cls.methods.get(name);
  let note = '';
  if (!method) {
    const parent = ((/\bclass\s+[\w$]+(?:<[^{]*?>)?\s+extends\s+([\w.$]+)/.exec(cls.code) || [])[1] || '').split('.').pop();
    const own = name === 'process' ? [...cls.methods.values()].filter(m => m.name !== type) : [];
    const head = m => cls.code.slice(Math.max(cls.code.lastIndexOf(';', m.nameAt), cls.code.lastIndexOf('{', m.nameAt), cls.code.lastIndexOf('}', m.nameAt)) + 1, m.nameAt);
    const open = own.filter(m => /\bpublic\b/.test(head(m)));
    if (parent && (method = own.find(m => /\bExchange\b/.test(m.params)))) note = `process() is in the parent class ${parent}; this is ${method.name}().`;
    else if ((method = own.find(m => /@(?:[\w.]+\.)?Handler\b/.test(head(m))))) note = `The route names no method and there is no process(): this is ${method.name}(), marked @Handler.`;
    else if (!parent && open.length === 1) { [method] = open; note = `The route names no method and there is no process(): this is ${method.name}(), the only public method.`; }
    if (!method) return { missing: true, parent };
  }
  const lineAt = offset => cls.code.slice(0, offset).split('\n').length;
  const rules = rulesOf(cls, method).map(r => ({ text: clip(r.text, MAX_RULE), full: r.text, line: lineAt(r.at), kind: r.kind }));
  // The comment of the class is about process(), not about a method that the route names.
  const comment = commentBefore(text, method.declLine) || (name === 'process' && commentBefore(text, lineAt(cls.code.search(/\b(?:class|enum|record)\s+[\w$]+/)))) || '';
  const full = comment || summaryFromCode(type, method.name, rules);
  return { summary: clip(full, MAX_SUMMARY), full, from: comment ? 'comment' : 'code', method: method.name, line: method.declLine, note, rules };
}

const api = { processorLogic, statements, MAX_SUMMARY, MAX_RULE, MAX_RULES };
if (typeof module === 'object' && module.exports) module.exports = api;
else window.eComZLogic = api;
})();
