import { useEffect, useRef } from 'react';

export interface ThumbnailRailProps {
  thumbs: string[]; // data URLs, index 0 = page 1
  current: number; // 1-based active page
  onJump: (page: number) => void;
}

// Left rail of page thumbnails. Active page is highlighted + scrolled into view on pagechange.
export function ThumbnailRail({ thumbs, current, onJump }: ThumbnailRailProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [current]);

  if (thumbs.length === 0) {
    return (
      <div className="thumb-rail" aria-label="Page thumbnails">
        <div className="thumb-skeleton-list">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="thumb-skeleton" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <nav className="thumb-rail" aria-label="Page thumbnails">
      {thumbs.map((src, i) => {
        const page = i + 1;
        const active = page === current;
        return (
          <button
            key={i}
            ref={active ? activeRef : null}
            className={`thumb ${active ? 'thumb-active' : ''}`}
            aria-label={`Go to page ${page}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => onJump(page)}
          >
            <img src={src} alt={`Page ${page}`} />
            <span className="thumb-num">{page}</span>
          </button>
        );
      })}
    </nav>
  );
}
