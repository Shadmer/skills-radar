import { AlertTriangle, BookOpen, CheckCircle2, FileText } from 'lucide-react';
import { useState } from 'react';
import type { HarnessId, HarnessReport, ScanWarning } from '../../../shared/contracts/index.js';
import { harnessIds } from '../../../shared/scope.js';
import { HarnessSetupDialog } from '../components/HarnessSetupGuide.js';
import { LibraryHelper } from '../components/LibraryHelper.js';
import { LibraryDocsList } from '../components/LibraryDocsList.js';
import { OpenPathButtons } from '../components/OpenPathButtons.js';
import { ProjectRootsCard } from '../components/ProjectRootsCard.js';
import { Badge, HarnessStatusBadge } from '../components/StatusBadge.js';
import type { RadarData } from '../state/useRadarData.js';
import { harnessLabel } from '../utils/format.js';
import { describeWarning } from '../utils/scanWarnings.js';

export function scanWarnings(radar: RadarData): ScanWarning[] {
  return [
    ...radar.snapshot?.warnings ?? [],
    ...radar.projects?.warnings ?? [],
    ...radar.playbooks?.warnings ?? [],
  ];
}

type Props = {
  radar: RadarData;
  onOpenFile: (path: string, title: string) => void;
};

export function SourcesPage({ radar, onOpenFile }: Props) {
  const [guideOpen, setGuideOpen] = useState(false);
  const { snapshot, scan, libraryId, library, selection } = radar;
  const reports = snapshot?.harnesses ?? [];
  const rules = scan?.rulesAndGuides ?? [];
  const selected = selection ?? scan?.harnesses.map(h => h.id) ?? [];
  const warnings = scanWarnings(radar);
  const partial = !!radar.errors.length || reports.some(h => h.status === 'partial');
  const roots = radar.projects?.roots ?? [];
  const rootsLocked = radar.mutatingRoots || radar.choosing || radar.legacyServer;
  const hasLibrary = snapshot?.skills.some(item => item.origin === 'global')
    || snapshot?.rulesAndGuides.some(doc => !doc.harnessId) || radar.playbooks?.personalKitsDir;

  function toggle(id: HarnessId) {
    const next = selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
    radar.selectHarnesses(next);
  }

  const installedIds = harnessIds.filter((id) => {
    const status = reports.find((item) => item.id === id)?.status ?? 'not-found';
    return status !== 'not-found' || selected.includes(id);
  });
  const otherIds = harnessIds.filter((id) => !installedIds.includes(id));

  function renderHarness(id: HarnessId, report?: HarnessReport) {
    const canPreview = id === 'codex' || id === 'antigravity';
    const checked = selected.includes(id);
    const status = report?.status ?? 'not-found';
    return (
      <div key={id} className="source-harness">
        <label className="toggle-label">
          <input type="checkbox" checked={checked} disabled={!checked && status === 'not-found'}
            onChange={() => toggle(id)} />
          <strong>{harnessLabel(id)}</strong>
        </label>
        <HarnessStatusBadge status={status} />
        {report && report.configPaths.length > 0 && (
          <div className="source-config-list">
            {report.configPaths.map((path) => {
              const parts = path.split(/[\\/]/);
              const label = parts.slice(-2).join(' / ');
              return (
                <div key={path} className="source-config-row">
                  {canPreview ? (
                    <>
                      <button
                        className="btn btn-sm library-file"
                        type="button"
                        title={path}
                        onClick={() => onOpenFile(path, `${report.displayName} · ${parts.at(-1)}`)}
                      >
                        <FileText size={13} aria-hidden="true" /> {label}
                      </button>
                      <OpenPathButtons path={path} libraryId={libraryId} compact />
                    </>
                  ) : (
                    <span className="source-path mono" title={path}>{label} · без просмотра</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="source-grid">
      <section className="panel source-settings source-card-glass source-left-panel">
        <div className="source-left-section source-env-section">
          <div className="source-card-head">
            <h2 className="panel-title">Общая среда и глобальные правила</h2>
            <p className="item-desc">
              Radar ищет здесь правила, скиллы и сценарии. После правок в файлах нажми «Обновить».
            </p>
            <div className="source-env-bar">
              {library?.path && <span className="source-path mono" title={library.path}>{library.path}</span>}
              <div className="source-env-actions">
                {hasLibrary && <OpenPathButtons dirPath={library?.path} libraryId={libraryId} revealLabel="В папке" />}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setGuideOpen(true)}>
                  <BookOpen size={14} aria-hidden="true" /> Настройка библиотеки
                </button>
              </div>
            </div>
          </div>
          <div className="source-card-body">
            <LibraryHelper setup={radar.setup} compact />
            <LibraryDocsList
              documents={rules}
              hasHiddenRules={rules.length < (snapshot?.rulesAndGuides.length ?? 0)}
              libraryId={libraryId}
              onOpenFile={onOpenFile}
            />
          </div>
        </div>

        <hr className="source-section-divider" />

        <ProjectRootsCard
          roots={roots}
          locked={rootsLocked}
          picking={radar.picking}
          onPickRoot={() => void radar.pickProjectRoot()}
          onRenameRoot={(id, label) => radar.renameProjectRoot(id, label)}
          onRemoveRoot={(id) => void radar.removeProjectRoot(id)}
        />
      </section>

      <section className="panel source-settings source-card-solid">
        <div className="source-card-head">
          <div className="badge-row">
            <h2 className="panel-title">Агенты</h2>
            <span role="status">
              <Badge tone="accent">{selection === null ? 'Автовыбор' : 'Вручную'} · {selected.length}</Badge>
            </span>
            {selection !== null && (
              <button type="button" className="btn btn-sm" onClick={() => radar.selectHarnesses(null)}
                title="Показывать всех агентов, которых найдёт Radar">
                Вернуть автовыбор
              </button>
            )}
          </div>
          <p className="item-desc">
            Выбери, чьи данные показывать в Radar. Общая библиотека видна всегда.
            Фильтр не меняет сканирование и настройки агентов.
          </p>
        </div>
        <div className="source-card-body">
          {installedIds.map((id) => renderHarness(id, reports.find((item) => item.id === id)))}
          {otherIds.length > 0 && (
            <details className="library-details">
              <summary>Другие агенты ({otherIds.length})</summary>
              <div className="source-other-list">
                {otherIds.map((id) => renderHarness(id, reports.find((item) => item.id === id)))}
              </div>
            </details>
          )}
        </div>
        {scan && (
          <div className="source-card-foot" role="status">
            <p className="item-desc">
              Правила {rules.length} · Системные скиллы {scan.stats.builtinSkillCount} ·
              Плагины {scan.plugins.length} · MCP {scan.mcpServers.length} · Хуки {scan.stats.hookCount ?? 0}
            </p>
          </div>
        )}
      </section>

      <section className="panel source-settings source-card-solid">
        <div className="source-card-head">
          <h2 className="panel-title">Результаты сканирования</h2>
          <p className="item-desc">
            {warnings.length
              ? `Предупреждения · ${warnings.length}`
              : 'Состояние источников после последнего сканирования.'}
          </p>
        </div>
        <div className="source-card-body">
          {!warnings.length ? (
            <div className="badge-row">
              {partial ? (
                <Badge tone="warn"><AlertTriangle size={14} aria-hidden="true" /> Часть данных недоступна</Badge>
              ) : (
                <Badge tone="ok"><CheckCircle2 size={14} aria-hidden="true" /> Предупреждений и ошибок нет</Badge>
              )}
            </div>
          ) : (
            <div className="source-warning-list">
              {warnings.map((warning, index) => {
                const info = describeWarning(warning);
                return (
                  <article key={index} className="source-warning-card" data-severity={info.severity}>
                    <div className="badge-row">
                      <Badge tone={info.severity}>
                        <AlertTriangle size={13} aria-hidden="true" /> {info.originLabel}
                      </Badge>
                      {warning.path && (
                        <span className="source-path mono" title={warning.path}>
                          {warning.path.split(/[\\/]/).slice(-2).join('/')}
                        </span>
                      )}
                    </div>
                    <p className="source-warning-title">{info.title}</p>
                    <p className="source-warning-hint">{info.hint}</p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {guideOpen && <HarnessSetupDialog libraryPath={library?.path} setup={radar.setup}
        onClose={() => setGuideOpen(false)} />}
    </div>
  );
}
