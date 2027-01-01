/** A mono 8-bit PCM WAV of tone bursts: [seconds of tone, seconds of silence] pairs. */
export function wav(parts, rate = 8000) {
  const samples = [];
  for (const [tone, quiet] of parts) {
    for (let i = 0; i < Math.round(tone * rate); i++) samples.push(128 + Math.round(90 * Math.sin((2 * Math.PI * 440 * i) / rate)));
    for (let i = 0; i < Math.round(quiet * rate); i++) samples.push(128);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + samples.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, Buffer.from(samples)]);
}
