import {
  AutoProcessor,
  AutoTokenizer,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
  env,
} from '@huggingface/transformers';
import { DATA_DIR } from './db.js';

export const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';

// Keep the downloaded model in data/, so reinstalling node_modules doesn't delete it.
env.cacheDir = `${DATA_DIR}models/`;

/** Returns a function that turns an image Blob into a unit-length, 512-number embedding. */
export async function loadImageEmbedder() {
  const processor = await AutoProcessor.from_pretrained(CLIP_MODEL);
  const model = await CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL, { dtype: 'fp32' });
  return async (blob) => {
    const image = (await RawImage.fromBlob(blob)).rgb();
    const { image_embeds } = await model(await processor(image));
    return normalize(image_embeds.data);
  };
}

/** Returns a function that turns an English phrase into an embedding comparable with the image ones. */
export async function loadTextEmbedder() {
  const tokenizer = await AutoTokenizer.from_pretrained(CLIP_MODEL);
  const model = await CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL, { dtype: 'fp32' });
  return async (text) => {
    const { text_embeds } = await model(tokenizer([text], { padding: true, truncation: true }));
    return normalize(text_embeds.data);
  };
}

/** Unit length makes cosine similarity a plain dot product. */
export function normalize(vector) {
  const length = Math.hypot(...vector);
  return Float32Array.from(vector, (x) => x / length);
}
