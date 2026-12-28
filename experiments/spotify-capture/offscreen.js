const DELAY_SECONDS = 2.0;

async function start(streamId) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } }
  });
  const context = new AudioContext();
  await context.audioWorklet.addModule('meter.js');
  // resume() can stay pending forever if playback is blocked.
  await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 1000))]);
  if (context.state !== 'running') throw new Error(`AudioContext is ${context.state}`);

  const source = context.createMediaStreamSource(stream);
  const delay = new DelayNode(context, { delayTime: DELAY_SECONDS, maxDelayTime: DELAY_SECONDS });
  source.connect(delay).connect(context.destination);

  // The meter taps the signal before the delay. Its output is silent;
  // connecting it keeps it processing.
  const meter = new AudioWorkletNode(context, 'meter');
  source.connect(meter).connect(context.destination);
  const tally = createTally();
  meter.port.onmessage = ({ data }) => {
    chrome.runtime.sendMessage({ type: 'level', ...tally(data) });
  };

  const failed = (reason) => chrome.runtime.sendMessage({ type: 'failed', reason });
  const [track] = stream.getAudioTracks();
  if (track.readyState !== 'live') throw new Error('Capture ended during start');
  track.addEventListener('ended', () => failed('Capture ended (was the tab closed?)'));
  context.onstatechange = () => {
    if (context.state !== 'running') failed(`AudioContext is ${context.state}`);
  };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type !== 'start') return;
  start(msg.streamId).then(
    () => reply({ ok: true }),
    (e) => reply({ error: `${e.name}: ${e.message}` }),
  );
  return true; // reply is sent asynchronously
});
