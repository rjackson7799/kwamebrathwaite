/** Packs files into an uncompressed ZIP. Enough for photos, which do not compress further. */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

export function createZip(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let offset = 0
  for (const { name, data } of files) {
    const nameBytes = new TextEncoder().encode(name)
    // Fields shared by the local header and the directory entry.
    const shared = new DataView(new ArrayBuffer(26))
    shared.setUint16(0, 20, true) // version needed
    shared.setUint16(2, 0x0800, true) // names are UTF-8
    shared.setUint16(8, 0x21, true) // 1 January 1980; the format has no "unknown"
    shared.setUint32(10, crc32(data), true)
    shared.setUint32(14, data.length, true)
    shared.setUint32(18, data.length, true)
    shared.setUint16(22, nameBytes.length, true)
    const sharedBytes = new Uint8Array(shared.buffer)

    const tail = new DataView(new ArrayBuffer(14))
    tail.setUint32(10, offset, true)
    directory.push(
      Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), sharedBytes, new Uint8Array(tail.buffer), nameBytes,
    )
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), sharedBytes, nameBytes, data)
    offset += 30 + nameBytes.length + data.length
  }
  const directorySize = directory.reduce((n, p) => n + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)

  const out = new Uint8Array(offset + directorySize + 22)
  let at = 0
  for (const part of [...parts, ...directory, new Uint8Array(end.buffer)]) {
    out.set(part, at)
    at += part.length
  }
  return out
}
