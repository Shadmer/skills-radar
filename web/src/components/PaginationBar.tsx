import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { SelectMenu } from './SelectMenu.js';
import '../styles/pagination.css';

export interface PageSlice {
  start: number;
  end: number;
}

type PageSizeOption = '20' | '50' | 'all';

const DEFAULT_PAGE_SIZE = 20;

const PAGE_SIZE_OPTIONS = [
  { value: '20', label: '20 на стр.' },
  { value: '50', label: '50 на стр.' },
  { value: 'all', label: 'Все' },
];

interface PaginationBarProps {
  start: number;
  end: number;
  count: number;
  page: number;
  totalPages: number;
  pageSize: PageSizeOption;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSizeOption) => void;
}

export function PaginationBar({
  start,
  end,
  count,
  page,
  totalPages,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: PaginationBarProps) {
  return (
    <nav className="pagination-bar" aria-label="Постраничная навигация">
      <span className="pagination-summary tabular">
        Показано {start + 1}–{end} из {count}
      </span>
      <div className="pagination-controls">
        <SelectMenu
          className="pagination-size"
          ariaLabel="Элементов на странице"
          value={pageSize}
          options={PAGE_SIZE_OPTIONS}
          onChange={(value) => {
            if (value === '20' || value === '50' || value === 'all') {
              onPageSizeChange(value);
            }
          }}
        />
        <div className="pagination-nav">
          <button
            type="button"
            className="btn btn-sm btn-icon"
            disabled={page <= 1}
            aria-label="Предыдущая страница"
            title="Предыдущая страница"
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <span className="pagination-page tabular">
            Стр. {page} из {totalPages}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            disabled={page >= totalPages}
            aria-label="Следующая страница"
            title="Следующая страница"
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </nav>
  );
}

interface ResultListProps {
  count: number;
  children: (slice: PageSlice, scrollRef: RefObject<HTMLDivElement | null>) => ReactNode;
}

export function ResultList({ count, children }: ResultListProps) {
  const [pageSize, setPageSize] = useState<PageSizeOption>('20');
  const [page, setPage] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hasMounted = useRef(false);

  const numericSize = pageSize === 'all' ? Math.max(count, 1) : Number(pageSize);
  const totalPages = Math.max(1, Math.ceil(count / numericSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * numericSize;
  const end = Math.min(count, start + numericSize);

  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [safePage, pageSize]);

  return (
    <>
      {children({ start, end }, scrollRef)}
      {count > DEFAULT_PAGE_SIZE && (
        <PaginationBar
          start={start}
          end={end}
          count={count}
          page={safePage}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageChange={(nextPage) => setPage(Math.max(1, Math.min(totalPages, nextPage)))}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      )}
    </>
  );
}
