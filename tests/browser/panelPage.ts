// Mounts the real panel with made-up music, for tests/browser/panel.mjs
import type { ChordEvent } from '../../src/analysis/engine.ts';
import type { BeatInBar } from '../../src/analysis/rhythm.ts';
import type { ChordLabel } from '../../src/analysis/types.ts';
import { barStrip } from '../../src/extension/barStrip.ts';
import { layoutChart } from '../../src/extension/chartLayout.ts';
import { loadFont } from '../../src/extension/font.ts';
import { Panel, type View } from '../../src/extension/panel.ts';
import { type ChordView, Timeline } from '../../src/extension/timeline.ts';

const label = (root: number, quality: ChordLabel['quality'], bass: number): ChordLabel => ({ root, quality, bass });
const LONG = [label(6, 'm7b5', 1), label(10, 'maj7', 8), label(8, 'm7b5', 3), label(3, 'add9', 10), null, label(6, 'sus4', 1), label(1, 'm7b5', 7)];
const PLAIN = [label(8, 'maj7', 8), label(7, 'm7', 7), label(0, '7', 4), label(5, 'm7', 5), label(3, 'maj', 7), label(1, 'maj7', 1), label(3, 'sus4', 3)];
Object.assign(globalThis, {
  loadFont: () => loadFont(document),
  make(view: View, beatsPerBar: number, chordEvery: number, plain = false, pickup = 0) {
    const t = new Timeline(), events: ChordEvent[] = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, startSec: i * chordEvery, label: (plain ? PLAIN : LONG)[i % (plain ? PLAIN : LONG).length], revised: false }));
    t.reset(1); t.detailed = true; t.add(1, events);
    const beats: BeatInBar[] = Array.from({ length: 120 }, (_, i) => ({ t: i * 0.5, bar: pickup ? Math.floor((i + beatsPerBar - pickup) / beatsPerBar) : 1 + Math.floor(i / beatsPerBar), at: (i + (pickup && beatsPerBar - pickup)) % beatsPerBar, beats: beatsPerBar, unit: 4 })), log: unknown[] = [];
    const panel = new Panel({ close: () => log.push('close'), transpose: (n) => log.push(n), settings: (s) => log.push(`${+s.metronome}${+s.detailed}${+s.numbers} ${s.countIn} ${s.volume}`), view: (v) => log.push(v), moved: (p) => log.push(p), seek: (sec) => log.push(`seek ${sec}`) }, { view });
    panel.mount(document); panel.setStatus('playing', 'Test');
    let all: ReturnType<typeof layoutChart<ChordView>> | undefined; panel.whole = true;
    const draw = (sec: number) => panel.draw({ sec, chords: t.chords, swing: Math.cos(Math.PI * (sec * 2)), moment: t.at(sec), strip: barStrip(beats, t.chords.map((c) => c.startSec), sec), measures: () => (all ??= layoutChart(beats, t.chords, -1, 1e9, true)), key: 'G\u266F minor, 5\u266F', bpm: 184, dotted: true, meter: '12/8' });
    draw(0.1);
    return { panel, draw, log, root: [...document.documentElement.children].at(-1)!.shadowRoot! };
  },
});
