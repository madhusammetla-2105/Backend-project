const { inflateRawSync } = require('zlib');

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 128;
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function fail() {
  throw new Error('Invalid or oversized Excel archive');
}

/** Inspect and actually inflate each OOXML member with a strict expansion limit
 * before handing an uploaded archive to the spreadsheet parser.
 */
function validateXlsxZip(buffer) {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) fail();

  const minEocd = Math.max(0, buffer.length - 65557);
  let end = -1;
  for (let pos = buffer.length - 22; pos >= minEocd; pos--) {
    if (buffer.readUInt32LE(pos) === 0x06054b50 &&
        pos + 22 + buffer.readUInt16LE(pos + 20) === buffer.length) {
      end = pos;
      break;
    }
  }
  if (end < 0) fail();

  // No multipart ZIP, ZIP64, encryption, or oversized entry tables.
  const entries = buffer.readUInt16LE(end + 10);
  const centralSize = buffer.readUInt32LE(end + 12);
  const centralStart = buffer.readUInt32LE(end + 16);
  if (buffer.readUInt16LE(end + 4) !== 0 || buffer.readUInt16LE(end + 6) !== 0 ||
      buffer.readUInt16LE(end + 8) !== entries || entries < 1 || entries > MAX_ZIP_ENTRIES ||
      centralStart + centralSize !== end) fail();

  let pos = centralStart;
  let uncompressedTotal = 0;
  const names = new Set();
  const intervals = [];
  for (let entry = 0; entry < entries; entry++) {
    if (pos + 46 > end || buffer.readUInt32LE(pos) !== 0x02014b50) fail();
    const flags = buffer.readUInt16LE(pos + 8);
    const method = buffer.readUInt16LE(pos + 10);
    const compressed = buffer.readUInt32LE(pos + 20);
    const uncompressed = buffer.readUInt32LE(pos + 24);
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const offset = buffer.readUInt32LE(pos + 42);
    const fileEnd = pos + 46 + nameLength + extraLength + commentLength;
    uncompressedTotal += uncompressed;

    if ((flags & 1) !== 0 || ![0, 8].includes(method) ||
        buffer.readUInt16LE(pos + 34) !== 0 || fileEnd > end || nameLength < 1 || nameLength > 512 ||
        uncompressedTotal > MAX_UNCOMPRESSED_BYTES || offset + 30 > centralStart ||
        buffer.readUInt32LE(offset) !== 0x04034b50) fail();

    const nameBytes = buffer.subarray(pos + 46, pos + 46 + nameLength);
    const name = nameBytes.toString('utf8');
    if (name.startsWith('/') || name.includes('\\') || name.includes('\u0000') ||
        name.split('/').includes('..') || names.has(name)) fail();
    names.add(name);

    const localFlags = buffer.readUInt16LE(offset + 6);
    const localMethod = buffer.readUInt16LE(offset + 8);
    const localNameLength = buffer.readUInt16LE(offset + 26);
    const localExtraLength = buffer.readUInt16LE(offset + 28);
    const dataStart = offset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressed;
    if (dataStart > centralStart || dataEnd > centralStart ||
        localFlags !== flags || localMethod !== method || localNameLength !== nameLength ||
        !nameBytes.equals(buffer.subarray(offset + 30, offset + 30 + localNameLength))) fail();
    if ((flags & 8) === 0 &&
        (buffer.readUInt32LE(offset + 18) !== compressed || buffer.readUInt32LE(offset + 22) !== uncompressed)) fail();
    // Verify expansion against the actual stream, not attacker-supplied ZIP size claims.
    const data = buffer.subarray(dataStart, dataEnd);
    if (method === 0 ? compressed !== uncompressed :
        inflateRawSync(data, { maxOutputLength: Math.max(1, uncompressed) }).length !== uncompressed) fail();

    intervals.push([offset, dataEnd]);
    pos = fileEnd;
  }
  if (pos !== end || !names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) fail();
  intervals.sort((a, b) => a[0] - b[0]);
  if (intervals.some((range, i) => i > 0 && range[0] < intervals[i - 1][1])) fail();
}

const validateExcelFile = (buffer, fileName) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Excel uploads must be 2 MB or smaller');
  }
  if (fileName.endsWith('.xlsx')) validateXlsxZip(buffer);
  else if (fileName.endsWith('.xls')) {
    if (buffer.length < OLE_SIGNATURE.length || !buffer.subarray(0, OLE_SIGNATURE.length).equals(OLE_SIGNATURE)) fail();
  } else {
    throw new Error('Only Excel files (.xlsx and .xls) are accepted');
  }
};

module.exports = { validateExcelFile, MAX_UPLOAD_BYTES };
