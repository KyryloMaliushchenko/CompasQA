/**
 * A small burst in the page's colours, once per story, the first time this browser sees it all green.
 *
 * Once, because a celebration that repeats on every visit is wallpaper; per browser, in
 * localStorage like the recent stories, because it is nobody's business but the viewer's. It
 * starts at the Test runs tile, where the fact it celebrates is written, and draws on a canvas
 * that ignores the pointer and leaves the moment it is done. Under `prefers-reduced-motion` nothing
 * flies — the "all green" badge in the stage says the same thing standing still.
 */

const STORAGE_KEY = 'qa-pipeline:celebrated'
const MAX_REMEMBERED = 200
// The page's amber and teal, its green, and two lights that read on either theme.
const COLOURS = ['#f59e0b', '#0f766e', '#16a34a', '#5eead4', '#fcd34d']
const DURATION_MS = 1800

export function celebrateOnce(storyKey: string, origin: Element | null): void {
  const seen = readCelebrated()
  if (seen.includes(storyKey)) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([storyKey, ...seen].slice(0, MAX_REMEMBERED)))
  } catch {
    // Storage blocked: it may celebrate again next time, which is the lesser problem.
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return
  burst(origin?.getBoundingClientRect() ?? null)
}

function readCelebrated(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []
  } catch {
    return []
  }
}

interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  turn: number
  spin: number
  width: number
  height: number
  colour: string
}

function burst(from: DOMRect | null): void {
  const ratio = window.devicePixelRatio || 1
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '50' })
  canvas.width = window.innerWidth * ratio
  canvas.height = window.innerHeight * ratio
  document.body.append(canvas)
  const context = canvas.getContext('2d')
  if (!context) {
    canvas.remove()
    return
  }
  context.scale(ratio, ratio)

  const x = from ? from.left + from.width / 2 : window.innerWidth / 2
  const y = from ? from.top + from.height / 2 : window.innerHeight / 3
  const pieces: Piece[] = Array.from({ length: 140 }, () => {
    // A fan upwards, wider than it is tall, so it reads as a burst rather than a fountain.
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.95
    const speed = 5 + Math.random() * 9
    return {
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      turn: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.4,
      width: 6 + Math.random() * 5,
      height: 3 + Math.random() * 4,
      colour: COLOURS[Math.floor(Math.random() * COLOURS.length)]!,
    }
  })

  const started = performance.now()
  const frame = (now: number) => {
    const elapsed = now - started
    context.clearRect(0, 0, window.innerWidth, window.innerHeight)
    context.globalAlpha = Math.max(0, Math.min(1, (DURATION_MS - elapsed) / 500))
    for (const piece of pieces) {
      piece.vx *= 0.985
      piece.vy = piece.vy * 0.985 + 0.32
      piece.x += piece.vx
      piece.y += piece.vy
      piece.turn += piece.spin
      context.save()
      context.translate(piece.x, piece.y)
      context.rotate(piece.turn)
      context.fillStyle = piece.colour
      // The cosine flattens the piece as it turns, which is what makes paper look like it tumbles.
      context.fillRect(-piece.width / 2, (-piece.height / 2) * Math.cos(piece.turn * 2), piece.width, piece.height * Math.cos(piece.turn * 2))
      context.restore()
    }
    if (elapsed < DURATION_MS) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
