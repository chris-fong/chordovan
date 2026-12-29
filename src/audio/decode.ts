import { CQT_SR } from '../analysis/cqt.ts';

/** Any sound file, as the analysis wants it: mono at 22.05 kHz. The bytes are used up. */
export async function decode(file: Uint8Array<ArrayBuffer>): Promise<Float32Array> {
  const sound = await new OfflineAudioContext(1, CQT_SR, CQT_SR).decodeAudioData(file.buffer), left = sound.getChannelData(0), right = sound.numberOfChannels > 1 ? sound.getChannelData(1) : left;
  return left.map((v, i) => (v + right[i]) / 2);
}
