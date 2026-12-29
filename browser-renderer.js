import { createCanvas } from './canvas.js'
import { prepare, NO_CLIP } from './frame.js'
import { RUN, RUN_CLIP_INDEX, FACE } from './abi.js'
import { clip } from './paint.js'
import { drawLabel, drawLayers, drawFit, drawSlice, loadPicture } from './browser-pixels.js'

const cache = new Map()
const decoder = new TextDecoder()
let invalidate
export function redraw() { invalidate() }
export function clearPictures() { cache.clear() }
export function picture(key) {
  if (!cache.has(key)) {
    const asset = { image: new Image(), state: 'loading' }
    cache.set(key, asset)
    asset.ready = loadPicture(asset.image, key).then(
      () => { asset.state = 'ready'; redraw() },
      () => { asset.state = 'missing' },
    )
  }
  return cache.get(key)
}

// Native's Canvas backend accepts a picture source. Keep full-size sprites out
// of the glyph atlas, including slices and transparent pose transitions.
function paint(ink, text, w, h, get, snapshot) {
  const parts = text.slice(1).split('|').slice(0, -1)
  const key = parts[0]
  if (!key) return
  if (key.startsWith('snapshot:')) return snapshot(ink, key, w, h)
  if (key.startsWith('sheet:')) {
    const [, columns, rows, frame, id] = key.split(':')
    const asset = get(id)
    if (asset.state !== 'ready') return
    const { image } = asset, sw = image.naturalWidth / columns, sh = image.naturalHeight / rows
    ink.imageSmoothingEnabled = false
    return ink.drawImage(image, frame % columns * sw, Math.floor(frame / columns) * sh, sw, sh, 0, 0, w, h)
  }
  if (key.startsWith('slice:')) return drawSlice(ink, key, get, w, h)
  if (key.startsWith('mix:')) return drawLayers(ink, parts, get, w, h)
  const asset = get(key.replace(/^(pixel|fit|cover):/, ''))
  if (asset.state !== 'ready') return
  if (key.startsWith('fit:') || key.startsWith('cover:')) return drawFit(ink, asset.image, w, h, key.startsWith('cover:'))
  ink.imageSmoothingEnabled = !key.startsWith('pixel:')
  ink.drawImage(asset.image, 0, 0, w, h)
}

// Paper's vector marks use local coordinates. Labels use the design's
// single-line pixel baseline even in a room much taller than the lettering.
function label(ink, v, p, bytes, clips, scale) {
  const u = offset => v.getUint32(p + offset, true)
  const offset = u(RUN.byteOff), length = u(RUN.byteLen)
  const face = v.getUint8(p + RUN.face), flags = v.getUint8(p + RUN.align)
  const alpha = v.getUint8(p + RUN.rgba + 3)
  if (!length || !alpha) return
  const text = decoder.decode(bytes.subarray(offset, offset + length))
  const box = at => new Float32Array(v.buffer, v.byteOffset + p + at, 4)
  const [left, top, w, h] = box(RUN.rect)
  const x = left + v.getFloat32(p + RUN.shift, true), y = top + v.getFloat32(p + RUN.shift + 4, true)
  if (flags & RUN_CLIP_INDEX) {
    const ix = u(RUN.clip)
    if (ix !== NO_CLIP) clip(ink, clips.slice(ix * 8, ix * 8 + 4), clips.slice(ix * 8 + 4, ix * 8 + 8))
  } else clip(ink, box(RUN.clip))
  const rgb = new Uint8Array(v.buffer, v.byteOffset + p + RUN.rgba, 3)
  ink.fillStyle = `rgb(${rgb.join(' ')} / ${alpha / 255})`
  if (text.startsWith('\ue001') || text.startsWith('\ue002')) {
    ink.translate(x, y)
    ink.strokeStyle = ink.fillStyle
    ink.lineJoin = ink.lineCap = 'round'
    if (text.startsWith('\ue002')) {
      ink.scale(w / 24, h / 24)
      ink.lineWidth = 2
      return ink.stroke(new Path2D(text.slice(1)))
    }
    const [width, dash, path] = text.slice(1).split('|')
    ink.lineWidth = Number(width)
    if (dash) { ink.lineCap = 'butt'; ink.setLineDash(dash.split(' ').map(Number)) }
    return ink.stroke(new Path2D(path))
  }
  const size = v.getUint16(p + RUN.sizeMilli, true) / 16, align = flags & 3
  const weight = [400, 500, 600, 700, 400, 300][face] ?? 400
  ink.font = face === FACE.mono ? `${size}px Jersey,monospace` : `${weight} ${size}px "Ketsu UI",system-ui,sans-serif`
  if (face <= FACE.semibold) return drawLabel(ink, { text, x, y, w, h, size, align }, scale)
  ink.textAlign = ['left', 'center', 'right'][align]
  ink.fillText(text, x + align * w / 2, Math.round((y + h / 2 + 0.3638 * size) * scale) / scale)
}

export function pixelCanvas(canvas, get, snapshot) {
  // Use transparent text antialiasing even on top of an opaque background.
  const ink = canvas.getContext('2d')
  const draw = createCanvas(canvas, { paint: (ink, text, _, w, h) => paint(ink, text, w, h, get, snapshot) })
  const run = draw.text.run
  let ratio
  draw.text.run = (v, p, bytes, clips, count) => {
    if (v.getUint8(p + RUN.face) === 15) return run(v, p, bytes, clips, count)
    label(ink, v, p, bytes, clips, ratio)
  }
  draw.frame = (buffer, lanes, w, h, scale, done) => {
    ratio = scale
    return draw.submit(prepare(buffer, lanes), w, h, scale, 0xff161618, done)
  }
  return draw
}

export function openRenderer(canvas, { redraw }) {
  invalidate = redraw
  return pixelCanvas(canvas, picture, (...args) => snapshots.paint(...args))
}

export const snapshots = {}
