export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`fc-skeleton animate-pulse bg-gray-200 rounded ${className ?? ""}`}
    />
  )
}
