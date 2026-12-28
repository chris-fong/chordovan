import { expect, test } from 'vitest';
import { Session } from '../../src/extension/session.ts';

test('a click starts, a second click stops', () => {
  const s = new Session();
  expect(s.onToolbarClick(1)).toEqual([{ do: 'start', tabId: 1 }]);
  expect(s.activeTab).toBe(1);
  expect(s.onToolbarClick(1)).toEqual([{ do: 'stop', tabId: 1 }]);
  expect(s.activeTab).toBeNull();
});
test('a click on another tab stops the first, then starts the second', () => {
  const s = new Session(); s.onToolbarClick(1);
  expect(s.onToolbarClick(2)).toEqual([{ do: 'stop', tabId: 1 }, { do: 'start', tabId: 2 }]);
});
test('a tab that goes away is stopped, and can be started again', () => {
  const s = new Session(); s.onToolbarClick(1);
  expect(s.onTabGone(1)).toEqual([{ do: 'stop', tabId: 1 }]);
  expect(s.onToolbarClick(1)).toEqual([{ do: 'start', tabId: 1 }]);
});
test('another tab going away changes nothing', () => {
  const s = new Session(); s.onToolbarClick(1);
  expect(s.onTabGone(2)).toEqual([]);
  expect(s.activeTab).toBe(1);
});
test('the epoch rises on every start and seek, not on pause or play', () => {
  const s = new Session(); s.onToolbarClick(1); const e = s.epoch;
  s.onMedia('pause'); s.onMedia('play'); expect(s.epoch).toBe(e);
  s.onMedia('seek'); s.onMedia('seek'); expect(s.epoch).toBe(e + 2);
  s.onToolbarClick(1); s.onToolbarClick(1); expect(s.epoch).toBe(e + 3);
});
test('survives the background being suspended', () => {
  const s = new Session(); s.onToolbarClick(4);
  const back = new Session(JSON.parse(JSON.stringify(s)));
  expect(back.activeTab).toBe(4); expect(back.epoch).toBe(s.epoch);
  expect(back.onToolbarClick(4)).toEqual([{ do: 'stop', tabId: 4 }]);
});
