export type Link = { kind: 'youtube'; id: string; url: string; site: string } | { kind: 'file'; url: string; name: string; site: string } | { kind: 'page'; url: string; site: string };

const NAMES: [RegExp, string][] = [[/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)spotify\.com$/, 'Spotify'], [/(^|\.)soundcloud\.com$/, 'SoundCloud'], [/^(drive|docs)\.google\.com$/, 'Google Drive'], [/^music\.apple\.com$/, 'Apple Music'], [/(^|\.)bandcamp\.com$/, 'Bandcamp'], [/(^|\.)vimeo\.com$/, 'Vimeo'], [/(^|\.)deezer\.com$/, 'Deezer'], [/(^|\.)tidal\.com$/, 'Tidal']];
const SOUND = /\.(mp3|wav|wave|aiff?|aifc|flac|m4a|aac|ogg|oga|opus|webm|mp4)$/i, ID = /^[\w-]{11}$/;

/** What was pasted. Null when it is no link to a page or a file on the web. */
export function readLink(text: string): Link | null {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  let u: URL;
  try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(t) ? t : `https://${t}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !/\.[a-z]{2,}$|^localhost$|^127\.0\.0\.1$/i.test(u.hostname)) return null;
  const site = NAMES.find(([r]) => r.test(u.hostname))?.[1] ?? u.hostname.replace(/^www\./, '');
  if (site === 'YouTube') {
    const path = u.pathname.split('/').filter(Boolean), id = u.hostname.endsWith('youtu.be') ? path[0] : u.searchParams.get('v') ?? (/^(shorts|live|embed|v)$/.test(path[0] ?? '') ? path[1] : undefined);
    return id && ID.test(id) ? { kind: 'youtube', id, url: `https://www.youtube.com/watch?v=${id}`, site } : { kind: 'page', url: t, site };
  }
  if (SOUND.test(u.pathname)) { const last = u.pathname.split('/').at(-1)!; let name = last; try { name = decodeURIComponent(last); } catch { /* as it stands */ } return { kind: 'file', url: u.href, name, site }; }
  return { kind: 'page', url: u.href === `${t}/` ? t : u.href, site };
}
