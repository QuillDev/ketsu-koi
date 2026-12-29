import { source as assetSource } from './browser-pixels.js'

// Large drafts cannot fit in localStorage. Keep existing drafts readable in place.
let opened
function database() {
  return opened ??= new Promise((resolve, reject) => {
    const db = indexedDB.open('ketsu-koi-drafts', 1)
    db.onupgradeneeded = () => db.result.createObjectStore('drafts')
    db.onsuccess = () => resolve(db.result)
    db.onerror = () => reject(db.error)
  })
}
export async function readDraft(key) {
  const data = localStorage.getItem(key)
  if (data !== 'indexed') return data
  const db = await database()
  return new Promise((resolve, reject) => {
    const read = db.transaction('drafts').objectStore('drafts').get(key)
    read.onsuccess = () => resolve(read.result)
    read.onerror = () => reject(read.error)
  })
}
async function writeDraft(key, data) {
  if (localStorage.getItem(key) !== 'indexed' && data.length < 3000000) {
    try { localStorage.setItem(key, data); return } catch {}
  }
  const db = await database()
  await new Promise((resolve, reject) => {
    const tx = db.transaction('drafts', 'readwrite')
    tx.objectStore('drafts').put(data, key)
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
  })
  localStorage.setItem(key, 'indexed')
}

// File and raster I/O for the Blood web host. The caller supplies the accepted types,
// size limits, storage key and event numbers. No file leaves the browser.
export function files(prefix, emit) {
  let source = '', drop, ticket = 0, pending = Promise.resolve()
  function raster(blob, bitmap, event, data) {
    if (source) URL.revokeObjectURL(source)
    source = URL.createObjectURL(blob)
    emit(event, bitmap.width, bitmap.height, source + '\n' + data)
    bitmap.close()
  }
  async function read(file, spec) {
    const current = ++ticket
    const [limit, edge, bytes, originalLimit = limit, originalEdge = edge] = spec.body.split(' ').map(Number)
    const event = Number(spec.tag)
    try {
      if (file.size > limit) throw Error()
      const name = file.name.replace(/\.[^.]*$/, '').replace(/[\r\n]/g, ' ')
      // Keep original assets when they fit. Only artwork has a resize fallback.
      let bitmap
      if (spec.kind === 'upload') {
        const mime = file.type.replace('audio/x-wav', 'audio/wav')
        if (!spec.at.split(',').includes(mime)) throw Error()
        if (mime.startsWith('image/')) bitmap = await createImageBitmap(file)
        const fits = file.size <= originalLimit && (!bitmap || Math.max(bitmap.width, bitmap.height) <= originalEdge)
        if (fits || !bytes) bitmap?.close()
        if (fits) {
          const reader = new FileReader()
          const data = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result.replace('audio/x-wav', 'audio/wav'))
            reader.onerror = reject
            reader.readAsDataURL(file)
          })
          if (current === ticket) emit(event, 0, 0, name + '\n' + data)
          return
        }
        if (!bytes) throw Error()
      }
      if (!edge || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        if (edge && (spec.kind === 'upload' || file.size > Number(spec.at))) throw Error()
        const text = await file.text()
        if (current === ticket) emit(event, 0, 0, text)
        return
      }
      bitmap ??= await createImageBitmap(file)
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      let data = canvas.toDataURL('image/webp', .92)
      if (data.length > bytes) data = canvas.toDataURL('image/jpeg', .75)
      if (data.length > bytes) throw Error()
      if (spec.kind === 'upload') {
        if (current === ticket) emit(event, 0, 0, name + '\n' + data)
      } else await decode(data, event, current, data)
    } catch { if (current === ticket) emit(event, -1, 0, '') }
  }
  async function decode(data, event, current, payload) {
    try {
      if (!/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(data)) throw Error()
      const blob = await (await fetch(data)).blob()
      const bitmap = await createImageBitmap(blob)
      if (current === ticket) raster(blob, bitmap, event, payload)
      else bitmap.close()
    } catch { if (current === ticket) emit(event, -1, 0, '') }
  }
  addEventListener('dragover', e => { if (drop) e.preventDefault() })
  addEventListener('drop', e => {
    if (!drop) return
    e.preventDefault()
    if (e.dataTransfer.files.length) read(e.dataTransfer.files[0], drop)
  })
  return spec => {
    if (spec.kind === 'store' && spec.at === 'view') {
      pending = pending.then(() => writeDraft(`${prefix}-view`, spec.body)).catch(() => emit(Number(spec.tag), -1, 0, ''))
      return
    }
    if (spec.kind === 'store') {
      try { localStorage.setItem(`${prefix}-${spec.at}`, spec.body) }
      catch { emit(Number(spec.tag), -1, 0, '') }
    }
    if (spec.kind === 'read') {
      let text = ''
      try { text = localStorage.getItem(`${prefix}-${spec.at}`) || '' } catch {}
      emit(Number(spec.tag), 0, 0, text)
    }
    if (spec.kind === 'drop') drop = spec
    if (spec.kind === 'decode') decode(spec.body, Number(spec.tag), ++ticket, '')
    if (spec.kind === 'open' || spec.kind === 'upload') {
      const input = Object.assign(document.createElement('input'), {type: 'file', accept: spec.at})
      input.onchange = () => { if (input.files.length) read(input.files[0], spec) }
      input.click()
    }
  }
}

// The browser decodes the current file in place. Blood owns its position and controls.
function previewDevice(emit) {
  let key = '', element
  return ({kind, tag, method, at, body}) => {
    if (kind === 'transport') {
      if (!element || element instanceof HTMLImageElement) return
      if (at === 'play') {
        const node = element
        node.play().catch(error => { if (error.name !== 'AbortError') node.onerror() })
      }
      if (at === 'pause' || at === 'stop') element.pause()
      if (at === 'stop') element.currentTime = 0
      if (at === 'seek' && Number.isFinite(element.duration)) element.currentTime = Number(body) * element.duration
      return
    }
    if (key !== at) {
      if (element) {
        element.pause?.()
        element.removeAttribute('src')
        element.load?.()
        element.remove()
        element = null
      }
      key = at
      if (!at) return
      const node = document.createElement(method === 'gif' ? 'img' : method)
      element = node
      const report = state => {
        if (element !== node) return
        const duration = Number.isFinite(node.duration) ? node.duration : 0
        emit(Number(tag), node.currentTime || 0, duration, state)
      }
      node.onerror = () => report('error')
      if (method === 'gif') node.alt = ''
      else {
        node.playsInline = true
        node.preload = 'auto'
        const changed = () => { if (!node.error) report(node.paused ? 'paused' : 'playing') }
        for (const event of ['durationchange', 'timeupdate', 'play', 'pause', 'ended']) node.addEventListener(event, changed)
      }
      node.style.cssText = 'position:fixed;pointer-events:none;object-fit:contain'
      if (method === 'gif') node.style.imageRendering = 'pixelated'
      node.src = assetSource(at)
      document.body.append(node)
    }
    if (!element || method === 'audio') return
    element.hidden = !body
    if (!body) return
    const [x, y, w, h, top, bottom] = body.split(' ').map(Number)
    Object.assign(element.style, {
      left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`,
      clipPath: `inset(${Math.max(0, top - y)}px 0 ${Math.max(0, y + h - bottom)}px)`
    })
  }
}

// Raw browser devices. Blood selects the channel, source, repeat mode and next tick.
export function media(emit) {
  const channels = new Map()
  const preview = previewDevice(emit)
  // Autoplay policy can defer a loop until activation. Never queue an old
  // one-shot, or restart a channel that has since been muted or replaced.
  const blocked = new Set()
  function play(tag, sound) {
    sound.play().catch(error => {
      if (error.name === 'NotAllowedError' && sound.loop && channels.get(tag) === sound) blocked.add(tag)
    })
  }
  function resume() {
    for (const tag of blocked) play(tag, channels.get(tag))
    blocked.clear()
  }
  for (const event of ['pointerup', 'touchend', 'keydown', 'click']) addEventListener(event, resume, true)
  return spec => {
    const {kind, tag, at, body} = spec
    if (kind === 'preview' || kind === 'transport') return preview(spec)
    if (kind === 'timer') {
      const tick = () => emit(Number(tag), performance.now(), 0, '')
      setTimeout(() => document.hidden ? requestAnimationFrame(tick) : tick(), Number(body))
    } else if (kind === 'external') {
      window.open(at, '_blank', 'noopener,noreferrer')
    } else if (kind === 'clipboard') {
      navigator.clipboard.writeText(body).then(() => emit(Number(tag), 1, 0, ''), () => emit(Number(tag), 0, 0, ''))
    } else {
      blocked.delete(tag)
      channels.get(tag)?.pause()
      channels.delete(tag)
      if (!at) return
      const sound = new Audio(assetSource(at))
      channels.set(tag, sound)
      sound.loop = body === 'loop'
      if (body && !sound.loop) sound.volume = Number(body)
      play(tag, sound)
    }
  }
}
