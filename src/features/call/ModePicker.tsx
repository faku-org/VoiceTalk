import type { CallMode } from '@/app/prefsTypes'
import { Segmented } from '@/app/Segmented'
import { MODES } from './modes'

/** Llamada / Diario on the start screen. The mode is fixed once the session starts, so this only shows before. */
export function ModePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: CallMode
  onChange: (mode: CallMode) => void
  disabled?: boolean
}) {
  return (
    <Segmented
      label="Modo"
      items={MODES}
      value={value}
      onChange={onChange}
      disabled={disabled}
    />
  )
}
