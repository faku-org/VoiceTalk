import { Plus, Trash2 } from 'lucide-react'
import { Button, inputClass } from '@/app/ui'
import { VOCABULARY_MAX, type VocabularyDraft } from './vocabularyDraft'

interface Props {
  rows: VocabularyDraft[]
  error: string | null
  onChange: (rows: VocabularyDraft[]) => void
}

export function VocabularyField({ rows, error, onChange }: Props) {
  const update = (index: number, patch: Partial<VocabularyDraft>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  return (
    <fieldset className="space-y-2">
      <legend className="label-inset text-body-lg font-medium">
        Vocabulario
      </legend>
      <p className="text-meta text-muted">
        Nombres y términos que el reconocimiento debe escribir bien. Opcional:
        cómo suele entenderlos mal (separado por comas). Aunque no pongas
        ninguna, se corrige lo que suena parecido (“Heater” → “Ether”).
      </p>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li key={index} className="flex items-center gap-2">
            <input
              className={`${inputClass} sm:max-w-56`}
              value={row.term}
              onChange={(e) => update(index, { term: e.target.value })}
              placeholder="Palabra"
              aria-label={`Palabra ${index + 1}`}
              maxLength={60}
              spellCheck={false}
            />
            <input
              className={`${inputClass} min-w-0 flex-1`}
              value={row.misheard}
              onChange={(e) => update(index, { misheard: e.target.value })}
              placeholder="Mal oída como: heater, eter"
              aria-label={`Formas mal oídas de ${row.term || `palabra ${index + 1}`}`}
              spellCheck={false}
            />
            <button
              type="button"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
              aria-label={`Quitar ${row.term || `palabra ${index + 1}`}`}
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-control text-muted hover:text-text"
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-meta text-danger">
          {error}
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        disabled={rows.length >= VOCABULARY_MAX}
        onClick={() => onChange([...rows, { term: '', misheard: '' }])}
      >
        <Plus className="size-4" aria-hidden="true" />
        Agregar palabra
      </Button>
    </fieldset>
  )
}
