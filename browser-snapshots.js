export function thumbnails() {
  const slots = new Map()
  function release(item) {
    item.image?.close()
    item.small?.close()
  }
  function clear() {
    for (const item of slots.values()) release(item)
    slots.clear()
  }

  // Map slots survive edits until the replacement screen is ready.
  let draw, enqueue
  function raster(...args) { draw.raster(...args) }
  function connect({ wasm: e, artwork, signal, fail }, handle) {
    let target, overview
    function rasterize(item) {
      if (!draw) {
        target = e.nako_thumbnail(item.width, item.height)
        overview = new OffscreenCanvas(item.width / 8, item.height / 8)
        draw = artwork.snapshot(item.width, item.height, 0.5, 0xff161618)
      }
      if (!e.nako_snapshot(handle, target, item.slot)) { release(item); slots.delete(item.slot); return }
      if (draw.waiting) { draw.waiting.then(() => enqueue(item)); return }
      const image = draw.take()
      overview.getContext('2d').drawImage(image, 0, 0, overview.width, overview.height)
      release(item)
      item.image = image
      item.small = overview.transferToImageBitmap()
      artwork.redraw()
    }
    const jobs = new Set()
    enqueue = item => {
      if (!jobs.size) requestAnimationFrame(batch)
      jobs.add(item)
    }

    // Step outside the main paint: the frame being displayed borrows Wasm memory.
    function batch() {
      const stop = performance.now() + 5
      for (const item of jobs) {
        jobs.delete(item)
        if (slots.get(item.slot) !== item) continue
        if (signal.aborted) return
        try { rasterize(item) } catch (error) { fail(error); return }
        if (performance.now() >= stop) break
      }
      if (jobs.size) requestAnimationFrame(batch)
    }
  }

  function resolve(key, pixels) {
    if (!key.startsWith('snapshot:')) return undefined
    const [, slot, , width, height, id] = key.split(':')
    let item = slots.get(slot)
    if (item?.key !== key) {
      // Keep the last frame until its replacement is ready, but never reuse a deleted scene's slot.
      if (item && item.id !== id) { release(item); item = null }
      item = { key, slot, id, width: +width, height: +height, image: item?.image, small: item?.small }
      slots.set(slot, item)
      enqueue(item)
    }
    if (!item.image) return null
    return pixels <= item.small.width ? item.small : item.image
  }
  return { raster, connect, clear, resolve }
}
