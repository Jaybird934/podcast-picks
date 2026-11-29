// mp3slice.js - build ONE continuous MP3 from chosen time ranges of a source MP3, by copying whole
// frames. There is no decoding and no re-encoding, so it is light enough for a phone, and the result
// is an ordinary file the OS media player plays. Lock screen, pause and seeking then come for free,
// with no page timer deciding when a segment ends.
//
// Why frames: an MP3 is a chain of small self-describing frames, 1152 samples each (26.12 ms at
// 44.1 kHz). Copying the frames that cover [start, end) of each pick, back to back, gives a valid
// stream. Cuts snap to the nearest frame boundary, which is at most 13 ms away. The first frame of
// each slice may lose its bit-reservoir bytes, and decoders render that one frame as near-silence.
// The segment times already sit on sustained pauses, so this is not audible.
//
// LIMIT: seeking in the stitched file is byte-proportional, which is exact only for CONSTANT bitrate.
// scan() reports `cbr`, and the page refuses a VBR source rather than seek inaccurately.
//
// Works in the browser (window.Mp3Slice) and in Node (module.exports), so the test runs the SAME code.
(function (root) {
  const BR = {   // kbps by [mpeg1?][layer3 bitrate index]
    1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  };
  const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

  function header(b, i) {          // parse a Layer III frame header at i, or null
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    if (ver === 1 || layer !== 1) return null;                    // reserved version, or not Layer III
    const bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (bri === 0 || bri === 15 || sri === 3) return null;
    const m1 = ver === 3, kbps = BR[m1 ? 1 : 2][bri], sr = SR[ver][sri];
    const spf = m1 ? 1152 : 576, len = Math.floor((spf / 8) * kbps * 1000 / sr) + pad;
    return { len, sr, spf, kbps, bri };
  }

  // Index every audio frame: offsets[k], lengths[k]. Skips an ID3v2 tag and a Xing/Info header frame.
  function scan(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let i = 0;
    if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {        // "ID3": syncsafe size + 10-byte header
      i = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
      if (b[5] & 0x10) i += 10;                                    // footer present
    }
    const off = [], len = [];
    let sr = 0, spf = 0, bri = -1, cbr = true;
    while (i + 4 <= b.length) {
      const h = header(b, i);
      // Require the NEXT header to line up too, so a stray 0xFF in audio data is not taken as a frame.
      if (!h || (i + h.len + 4 <= b.length && !header(b, i + h.len))) { i++; continue; }
      if (!sr) { sr = h.sr; spf = h.spf; }
      if (h.sr !== sr) { i++; continue; }
      if (off.length === 0 && isInfoFrame(b, i, h.len)) { i += h.len; continue; }
      if (bri < 0) bri = h.bri; else if (h.bri !== bri) cbr = false;
      off.push(i); len.push(h.len); i += h.len;
    }
    if (!off.length) throw new Error("no MP3 audio frames found");
    return { bytes: b, off, len, sr, spf, frameSec: spf / sr, cbr, count: off.length };
  }
  function isInfoFrame(b, i, n) {
    const s = String.fromCharCode.apply(null, b.subarray(i, Math.min(i + n, i + 64)));
    return s.includes("Xing") || s.includes("Info");
  }

  // ranges: [{key, start, end}] in play order. Returns the stitched bytes plus a chapter map in the
  // NEW file's timeline: [{key, start, end}] where start/end are seconds in the stitched audio.
  function stitch(idx, ranges) {
    const fs = idx.frameSec, parts = [], chapters = [];
    let total = 0, frames = 0;
    for (const r of ranges) {
      const f0 = Math.max(0, Math.round(r.start / fs)), f1 = Math.min(idx.count, Math.round(r.end / fs));
      if (f1 <= f0) throw new Error("empty range for " + r.key);
      const a = idx.off[f0], z = idx.off[f1 - 1] + idx.len[f1 - 1];
      parts.push(idx.bytes.subarray(a, z)); total += z - a;
      chapters.push({ key: r.key, start: frames * fs, end: (frames + f1 - f0) * fs,
                      srcStart: f0 * fs, srcEnd: f1 * fs });
      frames += f1 - f0;
    }
    const out = new Uint8Array(total); let p = 0;
    for (const s of parts) { out.set(s, p); p += s.length; }
    return { bytes: out, chapters, duration: frames * fs };
  }

  const api = { scan, stitch };
  if (typeof module === "object" && module.exports) module.exports = api; else root.Mp3Slice = api;
})(typeof window !== "undefined" ? window : globalThis);
