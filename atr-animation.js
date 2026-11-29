'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const MENU_VIDEO_B64 = path.join(__dirname, 'assets', 'visuals', 'atr-menu-animated.mp4.b64');

function getMenuAnimation() {
  try {
    if (!fs.existsSync(MENU_VIDEO_B64)) return null;
    const encoded = fs.readFileSync(MENU_VIDEO_B64, 'utf8').replace(/\s+/g, '');
    if (!encoded || encoded.length > 12 * 1024 * 1024) return null;
    const video = Buffer.from(encoded, 'base64');
    if (video.length < 1000 || video.toString('ascii', 4, 8) !== 'ftyp') {
      console.warn('[ATR ANIMATION] Menu MP4 invalide ou incomplet.');
      return null;
    }
    return video;
  } catch (error) {
    console.warn('[ATR ANIMATION] Lecture du menu animé impossible:', error.message);
    return null;
  }
}

/**
 * Creates a short cinematic camera movement from an official character portrait.
 * This is a subtle zoom/pan clip, not AI-generated body animation.
 * Returns null when ffmpeg is unavailable so callers can safely send a still portrait.
 */
function createPortraitMotionClip(imageBuffer, label = 'npc') {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length < 1000) return null;
  const safeLabel = String(label).replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'npc';
  const stamp = Date.now() + '-' + process.pid;
  const input = path.join(os.tmpdir(), 'atr-' + safeLabel + '-' + stamp + '.jpg');
  const output = path.join(os.tmpdir(), 'atr-' + safeLabel + '-' + stamp + '.mp4');
  try {
    fs.writeFileSync(input, imageBuffer);
    const result = spawnSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-loop', '1', '-i', input,
      // Keep the complete 2:1 official NPC artwork visible in a vertical WhatsApp frame.
      '-vf', "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=0x0b1020,zoompan=z='min(zoom+0.00045,1.032)':d=72:s=720x1280:fps=24",
      '-t', '3', '-an', '-c:v', 'libx264', '-preset', 'ultrafast',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output
    ], { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024 });
    if (result.error || result.status !== 0 || !fs.existsSync(output)) return null;
    const clip = fs.readFileSync(output);
    return clip.length > 1500 && clip.toString('ascii', 4, 8) === 'ftyp' ? clip : null;
  } catch (error) {
    console.warn('[ATR ANIMATION] Mouvement portrait indisponible:', error.message);
    return null;
  } finally {
    try { fs.unlinkSync(input); } catch {}
    try { fs.unlinkSync(output); } catch {}
  }
}

async function sendAtrVideo(sock, jid, video, caption, options = {}) {
  if (!Buffer.isBuffer(video) || video.length < 1000) return false;
  await sock.sendMessage(jid, {
    video,
    mimetype: 'video/mp4',
    gifPlayback: Boolean(options.gifPlayback),
    caption: String(caption || '').slice(0, 1024)
  });
  return true;
}

module.exports = { getMenuAnimation, createPortraitMotionClip, sendAtrVideo };
