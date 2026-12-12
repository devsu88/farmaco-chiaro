"use client"

import { IconaVolume2 } from "./Icone"
import { VELOCITA_TTS, type VelocitaTTS } from "@/hooks/useTTS"

interface AudioControlsProps {
  labelAscolta?: string
  speaking: boolean
  paused: boolean
  loading: boolean
  progress: number
  rate: VelocitaTTS
  error?: string | null
  contrasto?: boolean
  onSpeak: () => void
  onTogglePause: () => void
  onStop: () => void
  onChangeRate: (rate: VelocitaTTS) => void
}

export function AudioControls({
  labelAscolta = "Ascolta",
  speaking,
  paused,
  loading,
  progress,
  rate,
  error,
  contrasto = false,
  onSpeak,
  onTogglePause,
  onStop,
  onChangeRate,
}: AudioControlsProps) {
  const attiva = speaking || loading

  const prossimaVelocita = (): VelocitaTTS => {
    const idx = VELOCITA_TTS.indexOf(rate)
    return VELOCITA_TTS[(idx + 1) % VELOCITA_TTS.length]
  }

  const clsPrimario = contrasto
    ? "border-yellow-300 bg-yellow-300 text-black hover:bg-yellow-200"
    : "bg-green-700 text-white hover:bg-green-800"

  const clsSecondario = contrasto
    ? "border border-yellow-300 bg-black text-yellow-100 hover:bg-yellow-300 hover:text-black"
    : "border border-gray-300 bg-white text-slate-900 hover:bg-gray-50"

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!attiva ? (
          <button
            type="button"
            onClick={onSpeak}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2 ${clsPrimario}`}
          >
            <IconaVolume2 size={16} aria-hidden="true" />
            {labelAscolta}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onTogglePause}
              disabled={loading}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2 ${clsPrimario}`}
            >
              <IconaVolume2 size={16} aria-hidden="true" />
              {loading
                ? "Preparo l'audio..."
                : paused
                  ? "Riprendi"
                  : "Pausa"}
            </button>
            <button
              type="button"
              onClick={onStop}
              className={`inline-flex min-h-[44px] items-center rounded-md px-3.5 py-2 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 ${clsSecondario}`}
            >
              Ferma
            </button>
            <button
              type="button"
              onClick={() => onChangeRate(prossimaVelocita())}
              aria-label={`Velocità audio ${rate}x, cambia velocità`}
              title="Cambia velocità di lettura"
              className={`inline-flex min-h-[44px] items-center rounded-md px-3 py-2 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600 ${clsSecondario}`}
            >
              {rate}x
            </button>
            {speaking && (
              <span
                role="status"
                aria-live="off"
                className={`text-sm font-medium ${
                  contrasto ? "text-yellow-200" : "text-slate-700"
                }`}
              >
                {paused ? "In pausa" : "In riproduzione"}
                {progress > 0 ? ` · ${progress}%` : ""}
              </span>
            )}
          </>
        )}
      </div>

      {speaking && (
        <div
          role="progressbar"
          aria-label="Avanzamento lettura audio"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className={`h-1.5 w-full max-w-xs overflow-hidden rounded-full ${
            contrasto ? "bg-gray-800" : "bg-gray-200"
          }`}
        >
          <div
            className={`h-full transition-all duration-200 ${
              contrasto ? "bg-yellow-300" : "bg-green-700"
            }`}
            style={{ width: `${Math.max(4, progress)}%` }}
          />
        </div>
      )}

      {error && (
        <p
          role="alert"
          className={`text-sm ${
            contrasto
              ? "rounded border border-yellow-300 bg-black px-3 py-2 text-yellow-200"
              : "text-red-800"
          }`}
        >
          {error}
        </p>
      )}
    </div>
  )
}
