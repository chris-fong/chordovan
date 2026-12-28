// Posts the mean square of every sample (all channels) once per second of audio.
class Meter extends AudioWorkletProcessor {
  sum = 0;
  count = 0;
  frames = 0;

  process([input]) {
    for (const channel of input) {
      for (const x of channel) this.sum += x * x;
      this.count += channel.length;
    }
    this.frames += 128;
    if (this.frames >= sampleRate) {
      this.port.postMessage(this.count ? this.sum / this.count : 0);
      this.sum = this.count = 0;
      this.frames -= sampleRate;
    }
    return true;
  }
}

registerProcessor('meter', Meter);
