import { useEffect, useState } from 'react';
import { get } from '../api';

const STAGES = { PROBLEM: 'Problema', MVP: 'MVP', DATABASE: 'Base de datos', API: 'API', FRONTEND: 'Frontend', ARCHITECTURE: 'Arquitectura' };
const describe = (h) => {
  const d = h.detail || {};
  const st = STAGES[d.stage] || d.stage;
  switch (h.action) {
    case 'project.created': return 'creó el proyecto';
    case 'project.updated': return 'editó los datos del proyecto';
    case 'project.brief.updated': return `subió el documento base "${d.name}"`;
    case 'project.brief.removed': return 'quitó el documento base';
    case 'member.invited': return `invitó a ${d.email} como ${d.role === 'EDITOR' ? 'editor' : 'lector'}`;
    case 'member.accepted': return 'aceptó la invitación';
    case 'member.declined': return 'rechazó la invitación';
    case 'member.removed': return 'quitó a un colaborador';
    case 'stage.updated': return `actualizó ${st}${d.via === 'chat' ? ' conversando con la IA' : ' a mano'} (v${d.version})`;
    case 'stage.generated': return `generó una propuesta de ${st} con la IA`;
    case 'stage.approved': return `aprobó ${st} (versión ${d.version})`;
    case 'stage.reopened': return `reabrió ${st}${(d.cascade || []).length ? ` y en cascada ${d.cascade.map((k) => STAGES[k] || k).join(', ')}` : ''}`;
    case 'message.edited': return `editó una respuesta en ${st}`;
    case 'checklist.updated': return `marcó "${d.item}" como ${d.status === 'resolved' ? 'resuelto' : 'pendiente'}`;
    case 'architecture.selected': return `eligió la arquitectura ${d.scenarioId}${d.confirmed ? ' y la confirmó' : ''}`;
    case 'review.consistency': return `validó la consistencia (${(d.issues || []).length} observaciones)`;
    case 'documents.generated': return 'generó los documentos finales';
    default: return h.action;
  }
};

export default function History({ projectId }) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    get(`/projects/${projectId}/history`).then((r) => setItems(r.history)).catch(() => setItems([]));
  }, [projectId]);

  return (
    <section className="history">
      <h2>Historial de cambios</h2>
      {!items ? (
        <p className="muted">Cargando…</p>
      ) : !items.length ? (
        <p className="empty">Sin cambios registrados todavía.</p>
      ) : (
        <ol className="timeline">
          {items.map((h) => (
            <li key={h.id}>
              <time className="small muted">{new Date(h.createdAt).toLocaleString('es-CL')}</time>
              <p><strong>{h.user?.name || 'Alguien'}</strong> {describe(h)}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
