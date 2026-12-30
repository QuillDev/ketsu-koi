import { createWindow } from './native.js'
import { files, media, readDraft } from './browser-files.js'
import { register, loadPicture } from './browser-pixels.js'
import { connect } from './messages.js'
import { thumbnails } from './browser-snapshots.js'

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
  const page = await createWindow({
    ready, onError, imports: { nako_raster: maps.raster },
    artwork: { load: loadPicture, resolve: maps.resolve },
  })
  const { wasm: e, wake } = page
  let handle
  try {
    handle = e.native_open(innerWidth, innerHeight, matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0)
    if (!handle) throw Error('The window could not open.')
    maps.connect(page, handle)
    const widths = textWidths()
    const at = e.blood_alloc(widths.byteLength, 16) >>> 0
    new Float32Array(e.memory.buffer, at, widths.length).set(widths)
    e.nako_text(handle, at, widths.length)
    e.blood_free(at, widths.byteLength)
  } catch (error) { page.stop(); throw error }

  function emit(kind, a, b, text) {
    const used = tell(kind, 0, a, b, 0, 0, text)
    done()
    return used
  }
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
  function request(ask) {
    const { kind, tag, at: where, body } = ask
    if (kind === 'fetch') void example(tag, where)
    else if (kind === 'asset') {
      if (!where) { maps.clear(); page.artwork.clear() }
      register(where, body)
    } else if (kind === 'picture') {
      const asset = page.artwork.picture(where)
      asset.ready.then(() => { if (asset.state === 'ready') emit(Number(tag), 0, 0, body) })
    } else if (kind === 'drop' && mode === 'play') return
    else if (['upload', 'drop', 'decode', 'open', 'read', 'store'].includes(kind)) io(ask)
    else if (kind === 'download') save(where, body)
    else device(ask)
  }
  const { game, mode } = document.documentElement.dataset
  const view = mode !== 'play' && await read(`${keep}-view`)
  const { tell, done, serve } = connect(page, handle, { contacts: true, request })
  const io = files(keep, emit), device = media(emit)
  if (view) tell(21, 0, 0, 0, 0, 0, view)
  tell(12, 0, 0, 0, 0, 0, crypto.randomUUID())
  if (game) tell(9, 0, 0, 0, 0, 0, `${game}\n${mode || ''}`)
  serve()
  page.run(() => {
    const state = e.native_turn(handle)
    if (state) serve()
    if (state === 2) wake()
    return state
  })
  return emit
}
