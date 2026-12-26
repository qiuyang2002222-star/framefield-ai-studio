// ZIP STORE writer (PKWARE APPNOTE); UTF-8 names, bytes preserved.
const enc = new TextEncoder(),
  table = Uint32Array.from({ length: 256 }, (_, i) => {
    let v = i;
    for (let k = 0; k < 8; k++) v = v & 1 ? 0xedb88320 ^ (v >>> 1) : v >>> 1;
    return v >>> 0;
  });
function crc(bytes) {
  let v = 0xffffffff;
  for (const b of bytes) v = table[(v ^ b) & 255] ^ (v >>> 8);
  return (v ^ 0xffffffff) >>> 0;
}
function header(n) {
  const a = new Uint8Array(n),
    d = new DataView(a.buffer);
  return {
    a,
    w: (p, v) => d.setUint16(p, v, true),
    l: (p, v) => d.setUint32(p, v, true),
  };
}
export function zip(entries) {
  let off = 0,
    cs = 0;
  const locals = [],
    central = [];
  for (const [name, data] of entries) {
    const b = typeof data === "string" ? enc.encode(data) : data,
      n = enc.encode(name),
      sum = crc(b),
      h = header(30),
      c = header(46);
    h.l(0, 0x04034b50);
    h.w(4, 20);
    h.w(6, 2048);
    h.w(12, 33);
    h.l(14, sum);
    h.l(18, b.length);
    h.l(22, b.length);
    h.w(26, n.length);
    locals.push(h.a, n, b);
    c.l(0, 0x02014b50);
    c.w(4, 20);
    c.w(6, 20);
    c.w(8, 2048);
    c.w(14, 33);
    c.l(16, sum);
    c.l(20, b.length);
    c.l(24, b.length);
    c.w(28, n.length);
    c.l(42, off);
    central.push(c.a, n);
    cs += 46 + n.length;
    off += 30 + n.length + b.length;
  }
  const end = header(22);
  end.l(0, 0x06054b50);
  end.w(8, entries.length);
  end.w(10, entries.length);
  end.l(12, cs);
  end.l(16, off);
  return new Blob([...locals, ...central, end.a], { type: "application/zip" });
}
