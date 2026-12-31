import { crc32, inflateRawSync } from 'node:zlib';
import XLSX from 'xlsx';

const maxXml = 48 * 1024 * 1024;

// Read only named workbook XML parts in memory. No paths are written to disk.
function openZip(buffer, sandbox) {
  const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  const end = buffer.lastIndexOf(signature);
  if (end < 0 || end + 22 > buffer.length || buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6)) {
    throw new Error('Unsupported workbook archive.');
  }
  const entries = buffer.readUInt16LE(end + 10);
  if (entries > (sandbox ? 80 : 500) || buffer.readUInt16LE(end + 8) !== entries) throw new Error('Invalid workbook archive directory.');
  const parts = new Map();
  let declaredSize = 0;
  let cursor = buffer.readUInt32LE(end + 16);
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > end || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Invalid workbook archive entry.');
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const next = cursor + 46 + nameLength + buffer.readUInt16LE(cursor + 30) + buffer.readUInt16LE(cursor + 32);
    if (next > end) throw new Error('Invalid workbook archive directory.');
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    if (parts.has(name)) throw new Error('Duplicate workbook entry.');
    if (sandbox && /(?:vba|externalLinks|embeddings|activeX|macrosheets|connections\.xml)/i.test(name)) {
      throw new Error('Macros, embedded objects and external workbook links are unsupported.');
    }
    declaredSize += buffer.readUInt32LE(cursor + 24);
    if (sandbox && declaredSize > 8 * 1024 * 1024) throw new Error('Expanded workbook exceeds 8 MB.');
    parts.set(name, {
      method: buffer.readUInt16LE(cursor + 10), encrypted: Boolean(buffer.readUInt16LE(cursor + 8) & 1),
      checksum: buffer.readUInt32LE(cursor + 16), size: buffer.readUInt32LE(cursor + 20),
      expanded: buffer.readUInt32LE(cursor + 24), offset: buffer.readUInt32LE(cursor + 42),
    });
    cursor = next;
  }
  let size = 0;
  return name => {
    const entry = parts.get(name);
    if (!entry) return '';
    size += entry.expanded;
    const at = entry.offset;
    if (size > maxXml || entry.encrypted || ![0, 8].includes(entry.method) || at + 30 > end || buffer.readUInt32LE(at) !== 0x04034b50) {
      throw new Error('Unsupported or oversized workbook entry.');
    }
    const start = at + 30 + buffer.readUInt16LE(at + 26) + buffer.readUInt16LE(at + 28);
    if (start + entry.size > end) throw new Error('Invalid workbook entry data.');
    const bytes = buffer.subarray(start, start + entry.size);
    const xml = entry.method === 8 ? inflateRawSync(bytes, { maxOutputLength: Math.max(1, entry.expanded) }) : bytes;
    if (xml.length !== entry.expanded || crc32(xml) !== entry.checksum) throw new Error('Workbook integrity check failed.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(xml);
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text) || (sandbox && /TargetMode\s*=\s*['"]External['"]/i.test(text))) throw new Error('External XML declarations and relationships are unsupported.');
    return text;
  };
}

function decodeXml(text) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return text.replace(/&(#x[\da-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    if (Object.hasOwn(named, entity)) return named[entity];
    const codePoint = entity.startsWith('#x') ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    if (codePoint > 0x10ffff) throw new Error('Invalid workbook text.');
    return String.fromCodePoint(codePoint);
  });
}

function attribute(xml, name) {
  return decodeXml(xml.match(new RegExp(`(?:^|\\s)${name}=(?:"([^"]*)"|'([^']*)')`))?.slice(1).find(value => value !== undefined) ?? '');
}

function richText(xml) {
  return [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(match => decodeXml(match[1])).join('');
}

export function readWorkbook(buffer, rowLimit, { sandbox = false, columnLimit = 75 } = {}) {
  const get = openZip(buffer, sandbox);
  const workbook = get('xl/workbook.xml');
  if (sandbox && [...workbook.matchAll(/<sheet\b/g)].length !== 1) throw new Error('Use a workbook with one worksheet.');
  const relations = get('xl/_rels/workbook.xml.rels');
  const firstSheet = workbook.match(/<sheet\b([^>]*)>/)?.[1];
  if (!firstSheet) throw new Error('The workbook has no worksheets.');
  const relationship = attribute(firstSheet, 'r:id');
  const relation = [...relations.matchAll(/<Relationship\b([^>]*)>/g)].find(match => attribute(match[1], 'Id') === relationship);
  const target = relation && attribute(relation[1], 'Target');
  const sheetName = target?.startsWith('/') ? target.slice(1) : `xl/${target}`;
  if (!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(sheetName)) throw new Error('Unsupported worksheet location.');
  const sheet = get(sheetName);
  if (!sheet) throw new Error('The first worksheet could not be read.');
  const sharedStrings = get('xl/sharedStrings.xml');
  if (sandbox) {
    if (/<(?:[\w.-]+:)?f(?:\s|>|\/)/i.test(sheet)) throw new Error('Replace worksheet formulas with values before importing.');
    // Pass only the inspected parts to the parser. Unknown ZIP entries are never inflated by SheetJS.
    const contents = get('[Content_Types].xml');
    const mainPart = [...contents.matchAll(/<Override\b([^>]*)>/g)].find(match => attribute(match[1], 'PartName') === '/xl/workbook.xml');
    if (!mainPart || attribute(mainPart[1], 'ContentType') !== 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml') {
      throw new Error('Use a standard XLSX workbook without macros.');
    }
    const vetted = {
      '_rels/.rels': get('_rels/.rels'), 'xl/workbook.xml': workbook, 'xl/_rels/workbook.xml.rels': relations,
      [sheetName]: sheet, 'xl/sharedStrings.xml': sharedStrings,
    };
    const manifest = contents.replace(/<Override\b[^>]*\/>/g, part => Object.hasOwn(vetted, attribute(part, 'PartName').slice(1)) ? part : '');
    const workbookData = XLSX.read(createZip({ '[Content_Types].xml': manifest, ...vetted }),
      { type: 'buffer', sheetRows: rowLimit + 1, cellHTML: false, cellStyles: false });
    const worksheet = workbookData.Sheets[workbookData.SheetNames[0]];
    if (!worksheet?.['!ref']) return [];
    const bounds = XLSX.utils.decode_range(worksheet['!fullref'] ?? worksheet['!ref']);
    if (bounds.e.r >= rowLimit || bounds.e.c >= columnLimit) throw new Error(`Use at most ${rowLimit - 1} data rows and ${columnLimit} columns in the first worksheet.`);
    const rows = [];
    for (let row = 0; row <= bounds.e.r; row++) {
      const fields = [];
      for (let column = 0; column <= bounds.e.c; column++) {
        const cell = worksheet[XLSX.utils.encode_cell({ r: row, c: column })];
        const value = String(cell?.v ?? '');
        if (cell?.f || value.length > 10_000) throw new Error('Use values up to 10,000 characters and remove formulas.');
        fields.push(value);
      }
      while (row !== 0 && fields.at(-1) === '') fields.pop();
      if (fields.some(value => value.trim())) rows.push(Object.defineProperty(fields, 'sourceRow', { value: row + 1 }));
    }
    return rows;
  }
  const strings = [...sharedStrings.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(match => richText(match[1]));
  const rows = [];
  let rowNumber = 0;
  for (const [, rowAttributes, cells] of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    rowNumber += 1;
    const row = [];
    for (const [, attributes, content] of (cells ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = attribute(attributes, 'r').match(/^[A-Z]+/)?.[0];
      const offset = column ? [...column].reduce((number, letter) => number * 26 + letter.charCodeAt(0) - 64, 0) - 1 : row.length;
      if (offset >= columnLimit) throw new Error(`Worksheets can have at most ${columnLimit} columns.`);
      if (/<f(?:\s|>|\/)/.test(content ?? '')) throw new Error('Replace worksheet formulas with values before importing.');
      const type = attribute(attributes, 't');
      const raw = decodeXml(content?.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '');
      const value = type === 'inlineStr' ? richText(content ?? '') : type === 's' ? (strings[Number(raw)] ?? '') : raw;
      if (value.length > 10_000) throw new Error('A workbook field exceeds 10,000 characters.');
      row[offset] = value;
    }
    if (row.some(value => value.trim())) {
      Object.defineProperty(row, 'sourceRow', { value: Number(attribute(rowAttributes, 'r')) || rowNumber });
      rows.push(row);
    }
    if (rows.length > rowLimit) throw new Error('Workbook exceeds the row limit.');
  }
  return rows;
}

function escapeXml(value) {
  const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"']/g, character => escaped[character]);
}

export function createZip(parts) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, value] of Object.entries(parts)) {
    const path = Buffer.from(name), bytes = Buffer.from(value), checksum = crc32(bytes);
    const entry = Buffer.alloc(30), index = Buffer.alloc(46);
    entry.writeUInt32LE(0x04034b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(33, 12);
    entry.writeUInt32LE(checksum, 14); entry.writeUInt32LE(bytes.length, 18); entry.writeUInt32LE(bytes.length, 22);
    entry.writeUInt16LE(path.length, 26);
    index.writeUInt32LE(0x02014b50); index.writeUInt16LE(20, 4); index.writeUInt16LE(20, 6); index.writeUInt16LE(33, 14);
    index.writeUInt32LE(checksum, 16); index.writeUInt32LE(bytes.length, 20); index.writeUInt32LE(bytes.length, 24);
    index.writeUInt16LE(path.length, 28); index.writeUInt32LE(offset, 42);
    local.push(entry, path, bytes);
    central.push(index, path);
    offset += entry.length + path.length + bytes.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

export function writeWorkbook(rows) {
  const namespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relation = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const table = rows.map((row, index) => `<row r="${index + 1}">${row.map(value =>
    typeof value === 'number' ? `<c><v>${value}</v></c>` : `<c t="inlineStr"><is><t xml:space="preserve">${escapeXml(value ?? '')}</t></is></c>`
  ).join('')}</row>`).join('');
  return createZip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="${relation}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${namespace}" xmlns:r="${office}"><sheets><sheet name="Trace" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${relation}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${namespace}"><sheetData>${table}</sheetData></worksheet>`,
  });
}
