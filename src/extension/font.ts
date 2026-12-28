import charis from './fonts/charis-sil-bold.woff2?inline';

let asked = false;
/** Loads the chord typeface from the extension itself: the page's rules on fonts do not apply to data handed over directly. */
export async function loadFont(doc: Document): Promise<void> {
  if (asked) return;
  asked = true;
  const bytes = Uint8Array.from(atob(charis.slice(charis.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  doc.fonts.add(await new FontFace('Chord Panel Charis', bytes, { weight: '700' }).load());
}
