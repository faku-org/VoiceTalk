import { useEffect, useRef, useState } from 'react'
import {
  File as FileIcon,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  MessageSquareQuote,
  Mic,
  Paperclip,
  SendHorizontal,
  Square,
  X,
} from 'lucide-react'
import { fetchSessions, type SessionSummaryRow } from '@/features/sessions/api'
import { sessionLabel } from '@/features/sessions/format'
import {
  addAttachments,
  appendDictation,
  filterPickable,
  mentionAt,
  pathAttachment,
  removeMention,
  type Attachment,
  type Mention,
} from './attachments'
import { pickPaths } from './pickPaths'
import { preview, type ComposerTarget } from './protocol'
import { useDictation } from './useDictation'
import { focusRing } from './view'

const iconBtn = `grid size-9 shrink-0 place-items-center rounded-control text-muted transition-colors duration-(--dur-fast) hover:bg-surface-2 hover:text-text disabled:opacity-50 ${focusRing}`

/**
 * The box under a timeline: what you write here goes to Ether, in the thread of this call or conversation.
 * Fixed height: the text scrolls inside it and stays at the bottom. `@` attaches another session, the clips attach
 * files and folders (a `<path>` in the text does the same), the mic dictates.
 */
export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  sending,
  disabled,
  target,
  onClearTarget,
  inputRef,
  attachments,
  onAttachments,
  currentSessionId,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onStop: () => void
  sending: boolean
  disabled: boolean
  target: ComposerTarget | null
  onClearTarget: () => void
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  attachments: Attachment[]
  onAttachments: (next: Attachment[]) => void
  /** The conversation this thread belongs to: it is not offered for `@`. */
  currentSessionId: string | null
}) {
  const empty = value.trim() === '' && attachments.length === 0
  const valueRef = useRef(value)
  const [caret, setCaret] = useState(0)
  const [sessions, setSessions] = useState<SessionSummaryRow[] | null>(null)
  const [active, setActive] = useState(0)
  const [closed, setClosed] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    valueRef.current = value
  })

  // The text stays at the bottom: the last line you wrote is the one in view.
  useEffect(() => {
    const el = inputRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [value, inputRef])

  const dictation = useDictation((text) =>
    onChange(appendDictation(valueRef.current, text)),
  )

  const mention: Mention | null = closed ? null : mentionAt(value, caret)
  const open = mention !== null
  useEffect(() => {
    if (!open || sessions) return
    let cancelled = false
    fetchSessions()
      .then((rows) => !cancelled && setSessions(rows))
      .catch(() => !cancelled && setSessions([]))
    return () => {
      cancelled = true
    }
  }, [open, sessions])

  const options = mention
    ? filterPickable(
        (sessions ?? []).filter((s) => s.id !== currentSessionId),
        mention.query,
      )
    : []
  const shown = open

  const pick = (s: SessionSummaryRow) => {
    if (!mention) return
    const next = removeMention(value, caret, mention)
    onChange(next.text)
    onAttachments(
      addAttachments(attachments, [
        {
          kind: 'session',
          id: s.id,
          label: sessionLabel(s.title, s.startedAt),
        },
      ]),
    )
    setClosed(false)
    window.setTimeout(() => {
      const el = inputRef.current
      el?.focus()
      el?.setSelectionRange(next.caret, next.caret)
      setCaret(next.caret)
    }, 0)
  }

  const attach = async (kind: 'files' | 'folder') => {
    setNote(null)
    try {
      const paths = await pickPaths(kind)
      if (paths.length > 0)
        onAttachments(addAttachments(attachments, paths.map(pathAttachment)))
    } catch {
      setNote('No se pudo abrir el selector.')
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!sending) onSubmit()
      }}
      className="space-y-2"
    >
      {target && (
        <div className="body flex items-start gap-2 rounded-control bg-surface-2 px-3 py-2">
          <MessageSquareQuote
            className="mt-0.5 size-4 shrink-0 text-muted"
            aria-hidden="true"
          />
          <p className="min-w-0 flex-1 text-muted">
            <span className="font-medium text-text">
              {target.intent === 'correct'
                ? 'Corrigiendo'
                : target.quote
                  ? 'Sobre un fragmento de'
                  : 'Respondiendo a'}{' '}
              {target.label}:
            </span>{' '}
            {preview(target.quote ?? target.text, 160)}
          </p>
          <button
            type="button"
            aria-label="Quitar el contexto"
            onClick={onClearTarget}
            className={`grid size-6 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-3 hover:text-text ${focusRing}`}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="relative">
        {shown && (
          <ul
            role="listbox"
            aria-label="Conversaciones para mencionar"
            className="absolute right-0 bottom-full left-0 z-10 mb-2 max-h-56 overflow-y-auto rounded-panel border border-border bg-surface p-1 shadow-lg"
          >
            {sessions === null && (
              <li className="meta flex items-center gap-2 px-3 py-2 text-muted">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Buscando conversaciones…
              </li>
            )}
            {sessions !== null && options.length === 0 && (
              <li className="meta px-3 py-2 text-muted">
                Ninguna conversación coincide.
              </li>
            )}
            {options.map((s, i) => (
              <li
                key={s.id}
                role="option"
                aria-selected={i === active}
                // mousedown, not click: the textarea must not lose focus before the pick.
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(s)
                }}
                onMouseEnter={() => setActive(i)}
                className={`body flex cursor-pointer items-center gap-2 rounded-control px-3 py-2 ${
                  i === active ? 'bg-surface-2 text-text' : 'text-muted'
                }`}
              >
                <MessageSquare className="size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {sessionLabel(s.title, s.startedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="rounded-card border border-border bg-surface focus-within:border-accent">
          {attachments.length > 0 && (
            <ul
              aria-label="Adjuntos"
              className="flex gap-1.5 overflow-x-auto px-2.5 pt-2.5"
            >
              {attachments.map((a) => (
                <li
                  key={a.kind === 'session' ? `s:${a.id}` : `p:${a.path}`}
                  className="meta flex max-w-48 shrink-0 items-center gap-1.5 rounded-control bg-surface-2 py-1 pr-1 pl-2 text-text"
                  title={a.kind === 'path' ? a.path : a.label}
                >
                  {a.kind === 'session' ? (
                    <MessageSquare
                      className="size-3.5 shrink-0 text-muted"
                      aria-hidden="true"
                    />
                  ) : /[\\/]$/.test(a.path) || !/\.[^\\/.]+$/.test(a.path) ? (
                    <Folder
                      className="size-3.5 shrink-0 text-muted"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileIcon
                      className="size-3.5 shrink-0 text-muted"
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0 truncate">{a.label}</span>
                  <button
                    type="button"
                    aria-label={`Quitar ${a.label}`}
                    onClick={() =>
                      onAttachments(attachments.filter((x) => x !== a))
                    }
                    className={`grid size-5 shrink-0 place-items-center rounded-control text-muted hover:bg-surface-3 hover:text-text ${focusRing}`}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <label htmlFor="chat-input" className="sr-only">
            Mensaje para Ether
          </label>
          <textarea
            id="chat-input"
            ref={inputRef}
            value={value}
            onChange={(e) => {
              onChange(e.target.value)
              setCaret(e.target.selectionStart)
              setClosed(false)
              setActive(0)
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyDown={(e) => {
              if (shown && options.length > 0) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  const step = e.key === 'ArrowDown' ? 1 : -1
                  setActive((i) => (i + step + options.length) % options.length)
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  pick(options[Math.min(active, options.length - 1)]!)
                  return
                }
              }
              if (shown && e.key === 'Escape') {
                e.preventDefault()
                setClosed(true)
                return
              }
              // Enter sends, Shift+Enter breaks the line. Composition (IME) keeps its own Enter.
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault()
                if (!sending && !disabled && !empty) onSubmit()
              }
            }}
            placeholder="Escribile a Ether. @ para mencionar una conversación, <ruta> para adjuntar"
            className="chat block h-20 w-full resize-none overflow-y-auto bg-transparent px-3.5 py-2.5 text-text outline-none placeholder:text-muted"
          />

          <div className="flex items-center gap-1 px-2 pb-2">
            <button
              type="button"
              onClick={() => void attach('files')}
              aria-label="Adjuntar archivos"
              title="Adjuntar archivos"
              className={iconBtn}
            >
              <Paperclip className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void attach('folder')}
              aria-label="Adjuntar una carpeta"
              title="Adjuntar una carpeta"
              className={iconBtn}
            >
              <FolderOpen className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={dictation.toggle}
              aria-pressed={dictation.state === 'listening'}
              aria-label={
                dictation.state === 'listening'
                  ? 'Detener el dictado'
                  : 'Dictar'
              }
              title={
                dictation.state === 'listening'
                  ? 'Detener el dictado'
                  : 'Dictar'
              }
              disabled={dictation.state === 'starting'}
              className={`${iconBtn} ${
                dictation.state === 'listening'
                  ? 'bg-accent/15 text-accent'
                  : ''
              }`}
            >
              {dictation.state === 'starting' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Mic className="size-4" aria-hidden="true" />
              )}
            </button>
            <p
              role="status"
              className="meta min-w-0 flex-1 truncate px-1 text-muted"
            >
              {dictation.error ??
                note ??
                (dictation.state === 'listening' ? 'Escuchando…' : '')}
            </p>
            {sending ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Detener la respuesta"
                className={`grid size-9 shrink-0 place-items-center rounded-control bg-accent text-on-accent ${focusRing}`}
              >
                <Square className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={disabled || empty}
                aria-label="Enviar"
                className={`grid size-9 shrink-0 place-items-center rounded-control bg-accent text-on-accent transition-opacity duration-(--dur-fast) disabled:opacity-50 ${focusRing}`}
              >
                <SendHorizontal className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </form>
  )
}
