import { songStore } from '../songs/store.ts';

const list = document.getElementById('songs')!, all = document.getElementById('all') as HTMLButtonElement;
const minutes = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Deleting cannot be undone, so a button asks once more in its own place. */
function confirming(button: HTMLButtonElement, act: () => Promise<unknown>): void {
  const text = button.textContent!;
  let sure = false;
  const calm = (): void => { sure = false; button.textContent = text; button.classList.remove('sure'); };
  button.addEventListener('click', () => { if (sure) { void act().then(show); return; } sure = true; button.textContent = `${text}?`; button.classList.add('sure'); });
  button.addEventListener('blur', calm);
}

async function show(): Promise<void> {
  const songs = await songStore.all();
  all.hidden = !songs.length;
  list.replaceChildren(...songs.map((s) => {
    const item = document.createElement('li'), text = document.createElement('div'), name = document.createElement('strong'), more = document.createElement('small'), button = document.createElement('button');
    name.textContent = s.title || 'Untitled'; name.title = name.textContent;
    more.textContent = `${minutes(s.pieces.reduce((a, p) => a + p.to - p.from, 0))} known, last played ${new Date(s.heardAt).toLocaleDateString()}`;
    button.textContent = 'Delete'; button.setAttribute('aria-label', `Delete ${name.textContent}`); confirming(button, () => songStore.remove(s.id));
    text.append(name, more); item.append(text, button);
    return item;
  }));
  if (!songs.length) { const item = document.createElement('li'); item.textContent = 'No songs yet. Play one with the chord panel open for at least 45 seconds.'; list.append(item); }
}
document.getElementById('version')!.textContent = `Version ${chrome.runtime.getManifest().version}`;
confirming(all, songStore.clear);
void show();
