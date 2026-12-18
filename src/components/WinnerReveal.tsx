import { useState, type ReactElement } from 'react';
import { initials } from './KillerCard';

export interface WinnerRevealProps {
  name: string;
  image: string | null;
}

export function WinnerReveal({ name, image }: WinnerRevealProps): ReactElement {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = image !== null && failedSrc !== image;

  return (
    <div className="winner-reveal">
      {showImage ? (
        <img className="winner-photo" src={image} alt={name} onError={() => setFailedSrc(image)} />
      ) : (
        <div className="winner-placeholder" aria-hidden="true">
          {initials(name)}
        </div>
      )}
      <div className="winner-name">{name}</div>
    </div>
  );
}
