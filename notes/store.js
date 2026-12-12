let database

export function connect() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('plain-notes', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('notes', { keyPath: 'id' })
      request.result.createObjectStore('preferences')
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('blocked'))
    request.onsuccess = () => {
      database = request.result
      database.onversionchange = () => database.close()
      database.onclose = () => { database = null }
      resolve()
    }
  })
}

export async function load() {
  await connect()
  const tx = database.transaction(['notes', 'preferences'])
  const notes = tx.objectStore('notes').getAll()
  const prefs = tx.objectStore('preferences')
  const options = prefs.get('options')
  const last = prefs.get('last')
  const positions = prefs.get('positions')
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve({
      notes: notes.result, options: options.result, last: last.result, positions: positions.result
    })
    tx.onabort = () => reject(tx.error)
  })
}

// A read transaction cannot finish ahead of earlier writes to these stores.
export function flush() {
  return new Promise((resolve, reject) => {
    const tx = database.transaction(['notes', 'preferences'])
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
    tx.objectStore('preferences').get('last')
  })
}

// Start writes immediately, including when iOS is about to suspend the app.
export function preferences(values) {
  return new Promise((resolve, reject) => {
    const tx = database.transaction('preferences', 'readwrite')
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
    const prefs = tx.objectStore('preferences')
    for (const [key, value] of Object.entries(values)) prefs.put(value, key)
  })
}

// Check the revision inside the same transaction so a second tab cannot
// silently overwrite newer edits or bring back a deleted note.
export function write(note, remove = false) {
  const expected = note.revision
  if (!remove) note.revision++
  const snapshot = { ...note }
  return new Promise((resolve, reject) => {
    const tx = database.transaction('notes', 'readwrite')
    const store = tx.objectStore('notes')
    tx.oncomplete = resolve
    tx.onabort = () => reject(tx.error)
    const request = store.get(snapshot.id)
    request.onsuccess = () => {
      if ((request.result?.revision ?? 0) !== expected) {
        reject(new Error('conflict'))
        tx.abort()
      } else if (remove) {
        store.delete(snapshot.id)
      } else {
        store.put(snapshot)
      }
    }
  })
}
