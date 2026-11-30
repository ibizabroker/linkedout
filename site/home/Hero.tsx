import type { ReactElement } from 'react';
import { STORES } from './links';

export function Hero(): ReactElement {
  return (
    <div className="hero">
      <h1>LinkedIn Jobs, without the noise.</h1>
      <div className="hero-cta">
        <p className="hero-note">Add it to your browser</p>
        <div className="hero-keys">
          {STORES.map((store) => (
            <a key={store.browser} className="key key--hero" href={store.url}>
              {store.browser}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
