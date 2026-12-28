import { type FromPage, PORT, type ToPage } from './messages.ts';
import { watchMedia } from './mediaWatch.ts';

const port = chrome.runtime.connect({ name: PORT });
const send = (m: FromPage): void => { try { port.postMessage(m); } catch { /* the extension has been turned off */ } };
const unwatch = watchMedia(document, navigator, send);

port.onMessage.addListener((m: ToPage) => { document.documentElement.dataset.chordPanel = JSON.stringify(m); });
port.onDisconnect.addListener(() => { unwatch(); delete document.documentElement.dataset.chordPanel; });
