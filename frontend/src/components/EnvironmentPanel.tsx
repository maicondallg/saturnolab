import React, { useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Search } from 'lucide-react';
import { api, PythonEnvironment } from '../services/api';

const inputClass = 'min-w-0 flex-1 rounded border border-[var(--sat-border)] bg-[var(--sat-bg-subtle)] px-2 py-1.5 text-xs';

export function EnvironmentPanel({ notebookPath }: { notebookPath: string }) {
  const [env, setEnv] = useState<PythonEnvironment>();
  const [query, setQuery] = useState('');
  const [requirement, setRequirement] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.environment(notebookPath)
      .then(data => { if (active) setEnv(data); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [notebookPath, refresh]);

  async function install(event: React.FormEvent) {
    event.preventDefault();
    const spec = requirement.trim();
    if (!env || !spec || installing || loading) return;
    setError('');
    setNotice('');
    setInstalling(true);
    try {
      await api.installPackage(notebookPath, env.install_python, spec);
      setNotice(`${spec} instalado. Reinicie o kernel se o pacote já estava em uso.`);
      setRequirement('');
      setQuery('');
      setRefresh(n => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  }

  const filter = query.trim().toLowerCase();
  const packages = env?.packages.filter(p => p.name.toLowerCase().includes(filter)) ?? [];
  const busy = loading || installing;
  return (
    <div className="min-h-0 flex-1 flex flex-col overflow-y-auto text-xs">
      <div className="shrink-0 p-3 space-y-2 border-b border-[var(--sat-border)]">
        <div className="flex items-center justify-between">
          <strong className="text-sm">{env ? `Python ${env.python_version}` : 'Python'}</strong>
          <button className="sat-icon-btn" title="Atualizar ambiente" aria-label="Atualizar ambiente"
            disabled={busy} onClick={() => setRefresh(n => n + 1)}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
        {env && <>
          <code className="block break-all text-[11px] text-[var(--sat-text-secondary)]">{env.python_executable}</code>
          {env.install_python !== env.python_executable && (
            <div>Instalar na venv do projeto
              <code className="block break-all text-[11px] text-[var(--sat-text-secondary)]">{env.install_python}</code>
            </div>
          )}
          <form onSubmit={install} className="space-y-1.5 pt-1">
            <label htmlFor="environment-package" className="block font-medium">Instalar pacote</label>
            <div className="flex gap-1.5">
              <input id="environment-package" className={inputClass} value={requirement} autoComplete="off"
                disabled={busy} onChange={e => setRequirement(e.target.value)} placeholder="pandas ou pandas==2.3.0" />
              <button type="submit" aria-label="Instalar pacote" title="Instalar pacote"
                disabled={busy || !requirement.trim()}
                className="w-8 flex justify-center items-center rounded bg-[var(--sat-btn-primary-bg)] text-[var(--sat-btn-primary-text)] disabled:opacity-40 cursor-pointer disabled:cursor-default">
                {installing ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
              </button>
            </div>
          </form>
        </>}
        {(notice || installing) && <p role="status" className="break-words">{installing ? 'Instalando…' : notice}</p>}
        {error && <p role="alert" className="max-h-36 overflow-auto whitespace-pre-wrap break-all text-[var(--sat-error-text)]">{error}</p>}
      </div>
      {env && <>
        <div className="p-3 space-y-2 shrink-0">
          <div className="flex justify-between"><strong>Pacotes instalados</strong>
            <span>{filter ? `${packages.length} / ` : ''}{env.packages.length}</span>
          </div>
          <div className="flex items-center relative">
            <Search size={13} className="absolute left-2 opacity-60" />
            <input type="search" aria-label="Buscar pacotes" placeholder="Buscar pacotes"
              className={inputClass + ' pl-7'} value={query} onChange={e => setQuery(e.target.value)} />
          </div>
        </div>
        <ul className="overflow-y-auto px-3 pb-2 min-h-24">
          {packages.map(p => <li key={p.name} className="flex justify-between gap-2 py-1.5 border-b border-[var(--sat-border)]">
            <span className="break-all">{p.name}</span>
            <code className="break-all text-right text-[var(--sat-text-secondary)]">{p.version}</code>
          </li>)}
          {!packages.length && <li>Nenhum pacote encontrado.</li>}
        </ul>
      </>}
    </div>
  );
}
