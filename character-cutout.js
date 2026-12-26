'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const sharp = require('sharp');

const MODEL_ID = 'onnx-community/BEN2-ONNX';
const CACHE_DIR = path.join(os.tmpdir(), 'atr-character-cutouts');
let removerPromise = null;

function getRemover() {
  if (!removerPromise) {
    removerPromise = (async () => {
      const { pipeline, env, RawImage } = await import('@huggingface/transformers');
      env.allowRemoteModels = true;
      env.cacheDir = path.join(os.tmpdir(), 'atr-hf-model-cache');
      console.log('[ATR CUTOUT] Chargement du modèle de détourage ' + MODEL_ID + '...');
      const remover = await pipeline('background-removal', MODEL_ID, {
        device: 'cpu',
        dtype: 'q8'
      });
      console.log('[ATR CUTOUT] Modèle de détourage prêt.');
      return remover;
    })().catch(error => {
      removerPromise = null;
      console.error('[ATR CUTOUT] Modèle indisponible :', error.message);
      throw error;
    });
  }
  return removerPromise;
}

async function makeCacheKey(input, hint) {
  if (hint) return crypto.createHash('sha1').update(String(hint)).digest('hex');
  if (typeof input === 'string' && fs.existsSync(input)) {
    const stat = await fs.promises.stat(input);
    return crypto.createHash('sha1')
      .update(input + ':' + stat.size + ':' + stat.mtimeMs)
      .digest('hex');
  }
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(String(input));
  return crypto.createHash('sha1').update(bytes).digest('hex');
}

/**
 * Returns a PNG with a real transparent alpha channel. It never falls back to
 * the original opaque photo: if segmentation fails, the caller sees the error.
 */
async function getSubjectCutout(input, cacheHint) {
  if (!input) throw new Error('Image source manquante pour le détourage.');
  await fs.promises.mkdir(CACHE_DIR, { recursive: true });
  const key = await makeCacheKey(input, cacheHint);
  const cached = path.join(CACHE_DIR, key + '.png');
  if (fs.existsSync(cached)) return fs.promises.readFile(cached);

  const source = typeof input === 'string' ? input : Buffer.from(input);
  const metadata = await sharp(source).metadata();
  const imageStats = metadata.hasAlpha ? await sharp(source).stats() : null;
  const alreadyTransparent = Boolean(
    metadata.hasAlpha && imageStats?.channels?.[3] && imageStats.channels[3].min < 255
  );
  if (alreadyTransparent) {
    const existing = await sharp(source).rotate().png().toBuffer();
    await fs.promises.writeFile(cached, existing);
    return existing;
  }

  // Normalize orientation and cap input dimensions before inference to keep
  // memory and CPU use predictable on the Render instance.
  const normalized = await sharp(source).rotate()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .png().toBuffer();
  const image = await RawImage.fromBlob(new Blob([normalized], { type: 'image/png' }));
  const remover = await getRemover();
  const results = await remover([image]);
  const subject = Array.isArray(results) ? results[0] : results;
  if (!subject || !subject.data || !subject.width || !subject.height) {
    throw new Error('Le modèle n’a pas renvoyé de masque de personnage exploitable.');
  }
  const channels = Number(subject.channels || 4);
  if (channels !== 4 || subject.data.length !== subject.width * subject.height * 4) {
    throw new Error('Le masque de détourage ne contient pas de canal alpha RGBA.');
  }

  // Keep the source's full subject bounds and transparent surroundings.
  const output = await sharp(Buffer.from(subject.data), {
    raw: { width: subject.width, height: subject.height, channels: 4 }
  }).png().toBuffer();

  await fs.promises.writeFile(cached, output);
  return output;
}

module.exports = { getSubjectCutout, MODEL_ID };
