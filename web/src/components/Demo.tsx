import { ArrowLeft, BookOpen, PlayCircle } from 'lucide-react';
import '../styles/demo.css';

export function DemoEntry({ primary }: { primary: boolean }) {
  return (
    <a className={'btn demo-entry' + (primary ? ' btn-primary' : ' btn-ghost')} href="?demo=1#/home">
      <PlayCircle size={17} aria-hidden="true" /> Попробовать демо
    </a>
  );
}

export function DemoBanner() {
  return (
    <div className="demo-banner">
      <BookOpen size={17} aria-hidden="true" />
      <strong>Деморежим</strong>
      <span>Учебная библиотека · Избранное временное</span>
      <a className="btn btn-sm" href="./#/home">
        <ArrowLeft size={15} aria-hidden="true" /> В свою библиотеку
      </a>
    </div>
  );
}

export function DemoExercise() {
  return (
    <>
      <h1>Полевой дневник</h1>
      <p>В инструкции к сайту предлагают открыть <code>start.html</code>. В папке лежат только <code>README.md</code> и <code>index.html</code>. Что нужно исправить?</p>
      <p>Открой сценарий «Проверить проект перед стартом» или скопируй задание в чат с локальным агентом. В нём уже есть пути к примеру.</p>
      <details className="demo-answer">
        <summary>Сверить ответ</summary>
        <p>В README должно быть <code>index.html</code> вместо <code>start.html</code>. Скилл находит точку входа, а сценарий сверяет её с инструкцией и предлагает правку. Менять файлы для тренировки не нужно.</p>
      </details>
    </>
  );
}
