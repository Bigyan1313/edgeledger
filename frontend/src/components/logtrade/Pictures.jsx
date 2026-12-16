import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Link2, Upload } from 'lucide-react'
import { fileToCompressedDataUrl } from '../../utils/image.js'
import { Thumb } from '../ChartPicker.jsx'
import { MAX_PICTURES } from '../../constants/logTrade.js'
import { inputCls } from './styles.js'

// Charts for the trade: dropped, chosen, pasted from the clipboard, or linked.
// Images are compressed in the browser before they are sent. Paste works
// anywhere in the panel unless the cursor is in a text box, where a paste
// belongs to the text.
export default function Pictures({ value, onChange, disabled = false }) {
  const [tab, setTab] = useState('upload')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [over, setOver] = useState(false)
  const inputRef = useRef(null)
  const room = MAX_PICTURES - value.length

  // The latest list and adder, for the paste listener registered once.
  const latest = useRef({ value, onChange, room })
  useEffect(() => { latest.current = { value, onChange, room } })

  const addFiles = async (files) => {
    const { value: current, onChange: set, room: left } = latest.current
    const images = Array.from(files ?? []).filter(f => f.type.startsWith('image/'))
    if (!images.length) { setError('Only image files can be added.'); return }
    if (left <= 0) { setError(`At most ${MAX_PICTURES} pictures.`); return }
    setBusy(true); setError(null)
    try {
      const urls = []
      for (const f of images.slice(0, left)) urls.push(await fileToCompressedDataUrl(f))
      set([...current, ...urls])
    } catch (err) {
      setError(err.message || 'That image could not be added.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (disabled) return
    const onPaste = (e) => {
      const target = e.target
      if (target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const files = Array.from(e.clipboardData?.files ?? [])
      if (files.some(f => f.type.startsWith('image/'))) { e.preventDefault(); addFiles(files) }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // addFiles reads the latest state through the ref.
  }, [disabled])

  const addLink = () => {
    const url = link.trim()
    if (!/^https:\/\/\S+$/.test(url)) { setError('A link must start with https://'); return }
    if (room <= 0) { setError(`At most ${MAX_PICTURES} pictures.`); return }
    if (value.includes(url)) { setError('That link is already added.'); return }
    onChange([...value, url]); setLink(''); setError(null)
  }

  return (
    <section className="card p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-gray-400">Pictures</h3>
        <div className="flex gap-1 p-0.5 rounded-lg bg-surface-2 border border-line" role="tablist" aria-label="Add pictures by">
          {[['upload', 'Upload'], ['link', 'Paste a link']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`text-xs px-2.5 py-1 rounded-md transition-colors ${tab === k ? 'bg-surface-3 text-bright' : 'text-muted hover:text-faint'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'upload' ? (
        <div
          onDragOver={e => { e.preventDefault(); if (!disabled) setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); if (!disabled) addFiles(e.dataTransfer.files) }}
          className={`rounded-2xl border border-dashed px-4 py-8 lg:py-14 text-center transition-colors ${over ? 'border-violet-soft bg-violet/10' : 'border-line-soft bg-surface-2/40'}`}>
          <ImagePlus size={22} strokeWidth={1.75} className="mx-auto text-muted" />
          <p className="text-sm text-faint mt-2">
            {busy ? 'Adding…' : <>Drop screenshots, or{' '}
              <button type="button" disabled={disabled} onClick={() => inputRef.current?.click()} className="text-bright underline underline-offset-2 hover:text-violet-soft">choose files</button></>}
          </p>
          <p className="text-[11px] text-muted mt-1 hidden sm:block">Paste with Ctrl/⌘+V works here too</p>
          <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" aria-label="Choose picture files"
            onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
        </div>
      ) : (
        <div className="flex gap-2">
          <input value={link} onChange={e => setLink(e.target.value)} placeholder="https://…" aria-label="Picture link"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addLink() } }} className={inputCls()} />
          <button type="button" onClick={addLink} disabled={disabled}
            className="shrink-0 px-3 rounded-xl border border-line bg-surface-2 text-sm text-faint hover:text-bright inline-flex items-center gap-1.5">
            <Link2 size={14} strokeWidth={2} /> Add
          </button>
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2.5">
          {value.map((src, i) => (
            <Thumb key={`${i}-${src.slice(-12)}`} src={src} alt={`Picture ${i + 1}`}
              onRemove={disabled ? null : () => onChange(value.filter((_, idx) => idx !== i))} />
          ))}
        </div>
      )}
      {value.length === 0 && tab === 'upload' && (
        <p className="text-[11px] text-muted flex items-center gap-1.5"><Upload size={11} /> Up to {MAX_PICTURES}. Charts, fills, the platform's own screenshot.</p>
      )}
    </section>
  )
}
