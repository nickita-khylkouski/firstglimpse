const $ = (id) => document.getElementById(id)
const keys = Object.keys(photos)
const labels = ['512 B', '1 KiB', '2 KiB', '4 KiB', '8 KiB', '16 KiB']
const names = {
  obama: ['Barack Obama', 'Bill Clinton', 'George W. Bush', 'Jimmy Carter'],
  eagle: ['Bald eagle', 'Osprey', 'Peregrine falcon', 'Snowy owl'],
  golden: [
    'Golden Gate Bridge',
    'Brooklyn Bridge',
    'Tower Bridge',
    'Sydney Harbour Bridge',
  ],
  moon: ['Moonwalk', 'Deep-sea dive', 'Glacier hike', 'Volcano survey'],
  shuttle: ['Space shuttle', 'Saturn V', 'Falcon 9', 'Soyuz'],
  bison: ['Bison', 'Moose', 'Yak', 'Wildebeest'],
  lincoln: [
    'Abraham Lincoln',
    'Ulysses S. Grant',
    'Charles Darwin',
    'Mark Twain',
  ],
}
const methods = {
  face: 'Face detected',
  contrast: 'Automatic contrast focus',
  manual: 'Manual focus',
}
const seen = new Set()
let index = 0,
  full = false,
  generation = 0
const count = (n) => n.toLocaleString('en-US') + ' B'
function file(name, cap, mode) {
  const base = 'images/' + name
  if (mode === 'full') return base + '.jpg'
  return (
    base +
    '-' +
    cap +
    { jpeg: '.jpg', uniform: '-uniform.webp', focused: '.webp' }[mode]
  )
}
async function load(url, alt) {
  const img = new Image()
  img.alt = alt
  img.src = url
  await img.decode()
  return img
}
function changeLimit(n) {
  $('limit').value = n
  full = false
  compare()
}
labels.forEach((label, i) => {
  const button = document.createElement('button')
  button.textContent = label
  button.style.left = (i * 100) / (labels.length - 1) + '%'
  button.onclick = () => changeLimit(i)
  $('ticks').append(button)
})
async function compare() {
  const token = ++generation
  const name = keys[index],
    photo = photos[name],
    step = Number($('limit').value)
  const { cap, focused, uniform } = photo.sizes[step]
  const baseline = $('baseline').value
  $('status').textContent = ''
  $('position').textContent = index + 1 + ' / ' + keys.length
  $('amount').textContent = full ? count(photo.full) : labels[step]
  $('limit').setAttribute('aria-valuetext', labels[step])
  Array.from($('ticks').children).forEach((el, i) =>
    el.classList.toggle('selected', !full && i === step),
  )
  $('reveal').textContent = full ? 'Back to previews' : 'See full photo'
  $('reveal').setAttribute('aria-pressed', full)
  $('baseline').disabled = full
  $('leftSize').textContent = $('rightSize').textContent = '…'
  $('left').replaceChildren()
  $('right').replaceChildren()
  $('method').textContent = full
    ? 'Both frames show the original JPEG.'
    : methods[photo.method] + ' · ' + count(cap) + ' limit per image'
  const alt = names[name][0]
  const [left, right] = await Promise.allSettled([
    load(file(name, cap, full ? 'full' : baseline), alt),
    load(file(name, cap, full ? 'full' : 'focused'), alt),
  ])
  if (token !== generation) return
  for (const [side, result] of [
    ['left', left],
    ['right', right],
  ]) {
    if (result.status === 'fulfilled') $(side).replaceChildren(result.value)
    else $(side).textContent = 'Image unavailable'
  }
  if (left.status === 'rejected' || right.status === 'rejected')
    $('status').textContent =
      !full && baseline === 'jpeg' && right.status === 'fulfilled'
        ? 'Could not show this partial JPEG. Try whole-image WebP.'
        : 'Could not load the photo. Try reloading.'
  $('leftSize').textContent = count(
    full ? photo.full : baseline === 'jpeg' ? focused : uniform,
  )
  $('rightSize').textContent = count(full ? photo.full : focused)
  seen.add(name)
}
function move(by) {
  index = (index + by + keys.length) % keys.length
  full = false
  compare()
}
$('next').onclick = () => move(1)
$('back').onclick = () => move(-1)
$('limit').oninput = (e) => changeLimit(e.target.value)
$('baseline').onchange = compare
$('reveal').onclick = () => {
  full = !full
  compare()
}

function shuffled(items) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; --i) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}
const quiz = $('quiz')
function intro() {
  quiz.innerHTML = `<h1>How fast can you tell?</h1>
    <p>Six photos, one at a time. Pick an answer as soon as you recognize the subject. Each method gets three photos in random order.</p>
    <p>Compare Firstglimpse with <select id="control" aria-label="Test baseline">
      <option value="jpeg">progressive JPEG</option><option value="uniform">whole-image WebP</option>
    </select> at <select id="cap" aria-label="Test budget">${labels.map((s, i) => '<option value="' + i + '">' + s + '</option>').join('')}</select> each.</p>
    <p>Timing starts after decoding. At tiny budgets a JPEG may still be blank. Use Skip if you can’t tell. Results stay in this tab.</p>
    <button class="primary" id="start">Start test</button>`
  $('control').value = 'uniform'
  $('cap').value = $('limit').value
  $('start').onclick = () => {
    const control = $('control').value,
      step = Number($('cap').value)
    const sample = shuffled(keys)
      .sort((a, b) => Number(seen.has(a)) - Number(seen.has(b)))
      .slice(0, 6)
    const modes = shuffled([
      'focused',
      'focused',
      'focused',
      control,
      control,
      control,
    ])
    const rows = []
    const token = ++generation
    async function round() {
      if (token !== generation) return
      const i = rows.length
      if (i === sample.length) return results(rows, control, step)
      const name = sample[i],
        mode = modes[i],
        { cap } = photos[name].sizes[step]
      quiz.innerHTML = '<p>Loading photo ' + (i + 1) + ' of 6…</p>'
      let img
      try {
        img = await load(file(name, cap, mode), 'Mystery photo ' + (i + 1))
      } catch {
        if (token !== generation) return
        quiz.innerHTML =
          '<p>This photo could not be decoded. Try the whole-image WebP comparison.</p><button class="outline">Restart</button>'
        quiz.querySelector('button').onclick = intro
        return
      }
      if (token !== generation) return
      const prior = seen.has(name)
      seen.add(name)
      quiz.innerHTML =
        '<div class="answer-row">Photo ' +
        (i + 1) +
        ' of 6 <span>Choose the subject</span></div><div class="frame"></div><div class="answers"></div>'
      const buttons = quiz.querySelector('.answers')
      const options = shuffled(names[name])
      let start
      for (const option of [...options, 'Skip']) {
        const button = document.createElement('button')
        button.textContent = option
        button.onclick = () => {
          if (start === undefined) return
          const ms = Math.round(performance.now() - start)
          start = undefined
          rows.push({
            name,
            mode,
            cap,
            prior,
            ms,
            answer: option,
            correct: option === names[name][0],
          })
          round()
        }
        buttons.append(button)
      }
      quiz.style.visibility = 'hidden'
      quiz.querySelector('.frame').append(img)
      requestAnimationFrame(() => {
        quiz.style.visibility = ''
        start = performance.now()
      })
    }
    round()
  }
}
function results(rows, control, step) {
  const title = (mode) =>
    mode === 'focused'
      ? 'Firstglimpse'
      : mode === 'jpeg'
        ? 'Progressive JPEG'
        : 'Whole-image WebP'
  function stats(mode) {
    const times = rows
      .filter((r) => r.mode === mode && r.correct)
      .map((r) => r.ms)
      .sort((a, b) => a - b)
    const median =
      (times[Math.floor(times.length / 2)] +
        times[Math.floor((times.length - 1) / 2)]) /
      2
    return (
      '<div>' +
      title(mode) +
      '<b>' +
      times.length +
      ' / 3</b>' +
      (times.length
        ? (median / 1000).toFixed(2) + ' s median'
        : 'No correct answers') +
      '</div>'
    )
  }
  quiz.innerHTML = `<h1>Your results at ${labels[step]}</h1><div class="stats">${stats(control)}${stats('focused')}</div>
    <p>Times count correct answers only. Each method got different photos. Six guesses are a personal result, too few to establish a winner.</p>
    ${rows.some((r) => r.prior) ? '<p>You had already seen some of these photos.</p>' : ''}
    <details><summary>Review each answer</summary>${rows.map((r) => '<p>' + names[r.name][0] + ' · ' + title(r.mode) + ' · ' + (r.ms / 1000).toFixed(2) + ' s<br>' + (r.correct ? 'Correct' : 'Your answer was ' + r.answer) + '</p>').join('')}</details>
    <div class="answer-row"><button class="outline">Try again</button><a download="firstglimpse.json" href="data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(rows))}">Save results ↓</a></div>`
  quiz.querySelector('button').onclick = intro
}
function route() {
  generation++
  const testing = location.hash === '#test'
  $('compare').hidden = testing
  quiz.hidden = !testing
  $('toggle').href = testing ? '#compare' : '#test'
  $('toggle').textContent = testing ? 'Compare' : 'Test yourself'
  if (testing) intro()
  else compare()
}
window.addEventListener('hashchange', route)
route()

// Keep the independent budget slider separate from the single-request loader.
const player = $('player'),
  movie = $('movie'),
  livePhoto = $('livePhoto')
let liveLoader,
  session = 0
function playRecording() {
  session++
  liveLoader?.release(livePhoto)
  livePhoto.removeAttribute('src')
  $('live').hidden = true
  movie.hidden = false
  $('tryLive').textContent = 'Try a live download'
  $('caption').textContent =
    'Chrome at 4 KiB/s per photo. The middle image uses a 1 KiB WebP while the full file loads.'
  movie.currentTime = 0
  movie.play().catch(() => {})
}
$('watch').onclick = () => {
  player.showModal()
  $('tryLive').hidden = location.protocol === 'file:'
  playRecording()
}
player.onclose = () => {
  session++
  movie.pause()
  liveLoader?.release(livePhoto)
  livePhoto.removeAttribute('src')
}
$('tryLive').onclick = async () => {
  if (!$('live').hidden) return playRecording()
  const name = keys[index],
    token = ++session
  movie.pause()
  movie.hidden = true
  $('live').hidden = false
  $('tryLive').textContent = 'Back to the video'
  $('caption').textContent =
    'Loading the current photo at your connection speed…'
  livePhoto.alt = names[name][0]
  try {
    liveLoader = await import('./stream.js')
    if (token !== session) return
    const start = performance.now()
    await liveLoader.stream(livePhoto, 'images/' + name + '-packed.jpg', {
      onFrame({ type, bytes }) {
        const label = {
          full: 'Full photo',
          preview: 'Preview',
          detail: 'Sharper region',
          rows: 'More JPEG rows',
          scan: 'More detail',
        }[type]
        $('caption').textContent =
          label +
          ' · ' +
          count(bytes) +
          ' · ' +
          Math.round(performance.now() - start) +
          ' ms since request'
      },
    })
  } catch {
    if (token === session)
      $('caption').textContent =
        'This download failed. You can still watch the recording.'
  }
}
