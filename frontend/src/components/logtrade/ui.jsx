// Small pieces the Log Trade panel is built from.

export function Card({ title, aside, children }) {
  return (
    <section className="card p-4 sm:p-5 space-y-4">
      {(title || aside) && (
        <div className="flex items-center justify-between gap-3">
          {title && <h3 className="text-sm font-semibold text-bright">{title}</h3>}
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export function Field({ label, hint, required, error, children, className = '' }) {
  return (
    <div className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider">
        {label}{required && <span className="text-loss/80 ml-0.5" aria-hidden="true">*</span>}
        {hint && <span className="ml-1.5 normal-case tracking-normal text-gray-600">{hint}</span>}
      </span>
      {children}
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  )
}

// One choice out of a few, as buttons. Nothing is chosen until the trader
// chooses — `value` '' shows none pressed.
export function Choice({ options, value, onChange, label, tone, error, disabled = false, size = 'md' }) {
  return (
    <div role="group" aria-label={label} className={`flex flex-wrap gap-1.5 ${error ? 'rounded-xl ring-1 ring-loss/60 p-1' : ''}`}>
      {options.map(o => {
        const on = String(value) === String(o.value)
        return (
          <button key={String(o.value)} type="button" disabled={disabled} aria-pressed={on}
            onClick={() => onChange(on ? '' : o.value)}
            className={`${size === 'lg' ? 'flex-1 py-2.5 text-sm' : 'px-3 py-1.5 text-sm'} rounded-xl border font-medium transition-colors disabled:opacity-60 ${
              on ? (tone?.(o.value) ?? 'border-violet-soft/70 bg-violet/25 text-bright') : 'border-line bg-surface-2 text-muted hover:text-faint'
            }`}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Readout({ label, value, tone = 'text-bright' }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wider text-muted">{label}</div>
      <div className={`text-sm tnum truncate ${tone}`}>{value ?? '—'}</div>
    </div>
  )
}
