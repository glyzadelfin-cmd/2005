import { ArrowRight } from "lucide-react"
import { Component, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react"

const Dithering = lazy(() =>
  import("@paper-design/shaders-react").then(mod => ({ default: mod.Dithering }))
)

class BackgroundBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

interface CTASectionProps {
  badge?: string
  titleTop?: string
  titleBottom?: string
  description?: string
  primaryLabel?: string
  primaryHref?: string
  accentColor?: string
}

export function CTASection({
  badge = "Sync coming soon",
  titleTop = "Your library,",
  titleBottom = "on every device.",
  description = "Playlists are saved in this browser today. Sign in to manage the music you publish on 2005 Music.",
  primaryLabel = "Sign in",
  primaryHref = "#sign-in",
  accentColor = "#ff882e",
}: CTASectionProps) {
  const [isHovered, setIsHovered] = useState(false)
  const [animate, setAnimate] = useState(false)
  const [shaderAvailable, setShaderAvailable] = useState(false)
  const [visible, setVisible] = useState(true)
  const cardRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    const updateMotion = () => setAnimate(!motion.matches)
    updateMotion()
    setShaderAvailable(Boolean(document.createElement("canvas").getContext("webgl2")))
    motion.addEventListener("change", updateMotion)
    return () => motion.removeEventListener("change", updateMotion)
  }, [])

  useEffect(() => {
    if (!cardRef.current || !("IntersectionObserver" in window)) return
    const observer = new IntersectionObserver(entries => setVisible(entries[0].isIntersecting))
    observer.observe(cardRef.current)
    return () => observer.disconnect()
  }, [])

  return (
    <section
      ref={cardRef}
      aria-labelledby="library-cta-title"
      className="cta:relative cta:isolate cta:flex cta:min-h-[420px] cta:items-center cta:justify-center cta:overflow-hidden cta:rounded-[2rem] cta:border cta:border-solid cta:border-border cta:bg-card cta:px-5 cta:py-12 cta:sm:px-8 cta:lg:min-h-[480px]"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div aria-hidden="true" className="cta:pointer-events-none cta:absolute cta:inset-0 cta:bg-[radial-gradient(ellipse_at_bottom_right,#ff882e33,transparent_70%)]" />
      {shaderAvailable && (
        <BackgroundBoundary>
          <Suspense fallback={null}>
            <div aria-hidden="true" className="cta:pointer-events-none cta:absolute cta:inset-0 cta:opacity-25">
              <Dithering
                colorBack="#00000000"
                colorFront={accentColor}
                shape="warp"
                type="4x4"
                speed={animate && visible ? (isHovered ? 0.45 : 0.15) : 0}
                className="cta:size-full"
                minPixelRatio={1}
                maxPixelCount={500000}
              />
            </div>
          </Suspense>
        </BackgroundBoundary>
      )}
      <div className="cta:relative cta:flex cta:max-w-xl cta:flex-col cta:items-center cta:gap-5 cta:text-center">
        <span className="cta:rounded-full cta:bg-primary/10 cta:px-3 cta:py-1 cta:text-sm cta:font-semibold cta:text-primary">{badge}</span>
        <h2 id="library-cta-title" className="library-cta-title cta:font-serif cta:text-4xl cta:font-bold cta:tracking-tight cta:text-foreground cta:sm:text-6xl">
          {titleTop}<br />
          <span className="cta:text-primary">{titleBottom}</span>
        </h2>
        <p className="cta:m-0 cta:max-w-md cta:text-base cta:leading-relaxed cta:text-muted-foreground">{description}</p>
        <a href={primaryHref} className="library-cta-link cta:inline-flex cta:items-center cta:gap-2 cta:rounded-full cta:bg-primary cta:px-6 cta:py-3 cta:font-bold cta:hover:bg-primary/90">
          {primaryLabel}<ArrowRight aria-hidden="true" size={18} />
        </a>
      </div>
    </section>
  )
}
