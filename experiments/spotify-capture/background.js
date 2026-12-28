let busy = false; // ignores clicks while a start or stop is in progress

chrome.action.onClicked.addListener(async (tab) => {
  if (busy) return;
  busy = true;
  try {
    if (await chrome.offscreen.hasDocument()) await stop();
    else await start(tab);
  } catch (e) {
    await fail(e.message);
  } finally {
    busy = false;
  }
});

async function start(tab) {
  show('...', 'Starting capture');
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA'],
    justification: 'Capture tab audio and play it back delayed',
  });
  // Single-use and short-lived: requested only once the page is listening.
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  const reply = await chrome.runtime.sendMessage({ type: 'start', streamId });
  if (!reply?.ok) throw new Error(reply?.error ?? 'No reply from offscreen page');
}

// Closing the page releases the capture, so the tab plays normally again.
// The tooltip keeps the last result.
async function stop() {
  const title = await chrome.action.getTitle({});
  await chrome.offscreen.closeDocument();
  show('', `Stopped. ${title}`);
}

async function fail(reason) {
  await chrome.offscreen.closeDocument().catch(() => {}); // may not exist
  show('ERR', `Capture failed: ${reason}`);
}

function show(badge, title) {
  chrome.action.setBadgeText({ text: badge });
  chrome.action.setTitle({ title });
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'level') show(msg.badge, msg.title);
  if (msg.type === 'failed') fail(msg.reason);
});
