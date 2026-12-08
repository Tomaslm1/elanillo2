import { Field, ItemList, Lines, uid } from './fields';

const PRIORITY = { MUST: 'Imprescindible', SHOULD: 'Importante', COULD: 'Deseable', WONT: 'No en el MVP' };
const EDGE = {
  MISSING_DATA: 'Falta de información',
  INVALID_DATA: 'Datos inválidos',
  ACTION_NOT_POSSIBLE: 'Acción imposible',
  INSUFFICIENT_PERMISSIONS: 'Permisos insuficientes',
  MISSING_RESOURCE: 'Recurso inexistente',
  DEPENDENCY_DOWN: 'Dependencia caída',
  OTHER: 'Otro',
};

export default function MvpEditor({ data, onChange, editable }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v });
  const setReq = (k) => (v) => onChange({ ...data, requirements: { ...data.requirements, [k]: v } });
  const features = data.features || [];
  const inScope = features.filter((f) => f.inScope);
  const featName = (id) => features.find((f) => f.id === id)?.name;

  return (
    <div className="stack">
      <section className="item-list">
        <h4>Alcance del MVP</h4>
        {!features.length && <p className="muted small">Sin funcionalidades todavía.</p>}
        <table className="table">
          <thead>
            <tr><th>Funcionalidad</th><th>Prioridad</th><th>En el MVP</th>{editable && <th />}</tr>
          </thead>
          <tbody>
            {features.map((f, i) => {
              const up = (patch) => set('features')(features.map((x, j) => (j === i ? { ...x, ...patch, ...(patch.priority === 'WONT' ? { inScope: false } : {}) } : x)));
              return (
                <tr key={f.id} className={f.inScope ? '' : 'out'}>
                  <td>{editable ? <input value={f.name} onChange={(e) => up({ name: e.target.value })} aria-label="Nombre" /> : f.name}</td>
                  <td>
                    {editable ? (
                      <select value={f.priority} onChange={(e) => up({ priority: e.target.value })} aria-label="Prioridad">
                        {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    ) : PRIORITY[f.priority]}
                  </td>
                  <td>
                    {editable ? (
                      <input type="checkbox" checked={f.inScope} disabled={f.priority === 'WONT'} onChange={(e) => up({ inScope: e.target.checked })} aria-label="Dentro del MVP" />
                    ) : f.inScope ? 'Dentro' : 'Fuera'}
                  </td>
                  {editable && <td><button className="btn tiny ghost" onClick={() => set('features')(features.filter((_, j) => j !== i))}>Quitar</button></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {editable && (
          <button className="btn tiny" onClick={() => set('features')([...features, { id: uid('feat'), name: '', description: '', inScope: true, priority: 'SHOULD' }])}>
            Agregar funcionalidad
          </button>
        )}
      </section>

      <ItemList
        title="Recorrido principal"
        items={data.mainFlow}
        onChange={set('mainFlow')}
        editable={editable}
        empty="Los pasos que sigue el usuario para lograr su objetivo."
        addLabel="Agregar paso"
        make={() => ({ id: uid('step'), actor: '', action: '', featureId: inScope[0]?.id || null })}
        render={(s, up, ed) =>
          ed ? (
            <>
              <div className="grid-2">
                <Field label="Quién" value={s.actor} onChange={(v) => up({ actor: v })} editable />
                <label>
                  Funcionalidad
                  <select value={s.featureId || ''} onChange={(e) => up({ featureId: e.target.value || null })}>
                    <option value="">Sin vincular</option>
                    {inScope.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </label>
              </div>
              <Field label="Qué hace" value={s.action} onChange={(v) => up({ action: v })} editable multiline />
            </>
          ) : (
            <p><strong>{s.actor}</strong> {s.action} {s.featureId && <span className="tag">{featName(s.featureId) || '¿?'}</span>}</p>
          )
        }
      />

      <ItemList
        title="Casos de uso"
        items={data.useCases}
        onChange={set('useCases')}
        editable={editable}
        empty="Cada caso de uso: quién lo hace, qué necesita antes, los pasos y el resultado."
        addLabel="Agregar caso de uso"
        make={() => ({ id: uid('uc'), code: '', name: '', actor: '', preconditions: '', steps: [], result: '', featureId: inScope[0]?.id || null })}
        render={(u, up, ed) =>
          ed ? (
            <div className="stack tight">
              <div className="grid-3">
                <Field label="Código" value={u.code} onChange={(v) => up({ code: v })} editable placeholder="CU01" />
                <Field label="Nombre" value={u.name} onChange={(v) => up({ name: v })} editable />
                <Field label="Actor" value={u.actor} onChange={(v) => up({ actor: v })} editable />
              </div>
              <Field label="Precondición" value={u.preconditions} onChange={(v) => up({ preconditions: v })} editable />
              <Lines label="Pasos" value={u.steps || []} onChange={(v) => up({ steps: v })} editable />
              <Field label="Resultado" value={u.result} onChange={(v) => up({ result: v })} editable />
              <label>
                Funcionalidad
                <select value={u.featureId || ''} onChange={(e) => up({ featureId: e.target.value || null })}>
                  <option value="">Sin vincular</option>
                  {features.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <details>
              <summary>
                {u.code && <strong>{u.code} </strong>}{u.name} <span className="muted small">· {u.actor || 'sin actor'}</span>{' '}
                {u.featureId && <span className="tag">{featName(u.featureId)}</span>}
              </summary>
              {u.preconditions && <p className="small"><strong>Precondición:</strong> {u.preconditions}</p>}
              {u.steps?.length > 0 && <ol className="small">{u.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
              <p className="small"><strong>Resultado:</strong> {u.result || <em>sin definir</em>}</p>
            </details>
          )
        }
      />

      <ItemList
        title="Requisitos funcionales"
        items={data.requirements?.functional}
        onChange={setReq('functional')}
        editable={editable}
        addLabel="Agregar requisito"
        make={() => ({ id: uid('rf'), description: '', featureId: null })}
        render={(r, up, ed) =>
          ed ? (
            <div className="grid-2">
              <Field label="Requisito" value={r.description} onChange={(v) => up({ description: v })} editable />
              <label>
                Funcionalidad
                <select value={r.featureId || ''} onChange={(e) => up({ featureId: e.target.value || null })}>
                  <option value="">General</option>
                  {features.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <p>{r.description} {r.featureId && <span className="tag">{featName(r.featureId)}</span>}</p>
          )
        }
      />

      <ItemList
        title="Reglas de negocio"
        items={data.requirements?.businessRules}
        onChange={setReq('businessRules')}
        editable={editable}
        addLabel="Agregar regla"
        make={() => ({ id: uid('rn'), description: '' })}
        render={(r, up, ed) => <Field label="Regla" value={r.description} onChange={(v) => up({ description: v })} editable={ed} />}
      />

      <ItemList
        title="Integraciones"
        items={data.requirements?.integrations}
        onChange={setReq('integrations')}
        editable={editable}
        empty="Servicios externos que usa el producto (pagos, correo, mapas…)."
        addLabel="Agregar integración"
        make={() => ({ id: uid('int'), name: '', purpose: '' })}
        render={(r, up, ed) => (
          <div className="grid-2">
            <Field label="Servicio" value={r.name} onChange={(v) => up({ name: v })} editable={ed} />
            <Field label="Para qué" value={r.purpose} onChange={(v) => up({ purpose: v })} editable={ed} />
          </div>
        )}
      />

      <ItemList
        title="Casos borde"
        items={data.edgeCases}
        onChange={set('edgeCases')}
        editable={editable}
        addLabel="Agregar caso borde"
        make={() => ({ id: uid('cb'), category: 'MISSING_DATA', scenario: '', expectedBehavior: '' })}
        render={(c, up, ed) =>
          ed ? (
            <div className="stack tight">
              <label>
                Tipo
                <select value={c.category} onChange={(e) => up({ category: e.target.value })}>
                  {Object.entries(EDGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <Field label="Qué pasa" value={c.scenario} onChange={(v) => up({ scenario: v })} editable />
              <Field label="Cómo responde el sistema" value={c.expectedBehavior} onChange={(v) => up({ expectedBehavior: v })} editable />
            </div>
          ) : (
            <p><span className="tag">{EDGE[c.category]}</span> {c.scenario} — <em>{c.expectedBehavior || 'sin definir'}</em></p>
          )
        }
      />

      <ItemList
        title="Criterios de aceptación"
        items={data.acceptanceCriteria}
        onChange={set('acceptanceCriteria')}
        editable={editable}
        empty="Qué se verifica para dar el MVP por terminado y qué resultado se espera."
        addLabel="Agregar criterio"
        make={() => ({ id: uid('ca'), code: '', criterion: '', expected: '', featureId: null })}
        render={(c, up, ed) =>
          ed ? (
            <div className="stack tight">
              <div className="grid-2">
                <Field label="Código" value={c.code} onChange={(v) => up({ code: v })} editable placeholder="CA01" />
                <label>
                  Funcionalidad
                  <select value={c.featureId || ''} onChange={(e) => up({ featureId: e.target.value || null })}>
                    <option value="">General</option>
                    {features.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>
                </label>
              </div>
              <Field label="Qué se verifica" value={c.criterion} onChange={(v) => up({ criterion: v })} editable />
              <Field label="Resultado esperado" value={c.expected} onChange={(v) => up({ expected: v })} editable />
            </div>
          ) : (
            <p>
              {c.code && <strong>{c.code} </strong>}{c.criterion} — <em>{c.expected || 'sin definir'}</em>{' '}
              {c.featureId && <span className="tag">{featName(c.featureId)}</span>}
            </p>
          )
        }
      />
    </div>
  );
}
