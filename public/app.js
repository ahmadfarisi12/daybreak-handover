const $ = (selector) => document.querySelector(selector)
const dateInput = $('#day')
const mobile = matchMedia('(max-width: 850px)')
const stateText = {
  still_open: 'Still open',
  new_tonight: 'New tonight',
  newly_resolved: 'Newly resolved',
  resolved_earlier: 'Resolved earlier',
}
const priorities = { act: 'Act first', pending: 'Pending', fyi: 'FYI' }
let feed, report, selected, request
let filter = 'all'

// All request-derived strings, including original sources, go through textContent.
function el(tag, cls, text) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}

function dateLabel(day, full = false) {
  const options = full ? { weekday: 'short', year: 'numeric' } : {}
  return new Date(day + 'T00:00Z').toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...options,
  })
}

async function json(url, options) {
  const res = await fetch(url, options)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error || 'The service returned HTTP ' + res.status + '.')
  if (!body) throw new Error('The service returned an unreadable response.')
  return body
}

async function load() {
  request?.abort()
  const current = (request = new AbortController())
  const signal = AbortSignal.any([current.signal, AbortSignal.timeout(10000)])
  const day = dateInput.value
  $('#dateLabel').textContent = day ? dateLabel(day, true) : 'Choose date'
  $('#report').hidden = $('#failure').hidden = $('#print').disabled = true
  $('#progress').hidden = false
  $('#progress').textContent = 'Preparing the handover for ' + $('#dateLabel').textContent + '…'
  try {
    if (!day) throw new Error('Choose a valid handover morning.')
    if (!feed) feed = await json('/sample', { signal })
    const result = await json('/handover', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...feed, morningDate: day }),
    })
    if (request !== current) return
    if (!Array.isArray(result.items) || !result.sources || result.morningDate !== day) {
      throw new Error('The response did not match this morning.')
    }
    report = result
    $('#hotel').textContent = report.hotel.name
    $('#shift').textContent =
      dateLabel(report.shift.start.slice(0, 10)) +
      ' 23:00  –  ' +
      dateLabel(day) +
      ' 07:00   ·   UTC' +
      report.hotel.timezone.replace('Z', '+00:00')
    $('#warnings').replaceChildren(...report.warnings.map((w) => el('p', 'warning', w)))
    selected = null
    filter = 'all'
    $('#flagged').checked = false
    render()
    $('#report').hidden = $('#print').disabled = false
  } catch (error) {
    if (request !== current) return
    $('#failure p').textContent = error.name === 'TimeoutError' ? 'The request timed out.' : error.message
    $('#failure').hidden = false
    $('#shift').textContent = 'Night shift · 23:00 – 07:00'
  } finally {
    if (request === current) $('#progress').hidden = true
  }
}

function detail(item, target) {
  const { room, title, state, priority, flags, refs } = item
  target.replaceChildren()
  const head = el('div', 'detailHead')
  const category = el('div', 'eyebrow ' + priority, priorities[priority])
  category.append(el('span', '', stateText[state]))
  head.append(category, el('h2', '', (room ? 'Room ' + room + ' · ' : '') + title))
  head.append(el('p', 'detailText', item.detail))
  if (item.action) {
    const action = el('div', 'action')
    action.append(el('b', '', 'Next step'), el('p', '', item.action))
    head.append(action)
  }
  if (flags.length) {
    const note = el('div', 'warning')
    note.append(el('b', '', 'Verify with the desk'))
    for (const flag of flags) note.append(el('p', '', flag))
    head.append(note)
  }
  const sourceList = el('div', 'sources')
  sourceList.append(el('h3', '', 'Original sources (' + refs.length + ')'))
  const sorted = refs.map((id) => [id, report.sources[id]]).sort((a, b) => b[1].local.localeCompare(a[1].local))
  for (const [id, source] of sorted) {
    const article = el('article')
    const isNote = source.kind === 'prose'
    const stamp =
      dateLabel(source.local.slice(0, 10)) +
      (isNote && !source.hasTime ? ' shift' : ' · ' + source.local.slice(11, 16))
    const meta = el('div', 'meta', isNote ? 'Night log · Line ' + source.line : 'Desk event · ' + id)
    meta.append(el('time', '', stamp))
    article.append(meta)
    if (source.guest || source.room)
      article.append(
        el('p', 'who', [source.room && 'Room ' + source.room, source.guest].filter(Boolean).join(' · ')),
      )
    const excerpt = el('blockquote', '', source.text || '(Empty description)')
    excerpt.dir = 'auto'
    article.append(excerpt)
    sourceList.append(article)
  }
  target.append(head, sourceList)
  target.scrollTop = 0
}

function queueRow(item) {
  const row = el('button', 'row')
  row.setAttribute('aria-pressed', String(selected === item))
  const heading = el('div', 'rowTitle')
  if (item.room) heading.append(el('span', 'room', 'Room ' + item.room))
  heading.append(el('strong', '', item.title))
  if (item.reopened) heading.append(el('span', 'room', 'Reopened'))
  if (item.flags.length) {
    const warning = el('span', 'mark', '!')
    warning.setAttribute('aria-label', 'Flagged for review')
    heading.append(warning)
  }
  const right = el('div', 'rowState')
  right.append(el('span', 'state ' + item.state, stateText[item.state]))
  right.append(el('span', 'when', 'Updated ' + dateLabel(item.updated)))
  const copy = el('div', 'copy')
  copy.append(heading, el('p', '', item.action || item.detail))
  if (item.action) copy.append(el('p', 'printOnly', item.detail))
  if (item.flags.length) copy.append(el('p', 'printOnly', item.flags.join(' ')))
  row.append(copy, right, el('span', 'chevron', '›'))
  row.addEventListener('click', () => {
    selected = item
    for (const other of document.querySelectorAll('.row'))
      other.setAttribute('aria-pressed', String(other === row))
    detail(item, $('#inspector'))
    if (mobile.matches) {
      detail(item, $('#mobileDetail'))
      $('dialog').showModal()
      $('dialog').scrollTop = 0
    }
  })
  return row
}

function render() {
  const tabs = $('#filters')
  const queue = $('#queue')
  const inspector = $('#inspector')
  tabs.replaceChildren()
  queue.replaceChildren()
  const items = report.items.filter((i) => !$('#flagged').checked || i.flags.length)
  for (const [key, name] of Object.entries({ all: 'All items', ...priorities })) {
    const button = el('button', 'tab ' + key, name)
    button.append(el('span', 'count', items.filter((i) => key === 'all' || i.priority === key).length))
    button.setAttribute('aria-pressed', String(key === filter))
    button.addEventListener('click', () => {
      filter = key
      render()
      $('#filters [aria-pressed="true"]').focus({ preventScroll: true })
    })
    tabs.append(button)
  }
  const visible = items.filter((i) => filter === 'all' || i.priority === filter)
  if (!visible.includes(selected)) selected = visible[0]
  inspector.hidden = !selected
  if (!selected) {
    queue.append(
      el(
        'p',
        'empty',
        report.items.length ? 'No items match these filters.' : 'No items to display for this morning.',
      ),
    )
    return
  }
  for (const [key, name] of Object.entries(priorities)) {
    const group = visible.filter((i) => i.priority === key)
    if (!group.length) continue
    const label = el('h2', 'groupTitle ' + key, name)
    label.append(el('span', '', group.length))
    const list = el('div', 'list')
    list.append(...group.map(queueRow))
    queue.append(label, list)
  }
  detail(selected, inspector)
}

for (const [button, delta] of [
  ['#prev', -1],
  ['#next', 1],
]) {
  $(button).addEventListener('click', () => {
    if (!dateInput.value) dateInput.value = '2026-05-30'
    dateInput.valueAsNumber += delta * 86400000
    load()
  })
}
dateInput.addEventListener('change', load)
dateInput.addEventListener('click', () => dateInput.showPicker?.())
$('#flagged').addEventListener('change', render)
$('#print').addEventListener('click', () => window.print())
$('#retry').addEventListener('click', load)
load()
