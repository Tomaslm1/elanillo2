/**
 * Checklist de la etapa (Sprint 5): qué está resuelto y qué falta.
 * Bloqueantes primero; los de la IA se pueden marcar a mano, los del
 * sistema se resuelven completando los datos.
 */
export default function Checklist({ checklist, canEdit, onToggle }) {
  const pending = checklist.filter((i) => i.status !== 'resolved');
  const blocking = pending.filter((i) => i.type === 'blocking');
  const open = pending.filter((i) => i.type !== 'blocking');
  const resolved = checklist.filter((i) => i.status === 'resolved');

  const item = (i) => (
    <li key={i.id} className={`check ${i.type} ${i.status}`}>
      <span className="check-box" aria-hidden="true">{i.status === 'resolved' ? '✓' : ''}</span>
      <span className="check-label">
        {i.label}
        <span className="check-src">{i.source === 'ai' ? 'detectado por la IA' : 'regla del sistema'}</span>
      </span>
      {canEdit && i.source === 'ai' && (
        <button className="btn tiny ghost" onClick={() => onToggle(i, i.status === 'resolved' ? 'pending' : 'resolved')}>
          {i.status === 'resolved' ? 'Reabrir' : 'Marcar resuelto'}
        </button>
      )}
    </li>
  );

  return (
    <div className="checklist">
      {blocking.length > 0 ? (
        <div className="gate gate-closed" role="status">
          <strong>{blocking.length} {blocking.length === 1 ? 'decisión bloqueante' : 'decisiones bloqueantes'}</strong> antes de aprobar esta etapa.
        </div>
      ) : (
        <div className="gate gate-open" role="status">Sin bloqueantes: la etapa se puede aprobar.</div>
      )}
      {blocking.length > 0 && (
        <>
          <h4>Bloqueantes</h4>
          <ul>{blocking.map(item)}</ul>
        </>
      )}
      {open.length > 0 && (
        <>
          <h4>Abiertas (se pueden refinar después)</h4>
          <ul>{open.map(item)}</ul>
        </>
      )}
      {resolved.length > 0 && (
        <details>
          <summary>{resolved.length} resueltas</summary>
          <ul>{resolved.map(item)}</ul>
        </details>
      )}
    </div>
  );
}
