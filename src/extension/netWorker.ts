import { loadLvcModel } from '../model/lvcModel.ts';
import { type ChordModel, HEADS } from '../model/models.ts';
import type { FromNet, ToNet } from '../model/remoteNet.ts';

let model: Promise<ChordModel> | null = null;
onmessage = async ({ data }: MessageEvent<ToNet>) => {
  if (data.type === 'load') { model = loadLvcModel(new URL(`models/net${data.net}.onnx`, self.location.href), new URL('ort/', self.location.href).href); model.catch(() => {}); return; }
  try {
    const out = await (await model!).run(data.cqt, data.frames);
    postMessage({ id: data.id, out } satisfies FromNet, { transfer: Object.keys(HEADS).map((h) => out[h as keyof typeof HEADS].buffer as ArrayBuffer) });
  } catch (e) { postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) } satisfies FromNet); }
};
