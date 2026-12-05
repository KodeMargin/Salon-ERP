// A .zip of text files (1.10 data export), deflated. Only node:zlib: `node --test` loads this file directly.
import { crc32, deflateRawSync } from "node:zlib";

/** Zip archive bytes for `files` (name → content). No zip64: fine below 4 GB, far past any salon's CSVs. */
export function zip(files: Record<string, string>) {
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content), data = deflateRawSync(raw), fname = Buffer.from(name);
    const common = (h: Buffer, at: number) => {
      h.writeUInt16LE(20, at); h.writeUInt16LE(0x0800, at + 2); h.writeUInt16LE(8, at + 4); // version, UTF-8 names, deflate
      h.writeUInt16LE(0x21, at + 8); // DOS date 1980-01-01, time 00:00: the export's date is in its filename
      h.writeUInt32LE(crc32(raw), at + 10); h.writeUInt32LE(data.length, at + 14); h.writeUInt32LE(raw.length, at + 18);
      h.writeUInt16LE(fname.length, at + 22);
    };
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); common(lh, 4);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); common(ch, 6); ch.writeUInt32LE(offset, 42);
    local.push(lh, fname, data);
    central.push(ch, fname);
    offset += 30 + fname.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
