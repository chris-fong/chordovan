import { expect, test } from 'vitest';
import { readLink } from '../../src/web/links.ts';

test.each([
  ['https://www.youtube.com/watch?v=rqEKPOGoZLY&list=PL1&t=30s', 'rqEKPOGoZLY'], ['https://youtu.be/rqEKPOGoZLY?si=abc', 'rqEKPOGoZLY'], ['youtube.com/shorts/rqEKPOGoZLY', 'rqEKPOGoZLY'],
  ['https://music.youtube.com/watch?v=rqEKPOGoZLY', 'rqEKPOGoZLY'], ['https://m.youtube.com/live/rqEKPOGoZLY', 'rqEKPOGoZLY'], ['https://www.youtube.com/embed/rqEKPOGoZLY', 'rqEKPOGoZLY'],
])('YouTube: %s', (text, id) => expect(readLink(text)).toEqual({ kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}`, site: 'YouTube' }));

test.each([['https://open.spotify.com/track/1?si=2', 'Spotify'], ['https://soundcloud.com/a/b', 'SoundCloud'], ['https://drive.google.com/file/d/1/view', 'Google Drive'], ['https://music.apple.com/tw/album/1', 'Apple Music'], ['https://www.example.org/play', 'example.org'], ['https://www.youtube.com/@channel', 'YouTube']])('a page to listen to: %s', (text, site) => expect(readLink(text)).toEqual({ kind: 'page', url: text, site }));

test('a link straight to a sound file', () => expect(readLink(' https://example.org/a/My%20Song.mp3?x=1 ')).toEqual({ kind: 'file', url: 'https://example.org/a/My%20Song.mp3?x=1', name: 'My Song.mp3', site: 'example.org' }));
test.each(['', 'hello', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'http://', 'a song I like.mp3'])('not a link: %s', (text) => expect(readLink(text)).toBeNull());
test('youtube look-alikes are just pages', () => expect(readLink('https://notyoutube.com/watch?v=rqEKPOGoZLY')?.kind).toBe('page'));
