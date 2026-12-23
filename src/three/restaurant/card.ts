/** The menu card: the NOIR wordmark drawn with the typeface of the page. */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace } from 'three';
import fontUrl from '@fontsource-variable/cormorant-garamond/files/cormorant-garamond-latin-wght-normal.woff2?url';

const FAMILY = 'NOIR Card';

export async function menuCard(): Promise<{ texture: CanvasTexture }> {
  let family = 'Georgia, serif';
  try {
    const face = new FontFace(FAMILY, `url(${fontUrl})`, { weight: '300 700' });
    document.fonts.add(await face.load());
    family = `"${FAMILY}", Georgia, serif`;
  } catch {
    /* The system serif does the job from a metre away. */
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 256, 384);
  c.fillStyle = '#fff';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `600 54px ${family}`;
  const word = 'NOIR';
  const gap = 13;
  const widths = [...word].map((l) => c.measureText(l).width);
  let x = 128 - (widths.reduce((a, b) => a + b, 0) + gap * 3) / 2;
  [...word].forEach((letter, i) => {
    c.fillText(letter, x + widths[i] / 2, 150);
    x += widths[i] + gap;
  });
  c.globalAlpha = 0.75;
  c.fillRect(108, 214, 40, 1.6);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.flipY = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  return { texture };
}
