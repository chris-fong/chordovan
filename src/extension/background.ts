import type { StartReply, ToBackground, ToOffscreen } from './messages.ts';
import { type Action, Session } from './session.ts';
import { withLimit } from './timeLimit.ts';

const VERSION = chrome.runtime.getManifest().version, IDLE = `Show chords for this tab (version ${VERSION})`, RUNNING = `Stop showing chords (version ${VERSION})`, START_LIMIT_MS = 8000;

const hasPage = async (): Promise<boolean> =>
  (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] })).length > 0;

async function closePage(): Promise<void> {
  if (await hasPage()) await chrome.offscreen.closeDocument().catch(() => {});
}

async function restore(): Promise<Session> {
  const { session } = await chrome.storage.session.get('session');
  const s = new Session(session as ConstructorParameters<typeof Session>[0]);
  if (s.activeTab !== null && !(await hasPage())) s.onTabGone(s.activeTab);     // the hidden page is gone, so nothing is running
  return s;
}

const label = (tabId: number, title: string, badge = ''): Promise<unknown> => Promise.allSettled([
  chrome.action.setTitle({ tabId, title }), chrome.action.setBadgeText({ tabId, text: badge }),
]);

async function start(tabId: number, epoch: number): Promise<void> {
  await closePage();
  await chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: ['USER_MEDIA' as chrome.offscreen.Reason], justification: 'Delays the tab\'s sound and reads its chords',
  });
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  const reply: StartReply = await chrome.runtime.sendMessage({ to: 'offscreen', type: 'start', streamId, tabId, epoch } satisfies ToOffscreen);
  if (!reply?.ok) throw new Error(reply?.error ?? 'no answer from the audio page');
  await chrome.scripting.executeScript({ target: { tabId }, files: ['pageScript.js'] });
  await label(tabId, RUNNING);
}

async function perform(session: Session, actions: Action[]): Promise<void> {
  for (const a of actions) {
    if (a.do === 'stop') { await closePage(); await label(a.tabId, IDLE); continue; }
    try { await withLimit(start(a.tabId, session.epoch), START_LIMIT_MS, 'Starting'); } catch (e) {
      await closePage();
      session.onTabGone(a.tabId);
      await label(a.tabId, `Chords can't run on this page. ${e instanceof Error ? e.message : e}`, '!');
    }
  }
  await chrome.storage.session.set({ session: session.toJSON() });
}

// One change at a time, so quick clicks can never leave two copies of the sound
let queue: Promise<void> = Promise.resolve();
const change = (decide: (s: Session) => Action[]): void => {
  queue = queue.then(async () => { const s = await restore(); await perform(s, decide(s)); }).catch((e) => console.error(e));
};

chrome.action.onClicked.addListener((tab) => { if (tab.id !== undefined) { const id = tab.id; change((s) => s.onToolbarClick(id)); } });
chrome.tabs.onRemoved.addListener((id) => change((s) => s.onTabGone(id)));
chrome.runtime.onMessage.addListener((m: ToBackground) => { if (m.to === 'background' && m.type === 'ended') change((s) => s.onTabGone(m.tabId)); });
