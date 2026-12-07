import { useMemo, useState } from 'react';
import Mermaid from '../components/Mermaid';
import { erDiagram } from '../diagrams';
import { uid } from './fields';

const TYPES = ['UUID', 'SERIAL', 'INTEGER', 'BIGINT', 'DECIMAL', 'BOOLEAN', 'VARCHAR(255)', 'TEXT', 'DATE', 'TIMESTAMP', 'JSON', 'ENUM'];

/**
 * Editor visual del modelo físico (Sprint 6): entidades, atributos con
 * restricciones (PK, FK, único, obligatorio), índices y relaciones. El
 * diagrama ER se redibuja con cada cambio.
 */
export default function DatabaseEditor({ data, onChange, editable }) {
  const [focus, setFocus] = useState(null);
  const entities = data.entities || [];
  const chart = useMemo(() => erDiagram(data), [data]);

  const setEntities = (list) => onChange({ ...data, entities: list });
  const upEntity = (i, patch) => setEntities(entities.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const upAttr = (i, k, patch) => upEntity(i, { attributes: entities[i].attributes.map((a, j) => (j === k ? { ...a, ...patch } : a)) });

  return (
    <div className="stack">
      <div className="db-diagram">
        {chart ? <Mermaid chart={chart} zoomable /> : <p className="muted small">El diagrama aparece cuando haya entidades.</p>}
      </div>

      {entities.length > 0 && (
        <nav className="chips" aria-label="Entidades">
          {entities.map((e) => (
            <a key={e.id} href={`#ent-${e.id}`} className={`chip ${focus === e.id ? 'on' : ''}`} onClick={() => setFocus(e.id)}>{e.name || 'sin nombre'}</a>
          ))}
        </nav>
      )}

      {entities.map((e, i) => (
        <section key={e.id} id={`ent-${e.id}`} className={`entity ${focus === e.id ? 'focus' : ''}`}>
          <header className="entity-head">
            {editable ? (
              <input className="entity-name" value={e.name} onChange={(ev) => upEntity(i, { name: ev.target.value })} aria-label="Nombre de la tabla" />
            ) : (
              <h4>{e.name}</h4>
            )}
            {editable && <button className="btn tiny ghost" onClick={() => setEntities(entities.filter((_, j) => j !== i))}>Quitar tabla</button>}
          </header>
          {e.description && <p className="muted small">{e.description}</p>}
          <div className="table-wrap">
            <table className="table attrs">
              <thead>
                <tr><th>Columna</th><th>Tipo</th><th title="Clave primaria">PK</th><th title="Único">Único</th><th title="Obligatorio">Oblig.</th><th>Referencia (FK)</th>{editable && <th />}</tr>
              </thead>
              <tbody>
                {e.attributes.map((a, k) => (
                  <tr key={k}>
                    <td>{editable ? <input value={a.name} onChange={(ev) => upAttr(i, k, { name: ev.target.value })} aria-label="Columna" /> : <code>{a.name}</code>}</td>
                    <td>
                      {editable ? (
                        <select value={TYPES.includes(a.type) ? a.type : a.type} onChange={(ev) => upAttr(i, k, { type: ev.target.value })} aria-label="Tipo">
                          {!TYPES.includes(a.type) && <option value={a.type}>{a.type}</option>}
                          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      ) : a.type}
                    </td>
                    {['primaryKey', 'unique', 'required'].map((f) => (
                      <td key={f} className="c">
                        {editable ? <input type="checkbox" checked={Boolean(a[f])} onChange={(ev) => upAttr(i, k, { [f]: ev.target.checked })} aria-label={f} /> : a[f] ? '✓' : ''}
                      </td>
                    ))}
                    <td>
                      {editable ? (
                        <select
                          value={a.references ? `${a.references.entity}.${a.references.attribute}` : ''}
                          onChange={(ev) => {
                            const [entity, attribute] = ev.target.value.split('.');
                            upAttr(i, k, { references: ev.target.value ? { entity, attribute } : null, onDelete: ev.target.value ? a.onDelete || 'RESTRICT' : null });
                          }}
                          aria-label="Referencia"
                        >
                          <option value="">—</option>
                          {entities.flatMap((t) => t.attributes.filter((x) => x.primaryKey || x.unique).map((x) => (
                            <option key={`${t.name}.${x.name}`} value={`${t.name}.${x.name}`}>{t.name}.{x.name}</option>
                          )))}
                        </select>
                      ) : a.references ? `${a.references.entity}.${a.references.attribute} (${a.onDelete})` : ''}
                    </td>
                    {editable && <td><button className="btn tiny ghost" onClick={() => upEntity(i, { attributes: e.attributes.filter((_, j) => j !== k) })} aria-label="Quitar columna">×</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {editable && (
            <button className="btn tiny" onClick={() => upEntity(i, { attributes: [...e.attributes, { name: '', type: 'TEXT', primaryKey: false, unique: false, required: true, references: null }] })}>
              Agregar columna
            </button>
          )}
          {e.indexes?.length > 0 && (
            <p className="small muted">Índices: {e.indexes.map((x) => `${x.unique ? 'único ' : ''}(${x.columns.join(', ')})`).join('; ')}</p>
          )}
        </section>
      ))}

      {editable && (
        <button
          className="btn small"
          onClick={() => setEntities([...entities, { id: uid('ent'), name: 'nueva_tabla', description: '', attributes: [{ name: 'id', type: 'UUID', primaryKey: true, unique: false, required: true, references: null }], indexes: [] }])}
        >
          Agregar tabla
        </button>
      )}

      <section className="item-list">
        <h4>Relaciones</h4>
        {(data.relations || []).map((r, i) => (
          <div key={i} className="row">
            {editable ? (
              <>
                <select value={r.from} onChange={(e) => onChange({ ...data, relations: data.relations.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)) })} aria-label="Desde">
                  {entities.map((t) => <option key={t.id}>{t.name}</option>)}
                </select>
                <select value={r.type} onChange={(e) => onChange({ ...data, relations: data.relations.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })} aria-label="Cardinalidad">
                  {['1:1', '1:N', 'N:M'].map((t) => <option key={t}>{t}</option>)}
                </select>
                <select value={r.to} onChange={(e) => onChange({ ...data, relations: data.relations.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)) })} aria-label="Hacia">
                  {entities.map((t) => <option key={t.id}>{t.name}</option>)}
                </select>
                <button className="btn tiny ghost" onClick={() => onChange({ ...data, relations: data.relations.filter((_, j) => j !== i) })}>×</button>
              </>
            ) : (
              <span><code>{r.from}</code> {r.type} <code>{r.to}</code> {r.description && <span className="muted small">— {r.description}</span>}</span>
            )}
          </div>
        ))}
        {editable && entities.length > 1 && (
          <button className="btn tiny" onClick={() => onChange({ ...data, relations: [...(data.relations || []), { from: entities[0].name, to: entities[1].name, type: '1:N', description: '' }] })}>
            Agregar relación
          </button>
        )}
      </section>
    </div>
  );
}
