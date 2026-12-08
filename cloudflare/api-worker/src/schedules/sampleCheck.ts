/** Sarvam rejects reference clips longer than this. */
export const MAX_SAMPLE_SECONDS = 15;
const MIN_GOOD_SECONDS = 5;

/**
 * Best-effort duration of a voice sample in seconds: exact for 16-bit-or-any
 * PCM WAV, estimated from the first frame's bitrate for MP3 (exact for CBR).
 * Returns null for formats we cannot measure cheaply.
 */
export function sampleDurationSeconds(bytes: Uint8Array, contentType: string): number | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(...bytes.subarray(o, o + 4));

  if (bytes.length > 44 && tag(0) === 'RIFF' && tag(8) === 'WAVE') {
    let byteRate = 0;
    for (let o = 12; o + 8 <= bytes.length;) {
      const id = tag(o);
      const size = v.getUint32(o + 4, true);
      if (id === 'fmt ') byteRate = v.getUint32(o + 16, true);
      else if (id === 'data') {
        const len = Math.min(size, bytes.length - (o + 8));
        return byteRate > 0 ? len / byteRate : null;
      }
      o += 8 + size + (size & 1);
    }
    return null;
  }

  if (contentType.includes('mpeg') || contentType.includes('mp3')) {
    let o = 0;
    if (tag(0).startsWith('ID3') && bytes.length > 10) {
      o = 10 + ((bytes[6] & 0x7f) << 21 | (bytes[7] & 0x7f) << 14 | (bytes[8] & 0x7f) << 7 | (bytes[9] & 0x7f));
    }
    for (; o + 4 <= bytes.length && o < 200_000; o++) {
      if (bytes[o] !== 0xff || (bytes[o + 1] & 0xe0) !== 0xe0) continue;
      const version = (bytes[o + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
      const layer = (bytes[o + 1] >> 1) & 3;   // 1 = Layer III
      const br = bytes[o + 2] >> 4;
      if (version === 1 || layer !== 1 || br === 0 || br === 15) continue;
      const mpeg1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
      const mpeg2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
      const kbps = (version === 3 ? mpeg1 : mpeg2)[br];
      return (bytes.length - o) * 8 / (kbps * 1000);
    }
  }
  return null;
}

export interface SampleVerdict {
  error?: string;
  warning?: string;
}

export function checkSample(bytes: Uint8Array, contentType: string): SampleVerdict {
  const secs = sampleDurationSeconds(bytes, contentType);
  if (secs === null) return {};
  // Small tolerance: MP3 length is an estimate when the file is VBR.
  if (secs > MAX_SAMPLE_SECONDS + 1) {
    return {
      error: `Voice sample is about ${Math.round(secs)} s long. Use a clean, single-speaker clip of 10–${MAX_SAMPLE_SECONDS} s.`,
    };
  }
  if (secs < MIN_GOOD_SECONDS) {
    return {
      warning: `The sample is only about ${secs.toFixed(1)} s. A clean 10–${MAX_SAMPLE_SECONDS} s clip gives a noticeably more accurate clone.`,
    };
  }
  return {};
}
