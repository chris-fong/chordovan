import { expect, test } from 'vitest';
import { SteadyText } from '../../src/extension/steadyText.ts';

test('the first value shows at once, a flash of another never does', () => {
  const s = new SteadyText(1000); expect(s.take('', 0)).toBe(''); expect(s.take('4/4', 100)).toBe('4/4');
  expect(s.take('7/4', 5000)).toBe('4/4'); expect(s.take('7/4', 5500)).toBe('4/4'); expect(s.take('', 5600)).toBe('4/4'); expect(s.take('4/4', 5800)).toBe('4/4');
});
test('a value that lasts takes over', () => { const s = new SteadyText(1000); s.take('4/4', 0); expect(s.take('7/4', 2000)).toBe('4/4'); expect(s.take('7/4', 3000)).toBe('7/4'); expect(s.take('', 4000)).toBe('7/4'); expect(s.take('', 5001)).toBe(''); });
test('forgets when told', () => { const s = new SteadyText(1000); s.take('4/4', 0); s.clear(); expect(s.take('', 10)).toBe(''); expect(s.take('3/4', 20)).toBe('3/4'); });
