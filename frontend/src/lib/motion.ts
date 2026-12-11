export function scrollBehaviorPreferito(): ScrollBehavior {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)")?.matches
  ) {
    return "auto"
  }
  return "smooth"
}
