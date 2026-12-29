import type { Measure } from '../extension/chartLayout.ts';

const BLANK = /^\s*$/;
/** The chart as plain text, for a message or a note. A dot holds the chord; brackets join what falls inside one beat. */
export function chartText(title: string, about: string, measures: Measure[]): string {
  const bars = measures.map((m) => m.cells.map((c) => { const s = c.slots.flatMap((q) => (q.kind === 'chord' ? [q.name] : q.kind === 'hold' ? ['.'] : [])); return s.length > 1 ? `[${s.join(' ')}]` : s[0] ?? ''; }).filter((s) => !BLANK.test(s)).join(' '));
  const lines = new Map<number, string[]>();
  measures.forEach((m, i) => lines.set(m.line, [...(lines.get(m.line) ?? []), bars[i]]));
  const rows = [...lines.values()], width = (k: number): number => Math.max(0, ...rows.map((r) => [...(r[k] ?? '')].length));
  return [title, about, '', ...rows.map((r) => `| ${r.map((b, k) => b.padEnd(width(k))).join(' | ')} |`), ''].join('\n');
}
