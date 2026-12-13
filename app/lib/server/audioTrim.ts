// Keeps only part of a song, at most half of it, so the shop never stores or plays
// a full track. The admin picks the part (start and end, in seconds); without a
// choice the first half is kept. No re-encoding and no external tools:
// - MP3: whole frames are kept (ID3 tags and the Xing/Info/VBRI header frame, which
//   would report the full length, are dropped). Same quality as the upload.
// - WAV: whole samples are kept, with a short fade-in (when it doesn't start at the
//   beginning) and fade-out.

export type TrimmedSong = {
  data: Buffer;
  contentType: "audio/mpeg" | "audio/wav";
  extension: "mp3" | "wav";
  /** Where the kept part starts in the original, and how long it plays. */
  start: number;
  seconds: number;
  originalSeconds: number;
};

export type TrimRange = { start?: number; end?: number };

/** The longest part that may be kept, as a share of the whole song. */
export const MAX_SHARE = 0.5;
const MIN_SECONDS = 5;
const FADE_OUT_SECONDS = 3;
const FADE_IN_SECONDS = 0.5;

/** How long an MP3 or WAV plays, or null for other formats (or unreadable files). */
export function songSeconds(input: Buffer): number | null {
  const whole = trimSong(input, { start: 0 }, 1);
  return "error" in whole ? null : whole.originalSeconds;
}

export function trimSong(input: Buffer, range: TrimRange = {}, maxShare = MAX_SHARE): TrimmedSong | { error: string } {
  const share = Math.min(1, Math.max(0.01, maxShare));
  if (input.length >= 12 && input.toString("ascii", 0, 4) === "RIFF" && input.toString("ascii", 8, 12) === "WAVE") {
    return trimWav(input, range, share);
  }
  return trimMp3(input, range, share);
}

/**
 * Turns the admin's start/end into a kept span (in seconds) no longer than half the
 * song. A span that is too long keeps its start and is shortened.
 */
function chooseSpan(total: number, range: TrimRange, share: number): { start: number; end: number } | { error: string } {
  const longest = total * share;
  if (longest < MIN_SECONDS) return { error: "That song is too short. Choose a longer file." };
  const start = Math.min(Math.max(0, Number.isFinite(range.start) ? Number(range.start) : 0), total - MIN_SECONDS);
  let end = Number.isFinite(range.end) ? Number(range.end) : start + longest;
  end = Math.min(end, total, start + longest);
  if (end - start < MIN_SECONDS) return { error: `Keep at least ${MIN_SECONDS} seconds of the song.` };
  return { start, end };
}

// ---- MP3 ----------------------------------------------------------------------

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

type Frame = { offset: number; length: number; samples: number; sampleRate: number };

/** Reads an MPEG audio Layer III frame header at `offset`, or null if there isn't one. */
function frameAt(data: Buffer, offset: number): Frame | null {
  if (offset + 4 > data.length) return null;
  const header = data.readUInt32BE(offset);
  if ((header >>> 21) !== 0x7ff) return null;
  const version = (header >>> 19) & 3; // 3 = MPEG 1, 2 = MPEG 2, 0 = MPEG 2.5
  const layer = (header >>> 17) & 3; // 1 = Layer III
  const bitrateIndex = (header >>> 12) & 15;
  const rateIndex = (header >>> 10) & 3;
  const padding = (header >>> 9) & 1;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
  const sampleRate = SAMPLE_RATES[version][rateIndex];
  const kbps = (version === 3 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex];
  const length = Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / sampleRate) + padding;
  if (length < 24 || offset + length > data.length) return null;
  return { offset, length, samples: version === 3 ? 1152 : 576, sampleRate };
}

/** A Xing/Info/VBRI frame describes the whole file; it carries no sound. */
function isVbrHeaderFrame(data: Buffer, frame: Frame): boolean {
  const body = data.toString("latin1", frame.offset, frame.offset + Math.min(frame.length, 64));
  return body.includes("Xing") || body.includes("Info") || body.includes("VBRI");
}

function trimMp3(data: Buffer, range: TrimRange, share: number): TrimmedSong | { error: string } {
  let offset = 0;
  // ID3v2 tag(s) at the start: "ID3", version, flags, 4-byte syncsafe size.
  while (offset + 10 <= data.length && data.toString("latin1", offset, offset + 3) === "ID3") {
    const size = ((data[offset + 6] & 0x7f) << 21) | ((data[offset + 7] & 0x7f) << 14) | ((data[offset + 8] & 0x7f) << 7) | (data[offset + 9] & 0x7f);
    offset += 10 + size + ((data[offset + 5] & 0x10) ? 10 : 0);
  }
  const frames: Frame[] = [];
  let sampleRate = 0;
  let skipped = 0;
  while (offset + 4 <= data.length) {
    const frame = frameAt(data, offset);
    // A real frame is followed by another frame (or the end); otherwise keep looking.
    const confirmed = frame && (offset + frame.length + 4 > data.length || frameAt(data, offset + frame.length));
    if (!frame || !confirmed || (sampleRate && frame.sampleRate !== sampleRate)) {
      offset += 1;
      skipped += 1;
      if (!frames.length && skipped > 64 * 1024) break;
      continue;
    }
    if (!frames.length && isVbrHeaderFrame(data, frame)) {
      offset += frame.length;
      continue;
    }
    sampleRate = frame.sampleRate;
    frames.push(frame);
    offset += frame.length;
  }
  if (frames.length < 40) return { error: "That file isn't an MP3 we can read. Choose an MP3 or WAV file." };
  const frameSeconds = frames[0].samples / sampleRate;
  const total = frames.length * frameSeconds;
  const span = chooseSpan(total, range, share);
  if ("error" in span) return span;
  const first = Math.floor(span.start / frameSeconds);
  // Never more frames than allowed (half the song), whatever the rounding.
  const count = Math.min(Math.round((span.end - span.start) / frameSeconds), Math.floor(frames.length * share), frames.length - first);
  const keep = frames.slice(first, first + count);
  return {
    data: Buffer.concat(keep.map((frame) => data.subarray(frame.offset, frame.offset + frame.length))),
    contentType: "audio/mpeg",
    extension: "mp3",
    start: first * frameSeconds,
    seconds: keep.length * frameSeconds,
    originalSeconds: total,
  };
}

// ---- WAV ----------------------------------------------------------------------

function trimWav(data: Buffer, range: TrimRange, share: number): TrimmedSong | { error: string } {
  let offset = 12;
  let format: { audioFormat: number; channels: number; sampleRate: number; bits: number; blockAlign: number; chunk: Buffer } | null = null;
  let pcm: Buffer | null = null;
  while (offset + 8 <= data.length) {
    const id = data.toString("ascii", offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    const body = data.subarray(offset + 8, Math.min(data.length, offset + 8 + size));
    if (id === "fmt " && body.length >= 16) {
      format = {
        audioFormat: body.readUInt16LE(0),
        channels: body.readUInt16LE(2),
        sampleRate: body.readUInt32LE(4),
        blockAlign: body.readUInt16LE(12),
        bits: body.readUInt16LE(14),
        chunk: Buffer.from(body),
      };
    } else if (id === "data") {
      pcm = body;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (!format || !pcm || !format.blockAlign || !format.sampleRate) return { error: "That WAV file couldn't be read. Choose another file." };
  const totalBlocks = Math.floor(pcm.length / format.blockAlign);
  const span = chooseSpan(totalBlocks / format.sampleRate, range, share);
  if ("error" in span) return span;
  const firstBlock = Math.floor(span.start * format.sampleRate);
  const keepBlocks = Math.min(Math.round((span.end - span.start) * format.sampleRate), Math.floor(totalBlocks * share), totalBlocks - firstBlock);
  const kept = Buffer.from(pcm.subarray(firstBlock * format.blockAlign, (firstBlock + keepBlocks) * format.blockAlign));

  // Fade in (when cut from the middle) and out, on 16-bit PCM, the usual WAV.
  if (format.audioFormat === 1 && format.bits === 16) {
    const { channels, blockAlign, sampleRate } = format;
    const scale = (block: number, gain: number) => {
      for (let channel = 0; channel < channels; channel += 1) {
        const at = block * blockAlign + channel * 2;
        kept.writeInt16LE(Math.round(kept.readInt16LE(at) * gain), at);
      }
    };
    const fadeOut = Math.min(keepBlocks, Math.round(Math.min(FADE_OUT_SECONDS, keepBlocks / sampleRate / 4) * sampleRate));
    for (let block = keepBlocks - fadeOut; block < keepBlocks; block += 1) scale(block, (keepBlocks - block) / fadeOut);
    if (firstBlock > 0) {
      const fadeIn = Math.min(keepBlocks - fadeOut, Math.round(FADE_IN_SECONDS * sampleRate));
      for (let block = 0; block < fadeIn; block += 1) scale(block, block / fadeIn);
    }
  }

  const header = Buffer.alloc(12 + 8 + format.chunk.length + 8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(header.length - 8 + kept.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(format.chunk.length, 16);
  format.chunk.copy(header, 20);
  header.write("data", 20 + format.chunk.length, "ascii");
  header.writeUInt32LE(kept.length, 24 + format.chunk.length);
  return {
    data: Buffer.concat([header, kept]),
    contentType: "audio/wav",
    extension: "wav",
    start: firstBlock / format.sampleRate,
    seconds: keepBlocks / format.sampleRate,
    originalSeconds: totalBlocks / format.sampleRate,
  };
}
