// Small shared form controls
const clamp = (v, lo, hi) => Math.max(lo ?? -Infinity, Math.min(hi ?? Infinity, v))

// Number box that applies its value when you leave it or press Enter
export function NumField({ label, value, onCommit, min, max, step = 0.1, unit }) {
  const shown = Number.isFinite(value) ? +Number(value).toFixed(3) : ''
  return (
    <label className="field">
      <span>{label}</span>
      <span className="num">
        <input
          type="number" key={shown} defaultValue={shown} step={step} min={min} max={max}
          onBlur={(e) => {
            const v = parseFloat(e.target.value)
            if (!Number.isFinite(v)) { e.target.value = shown; return }
            const c = clamp(v, min, max)
            if (c !== value) onCommit(c)
            else e.target.value = shown
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
        />
        {unit && <em>{unit}</em>}
      </span>
    </label>
  )
}

export function Slider({ label, value, min, max, step, onChange, format }) {
  return (
    <label className="field slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <em>{format ? format(value) : value}</em>
    </label>
  )
}

export function ColorField({ label, value, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="color" type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

export function SelectField({ label, value, onChange, options, disabled }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  )
}

export function Section({ title, children, defaultOpen = true, badge }) {
  return (
    <details className="section" open={defaultOpen}>
      <summary>{title}{badge != null && <span className="badge">{badge}</span>}</summary>
      <div className="section-body">{children}</div>
    </details>
  )
}

export function Segmented({ options, value, onChange, full }) {
  return (
    <div className={`segmented ${full ? 'full' : ''}`}>
      {options.map((o) => (
        <button key={o.value} type="button" className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

// A styled button that opens the file picker
export function FileButton({ children, accept, onFile, disabled }) {
  return (
    <label className={`btn file ${disabled ? 'disabled' : ''}`}>
      {children}
      <input
        type="file" hidden accept={accept} disabled={disabled}
        onChange={(e) => {
          const f = e.target.files[0]
          e.target.value = ''
          if (f) onFile(f)
        }}
      />
    </label>
  )
}
