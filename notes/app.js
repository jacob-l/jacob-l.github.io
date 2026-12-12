import { icon } from './icons.js'
import * as db from './store.js'
import { initUpdates } from './updates.js'

const $ = id => document.getElementById(id)
const root = document.documentElement
const app = $('app')
const editor = $('text')
const search = $('search')
const form = $('options')
const settings = $('settings')
const confirmDelete = $('confirm')
const narrow = matchMedia('(max-width:740px), (max-height:480px) and (pointer:coarse)')
const dark = matchMedia('(prefers-color-scheme: dark)')
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

const options = {
  theme: 'auto', font: 'system', size: 17, spacing: 1.4, correct: false, caps: false,
  spell: false, counts: true, remember: true, separator: 'line', listAfter: '15'
}
const separators = { line: '\n', paragraph: '\n\n', space: ' ', none: '' }
const notes = new Map()
const positions = {}
let current
let pendingRemoval
let failed = false
let toastTimer, selectionTimer, copyTimer, listTimer
let updates = 0

const timeFormat = new Intl.DateTimeFormat('ru', {hour:'2-digit',minute:'2-digit'})
const dateFormat = new Intl.DateTimeFormat('ru', {day:'numeric',month:'short',year:'numeric'})
const plural = new Intl.PluralRules('ru')

function dateOf(note, brief = false) {
  const date = new Date(note.updated)
  const time = timeFormat.format(date)
  if (date.toDateString() === new Date().toDateString()) return brief ? time : 'Сегодня, ' + time
  return dateFormat.format(date) + (brief ? '' : ', ' + time)
}

function label(n, one, few, many) {
  return n.toLocaleString('ru') + ' ' + ({one, few}[plural.select(n)] || many)
}

function titleOf(note) {
  const [title, preview] = note.text.trimStart().split('\n', 2)
  return [title.trim() || 'Новая заметка', preview?.trim() || '']
}

function createNote(text = '') {
  const note = { id: crypto.randomUUID(), text, updated: Date.now(), pinned: false, revision: 0 }
  notes.set(note.id, note)
  return note
}

function failure(error) {
  failed = true
  $('error').hidden = false
  $('error').textContent = (error?.message === 'conflict'
    ? 'Запись изменена в другом окне. '
    : 'Не удалось сохранить данные. ') + 'Скопируйте текст перед перезагрузкой.'
  $('saved').textContent = $('mobileSaved').textContent = 'Не сохранено'
  // Keep the working copy available, but don't offer more unsaved drafts.
  for (const button of document.querySelectorAll('[data-new], #listPaste, #erase, #pin')) button.disabled = true
  console.error(error)
}

function savePrefs(values) {
  if (!failed) db.preferences(values).catch(failure)
}

function status() {
  if (failed) return
  const message = updates ? 'Сохранение…' : 'Сохранено'
  $('saved').replaceChildren(message)
  if (!updates) $('saved').prepend(icon('check'))
  $('mobileSaved').textContent = narrow.matches ? message : ''
}

function save(note) {
  if (failed) return
  updates++
  db.write(note).catch(failure).finally(() => {
    updates--
    status()
  })
}

function remember() {
  clearTimeout(selectionTimer)
  if (!current || !options.remember || app.hidden || !editor.clientHeight) return
  const last = positions[current.id]
  const start = editor.selectionStart
  const end = editor.selectionEnd
  const scroll = editor.scrollTop
  if (last?.start === start && last.end === end && last.scroll === scroll) return
  positions[current.id] = { start, end, scroll }
  savePrefs({positions})
}

function restore() {
  const pos = options.remember && positions[current.id]
  editor.setSelectionRange(pos?.start ?? 0, pos?.end ?? 0)
  editor.scrollTop = pos?.scroll ?? 0
}

function scheduleRemember() {
  clearTimeout(selectionTimer)
  selectionTimer = setTimeout(remember, 180)
}

function hideToast() {
  clearTimeout(toastTimer)
  $('toast').hidden = true
  $('undo').onclick = null
}

function toast(message, undo) {
  hideToast()
  const box = $('toast')
  box.firstElementChild.textContent = message
  $('undo').hidden = !undo
  if (undo) $('undo').onclick = () => { hideToast(); undo() }
  box.hidden = false
  toastTimer = setTimeout(hideToast, undo ? 6500 : 3500)
}

function renderPin() {
  const pinned = current.pinned
  const name = pinned ? 'Открепить' : 'Закрепить'
  $('pin').setAttribute('aria-pressed', pinned)
  $('pin').setAttribute('aria-label', name)
  $('pin').title = name
}

function countText() {
  if (!options.counts) {
    $('count').textContent = ''
    return
  }
  const symbols = Array.from(current.text).length
  const words = current.text.match(/\S+/gu)?.length || 0
  $('count').textContent = label(symbols, 'символ', 'символа', 'символов') +
    '  ·  ' + label(words, 'слово', 'слова', 'слов')
}

function updateEditor() {
  const empty = !editor.value
  const typing = document.activeElement === editor
  $('empty').hidden = !empty || typing
  editor.placeholder = empty && typing ? 'Начните писать…' : ''
  for (const id of ['copy','selectAll','clear']) $(id).disabled = empty
  $('date').textContent = dateOf(current)
  countText()
}

function resetCopy() {
  clearTimeout(copyTimer)
  $('copy').classList.remove('done')
  $('copy').firstElementChild.replaceWith(icon('copy'))
}

function openNote(note, focus = false) {
  if (current && current !== note && !app.classList.contains('list')) remember()
  hideToast()
  resetCopy()
  current = note
  app.classList.remove('list')
  editor.value = note.text
  search.value = ''
  if (focus) editor.focus({preventScroll:true})
  else editor.blur()
  restore()
  renderPin()
  updateEditor()
  renderList()
  savePrefs({ last: note.id })
}

function newNote(text = '') {
  const note = createNote(text)
  save(note)
  openNote(note, true)
  if (text) {
    editor.setSelectionRange(text.length, text.length)
    editor.scrollTop = editor.scrollHeight
    scheduleRemember()
  }
}

function showList() {
  remember()
  editor.blur()
  hideToast()
  app.classList.add('list')
  renderList()
}

// Use time spent in the background, not time since the last edit. iOS may
// discard the web view without giving IndexedDB another chance to finish.
const pauseKey = 'plain-notes:pause'
let pause

function suspend() {
  if (pause) return
  remember()
  pause = { at: Date.now(), list: app.classList.contains('list') }
  try { localStorage.setItem(pauseKey, JSON.stringify(pause)) } catch {}
}

function resume() {
  if (!pause || document.hidden) return
  const { at, list } = pause
  pause = null
  if (!narrow.matches || failed) return
  const expired = options.listAfter !== 'never' && Date.now() - at >= Number(options.listAfter) * 60000
  if (expired) {
    settings.close()
    confirmDelete.close()
    search.blur()
    search.value = ''
  }
  if (expired || (list && !app.classList.contains('list'))) showList()
}

function changed() {
  hideToast()
  resetCopy()
  current.text = editor.value
  current.updated = Date.now()
  save(current)
  updateEditor()
  scheduleRemember()
  if (!narrow.matches) {
    clearTimeout(listTimer)
    listTimer = setTimeout(renderList, 150)
  }
}

function replace(start, end, text) {
  editor.focus({preventScroll:true})
  editor.setRangeText(text, start, end, 'end')
  changed()
  // Bring the caret back into view after inserting a long fragment.
  if (editor.selectionEnd === editor.value.length) editor.scrollTop = editor.scrollHeight
  else revealCaret()
}

function revealCaret() {
  if (document.activeElement !== editor || editor.selectionStart !== editor.selectionEnd) return
  if (editor.scrollHeight <= editor.clientHeight) return
  const mirror = document.createElement('div')
  const style = getComputedStyle(editor)
  for (const key of ['fontFamily','fontSize','fontWeight','lineHeight','padding','wordBreak','letterSpacing']) {
    mirror.style[key] = style[key]
  }
  Object.assign(mirror.style, {
    position:'fixed', visibility:'hidden', width:editor.clientWidth + 'px',
    whiteSpace:'pre-wrap', overflowWrap:'anywhere', top:'0'
  })
  const marker = document.createElement('span')
  marker.textContent = '\u200b'
  mirror.append(editor.value.slice(0, editor.selectionEnd), marker, editor.value.slice(editor.selectionEnd))
  document.body.append(mirror)
  const top = marker.offsetTop
  const bottom = top + parseFloat(style.lineHeight) + 10
  mirror.remove()
  if (bottom > editor.scrollTop + editor.clientHeight) editor.scrollTop = bottom - editor.clientHeight
  else if (top < editor.scrollTop) editor.scrollTop = top - 10
}

function selection() {
  return [editor.selectionStart, editor.selectionEnd]
}

async function paste(mode) {
  const note = current
  const revision = note.revision
  const [start, end] = selection()
  const fromList = mode === 'new'
  if (fromList) $('listPaste').disabled = true
  let text
  try {
    text = await navigator.clipboard.readText()
  } catch {
    toast(fromList
      ? 'Не удалось вставить. Нажмите «+» и используйте меню «Вставить».'
      : 'Для вставки удерживайте палец на тексте и выберите «Вставить».')
    return
  } finally {
    if (fromList) $('listPaste').disabled = failed
  }
  if (current !== note || note.revision !== revision || app.inert || settings.open || confirmDelete.open) return
  if (narrow.matches && app.classList.contains('list') !== fromList) return
  if (!text) return toast('В буфере нет текста')
  if (fromList) {
    if (!failed) newNote(text.replace(/\r\n?/g, '\n'))
    return
  }
  const length = editor.value.length
  if (mode === 'append') replace(length, length, (length ? separators[options.separator] : '') + text)
  else replace(start, end, text)
}

async function copy() {
  const [start,end] = selection()
  const note = current
  const text = start === end ? editor.value : editor.value.slice(start,end)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    toast('Используйте «Копировать» в меню выделения текста.')
    return
  }
  if (note !== current) return
  clearTimeout(copyTimer)
  $('copy').firstElementChild.replaceWith(icon('check'))
  $('copy').classList.add('done')
  copyTimer = setTimeout(resetCopy, 1000)
}

function clearText() {
  const text = editor.value
  const [start, end] = selection()
  const scroll = editor.scrollTop
  if (start === end) replace(0, text.length, '')
  else replace(start, end, '')
  toast('Текст удалён', () => {
    editor.focus({preventScroll:true})
    editor.value = text
    editor.setSelectionRange(start, end)
    editor.scrollTop = scroll
    changed()
  })
}

function togglePin(note) {
  if (failed) return
  note.pinned = !note.pinned
  save(note)
  renderPin()
  renderList()
}

function askDelete(note) {
  if (failed) return
  pendingRemoval = note
  confirmDelete.querySelector('p').textContent = '«' + titleOf(note)[0].slice(0, 90) + '» исчезнет без возможности восстановления.'
  confirmDelete.showModal()
}

async function deleteNote() {
  const note = pendingRemoval
  confirmDelete.close()
  try {
    await db.write(note, true)
  } catch (error) {
    failure(error)
    return
  }
  notes.delete(note.id)
  delete positions[note.id]
  if (note === current) {
    current = null
    if (notes.size) openNote(sorted()[0])
    else {
      const empty = createNote()
      save(empty)
      openNote(empty)
    }
  } else renderList()
  savePrefs({positions})
}

function sorted() {
  return [...notes.values()].sort((a,b) => b.pinned - a.pinned || b.updated - a.updated)
}

function closeSwipes() {
  document.querySelectorAll('.row.open').forEach(row => row.classList.remove('open'))
}

function makeRow(note) {
  const row = document.createElement('div')
  row.className = 'row'
  const actions = document.createElement('div')
  actions.className = 'actions'
  const pin = document.createElement('button')
  const remove = document.createElement('button')
  pin.append(icon('pin'))
  pin.setAttribute('aria-label', note.pinned ? 'Открепить' : 'Закрепить')
  pin.onclick = () => togglePin(note)
  remove.className = 'danger'
  remove.append(icon('trash'))
  remove.setAttribute('aria-label', 'Удалить')
  remove.onclick = () => askDelete(note)
  actions.append(pin, remove)

  const button = document.createElement('button')
  button.className = 'note'
  button.setAttribute('aria-current', note === current)
  const [title,preview] = titleOf(note)
  const heading = document.createElement('strong')
  heading.textContent = title
  const info = document.createElement('span')
  const time = document.createElement('time')
  time.textContent = dateOf(note, true)
  info.append(time, preview || (note.text ? '' : 'Нет текста'))
  if (note.pinned) button.append(icon('pin'))
  button.append(heading,info)
  row.append(actions,button)
  let origin, swiped
  button.onpointerdown = event => {
    origin = event.clientX
    swiped = false
    button.setPointerCapture(event.pointerId)
  }
  button.onpointerup = event => {
    const distance = event.clientX - origin
    if (Math.abs(distance) < 40) return
    swiped = true
    closeSwipes()
    if (distance < 0) row.classList.add('open')
  }
  button.onclick = () => {
    if (swiped || row.classList.contains('open')) {
      if (!swiped) closeSwipes()
      swiped = false
    } else openNote(note)
  }
  return row
}

function renderList() {
  clearTimeout(listTimer)
  const list = $('notes')
  const query = search.value.trim().toLocaleLowerCase()
  const filtered = sorted().filter(note => !query || note.text.toLocaleLowerCase().includes(query))
  const content = document.createDocumentFragment()
  for (const pinned of [true,false]) {
    const group = filtered.filter(note => note.pinned === pinned)
    if (!group.length) continue
    const heading = document.createElement('h3')
    heading.textContent = pinned ? 'Закреплённые' : filtered[0].pinned ? 'Остальные' : 'Все заметки'
    const count = document.createElement('span')
    count.textContent = group.length
    heading.append(count)
    content.append(heading, ...group.map(makeRow))
  }
  if (!filtered.length) {
    const message = document.createElement('p')
    message.textContent = 'Ничего не найдено'
    content.append(message)
  }
  list.replaceChildren(content)
}

function applyOptions() {
  root.dataset.theme = options.theme === 'auto' ? (dark.matches ? 'dark' : 'light') : options.theme
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim()
  root.style.setProperty('--font', options.font === 'mono' ? 'ui-monospace, Menlo, Consolas, monospace' : 'inherit')
  root.style.setProperty('--size', options.size + 'px')
  root.style.setProperty('--spacing', options.spacing)
  editor.setAttribute('autocorrect', options.correct ? 'on' : 'off')
  editor.autocapitalize = options.caps ? 'sentences' : 'off'
  editor.spellcheck = options.spell
  for (const control of form.querySelectorAll('input,select')) {
    const value = options[control.name]
    if (control.type === 'checkbox') control.checked = value
    else control.value = value
    if (control.type === 'range') {
      control.id = control.name
      control.nextElementSibling.value = String(value).replace('.', ',')
    }
  }
  if (current) countText()
}

function fitViewport() {
  const viewport = window.visualViewport
  if (!viewport || viewport.scale !== 1) return
  // iOS reports transient viewport offsets during rubber-band scrolling.
  // Only follow the viewport when the keyboard actually covers the page.
  const covered = window.innerHeight - viewport.height
  const keyboard = covered > 100
  root.classList.toggle('keyboard', keyboard)
  if (keyboard) {
    root.style.setProperty('--height', viewport.height + 'px')
    root.style.setProperty('--offset', Math.min(covered, Math.max(0, viewport.offsetTop)) + 'px')
  } else {
    root.style.removeProperty('--height')
    root.style.removeProperty('--offset')
  }
}

function bind() {
  // A short note has no scroll range. WebKit can otherwise pass the drag
  // through to the entire Home Screen app. Leave selection and zoom native.
  if (ios) app.addEventListener('touchmove', event => {
    if (event.touches.length !== 1 || !event.cancelable) return
    const area = event.target.closest('#text, #notes')
    if (area && area.scrollHeight > area.clientHeight) return
    if (area === editor && editor.value && document.activeElement === editor) return
    if (event.target.closest('input')) return
    event.preventDefault()
  }, {passive:false})
  editor.addEventListener('input', changed)
  editor.addEventListener('focus', updateEditor)
  editor.addEventListener('blur', () => { updateEditor(); remember() })
  for (const event of ['select','selectionchange','keyup','pointerup','scroll']) {
    editor.addEventListener(event, scheduleRemember)
  }
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === editor) scheduleRemember()
  })
  window.addEventListener('pagehide', suspend)
  window.addEventListener('pageshow', resume)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend()
    else resume()
  })
  window.visualViewport?.addEventListener('resize', () => {
    const oldHeight = editor.clientHeight
    fitViewport()
    if (document.activeElement === editor && editor.clientHeight < oldHeight) {
      requestAnimationFrame(() => {
        if (editor.clientHeight < oldHeight) revealCaret()
      })
    }
  })
  window.visualViewport?.addEventListener('scroll', fitViewport)
  narrow.onchange = () => {
    app.classList.remove('list')
    renderList()
    status()
  }
  dark.onchange = applyOptions
  // Cancel only the mouse focus change. Cancelling pointerdown also
  // suppresses taps in WebKit.
  $('tools').addEventListener('mousedown', event => event.preventDefault())
  $('paste').onclick = $('quickPaste').onclick = () => paste('insert')
  $('append').onclick = () => paste('append')
  $('listPaste').onclick = () => paste('new')
  $('copy').onclick = copy
  $('clear').onclick = clearText
  $('selectAll').onclick = () => {
    editor.focus({preventScroll:true})
    editor.setSelectionRange(0, editor.value.length)
  }
  $('back').onclick = showList
  $('pin').onclick = () => togglePin(current)
  $('erase').onclick = () => askDelete(current)
  $('remove').onclick = deleteNote
  search.oninput = renderList
  document.querySelectorAll('[data-new]').forEach(button => button.onclick = () => newNote())
  document.querySelectorAll('[data-close]').forEach(button => {
    button.onclick = () => button.closest('dialog').close()
  })
  document.querySelectorAll('[data-settings]').forEach(button => {
    button.onclick = () => {
      settings.showModal()
      settings.scrollTop = 0
    }
  })
  form.oninput = ({target}) => {
    options[target.name] = target.type === 'checkbox' ? target.checked : target.value
    if (!options.remember) {
      for (const key of Object.keys(positions)) delete positions[key]
    }
    applyOptions()
    savePrefs({options,positions})
  }
}

function reportOffline(ready) {
  $('offline').classList.toggle('ready', ready)
  $('offline').textContent = ready ? 'Доступно офлайн' : 'Офлайн не готов'
  $('storage').textContent = (ready ? 'Доступно офлайн. ' : 'Для подготовки офлайн-режима нужен интернет. ') +
    (ios && !standalone ? 'Записи хранятся только в Safari и не перейдут в установленное приложение.' :
    'Заметки хранятся только на этом устройстве. При очистке данных приложения они исчезнут.')
}

async function prepareUpdate() {
  if (failed) return false
  remember()
  // Wait for earlier note and preference transactions before reloading.
  await db.flush()
  return !failed
}

async function start() {
  let last
  try {
    const data = await db.load()
    data.notes.forEach(note => notes.set(note.id, note))
    Object.assign(positions, data.positions)
    Object.assign(options, data.options)
    last = data.last
  } catch (error) { failure(error) }
  applyOptions()
  fitViewport()
  let previousVersion
  try {
    previousVersion = sessionStorage.getItem('notes-updating-from')
    sessionStorage.removeItem('notes-updating-from')
  } catch {}
  initUpdates({reportOffline, prepareUpdate})
  const showEditor = () => {
    $('intro').hidden = true
    app.hidden = false
    bind()
    const note = notes.get(last) || sorted()[0] || createNote()
    if (!note.revision) save(note)
    openNote(note)
    try { pause = JSON.parse(localStorage.getItem(pauseKey)) } catch {}
    if (!pause && last && !previousVersion) pause = { at: 0 }
    resume()
    status()
    if (previousVersion) {
      const version = $('version').textContent
      toast(version === previousVersion ? 'Версия не изменилась. Повторите проверку.' : 'Установлена версия ' + version)
    }
    if (standalone) navigator.storage?.persist?.().catch(() => {})
  }
  if (ios && !standalone && !previousVersion) {
    $('intro').hidden = false
    $('try').onclick = showEditor
  } else showEditor()
}

start()
