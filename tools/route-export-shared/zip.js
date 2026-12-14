const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  return value;
});
const ZIP32_LIMIT = 0xffffffff;

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function header(size, write) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  write((offset, value) => view.setUint16(offset, value, true),
    (offset, value) => view.setUint32(offset, value, true));
  return bytes;
}

function fileHeader(entry, isCentral) {
  const { name, checksum, original, packed, method, offset } = entry;
  return header(isCentral ? 46 : 30, (u16, u32) => {
    const start = isCentral ? 2 : 0;
    u32(0, isCentral ? 0x02014b50 : 0x04034b50);
    if (isCentral) {
      // macOS unzip applies legacy OEM decoding to DOS-created ZIPs.
      u16(4, (3 << 8) | 20); // ZIP 2.0, Unix creator.
      u32(38, 0o100644 << 16);
      u32(42, offset);
    }
    u16(start + 4, 20);
    u16(start + 6, 0x800); // UTF-8 filenames.
    u16(start + 8, method);
    u16(start + 12, 0x21); // Fixed ZIP epoch, 1980-01-01.
    u32(start + 14, checksum);
    u32(start + 18, packed);
    u32(start + 22, original);
    u16(start + 26, name.length);
  });
}

export async function makeZip(entries, signal) {
  if (!entries.length || entries.length >= 0xffff)
    throw new Error("The number of files is outside the ZIP limit.");
  const parts = [];
  const directory = [];
  const seen = new Set();
  let offset = 0;
  let centralSize = 0;
  for (const { filename, blob } of entries) {
    signal?.throwIfAborted();
    if (!filename || /[/\\]/.test(filename) || filename.startsWith(".") || seen.has(filename))
      throw new Error("Archive filenames must be unique and at the root.");
    seen.add(filename);
    const name = encoder.encode(filename);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const stream = blob.stream().pipeThrough(new CompressionStream("deflate-raw"), { signal });
    const compressed = await new Response(stream).blob();
    const useCompression = compressed.size < blob.size;
    const payload = useCompression ? compressed : blob;
    const entry = {
      name, offset, method: useCompression ? 8 : 0, checksum: crc32(bytes),
      original: blob.size, packed: payload.size,
    };
    if (name.length >= 0xffff || blob.size >= ZIP32_LIMIT
      || offset + 30 + name.length + payload.size >= ZIP32_LIMIT)
      throw new Error("The archive exceeds the ZIP size limit.");
    parts.push(fileHeader(entry, false), name, payload);
    directory.push(fileHeader(entry, true), name);
    offset += 30 + name.length + payload.size;
    centralSize += 46 + name.length;
  }
  if (offset + centralSize >= ZIP32_LIMIT) throw new Error("The archive exceeds the ZIP size limit.");
  const end = header(22, (u16, u32) => {
    u32(0, 0x06054b50);
    u16(8, entries.length);
    u16(10, entries.length);
    u32(12, centralSize);
    u32(16, offset);
  });
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}
