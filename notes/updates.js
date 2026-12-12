const $ = id => document.getElementById(id)
const services = navigator.serviceWorker
const current = $('version').textContent
const checkButton = $('checkUpdate')
const banner = $('updateBanner')
const status = $('updateStatus')
const actions = document.querySelectorAll('[data-apply]')
const offline = 'Нет сети. Проверим снова при подключении.'
const error = 'Не удалось проверить обновления. Попробуйте ещё раз.'
const time = new Intl.DateTimeFormat('ru', {hour:'2-digit', minute:'2-digit'})

function workerVersion(worker) {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => finish(null), 2500)
    function finish(value) {
      clearTimeout(timer)
      channel.port1.close()
      resolve(value)
    }
    channel.port1.onmessage = event => finish(event.data)
    worker.postMessage('VERSION', [channel.port2])
  })
}

export function initUpdates({reportOffline, prepareUpdate}) {
  let registration, target, installing
  let checking = false
  let applying = false
  let lastCheck = 0
  reportOffline(false)
  if (!services) {
    checkButton.hidden = true
    status.textContent = 'Этот браузер не поддерживает офлайн-обновления.'
    return
  }

  function offer(worker) {
    if (target === worker || applying) return
    target = worker
    document.body.classList.add('update-ready')
    checkButton.hidden = true
    banner.hidden = false
    actions.forEach(button => { button.hidden = false })
    status.textContent = banner.firstElementChild.textContent = 'Обновление готово'
    workerVersion(worker).then(version => {
      if (target !== worker || applying || !version) return
      status.textContent = banner.firstElementChild.textContent = 'Версия ' + version + ' готова к установке'
    })
  }

  function upToDate() {
    if (!target && !installing) {
      status.textContent = 'Установлена последняя версия · Проверено в ' + time.format(new Date())
    }
  }

  function watch(worker) {
    if (!worker || worker === installing) return
    installing = worker
    checkButton.disabled = true
    status.textContent = registration.active ? 'Скачиваем обновление…' : 'Подготовка к работе офлайн…'
    function progress() {
      if (worker !== installing) return
      if (worker.state === 'installed' && registration.active) {
        installing = null
        offer(worker)
      } else if (worker.state === 'activated') {
        installing = null
        reportOffline(true)
        upToDate()
      } else if (worker.state === 'redundant') {
        installing = null
        status.textContent = navigator.onLine ? 'Не удалось загрузить обновление. Повторите проверку.' : offline
      }
      if (!installing) checkButton.disabled = false
    }
    worker.addEventListener('statechange', progress)
    progress()
  }

  async function check() {
    if (applying || checking || installing || target) return
    checking = true
    lastCheck = Date.now()
    checkButton.disabled = true
    status.textContent = 'Проверяем обновления…'
    try {
      if (!registration) {
        registration = await services.register('./sw.js', {scope:'./', updateViaCache:'none'})
        registration.addEventListener('updatefound', () => watch(registration.installing))
        if (registration.active) reportOffline(true)
        watch(registration.installing)
      }
      if (registration.waiting && registration.active) return offer(registration.waiting)
      if (!navigator.onLine) {
        status.textContent = offline
        return
      }
      if (installing || !registration.active) return
      await registration.update()
      if (registration.waiting) offer(registration.waiting)
      else if (registration.installing) watch(registration.installing)
      else upToDate()
    } catch {
      if (!target && !installing) status.textContent = navigator.onLine ? error : offline
      if (!registration?.active && services.controller) reportOffline(true)
    } finally {
      checking = false
      checkButton.disabled = !!installing
    }
  }

  function activate(worker) {
    if (services.controller === worker) return Promise.resolve()
    return new Promise((resolve,reject) => {
      const timeout = setTimeout(() => finish(false), 12000)
      function finish(ok) {
        clearTimeout(timeout)
        services.removeEventListener('controllerchange', changed)
        if (ok) resolve()
        else reject(new Error('Update timed out'))
      }
      function changed() { finish(true) }
      services.addEventListener('controllerchange', changed)
      worker.postMessage('APPLY_UPDATE')
    })
  }

  async function apply() {
    if (!target || applying) return
    applying = true
    $('app').inert = true
    $('options').inert = true
    actions.forEach(button => { button.disabled = true })
    let message = 'Текст не сохранён. Обновление приостановлено.'
    status.textContent = banner.firstElementChild.textContent = 'Сохраняем изменения…'
    try {
      if (await prepareUpdate()) {
        status.textContent = banner.firstElementChild.textContent = 'Обновляем приложение…'
        message = 'Не удалось обновить. Попробуйте ещё раз.'
        await activate(target)
        try { sessionStorage.setItem('notes-updating-from', current) } catch {}
        location.reload()
        return
      }
    } catch (err) {
      console.warn(err)
    }
    applying = false
    $('app').inert = false
    $('options').inert = false
    actions.forEach(button => { button.disabled = false })
    status.textContent = banner.firstElementChild.textContent = message
  }

  // Other tabs can activate the new worker. Only reload the tab that
  // requested it, leaving any other open editors in control of their text.
  services.addEventListener('controllerchange', async () => {
    const worker = services.controller
    if (applying || !worker) return
    reportOffline(true)
    const version = await workerVersion(worker)
    if (version && version !== current) offer(worker)
  })
  checkButton.onclick = check
  actions.forEach(button => { button.onclick = apply })
  window.addEventListener('online', check)
  window.addEventListener('offline', () => {
    if (!target && !installing) status.textContent = offline
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastCheck > 60000) check()
  })
  check()
}
