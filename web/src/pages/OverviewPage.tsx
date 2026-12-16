import { Archive, ArrowLeft, ArrowUpRight, Workflow, ChevronRight, FolderOpen, Inbox, Layers, Package, Plug, ScrollText, Star, WandSparkles, Webhook } from 'lucide-react';
import { useMemo } from 'react';
import type { NoteKey, ScanSnapshot } from '../../../shared/contracts/index.js';
import { type Collection } from '../../../shared/collections/catalog.js';
import { InvokeBox } from '../components/InvokeBox.js';
import { LibraryHelper } from '../components/LibraryHelper.js';
import { isDemo } from '../state/demo.js';
import { DemoEntry, DemoExercise } from '../components/Demo.js';
import { PrismBrowser } from '../components/PrismBrowser.js';
import { Badge } from '../components/StatusBadge.js';
import { kitShortcut, libraryCards } from '../../../shared/library.js';
import { localPath } from '../../../shared/helperPrompt.js';
import { CopyButton } from '../components/CopyButton.js';
import { FavoriteButton, useFavorites } from '../state/Favorites.js';
import '../styles/reader.css';
import { destinations, type Go, type Section } from '../state/useNavigation.js';
import type { RadarData } from '../state/useRadarData.js';
import { scenarioBadge, type SkillSourceTab } from '../utils/catalogFilter.js';
import { findGlobalResults, type ResultAction } from '../utils/globalSearch.js';

interface HomeProps {
  radar: RadarData;
  scan: ScanSnapshot;
  go: Go;
  returnSection?: Section | null;
  onReturn?: () => void;
  openCollection: (item: Collection) => void;
  openSkill: (id: string, scope?: SkillSourceTab) => void;
  resultId?: string;
  rememberResult: (id: string) => void;
  openProject: (id: string, path: string) => void;
  openHook: (id: string) => void;
  query: string;
  onOpenFile: (path: string, title: string, key?: NoteKey) => void;
}

function SearchResults(props: HomeProps) {
  const { scan, radar, query } = props;
  const items = useMemo(
    () => findGlobalResults(scan, radar.playbooks, radar.projects, query).map(row => ({
      ...row, subtitle: row.location ? row.type + ' · ' + row.location : row.type,
      icon: row.type === 'Сценарий' ? Workflow : row.type === 'Старый формат' ? Archive : row.type === 'MCP' ? Plug : row.type === 'Хук' ? Webhook
        : row.type === 'Правила' ? ScrollText : row.type === 'Проект' ? FolderOpen
        : row.type.startsWith('Плагин') ? Package : Layers,
    })),
    [scan, radar.playbooks, radar.projects, query],
  );
  const restored = items.find(row => row.id === props.resultId);
  function runAction(id: string, action: ResultAction) {
    props.rememberResult(id);
    if (action.kind === 'file') props.onOpenFile(action.path, action.title, action.noteKey);
    else if (action.kind === 'go') props.go(action.section, action.query, action.pluginId);
    else if (action.kind === 'collection') props.openCollection(action.item);
    else if (action.kind === 'skill') props.openSkill(action.id);
    else if (action.kind === 'hook') props.openHook(action.id);
    else props.openProject(action.id, action.path);
  }
  return (
    <>
      <div className="search-results">
        <h2 className="panel-title" role="status">Результаты поиска · {items.length}</h2>
        <div className="search-results-actions">
          {props.returnSection && props.onReturn && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={props.onReturn}>
              <ArrowLeft size={14} aria-hidden="true" /> Вернуться в «{destinations[props.returnSection].title}»
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => props.go('home', '')}>Сбросить</button>
        </div>
      </div>
      {!items.length ? <p className="panel empty-state">Совпадений нет. Попробуй другое название или часть команды.</p> : (
        <PrismBrowser key={query} label="Результаты поиска" items={items}
          initialId={restored?.id} startOpen={!!restored}>
          {(row) => (
            <>
              <div className="prism-kicker">{row.location ? `${row.type} · ${row.location}` : row.type}</div>
              <div className="reader-heading">
                <h2 className="prism-title">{row.title}</h2>
                {row.canFavorite && <FavoriteButton id={row.id} title={row.title} />}
              </div>
              <p>{row.summary}</p>
              {row.invokeText && <InvokeBox text={row.invokeText}
                shortcut={row.action.kind === 'collection' ? kitShortcut(row.action.item) : undefined}
                label={row.type.startsWith('Плагин') ? 'Пример из плагина' : undefined} />}
              <div className="prism-actions">
                <button type="button" className={'btn' + (row.invokeText ? '' : ' btn-primary')} onClick={() => runAction(row.id, row.action)}>
                  Открыть <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </PrismBrowser>
      )}
    </>
  );
}

export function OverviewPage(props: HomeProps) {
  const { scan, radar, go, query } = props;
  const { keys } = useFavorites();
  const cards = useMemo(() => libraryCards(scan, radar.playbooks), [scan, radar.playbooks]);
  if (query.trim()) return <SearchResults {...props} />;

  const byKey = new Map(cards.map(card => [card.key, card]));
  const saved = keys.flatMap(key => byKey.get(key) ?? []);
  const missing = keys.filter(key => !byKey.has(key));
  const catalog = cards.filter(card => card.kind === 'skill').filter(card => card.item.origin === 'global');
  const scenarios = catalog.filter(card => card.item.isScenario);
  const helpers = catalog.filter(card => card.item.isRadar);
  const skills = catalog.filter(card => !card.item.isScenario && !card.item.isRadar);
  const suggestions = [
    ...scenarios.slice(0, 3),
    ...[...skills].sort((a, b) => Number(!!b.item.displayName) - Number(!!a.item.displayName)).slice(0, 3),
  ];
  const visible = saved.length ? saved : suggestions.length ? suggestions : helpers;
  const firstRun = !isDemo && !suggestions.length && !saved.length;
  const root = localPath(radar.library?.path) ?? radar.library?.path ?? '~/.agents';
  function open(card: typeof cards[number]) {
    if (card.kind === 'kit') props.openCollection(card.item);
    else props.openSkill(card.item.id);
  }

  return (
    <>
      <header className="home-mast">
        {isDemo ? <DemoExercise /> : <>
          <h1>{firstRun ? 'Твоя библиотека скиллов' : 'Избранное'}</h1>
          {saved.length > 0 ? <p>Скопируй команду и добавь к ней свою задачу.</p>
            : !firstRun ? <p>Отметь звёздочкой нужные скиллы и сценарии. Они появятся здесь.</p>
            : <>
              <p>Пока здесь пусто. Попробуй демо или добавь папку с <code>SKILL.md</code> в <code>{root}/skills/</code> и нажми «Обновить». Radar сам ничего туда не записывает.</p>
            </>}
        </>}
        <div className="home-links">
          {skills.length > 0 && <button type="button" className="btn" onClick={() => props.openSkill('', 'skill')}>
            <Layers size={17} aria-hidden="true" /> Скиллы · {skills.length}
          </button>}
          {scenarios.length > 0 && <button type="button" className="btn" onClick={() => props.openSkill('', 'scenario')}>
            <Workflow size={17} aria-hidden="true" /> Сценарии · {scenarios.length}
          </button>}
          {!isDemo && <DemoEntry primary={firstRun} />}
          {firstRun && <button type="button" className="btn" onClick={() => go('sources')}>Проверить источники</button>}
        </div>
        {isDemo && !catalog.length && <p role="alert">Пример не найден. Проверь, что архив распакован целиком.</p>}
      </header>
      {visible.length > 0 && (
        <section className={firstRun ? 'home-library home-starter' : 'home-library'} aria-label={saved.length ? 'Избранное' : 'Из библиотеки'}>
          {isDemo ? <h2 className="home-label">{saved.length ? 'Избранное в деморежиме' : 'Попробуй на примере'}</h2>
            : firstRun ? <><h2 className="home-label">Помощники Radar</h2>
              <p>Скопируй запрос и вставь в чат с агентом, у которого есть доступ к файлам на этом компьютере.</p></>
            : !saved.length && <h2 className="home-label">Из библиотеки</h2>}
          <div className="home-grid">
            {visible.map(card => {
              const bundled = card.kind === 'skill' && !!card.item.bundledFor;
              const Icon = card.kind === 'kit' ? Archive : card.item.isScenario ? Workflow
                : bundled ? card.item.name === 'library-care' ? Inbox : WandSparkles : Layers;
              const badge = card.kind === 'skill' ? scenarioBadge(card.item) : undefined;
              const kind = card.kind === 'kit' ? 'Старый формат' : card.item.isScenario ? 'Сценарий'
                : card.item.isRadar ? 'Radar' : card.item.origin === 'harness-builtin' ? 'Системный скилл' : 'Скилл';
              return (
                <article key={card.key} className="home-card">
                  <div className="reader-heading">
                    <div className="prism-kicker-row">
                      <span className="home-kind">
                        <Icon size={16} aria-hidden="true" />{kind}
                      </span>
                      {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
                    </div>
                    <FavoriteButton id={card.key} title={card.title} />
                  </div>
                  <button type="button" className="home-title" onClick={() => open(card)}>
                    {card.title}<ArrowUpRight size={17} aria-hidden="true" />
                  </button>
                  <p>{card.summary}</p>
                  <div className="home-foot">
                    {bundled ? <span>{card.command ? 'Без установки' : 'Проверь источники'}</span>
                      : <code>{card.kind === 'kit' ? card.shortcut || card.name : isDemo ? card.name : card.command}</code>}
                    {card.command && <CopyButton text={card.command} title={card.command}
                      label={bundled ? 'Копировать запрос' : isDemo ? 'Копировать задание' : card.kind === 'kit' && card.shortcut ? 'Копировать с путём' : 'Копировать'}
                      copiedNotice={bundled ? 'Вставь запрос в чат с локальным агентом' : card.kind === 'kit' ? 'Скопирована команда с путём к файлу' : 'Команда скопирована'} />}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
      {!isDemo && !suggestions.length && <LibraryHelper setup={radar.setup} />}
      {missing.length > 0 && <details className="reader-details">
        <summary><Star size={15} aria-hidden="true" /> Временно недоступны · {missing.length}</summary>
        <p>Проверь источники и выбранных агентов. Отметки сохранятся, если файлы вернутся.</p>
        {missing.map(key => <div key={key} className="reader-file">
          <span>{key.split(':').at(-1)}</span><FavoriteButton id={key} title={key} />
        </div>)}
      </details>}
    </>
  );
}
