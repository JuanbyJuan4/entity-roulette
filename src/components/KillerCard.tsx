import { useState, type ReactElement } from 'react';

export interface KillerCardProps {
  name: string;
  image: string | null;
  highlight?: boolean;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return words
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
}

export function KillerCard({ name, image, highlight = false }: KillerCardProps): ReactElement {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = image !== null && failedSrc !== image;

  return (
    <div className={highlight ? 'killer-card highlight' : 'killer-card'}>
      {showImage ? (
        <img src={image} alt={name} onError={() => setFailedSrc(image)} />
      ) : (
        <div className="killer-card-placeholder" aria-hidden="true">
          {initials(name)}
        </div>
      )}
      <span className="killer-card-name">{name}</span>
    </div>
  );
}
