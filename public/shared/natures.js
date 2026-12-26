// File natures: what a file probably is (Processor, Validator, Route, …), from its name and folders only, by rules the
// user can change in Settings. Shared by the browser page and the Node tests.
(function () {
'use strict';

// One rule a line, the first that fits wins: Nature=pattern, pattern. A pattern without / is a file name (* for any
// characters); with /, folders in a row and then a file name: routes/*.xml is an .xml file anywhere under a folder routes.
const DEFAULT = [
  'Test=src/test/*, *Test.java, *Tests.java, *IT.java',
  'Processor=*Processor.java',
  'Validator=*Validator.java',
  'Command=*Command.java',
  'Endpoint=*Endpoint.java, *Resource.java, *Rest.java',
  'Controller=*Controller.java',
  'API=*Api.java',
  'Service=*Service.java, *ServiceImpl.java',
  'Data access=*Dao.java, *DaoImpl.java, *Repository.java, *Mapper.xml',
  'Builder / Mapper=*Builder.java, *Converter.java, *Transformer.java, *Mapper.java',
  'Data object=*Request.java, *Response.java, *Dto.java, *Model.java, *Entity.java, *Vo.java',
  'Util=*Util.java, *Utils.java, *Helper.java',
  'Configuration=*Config.java, *Configuration.java',
  'Exception=*Exception.java, *Error.java',
  'Constant / Enum=*Constants.java, *Constant.java, *Enum.java, *Type.java, *Status.java',
  'Interceptor=*Filter.java, *Interceptor.java, *Handler.java, *Aspect.java',
  'Route=routes/*.xml',
  'Spring beans=*beans*.xml, *context*.xml, *spring*.xml',
  'Template=*.vm, *.ftl',
  'Application config=application*.yml, application*.yaml, application*.properties, bootstrap.*',
  'SQL=*.sql',
  'Build=pom.xml, build.gradle, build.gradle.kts',
  'Schema / sample=*.json, *.xsd, *.wsdl',
].join('\n');

const glob = text => text.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*');

// A pattern as a test of a path (upper or lower case alike).
function patternOf(text) {
  const segs = text.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  if (!segs.length) return null;
  const name = glob(segs.pop());
  const dirs = segs.filter(s => s !== '*' && s !== '**').map(glob);
  return new RegExp(`(?:^|/)${dirs.length ? `${dirs.join('/')}/(?:.*/)?` : ''}${name}$`, 'i');
}

// The rules of a text: { rules: [{ name, patterns: [{ text, rx }] }], bad: [lines that are not a rule] }. Empty: DEFAULT.
function parseRules(text) {
  const rules = [];
  const bad = [];
  for (const raw of String(text || '').trim() ? String(text).split(/\r?\n/) : DEFAULT.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([^=]+?)\s*=\s*(.+)$/.exec(line);
    const patterns = m ? m[2].split(',').map(p => p.trim()).filter(Boolean).map(p => ({ text: p, rx: patternOf(p) })).filter(p => p.rx) : [];
    if (!patterns.length) { bad.push(line); continue; }
    const same = rules.find(r => r.name.toLowerCase() === m[1].toLowerCase());
    if (same) same.patterns.push(...patterns); else rules.push({ name: m[1], patterns });
  }
  return { rules, bad };
}

// The nature of a file: { name, pattern } of the first rule that fits, or null.
function natureOf(path, rules) {
  for (const r of rules) {
    const p = r.patterns.find(x => x.rx.test(path));
    if (p) return { name: r.name, pattern: p.text };
  }
  return null;
}

const api = { DEFAULT, parseRules, natureOf };
if (typeof module === 'object' && module.exports) module.exports = api;
else window.eComZNatures = api;
})();
