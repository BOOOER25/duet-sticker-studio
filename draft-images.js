export const unavailableImageLabel = '图片暂不可用';

export function referencedImages(state) {
  const sizes = new Map();
  for (const {asset} of state.items) if (asset) sizes.set(asset, 320);
  for (const {avatar} of state.people) if (avatar && !sizes.has(avatar)) sizes.set(avatar, 240);
  if (state.background) sizes.set(state.background, 1400);
  return sizes;
}

export async function decodeDraftImage(asset, maxEdge = 320) {
  if (asset?.kind !== 'image') return null;
  try {
    const image = await createImageBitmap(asset.blob);
    const scale = maxEdge / Math.max(image.width, image.height);
    if (scale >= 1) return image;
    try {
      return await createImageBitmap(image, {
        resizeWidth: Math.max(1, Math.round(image.width * scale)),
        resizeHeight: Math.max(1, Math.round(image.height * scale)),
        resizeQuality: 'high',
      });
    } finally {
      image.close();
    }
  } catch {
    return null;
  }
}

export async function decodeDraftImages(state, assets) {
  const images = new Map();
  let unavailable = 0;
  // Only decode referenced images, and hold at most one full-size source at a time.
  for (const [id, maxEdge] of referencedImages(state)) {
    const decoded = await decodeDraftImage(assets.get(id), maxEdge);
    if (decoded) images.set(id, decoded);
    else unavailable++;
  }
  return {images, unavailable};
}

export function draftRecoveryMessage(unavailable, missingMusic) {
  return [
    unavailable ? `${unavailable} 张图片暂不可用，可重新上传` : '',
    missingMusic ? '背景音乐暂不可用' : '',
  ].filter(Boolean).join('，');
}
