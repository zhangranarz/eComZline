// Reads the first sheet (or every sheet) of an .xlsx file (or a .csv) into rows, writes .xlsx files, and turns rows with
// Bitbucket URL / Project key / Repository headers into pick-list entries. No libraries: an .xlsx file is a zip of XML files, unzipped with
// the browser's built-in DecompressionStream. Shared by the browser page and the Node tests.
(function () {
  'use strict';

  class ExcelError extends Error {}

  // ---- zip ----------------------------------------------------------------------------

  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // Returns { name: async () => Uint8Array } for every file in the zip.
  function readZip(buf) {
    const bytes = new Uint8Array(buf);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new ExcelError('This is not an .xlsx file (or it is damaged). Save it from Excel as .xlsx or .csv.');
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const files = {};
    const decoder = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) throw new ExcelError('The .xlsx file is damaged.');
      const method = view.getUint16(p + 10, true);
      const size = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true);
      const extraLen = view.getUint16(p + 30, true);
      const commentLen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      files[name] = async () => {
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const data = bytes.subarray(start, start + size);
        if (method === 0) return data;
        if (method === 8) return inflateRaw(data);
        throw new ExcelError(`Unsupported compression in ${name}.`);
      };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return files;
  }

  // ---- xlsx ---------------------------------------------------------------------------

  function decodeXml(s) {
    return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, named) => {
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      if (dec) return String.fromCodePoint(Number(dec));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[named.toLowerCase()];
    });
  }

  // All <t> text inside a fragment (rich text is split over several <r><t> runs).
  function textOf(xml) {
    let out = '';
    for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1]);
    return out;
  }

  function attr(tag, name) {
    const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
    return m ? decodeXml(m[1]) : null;
  }

  function columnIndex(ref) {
    const letters = (ref.match(/^[A-Z]+/i) || [''])[0].toUpperCase();
    let n = 0;
    for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  }

  // Every sheet of an .xlsx file, in order: [{ name, hidden, rows }].
  async function readSheets(buf) {
    const zip = readZip(buf);
    const text = async name => (zip[name] ? new TextDecoder().decode(await zip[name]()) : null);
    const workbook = await text('xl/workbook.xml');
    const rels = await text('xl/_rels/workbook.xml.rels');
    const targets = {};
    for (const m of (rels || '').matchAll(/<Relationship\s[^>]*>/g)) {
      const target = attr(m[0], 'Target') || '';
      targets[attr(m[0], 'Id')] = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    }
    const listed = [...(workbook || '').matchAll(/<sheet\s[^>]*>/g)].map(m => ({ name: attr(m[0], 'name') || '', hidden: /state="(?:very)?[hH]idden"/.test(m[0]), path: targets[attr(m[0], 'r:id')] }));
    if (!listed.length) listed.push({ name: 'Sheet1', hidden: false, path: 'xl/worksheets/sheet1.xml' });
    const sharedXml = await text('xl/sharedStrings.xml');
    const shared = sharedXml ? [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1])) : [];
    const out = [];
    for (const s of listed) {
      const xml = s.path ? await text(s.path) : null;
      if (xml != null) out.push({ name: s.name, hidden: s.hidden, rows: sheetRows(xml, shared) });
    }
    return out;
  }

  async function readXlsx(buf) {
    const sheets = await readSheets(buf);
    if (!sheets.length) throw new ExcelError('Could not find the first worksheet in the .xlsx file.');
    return sheets[0].rows;
  }

  function sheetRows(sheet, shared) {
    const rows = [];
    for (const r of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = '<c' + c[1] + '>';
        const body = c[2] || '';
        const ref = attr(tag, 'r');
        const idx = ref ? columnIndex(ref) : row.length;
        const type = attr(tag, 't');
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let value = '';
        if (type === 's') value = shared[Number(v)] || '';
        else if (type === 'inlineStr') value = textOf(body);
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else if (v != null) value = decodeXml(v);
        row[idx] = value;
      }
      rows.push(Array.from(row, x => (x == null ? '' : String(x))));
    }
    return rows;
  }

  // ---- writing an .xlsx file ------------------------------------------------------------

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  async function deflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // A zip of [{ name, data: Uint8Array }], each file deflated.
  async function writeZip(files, now = new Date()) {
    const enc = new TextEncoder();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const packed = await deflateRaw(f.data);
      const crc = crc32(f.data);
      const head = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 8, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, packed.length, 4], [22, f.data.length, 4], [26, name.length, 2], [28, 0, 2]]
        .forEach(([at, v, n]) => (n === 4 ? head.setUint32(at, v, true) : head.setUint16(at, v, true)));
      const dir = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 8, 2], [12, time, 2], [14, date, 2], [16, crc, 4], [20, packed.length, 4], [24, f.data.length, 4], [28, name.length, 2], [42, offset, 4]]
        .forEach(([at, v, n]) => (n === 4 ? dir.setUint32(at, v, true) : dir.setUint16(at, v, true)));
      parts.push(new Uint8Array(head.buffer), name, packed);
      central.push(new Uint8Array(dir.buffer), name);
      offset += 30 + name.length + packed.length;
    }
    const size = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, offset, 4]]
      .forEach(([at, v, n]) => (n === 4 ? end.setUint32(at, v, true) : end.setUint16(at, v, true)));
    const all = [...parts, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of all) { out.set(p, at); at += p.length; }
    return out;
  }

  const MAX_CELL = 32767;  // Excel's limit for the text of one cell
  const xmlText = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function columnName(i) {
    let s = '';
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }
  // A sheet name Excel takes: at most 31 characters, none of : \ / ? * [ ].
  const sheetName = name => String(name).replace(/[:\\/?*[\]]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31).trim() || 'Sheet';

  // One worksheet: rows of strings and numbers; the first row is a bold header with filters, frozen.
  function worksheetXml(sheet) {
    const rows = sheet.rows || [];
    const header = sheet.header !== false && rows.length > 0;
    const width = Math.max(1, ...rows.map(r => r.length));
    const widths = sheet.widths || Array.from({ length: width }, (_, c) =>
      Math.min(60, Math.max(8, ...rows.slice(0, 300).map(r => (r[c] == null ? 0 : String(r[c]).split('\n')[0].length + 2)))));
    const cell = (v, ref, bold) => {
      if (v == null || v === '') return '';
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${bold ? ' s="1"' : ''}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlText(String(v).slice(0, MAX_CELL))}</t></is></c>`;
    };
    const data = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, columnName(c) + (i + 1), header && i === 0)).join('')}</row>`).join('');
    const last = `${columnName(width - 1)}${Math.max(rows.length, 1)}`;
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '') +
      `<cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
      `<sheetData>${data}</sheetData>` +
      (header && rows.length > 1 ? `<autoFilter ref="A1:${last}"/>` : '') +
      '</worksheet>';
  }

  // An .xlsx file of sheets [{ name, rows, hidden?, header? (default true), widths? }]: Uint8Array.
  async function writeXlsx(sheets, now = new Date()) {
    const enc = new TextEncoder();
    const names = [];
    for (const s of sheets) {
      let name = sheetName(s.name);
      for (let i = 2; names.some(n => n.toLowerCase() === name.toLowerCase()); i++) name = `${sheetName(s.name).slice(0, 28)} ${i}`;
      names.push(name);
    }
    const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const quoted = n => `'${n.replace(/'/g, "''")}'`;
    const filters = sheets.map((s, i) => (s.header !== false && (s.rows || []).length > 1
      ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xmlText(quoted(names[i]))}!$A$1:$${columnName(Math.max(1, ...s.rows.map(r => r.length)) - 1)}$${s.rows.length}</definedName>` : '')).join('');
    const files = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>` +
        sheets.map((s, i) => `<sheet name="${xmlText(names[i])}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('') + '</sheets>' +
        (filters ? `<definedNames>${filters}</definedNames>` : '') + '</workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="${main}">` +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, worksheetXml(s)]),
    ];
    return writeZip(files.map(([name, xml]) => ({ name, data: enc.encode(xml) })), now);
  }

  // ---- csv ----------------------------------------------------------------------------

  function readCsv(text) {
    text = text.replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/, 1)[0];
    const delim = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
    const rows = [];
    let row = [], field = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') quoted = false;
        else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += ch;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // ---- pick list ----------------------------------------------------------------------

  // Other columns (Branch, notes, ...) are ignored.
  const COLUMNS = [
    { key: 'baseUrl', label: 'Bitbucket URL', match: h => h.includes('bitbucket') || h === 'url' || h === 'baseurl' },
    { key: 'project', label: 'Project key', match: h => h.startsWith('project') || h === 'workspace' },
    { key: 'repo', label: 'Repository', match: h => h.startsWith('repo') },
  ];
  // A blank cell in these columns means "same as the row above", as with merged cells.
  const FILL_DOWN = ['baseUrl', 'project'];

  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // Finds the header row (within the first 10 rows) and returns { entries, columns }.
  function toEntries(rows) {
    for (let h = 0; h < Math.min(rows.length, 10); h++) {
      const headers = rows[h].map(norm);
      const map = {};
      for (const col of COLUMNS) {
        const i = headers.findIndex((x, j) => x && col.match(x) && !Object.values(map).includes(j));
        if (i >= 0) map[col.key] = i;
      }
      if (COLUMNS.every(c => c.key in map)) {
        const entries = [];
        const seen = new Set();
        let above = {};
        for (const r of rows.slice(h + 1)) {
          const e = {};
          for (const col of COLUMNS) e[col.key] = String(r[map[col.key]] || '').trim();
          if (!e.repo) continue;  // a row without a repository is blank or a note
          for (const k of FILL_DOWN) if (!e[k]) e[k] = above[k] || '';
          if (!e.baseUrl || !e.project) continue;
          above = e;
          const id = COLUMNS.map(c => e[c.key]).join('\u0000');
          if (!seen.has(id)) { seen.add(id); entries.push(e); }
        }
        if (!entries.length) throw new ExcelError('The sheet has the right headers but no filled-in rows.');
        return { entries, columns: COLUMNS.map(c => c.key) };
      }
    }
    throw new ExcelError('Could not find the header row. The first sheet needs columns named "Bitbucket URL", "Project key" and "Repository".');
  }

  async function readTable(name, buf) {
    if (/\.csv$|\.txt$/i.test(name)) return readCsv(new TextDecoder().decode(buf));
    if (/\.xls$/i.test(name)) throw new ExcelError('Old .xls files are not supported. In Excel use File > Save As > Excel Workbook (.xlsx) or CSV.');
    return readXlsx(buf);
  }

  const TEMPLATE_CSV = 'Bitbucket URL,Project key,Repository\r\n' +
    'https://bitbucket.yourcompany.com,ECOM,ecomm-api\r\n' +
    ',,ecomm-batch\r\n';

  const api = { readTable, readXlsx, readSheets, writeXlsx, MAX_CELL, readCsv, toEntries, readZip, COLUMNS, TEMPLATE_CSV, ExcelError };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.eComZExcel = api;
})();
