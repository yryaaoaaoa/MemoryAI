const KIBIBYTE = 1024
const MEBIBYTE = KIBIBYTE ** 2
const GIBIBYTE = KIBIBYTE ** 3

export function formatBytes(bytes: number): string {
  if (bytes < KIBIBYTE) return `${bytes} B`
  if (bytes < MEBIBYTE) return `${(bytes / KIBIBYTE).toFixed(1)} KB`
  if (bytes < GIBIBYTE) return `${(bytes / MEBIBYTE).toFixed(1)} MB`
  return `${(bytes / GIBIBYTE).toFixed(2)} GB`
}

export function formatDuration(seconds: number, padMinutes = false): string {
  const minutes = String(Math.floor(seconds / 60))
  const remainder = String(seconds % 60).padStart(2, '0')
  return `${padMinutes ? minutes.padStart(2, '0') : minutes}:${remainder}`
}
