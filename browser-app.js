import { createWindow } from './native.js'
import { files, media, readDraft } from './browser-files.js'
import { register } from './browser-pixels.js'
import { clearPictures, picture } from './browser-renderer.js'
import { clearSnapshots, thumbnails } from './browser-snapshots.js'
import { pointers } from './browser-pointers.js'

const encoder = new TextEncoder(), decoder = new TextDecoder()
const keep = document.documentElement.dataset.storage || 'ketsu-koi'

export function onError(error) {
  console.error(error)
  document.querySelector('canvas').hidden = true
  const note = document.querySelector('#error')
  note.textContent = error.message
  note.hidden = false
}

/** How wide each printable ASCII character is at 1 px, for each weight. Measured large, where rounding doesn't show. */
function textWidths() {
  const ink = document.createElement('canvas').getContext('2d')
  return Float32Array.from([400, 500, 600, 700, 0].flatMap(weight => {
    ink.font = !weight ? "400 100px Jersey" : `${weight} 100px "Ketsu UI",system-ui,sans-serif`
    return Array.from({ length: 95 }, (_, index) => ink.measureText(String.fromCharCode(32 + index)).width / 100)
  }))
}

export async function start(read = readDraft) {
  const ready = Promise.all([
    ...[400, 500, 600, 700].map(weight => document.fonts.load(`${weight} 14px "Ketsu UI"`)),
    document.fonts.load('14px "Ketsu Title"'), document.fonts.load('24px Jersey'),
  ])
  const maps = thumbnails()
  const page = await createWindow({ ready, onError, imports: { nako_raster: maps.raster } })
  const { wasm: e, wake } = page
  const handle = e.native_open(innerWidth, innerHeight, matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0)
  if (!handle) { page.stop(); throw Error('The window could not open.') }
  maps.connect(e, handle)
  const widths = textWidths()
  const at = e.blood_alloc(widths.byteLength, 16) >>> 0
  new Float32Array(e.memory.buffer, at, widths.length).set(widths)
  e.nako_text(handle, at, widths.length)
  e.blood_free(at, widths.byteLength)

  function tell(kind, mods = 0, a = 0, b = 0, c = 0, d = 0, text = '') {
    const bytes = encoder.encode(text), length = Math.max(bytes.length, 1)
    const at = e.blood_alloc(length, 16) >>> 0
    try {
      new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes)
      return e.nako_event(handle, kind, mods, a, b, c, d, at, bytes.length)
    } finally { e.blood_free(at, length) }
  }
  function emit(kind, a, b, text) {
    const used = tell(kind, 0, a, b, 0, 0, text)
    done()
    return used
  }
  const io = files(keep, emit), device = media(emit)
  async function example(tag, where) {
    let status = 0, text = ''
    try {
      const response = await fetch(where)
      status = response.status
      text = await response.text()
    } catch {}
    emit(8, status, 0, `${tag}\n${text}`)
  }
  function save(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }))
    Object.assign(document.createElement('a'), { href: url, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  function serve() {
    const length = e.nako_asks(handle, 0, 0) >>> 0
    if (!length) return
    const at = e.blood_alloc(length, 16) >>> 0
    e.nako_asks(handle, at, length)
    const data = decoder.decode(new Uint8Array(e.memory.buffer, at, length))
    e.blood_free(at, length)
    for (const ask of JSON.parse(data)) {
      const { kind, tag, at: where, body } = ask
      if (kind === 'fetch') void example(tag, where)
      else if (kind === 'asset') {
        if (!where) { clearSnapshots(); clearPictures() }
        register(where, body)
      } else if (kind === 'picture') {
        const asset = picture(where)
        asset.ready.then(() => { if (asset.state === 'ready') emit(Number(tag), 0, 0, body) })
      } else if (kind === 'drop' && mode === 'play') continue
      else if (['upload', 'drop', 'decode', 'open', 'read', 'store'].includes(kind)) io(ask)
      else if (kind === 'download') save(where, body)
      else if (kind === 'say') document.querySelector('[aria-live="polite"]').textContent = body
      else if (kind === 'cursor') document.querySelector('canvas').style.cursor = where
      else if (kind === 'blur') document.activeElement?.blur()
      else device(ask)
    }
  }
  function done() { serve(); wake() }
  function size() { tell(13, matchMedia('(pointer: coarse)').matches ? 1 : 0, innerWidth, innerHeight) }
  const { game, mode } = document.documentElement.dataset
  const view = mode !== 'play' && await read(`${keep}-view`)
  size()
  if (view) tell(21, 0, 0, 0, 0, 0, view)
  tell(12, 0, 0, 0, 0, 0, crypto.randomUUID())
  if (game) tell(9, 0, 0, 0, 0, 0, `${game}\n${mode || ''}`)
  serve()
  addEventListener('resize', () => { size(); done() })
  pointers(tell, done)
  page.run(() => {
    const state = e.native_turn(handle)
    serve()
    if (state === 2) wake()
    return state
  })
  return emit
}
