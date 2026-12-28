import { loadLvcModel } from '../model/lvcModel.ts';
import { type ChordModel, HEADS } from '../model/models.ts';

export type ToNet = { type: 'load'; net: number } | { type: 'run'; id: number; cqt: Float32Array; frames: number };

let model: Promise<ChordModel> | null = null;
onmessage = async ({ data }: MessageEvent<ToNet>) => {
  if (data.type === 'load') { model = loadLvcModel(new URL(`models/net${data.net}.onnx`, self.location.href), new URL('ort/', self.location.href).href); return; }
  const out = await (await model!).run(data.cqt, data.frames);
  postMessage({ id: data.id, out }, { transfer: Object.keys(HEADS).map((h) => out[h as keyof typeof HEADS].buffer as ArrayBuffer) });
};
