import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { get, patch, post, put } from '../api';
import { useAuth } from '../auth';
import Chat from '../components/Chat';
import Checklist from '../components/Checklist';
import Assumptions from '../components/Assumptions';
import ProblemEditor from '../stages/ProblemEditor';
import MvpEditor from '../stages/MvpEditor';
import DatabaseEditor from '../stages/DatabaseEditor';
import ApiViewer from '../stages/ApiViewer';
import FrontendViewer from '../stages/FrontendViewer';
import ArchitectureView from '../stages/ArchitectureView';

const EDITORS = {
  PROBLEM: ProblemEditor,
  MVP: MvpEditor,
  DATABASE: DatabaseEditor,
  API: ApiViewer,
  FRONTEND: FrontendViewer,
  ARCHITECTURE: ArchitectureView,
};
const POLL_MS = 5000;

/**
 * Vista de una etapa: conversación con la IA + checklist + datos
 * estructurados. Se sincroniza cada 5 s para ver los cambios de otros
 * colaboradores; si tienes cambios sin guardar y alguien más guardó, avisa
 * en vez de pisarlos (bloqueo optimista con `version`).
 */
export default function StageView({ project, stages, onChange }) {
  const { stageKey } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [view, setView] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [remoteChanged, setRemoteChanged] = useState(false);
  const [tab, setTab] = useState('checklist');
  const [busy, setBusy] = useState(''); // 'chat' | 'generate' | 'save' | 'approve'
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const info = stages.find((s) => s.key === stageKey);
  const role = project.myRole;
  const canWrite = role === 'OWNER' || role === 'EDITOR';
  const isOwner = role === 'OWNER';

  const apply = useCallback((v, { force = false } = {}) => {
    setView(v);
    if (force || !dirtyRef.current) {
      setDraft(v.state.data);
      setDirty(false);
      setRemoteChanged(false);
    }
  }, []);

  const load = useCallback(
    async (opts) => {
      try {
        apply(await get(`/projects/${project.id}/stages/${stageKey}`), opts);
      } catch (err) {
        setError({ message: err.message });
      }
    },
    [project.id, stageKey, apply]
  );

  useEffect(() => {
    setView(null);
    setError(null);
    setNotice('');
    setDirty(false);
    load({ force: true });
  }, [load]);

  // Sincronización con otros colaboradores
  useEffect(() => {
    const t = setInterval(async () => {
      if (document.hidden || busy) return;
      try {
        const fresh = await get(`/projects/${project.id}/stages/${stageKey}`);
        setView((prev) => {
          if (!prev) return fresh;
          const changed = fresh.state.version !== prev.state.version || fresh.messages.length !== prev.messages.length;
          if (!changed) return prev;
          if (dirtyRef.current && fresh.state.version !== prev.state.version) {
            setRemoteChanged(true);
            return { ...fresh, state: { ...fresh.state, data: prev.state.data } };
          }
          setDraft(fresh.state.data);
          return fresh;
        });
      } catch {
        /* sin red momentáneamente: se reintenta en el próximo ciclo */
      }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [project.id, stageKey, busy]);

  const handleError = (err) => {
    if (err.body?.code === 'VERSION_CONFLICT') {
      setRemoteChanged(true);
      setError({ message: err.message });
    } else {
      setError({ message: err.message, pending: err.body?.pending, errors: err.body?.errors });
    }
  };

  const updateState = (state) => {
    setView((v) => ({ ...v, state }));
    setDraft(state.data);
    setDirty(false);
    onChange();
  };

  const send = async (content) => {
    setBusy('chat');
    setError(null);
    // Mensaje optimista mientras responde la IA
    const temp = { id: `tmp-${Date.now()}`, role: 'USER', content, author: { id: user.id, name: user.name } };
    setView((v) => ({ ...v, messages: [...v.messages, temp] }));
    try {
      const res = await post(`/projects/${project.id}/stages/${stageKey}/messages`, { content, version: view.state.version });
      setView((v) => ({ ...v, messages: [...v.messages.filter((m) => m.id !== temp.id), res.userMessage, res.assistantMessage] }));
      if (!dirtyRef.current) updateState(res.state);
      else setRemoteChanged(true);
      return true;
    } catch (err) {
      setView((v) => ({ ...v, messages: v.messages.filter((m) => m.id !== temp.id) }));
      handleError(err);
      return false;
    } finally {
      setBusy('');
    }
  };

  const editMessage = async (id, content) => {
    try {
      const { message } = await patch(`/projects/${project.id}/stages/${stageKey}/messages/${id}`, { content });
      setView((v) => ({ ...v, messages: v.messages.map((m) => (m.id === id ? message : m)) }));
      setNotice('Respuesta editada. Usa "Actualizar con la IA" para que Ideator la vuelva a considerar.');
      return true;
    } catch (err) {
      handleError(err);
      return false;
    }
  };

  const generate = async () => {
    if (dirty && !window.confirm('Tienes cambios sin guardar que se van a reemplazar. ¿Seguir?')) return;
    setBusy('generate');
    setError(null);
    try {
      const res = await post(`/projects/${project.id}/stages/${stageKey}/generate`, { version: view.state.version });
      updateState(res.state);
      if (res.assistantMessage) setView((v) => ({ ...v, messages: [...v.messages, res.assistantMessage] }));
      setTab('data');
    } catch (err) {
      handleError(err);
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      const res = await put(`/projects/${project.id}/stages/${stageKey}/state`, { data: draft, version: view.state.version });
      updateState(res.state);
      setNotice('Cambios guardados.');
    } catch (err) {
      handleError(err);
    } finally {
      setBusy('');
    }
  };

  const toggleItem = async (item, status) => {
    try {
      const res = await patch(`/projects/${project.id}/stages/${stageKey}/checklist/${encodeURIComponent(item.id)}`, { status });
      setView((v) => ({ ...v, state: res.state }));
      onChange();
    } catch (err) {
      handleError(err);
    }
  };

  const approve = async () => {
    setBusy('approve');
    setError(null);
    try {
      // Antes de aprobar, la IA busca contradicciones con lo ya aprobado; si hay, quedan como bloqueantes aquí mismo
      const check = await post(`/projects/${project.id}/stages/${stageKey}/verify`);
      if (check.issues?.length) {
        setView((v) => ({ ...v, state: check.state }));
        setError(`Antes de aprobar: ${check.issues.length} contradicción(es) con lo ya aprobado. Quedaron como bloqueantes en el checklist; corrígelas en el chat de esta etapa.`);
        setTab('checklist');
        return;
      }
      const res = await post(`/projects/${project.id}/stages/${stageKey}/approve`);
      setNotice(res.message);
      await load({ force: true });
      onChange();
      const next = stages[stages.findIndex((s) => s.key === stageKey) + 1];
      if (next) setTimeout(() => nav(`../${next.key}`, { relative: 'path' }), 600);
    } catch (err) {
      handleError(err);
      setTab('checklist');
    } finally {
      setBusy('');
    }
  };

  const reopen = async () => {
    const idx = stages.findIndex((s) => s.key === stageKey);
    const later = stages.slice(idx + 1).filter((s) => s.status === 'APPROVED');
    const msg = later.length
      ? `Al reabrir "${info.title}" también se reabren ${later.length === 1 ? 'la etapa siguiente' : `las ${later.length} etapas siguientes`} (${later.map((s) => s.title).join(', ')}), porque se construyeron sobre esta. Hay que volver a aprobarlas en orden. Lo que tienen definido se conserva y las versiones aprobadas quedan en el historial. ¿Reabrir?`
      : 'Al reabrir, la versión aprobada queda en el historial y podrás editar la etapa. ¿Reabrir?';
    if (!window.confirm(msg)) return;
    try {
      const res = await post(`/projects/${project.id}/stages/${stageKey}/reopen`);
      setNotice(res.message);
      await load({ force: true });
      onChange();
    } catch (err) {
      handleError(err);
    }
  };

  const select = async (scenarioId, confirm) => {
    try {
      const res = await post(`/projects/${project.id}/stages/ARCHITECTURE/select`, { scenarioId, confirm, version: view.state.version });
      updateState(res.state);
    } catch (err) {
      handleError(err);
    }
  };

  if (!info) return <p className="notice error">Etapa inválida.</p>;
  if (!view) return <p className="muted">Cargando etapa…</p>;

  const approved = view.state.status === 'APPROVED';
  const editable = canWrite && !approved && !view.locked;
  const Editor = EDITORS[stageKey];
  const p = view.state.progress;
  const pendingHighCount = (draft?.assumptions || []).filter((a) => a.impact === 'high' && !a.confirmed).length;
  const prevTitle = stages[stages.findIndex((s) => s.key === stageKey) - 1]?.title;
  const disabledReason = view.locked
    ? `Esta etapa se habilita cuando se apruebe "${prevTitle}".`
    : approved
      ? 'Etapa aprobada: su versión es inmutable. El dueño puede reabrirla para hacer cambios.'
      : 'Tienes acceso de lectura en este proyecto.';

  return (
    <section className="stage">
      <header className="stage-head">
        <div>
          <h2>{view.stage.title}</h2>
          <p className="muted">{view.stage.description}</p>
        </div>
        <div className="stage-actions">
          <div className="progress" title={`${p.resolved} de ${p.total} pendientes resueltos`}>
            <div className="progress-bar"><span style={{ width: `${p.total ? (p.resolved / p.total) * 100 : 0}%` }} /></div>
            <span className="small muted">{p.total ? `${p.resolved}/${p.total} resueltos` : 'Sin pendientes aún'}</span>
          </div>
          {editable && view.stage.generatable && (
            <button className="btn" onClick={generate} disabled={Boolean(busy)}>
              {busy === 'generate' ? 'Generando…' : view.state.version ? 'Regenerar propuesta' : 'Generar propuesta'}
            </button>
          )}
          {editable && !view.stage.generatable && view.messages.length > 0 && (
            <button className="btn" onClick={generate} disabled={Boolean(busy)}>
              {busy === 'generate' ? 'Actualizando…' : 'Actualizar con la IA'}
            </button>
          )}
          {isOwner && !approved && !view.locked && (
            <button className="btn primary" onClick={approve} disabled={Boolean(busy) || p.blocking > 0 || dirty} title={p.blocking ? 'Resuelve los bloqueantes primero' : dirty ? 'Guarda tus cambios primero' : ''}>
              {busy === 'approve' ? 'Verificando y aprobando…' : 'Aprobar etapa'}
            </button>
          )}
          {isOwner && approved && <button className="btn ghost" onClick={reopen}>Reabrir</button>}
        </div>
      </header>

      {view.outdated && <p className="notice warn">Una etapa anterior cambió después de aprobar esta. Revísala y vuelve a aprobarla.</p>}
      {approved && view.needsReview && (
        <div className="notice warn" role="alert">
          <strong>Aprobada, pero hoy tiene pendientes bloqueantes.</strong> Se aprobó antes de un cambio en las reglas del Ideator o en una etapa
          anterior, así que su versión aprobada quedó incompleta:
          <ul>{view.reviewItems.map((t) => <li key={t}>{t}</li>)}</ul>
          {isOwner
            ? <>Para corregirla: <strong>Reabrir</strong>, completar lo que falta y volver a aprobar (las etapas siguientes se reabren y se vuelven a aprobar en orden; no pierden lo definido).{' '}<button className="btn tiny" onClick={reopen}>Reabrir y corregir</button></>
            : 'El dueño del proyecto tiene que reabrirla para corregirla.'}
        </div>
      )}
      {approved && !view.needsReview && <p className="notice ok">Aprobada {view.versions[0] ? `(versión ${view.versions[0].number})` : ''}. Las etapas siguientes usan esta versión como referencia.</p>}
      {remoteChanged && (
        <p className="notice warn">
          Otro colaborador actualizó esta etapa mientras editabas.{' '}
          <button className="btn tiny" onClick={() => load({ force: true })}>Cargar su versión (descarta tus cambios)</button>
        </p>
      )}
      {notice && <p className="notice ok">{notice}</p>}
      {error && (
        <div className="notice error" role="alert">
          {error.message}
          {error.pending?.length > 0 && <ul>{error.pending.map((i) => <li key={i.id}>{i.label}</li>)}</ul>}
          {error.errors?.length > 0 && <ul>{error.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}

      <div className="stage-body">
        <Chat
          greeting={view.stage.greeting}
          messages={view.messages}
          me={user.id}
          canWrite={editable}
          disabledReason={disabledReason}
          busy={busy === 'chat' || busy === 'generate'}
          onSend={send}
          onEdit={editMessage}
        />

        <div className="side">
          <div className="side-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'checklist'} className={tab === 'checklist' ? 'active' : ''} onClick={() => setTab('checklist')}>
              Checklist {p.blocking > 0 && <span className="badge">{p.blocking}</span>}
            </button>
            <button role="tab" aria-selected={tab === 'data'} className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}>
              Lo definido {dirty && <span className="dot" aria-label="cambios sin guardar" />}
            </button>
            <button role="tab" aria-selected={tab === 'assumptions'} className={tab === 'assumptions' ? 'active' : ''} onClick={() => setTab('assumptions')}>
              Supuestos {(draft?.assumptions || []).length > 0 && <span className={`count ${pendingHighCount ? 'badge' : ''}`}>{(draft?.assumptions || []).length}</span>}
            </button>
            {view.versions.length > 0 && (
              <button role="tab" aria-selected={tab === 'versions'} className={tab === 'versions' ? 'active' : ''} onClick={() => setTab('versions')}>
                Versiones
              </button>
            )}
          </div>

          <div className="side-body">
            {tab === 'checklist' && <Checklist checklist={view.state.checklist} canEdit={editable} onToggle={toggleItem} />}
            {tab === 'data' && (
              <>
                <Editor
                  data={draft}
                  view={view}
                  editable={editable}
                  onChange={(d) => {
                    setDraft(d);
                    setDirty(true);
                  }}
                  onSelect={select}
                  canSelect={editable}
                />
              </>
            )}
            {tab === 'assumptions' && (
              <Assumptions
                items={draft?.assumptions || []}
                editable={editable}
                onChange={(list) => {
                  setDraft((d) => ({ ...d, assumptions: list }));
                  setDirty(true);
                }}
              />
            )}
            {editable && dirty && (tab === 'data' || tab === 'assumptions') && (
              <div className="savebar">
                <span className="small">Cambios sin guardar</span>
                <button className="btn ghost small" onClick={() => load({ force: true })}>Descartar</button>
                <button className="btn primary small" onClick={save} disabled={busy === 'save'}>{busy === 'save' ? 'Guardando…' : 'Guardar cambios'}</button>
              </div>
            )}
            {tab === 'versions' && <Versions projectId={project.id} stageKey={stageKey} versions={view.versions} Editor={Editor} />}
          </div>
        </div>
      </div>
    </section>
  );
}

function Versions({ projectId, stageKey, versions, Editor }) {
  const [open, setOpen] = useState(null);
  const show = async (n) => {
    const res = await get(`/projects/${projectId}/stages/${stageKey}/versions/${n}`);
    setOpen(res);
  };
  return (
    <div className="stack">
      <p className="muted small">Cada aprobación guarda una versión inmutable. Las anteriores quedan disponibles para consulta.</p>
      <ul className="versions">
        {versions.map((v) => (
          <li key={v.number}>
            <button className={`btn small ${open?.version.number === v.number ? 'primary' : 'ghost'}`} onClick={() => show(v.number)}>
              Versión {v.number}
            </button>
            <span className="small muted">{new Date(v.createdAt).toLocaleString('es-CL')}</span>
          </li>
        ))}
      </ul>
      {open && <Editor data={open.version.data} view={{ state: { diagram: open.diagram, data: open.version.data }, scenarios: [] }} editable={false} />}
    </div>
  );
}
