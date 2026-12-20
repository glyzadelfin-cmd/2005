import { createRoot } from "react-dom/client"
import DemoOne from "./demo"
import "./library-cta.css"

export function mountLibraryCTA(element: HTMLElement) {
  const root = createRoot(element)
  root.render(<DemoOne />)
}
