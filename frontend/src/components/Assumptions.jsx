import { uid } from '../stages/fields';

const IMPACT = { low: 'Bajo', medium: 'Medio', high: 'Alto' };

/**
 * Supuestos de la etapa: lo que se dio por hecho sin que el equipo lo dijera
 * explícitamente. Ideator los propone en la conversación; el equipo puede
 * confirmarlos, corregirlos, quitarlos o agregar los suyos. Un supuesto de
 * impacto ALTO sin confirmar bloquea la aprobación de la etapa.
 */
export default function Assumptions({ items = [], editable, onChange }) {
  const update = (i, patch) => onChange(items.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const remove = (i) => onChange(items.filter((_, j) => j !== i));
  const add = () => onChange([...items, { id: uid('sup'), text: '', reason: '', impact: 'medium', confirmed: true, source: 'user' }]);
  const pendingHigh = items.filter((a) => a.impact === 'high' && !a.confirmed).length;

  return (
    <div className="assumptions">
      <p className="muted small">
        Aquí queda todo lo que se dio por hecho sin una respuesta explícita. Ideator los anota cuando le pides que asuma algo o cuando
        completa información que no diste. Los de impacto <strong>alto</strong> cambian la BD, la API, la interfaz o la arquitectura, así que
        alguien del equipo tiene que confirmarlos antes de aprobar. Todos aparecen en los documentos finales.
      </p>
      {pendingHigh > 0 && (
        <p className="notice warn small">
          {pendingHigh === 1 ? 'Hay 1 supuesto de impacto alto' : `Hay ${pendingHigh} supuestos de impacto alto`} sin confirmar: bloquea la aprobación.
        </p>
      )}
      {!items.length && <p className="muted small">Todavía no hay supuestos. Todo lo definido viene de respuestas explícitas del equipo.</p>}

      <ul className="assumption-list">
        {items.map((a, i) => (
          <li key={a.id || i} className={`assumption ${a.impact === 'high' && !a.confirmed ? 'needs-confirm' : ''}`}>
            {editable ? (
              <>
                <label>
                  Supuesto
                  <textarea rows={2} value={a.text} placeholder="Ej: los pagos quedan fuera del MVP" onChange={(e) => update(i, { text: e.target.value })} />
                </label>
                <label>
                  Por qué es razonable
                  <input value={a.reason || ''} placeholder="Justificación" onChange={(e) => update(i, { reason: e.target.value })} />
                </label>
                <div className="assumption-controls">
                  <label className="inline">
                    Impacto
                    <select value={a.impact} onChange={(e) => update(i, { impact: e.target.value })}>
                      {Object.entries(IMPACT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label className="inline check">
                    <input type="checkbox" checked={Boolean(a.confirmed)} onChange={(e) => update(i, { confirmed: e.target.checked })} />
                    Confirmado por el equipo
                  </label>
                  <span className="tag">{a.source === 'user' ? 'Equipo' : 'Ideator'}</span>
                  <button className="btn tiny ghost" onClick={() => remove(i)}>Quitar</button>
                </div>
              </>
            ) : (
              <>
                <p><strong>{a.text}</strong></p>
                {a.reason && <p className="small muted">{a.reason}</p>}
                <p className="small">
                  <span className={`impact impact-${a.impact}`}>Impacto {IMPACT[a.impact].toLowerCase()}</span>
                  <span className="tag">{a.confirmed ? 'Confirmado' : 'Sin confirmar'}</span>
                  <span className="tag">{a.source === 'user' ? 'Equipo' : 'Ideator'}</span>
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
      {editable && <button className="btn tiny" onClick={add}>Agregar supuesto</button>}
    </div>
  );
}
