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
