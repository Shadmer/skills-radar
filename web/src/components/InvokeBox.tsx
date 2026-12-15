import { CopyButton } from './CopyButton.js';
import '../styles/invoke.css';

interface Props {
  text: string;
  label?: string;
  shortcut?: string;
  onCopied?: (text: string) => void;
}

export function InvokeBox({ text, label = 'Команда для чата', shortcut, onCopied }: Props) {
  if (!text) return null;
  const lead = shortcut && text.startsWith(shortcut + '. ') ? shortcut : '';
  return (
    <div className="invoke-box">
      <span className="invoke-box-label">{lead ? 'Короткая команда' : label}</span>
      <div className="invoke-box-body">
        <code className="invoke-box-text">{lead || text}</code>
        <CopyButton text={text} label={lead ? 'Копировать с путём' : 'Копировать'} variant="primary"
          title={lead ? text : undefined} copiedNotice={lead ? 'Скопирована команда с путём к файлу' : 'Команда скопирована'} onCopied={onCopied ? () => onCopied(text) : undefined} />
      </div>
      {lead && <span className="invoke-box-detail">{text.slice(lead.length + 2)}</span>}
    </div>
  );
}
