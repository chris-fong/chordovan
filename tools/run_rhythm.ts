// Prints what the panel would show at each heard moment, 4 s behind the tracker, for a 22.05 kHz mono float32 file. Usage: node tools/run_rhythm.ts <file> [from s] [to s] [json list of chord-change times]
import { readFileSync } from 'node:fs';
import { RhythmTracker } from '../src/analysis/rhythm.ts';

const [file, from = '0', to = '1e9', chords] = process.argv.slice(2), RATE = 22050, STEP = Math.floor(RATE / 4);
const bytes = readFileSync(file), all = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const x = all.subarray(Math.round(+from * RATE), Math.min(all.length, Math.round(+to * RATE))), r = new RhythmTracker(RATE);
const changes: number[] = chords ? JSON.parse(readFileSync(chords, 'utf8')).map((t: number) => t - +from).filter((t: number) => t > 0) : [];
let last = '', c = 0;
for (let at = 0; at + STEP <= x.length; at += STEP) {
  r.push(x.subarray(at, at + STEP));
  while (c < changes.length && changes[c] + 1.3 <= (at + STEP) / RATE) r.noteChordChange(changes[c++], 1);       // as late as the live engine reports them
  r.update();
  const heard = (at + STEP) / RATE - 4, m = r.readingAt(heard).meter, bpm = r.readingAt(heard).bpm, line = `${m ? `${m.beats}/${m.unit}` : '-'} ${process.env.METRE_ONLY ? '' : bpm ? Math.round(bpm) : '-'}`;
  if (line !== last) { console.log(`${(+from + heard).toFixed(1).padStart(6)} s  ${line}`); last = line; }
}
if (process.env.FINAL) {
  console.log('with the whole song heard:'); last = '';
  for (let t = 0; t < x.length / RATE; t += 0.25) { const m = r.readingAt(t), line = `${m.meter ? `${m.meter.beats}/${m.meter.unit}` : '-'} ${m.bpm ? m.bpm.toFixed(1) : '-'}`; if (line !== last) { console.log(`${(+from + t).toFixed(1).padStart(6)} s  ${line}`); last = line; } }
}
