// Snap the start of the lettering, not the center of a fractional button.
export function drawLabel(ink, { text, x, y, w, h, size, align }, scale) {
  const left = align ? x + (w - ink.measureText(text).width) * align / 2 : x
  // Jersey 10 has a 10px cap height at the 14px UI size.
  const baseline = y + h / 2 + size * 5 / 14
  ink.textAlign = 'left'
  ink.fillText(text, Math.round(left * scale) / scale, Math.round(baseline * scale) / scale)
}

// Composite weighted pixel layers on transparent pixels, not on the scene.
// Adding premultiplied colors preserves the opacity of shared silhouettes.
let buffer
export function drawLayers(ink, parts, picture, w, h) {
  if (!buffer) buffer = document.createElement('canvas').getContext('2d')
  const canvas = buffer.canvas
  const scale = Math.min(2, window.devicePixelRatio || 1)
  const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  buffer.clearRect(0, 0, width, height)
  buffer.globalCompositeOperation = 'lighter'
  for (const part of parts) {
    const [, weight, src] = part.split(':')
    const asset = picture(src)
    if (asset.state !== 'ready') continue
    buffer.globalAlpha = Number(weight) / 255
    drawFit(buffer, asset.image, width, height, false)
  }
  ink.imageSmoothingEnabled = false
  ink.drawImage(canvas, 0, 0, w, h)
}

export function drawFit(ink, image, w, h, cover) {
  const iw = image.naturalWidth, ih = image.naturalHeight
  const factor = (cover ? Math.max : Math.min)(w / iw, h / ih)
  const width = iw * factor, height = ih * factor
  ink.imageSmoothingEnabled = false
  if (cover) {
    ink.beginPath()
    ink.rect(0, 0, w, h)
    ink.clip()
  }
  ink.drawImage(image, (w - width) / 2, (h - height) / 2, width, height)
}

// The renderer keeps only short project-local handles in its text runs.
const assets = new Map()
export function register(key, data) {
  if (!key) assets.clear()
  else if (data) assets.set(key, data)
  else assets.delete(key)
}
export function source(key) { return assets.get(key) ?? key }

// A click can reference a new handle in the frame just before the host drains its asks.
export async function loadPicture(image, key) {
  if (key.startsWith('asset-') && !assets.has(key)) {
    await Promise.resolve()
    if (!assets.has(key)) throw Error('Unknown image asset')
  }
  image.src = source(key)
  return image.decode()
}

export function drawSlice(ink, part, picture, w, h) {
  const [, border, key] = part.split(':')
  const asset = picture(key)
  if (asset.state !== 'ready') return
  const image = asset.image, iw = image.naturalWidth, ih = image.naturalHeight
  const d = Math.min(Number(border), (iw - 1) / 2, (ih - 1) / 2)
  const edge = Math.min(d, w / 2, h / 2)
  const sx = [0, d, iw - d, iw], sy = [0, d, ih - d, ih]
  const dx = [0, edge, w - edge, w], dy = [0, edge, h - edge, h]
  ink.imageSmoothingEnabled = false
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    ink.drawImage(image, sx[i], sy[j], sx[i+1]-sx[i], sy[j+1]-sy[j], dx[i], dy[j], dx[i+1]-dx[i], dy[j+1]-dy[j])
  }
}
