import { createRoot } from "react-dom/client"
import { HalftoneWordmarkFooter } from "@/components/ui/halftone-wordmark-footer"

const root = document.getElementById("site-footer-root")
if (root) {
  createRoot(root).render(
    <HalftoneWordmarkFooter
      wordmark="2005"
      label="2005 Music"
      meta="©2026 · Find your next favorite"
      preset="night"
      palette={{ background: "#0b0907", ink: "#f5ecd9", warm: "#d9a441" }}
      crop={0.5}
      backToTop
      fontFamily="Playfair Display, Georgia, serif"
      monoFamily="DM Sans, system-ui, sans-serif"
      columns={[
        { title: "Explore", links: [
          { label: "Home", href: "#home" },
          { label: "Search", href: "#search" },
          { label: "My Library", href: "#my-library" },
          { label: "Publish", href: "#publish" },
        ] },
        { title: "Listen", links: [
          { label: "Today’s Top Hits", href: "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M", newTab: true },
          { label: "New Music Friday", href: "https://open.spotify.com/playlist/37i9dQZF1DX4JAvHpjipBk", newTab: true },
        ] },
      ]}
    />
  )
}
