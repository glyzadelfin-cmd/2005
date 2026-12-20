import { useEffect, useRef } from "react"

interface FooterLink {
  label: string
  href: string
  newTab?: boolean
}

interface FooterProps {
  wordmark: string
  label: string
  meta: string
  columns: { title: string; links: FooterLink[] }[]
  preset?: "night" | "paper"
  palette?: { background: string; ink: string; warm: string }
  fontFamily?: string
  monoFamily?: string
  dotGap?: number
  crop?: number
  backToTop?: boolean
  interactive?: boolean
}

interface Point { x: number; y: number }

function DotWordmark({ text, font, ink, warm, gap, crop, interactive }: {
  text: string; font: string; ink: string; warm: string; gap: number; crop: number; interactive: boolean
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext("2d")
    const mask = document.createElement("canvas")
    const sample = mask.getContext("2d", { willReadFrequently: true })
    if (!canvas || !context || !sample) return

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    let visible = false
    let frame = 0
    let pointer: Point | null = null
    let ring: (Point & { start: number }) | null = null
    let dots: Point[] = []
    let spacing = gap
    let width = 0
    let height = 0
    let disposed = false
    const motion = () => interactive && !reduced.matches

    function draw(now: number) {
      frame = 0
      context!.clearRect(0, 0, width, height)
      const ripple = ring && motion() ? Math.max(0, now - ring.start) * .38 : -1
      for (const dot of dots) {
        let x = dot.x
        let y = dot.y
        let strength = 0
        if (pointer && motion()) {
          const dx = x - pointer.x
          const dy = y - pointer.y
          const distance = Math.hypot(dx, dy)
          strength = Math.max(0, 1 - distance / 84)
          if (distance > 0) {
            x += dx / distance * strength ** 2 * 27
            y += dy / distance * strength ** 2 * 27
          }
        }
        if (ring && ripple >= 0) {
          const dx = dot.x - ring.x
          const dy = dot.y - ring.y
          const distance = Math.hypot(dx, dy)
          const wave = Math.max(0, 1 - Math.abs(distance - ripple) / 22) * Math.max(0, 1 - ripple / (width + 80))
          if (distance > 0) {
            x += dx / distance * wave * 12
            y += dy / distance * wave * 12
          }
          strength = Math.max(strength, wave)
        }
        context!.fillStyle = strength > .14 ? warm : ink
        context!.beginPath()
        context!.arc(x, y, spacing * (.29 + strength * .1), 0, Math.PI * 2)
        context!.fill()
      }
      if (ring && ripple >= 0 && ripple < width + 80 && visible) requestDraw()
      else ring = null
    }

    function requestDraw() {
      if (!frame && visible) frame = requestAnimationFrame(draw)
    }

    function measure() {
      if (disposed) return
      width = Math.round(canvas!.clientWidth)
      if (!width) return
      sample!.font = `800 100px ${font}`
      const measured = sample!.measureText(text)
      const fontSize = Math.floor((width - 10) * 100 / Math.max(1, measured.width))
      sample!.font = `800 ${fontSize}px ${font}`
      const bounds = sample!.measureText(text)
      const top = Math.ceil(bounds.actualBoundingBoxAscent)
      const bottom = Math.ceil(bounds.actualBoundingBoxDescent)
      mask.width = width
      mask.height = top + bottom + 10
      sample!.font = `800 ${fontSize}px ${font}`
      sample!.fillText(text, (width - bounds.width) / 2, top + 4)
      height = Math.max(1, mask.height - Math.round((top + bottom) * crop))
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      canvas!.style.height = height + "px"
      canvas!.width = Math.round(width * ratio)
      canvas!.height = Math.round(height * ratio)
      context!.setTransform(ratio, 0, 0, ratio, 0, 0)
      spacing = Math.max(3, Math.min(gap, width / 105))
      const pixels = sample!.getImageData(0, 0, mask.width, mask.height).data
      dots = []
      for (let y = spacing / 2; y < height; y += spacing) {
        for (let x = spacing / 2; x < width; x += spacing) {
          if (pixels[(Math.floor(y) * width + Math.floor(x)) * 4 + 3] > 145) dots.push({ x, y })
        }
      }
      draw(performance.now())
    }

    const position = (event: PointerEvent): Point => {
      const box = canvas.getBoundingClientRect()
      return { x: event.clientX - box.left, y: event.clientY - box.top }
    }
    const move = (event: PointerEvent) => {
      if (!motion() || event.pointerType === "touch") return
      pointer = position(event)
      requestDraw()
    }
    const leave = () => { pointer = null; requestDraw() }
    const click = (event: PointerEvent) => {
      if (!motion()) return
      ring = { ...position(event), start: performance.now() }
      requestDraw()
    }
    const motionChanged = () => { ring = null; leave() }
    const size = new ResizeObserver(() => {
      if (width !== Math.round(canvas.clientWidth)) measure()
    })
    const viewport = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting
      if (!visible) {
        if (frame) cancelAnimationFrame(frame)
        frame = 0
        pointer = ring = null
      } else requestDraw()
    })
    size.observe(canvas)
    viewport.observe(canvas)
    canvas.addEventListener("pointermove", move)
    canvas.addEventListener("pointerleave", leave)
    canvas.addEventListener("pointerdown", click)
    reduced.addEventListener("change", motionChanged)
    measure()
    document.fonts.ready.then(measure)

    return () => {
      disposed = true
      size.disconnect()
      viewport.disconnect()
      if (frame) cancelAnimationFrame(frame)
      canvas.removeEventListener("pointermove", move)
      canvas.removeEventListener("pointerleave", leave)
      canvas.removeEventListener("pointerdown", click)
      reduced.removeEventListener("change", motionChanged)
    }
  }, [text, font, ink, warm, gap, crop, interactive])

  return <canvas ref={canvasRef} aria-hidden="true" className="halftone-wordmark" />
}

export function HalftoneWordmarkFooter({
  wordmark, label, meta, columns, preset = "night",
  palette = preset === "night"
    ? { background: "#0b0b0b", ink: "#f8f5eb", warm: "#ad7947" }
    : { background: "#f5eee3", ink: "#241b13", warm: "#ad7947" },
  fontFamily = "Barlow, system-ui, sans-serif",
  monoFamily = "system-ui, sans-serif",
  dotGap = 5, crop = .09, backToTop = true, interactive = true,
}: FooterProps) {
  return (
    <footer className="halftone-footer" style={{ background: palette.background, color: palette.ink, fontFamily: monoFamily }}>
      <style>{`
        .halftone-footer { border-top: 1px solid var(--border, #302e28); }
        .halftone-inner { display: grid; grid-template-columns: minmax(0,1.35fr) minmax(0,1fr) minmax(0,1fr); gap: clamp(1.25rem, 6vw, 5rem); width: min(100%, 86rem); margin: auto; padding: clamp(1.5rem, 6vw, 4rem) clamp(1rem, 7vw, 5rem) clamp(2rem, 5vw, 4rem); }
        .halftone-brand, .halftone-links { display: grid; align-content: start; justify-items: start; gap: .55rem; min-width: 0; }
        .halftone-brand strong { font-size: 1.25rem; }
        .halftone-brand small { color: var(--muted, #c8c3b5); line-height: 1.5; }
        .halftone-links h2 { margin: 0 0 .15rem; font-size: .85rem; letter-spacing: .08em; text-transform: uppercase; }
        .halftone-footer a { color: inherit; font-size: .9rem; text-decoration: none; line-height: 1.4; }
        .halftone-footer a:hover { text-decoration: underline; text-underline-offset: .25em; }
        .halftone-footer .halftone-top { margin-top: .45rem; }
        .halftone-wordmark { display: block; width: min(92%, 66rem); height: clamp(2.5rem, 9vw, 8rem); margin-inline: auto; }
        @media (max-width: 600px) {
          .halftone-inner { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.5rem 1rem; }
          .halftone-brand { grid-column: 1 / -1; }
        }
      `}</style>
      <div className="halftone-inner">
        <div className="halftone-brand">
          <strong style={{ fontFamily }}>{label}</strong>
          <small>{meta}</small>
          {backToTop && <a className="halftone-top" style={{ color: palette.warm }} href="#home" onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            const update = () => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })
            if (location.hash !== "#home") {
              window.addEventListener("hashchange", update, { once: true })
              location.hash = "home"
            } else update()
          }}>Back to top ↑</a>}
        </div>
        {columns.map(column => (
          <nav className="halftone-links" aria-label={column.title} key={column.title}>
            <h2 style={{ color: palette.warm }}>{column.title}</h2>
            {column.links.map(link => (
              <a key={link.href} href={link.href} target={link.newTab ? "_blank" : undefined} rel={link.newTab ? "noopener" : undefined}>{link.label}</a>
            ))}
          </nav>
        ))}
      </div>
      <DotWordmark text={wordmark} font={fontFamily} ink={palette.ink} warm={palette.warm} gap={dotGap} crop={crop} interactive={interactive} />
    </footer>
  )
}
