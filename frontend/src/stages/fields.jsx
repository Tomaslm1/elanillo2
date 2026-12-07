/** Piezas reutilizables para los editores de cada etapa. */
export const uid = (p) => `${p}_${Math.random().toString(16).slice(2, 10)}`;

export function Field({ label, value, onChange, editable, multiline, placeholder, hint }) {
  if (!editable) {
    return (
      <div className="field-ro">
        <div className="field-label">{label}</div>
        {value ? <p className="pre">{value}</p> : <p className="muted small">Sin definir</p>}
      </div>
    );
  }
  return (
    <label>
      {label}
      {multiline ? (
        <textarea rows={3} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}

/** Lista de strings editable (una por línea). */
export function Lines({ label, value = [], onChange, editable }) {
  if (!editable) {
    return (
      <div className="field-ro">
        <div className="field-label">{label}</div>
        {value.length ? <ul className="bullets">{value.map((v) => <li key={v}>{v}</li>)}</ul> : <p className="muted small">Sin definir</p>}
      </div>
    );
  }
  return (
    <label>
      {label} <span className="muted small">(una por línea)</span>
      <textarea rows={Math.max(2, value.length + 1)} value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} onBlur={(e) => onChange(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} />
    </label>
  );
}

/**
 * Lista de objetos editable: `render(item, update)` dibuja cada fila.
 */
export function ItemList({ title, items = [], onChange, editable, render, make, addLabel, empty }) {
  const update = (i) => (patch) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const remove = (i) => onChange(items.filter((_, j) => j !== i));
  return (
    <section className="item-list">
      <h4>{title} <span className="muted small">({items.length})</span></h4>
      {!items.length && <p className="muted small">{empty || 'Nada todavía.'}</p>}
      {items.map((it, i) => (
        <div className="item" key={it.id || i}>
          {render(it, update(i), editable)}
          {editable && (
            <button className="btn tiny ghost item-remove" onClick={() => remove(i)} aria-label="Quitar">Quitar</button>
          )}
        </div>
      ))}
      {editable && make && (
        <button className="btn tiny" onClick={() => onChange([...items, make()])}>{addLabel || 'Agregar'}</button>
      )}
    </section>
  );
}
