"use client"

import { useEffect, useRef, type RefObject } from "react"

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ")

interface UseDialogFocusTrapOptions {
  open: boolean
  containerRef: RefObject<HTMLElement | null>
  initialFocusRef?: RefObject<HTMLElement | null>
  onClose: () => void
  lockScroll?: boolean
  restoreFocus?: boolean
  shouldRestoreFocus?: () => boolean
}

/**
 * Focus trap accessibile e stabile per drawer e modali:
 * - Usa un ref per `onClose` così re-render del genitore non rubano mai il focus.
 * - Esclude elementi `disabled` anche su input/select/textarea.
 * - Blocca opzionalmente lo scroll del body durante l'apertura.
 */
export function useDialogFocusTrap({
  open,
  containerRef,
  initialFocusRef,
  onClose,
  lockScroll = true,
  restoreFocus = true,
  shouldRestoreFocus,
}: UseDialogFocusTrapOptions) {
  const onCloseRef = useRef(onClose)
  const shouldRestoreFocusRef = useRef(shouldRestoreFocus)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    shouldRestoreFocusRef.current = shouldRestoreFocus
  }, [shouldRestoreFocus])

  useEffect(() => {
    if (!open) return

    previousFocusRef.current = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    if (lockScroll) {
      document.body.style.overflow = "hidden"
    }

    const focusabili = () =>
      Array.from(
        containerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []
      )

    const targetIniziale = initialFocusRef?.current ?? focusabili()[0]
    targetIniziale?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onCloseRef.current()
        return
      }
      if (event.key !== "Tab") return

      const elementi = focusabili()
      if (elementi.length === 0) return
      const primo = elementi[0]
      const ultimo = elementi[elementi.length - 1]
      if (event.shiftKey && document.activeElement === primo) {
        event.preventDefault()
        ultimo.focus()
      } else if (!event.shiftKey && document.activeElement === ultimo) {
        event.preventDefault()
        primo.focus()
      }
    }

    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      if (lockScroll) {
        document.body.style.overflow = previousOverflow
      }
      const ripristina = shouldRestoreFocusRef.current
        ? shouldRestoreFocusRef.current()
        : restoreFocus
      if (ripristina && previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus()
      }
    }
  }, [open, containerRef, initialFocusRef, lockScroll, restoreFocus])
}
