import { useRef } from 'react';

const MUSEUM = 'The Metropolitan Museum of Art';

/** The credit that must accompany every artwork, wherever it is shown. */
function Credit({ artwork }) {
  return (
    <p className="credit grey">
      <a href={artwork.object_url} target="_blank" rel="noreferrer">
        {artwork.title}
      </a>
      , {artwork.artist}, {artwork.date || 'undated'}. {MUSEUM}
    </p>
  );
}

/** An artwork with its credit. Tapping the image opens its details. */
export function Artwork({ artwork }) {
  const dialog = useRef(null);
  return (
    <>
      <button
        type="button"
        className="artwork"
        onClick={() => dialog.current.showModal()}
        aria-label={`Details of ${artwork.title}`}
      >
        <img src={artwork.image_url_small} alt={artwork.title} loading="lazy" />
      </button>
      <Credit artwork={artwork} />
      <dialog
        ref={dialog}
        aria-label={artwork.title}
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
      >
        <div className="details">
          <button type="button" onClick={() => dialog.current.close()}>
            [close]
          </button>
          <img src={artwork.image_url_small} alt={artwork.title} loading="lazy" />
          <h2>{artwork.title}</h2>
          <p>{artwork.artist}</p>
          <p>{artwork.date || 'undated'}</p>
          <p className="grey">{artwork.credit_line}</p>
          <p className="grey">{MUSEUM}</p>
          <a href={artwork.object_url} target="_blank" rel="noreferrer">
            [view on metmuseum.org]
          </a>
        </div>
      </dialog>
    </>
  );
}

/** An entry's chosen artwork. */
export function Cover({ artwork }) {
  return (
    <figure className="cover">
      <Artwork artwork={artwork} />
    </figure>
  );
}
