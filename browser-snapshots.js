import { pixelCanvas, snapshots, picture, redraw } from './browser-renderer.js'

const slots = new Map()
function release(item) {
  item.image?.close()
  item.small?.close()
}
export function clearSnapshots() {
  for (const item of slots.values()) release(item)
  slots.clear()
}

// Native owns the interactive window. Borrow the offscreen scene's lanes
// only during the raster call; image decodes can grow or replace Wasm memory.
export function thumbnails() {
  let draw, target, canvas, overview, pending, wasm
  function raster(...args) {
    const lanes = {}
    for (const [i, key] of ['quads', 'tris', 'runs', 'text', 'strokes', 'images', 'clips'].entries()) {
      lanes[key] = [args[i * 2] >>> 0, args[i * 2 + 1] >>> 0]
    }
    draw.frame(wasm.memory.buffer, lanes, canvas.width * 2, canvas.height * 2, 0.5)
  }
  function get(key) {
    const asset = picture(key)
    if (asset.state === 'loading') pending.add(asset.ready)
    return asset
  }
  function connect(e, handle) {
    wasm = e
    function rasterize(item) {
      if (!draw) {
        target = e.nako_thumbnail(item.width, item.height)
        canvas = new OffscreenCanvas(item.width / 2, item.height / 2)
        overview = new OffscreenCanvas(item.width / 8, item.height / 8)
        draw = pixelCanvas(canvas, get)
      }
      pending = new Set()
      if (!e.nako_snapshot(handle, target, item.slot)) { release(item); slots.delete(item.slot); return }
      if (pending.size) { Promise.all(pending).then(() => enqueue(item)); return }
      const image = canvas.transferToImageBitmap()
      overview.getContext('2d').drawImage(image, 0, 0, overview.width, overview.height)
      release(item)
      item.image = image
      item.small = overview.transferToImageBitmap()
      redraw()
    }
    const jobs = new Set()
    function enqueue(item) {
      if (!jobs.size) requestAnimationFrame(batch)
      jobs.add(item)
    }

    // Step outside the main paint: the frame being displayed borrows Wasm memory.
    function batch() {
      const stop = performance.now() + 5
      for (const item of jobs) {
        jobs.delete(item)
        if (slots.get(item.slot) !== item) continue
        rasterize(item)
        if (performance.now() >= stop) break
      }
      if (jobs.size) requestAnimationFrame(batch)
    }

    snapshots.paint = (ctx, key, w, h) => {
      const [, slot, , width, height, id] = key.split(':')
      let item = slots.get(slot)
      if (item?.key !== key) {
        // Keep the last frame until its replacement is ready, but never reuse a deleted scene's slot.
        if (item && item.id !== id) { release(item); item = null }
        item = { key, slot, id, width: +width, height: +height, image: item?.image, small: item?.small }
        slots.set(slot, item)
        enqueue(item)
      }
      if (item.image) {
        const image = w * ctx.getTransform().a <= item.small.width ? item.small : item.image
        ctx.drawImage(image, 0, 0, w, h)
      }
    }
  }
  return { raster, connect }
}
