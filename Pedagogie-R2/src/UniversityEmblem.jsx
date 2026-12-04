/**
 * Emblème stylisé (création originale, plate) pour l'Université Badji Mokhtar
 * — Annaba : sceau circulaire vert, livre ouvert blanc, croissant et étoile
 * rouges. Remplaçable par le logo officiel (public/ubma-logo.svg) si la
 * charte de l'université est fournie.
 */
export default function UniversityEmblem({ className = "h-10 w-10", inverted = false, title }) {
  const ring = inverted ? "#FFFFFF" : "#006633";
  const field = inverted ? "#006633" : "#FFFFFF";
  const book = inverted ? "#FFFFFF" : "#006633";
  const spine = inverted ? "#006633" : "#FFFFFF";

  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : "true"}
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      {title && <title>{title}</title>}
      <circle cx="32" cy="32" r="31" fill={ring} />
      <circle cx="32" cy="32" r="26.5" fill={field} />
      <circle cx="32" cy="32" r="24" fill="none" stroke={ring} strokeWidth="1" />
      {/* Croissant et étoile (rouge) */}
      <path
        d="M33.6 11.2a8 8 0 1 0 6.2 12.6 6.3 6.3 0 1 1-6.2-12.6Z"
        fill="#C8102E"
      />
      <path
        d="m40.6 14.6.9 2.1 2.3.2-1.75 1.5.55 2.25-2-1.2-2 1.2.55-2.25-1.75-1.5 2.3-.2Z"
        fill="#C8102E"
      />
      {/* Livre ouvert */}
      <path d="M14 30.5c6-1.8 12-1.2 17.4 2v15.2C26 44.6 20 44 14 45.7Z" fill={book} />
      <path d="M50 30.5c-6-1.8-12-1.2-17.4 2v15.2C38 44.6 44 44 50 45.7Z" fill={book} />
      <path d="M32 32.3v15.6" stroke={spine} strokeWidth="1.4" />
      <path
        d="M17.5 35.2c3.9-.8 7.8-.4 11 1.2M17.5 39.2c3.9-.8 7.8-.4 11 1.2M46.5 35.2c-3.9-.8-7.8-.4-11 1.2M46.5 39.2c-3.9-.8-7.8-.4-11 1.2"
        stroke={spine}
        strokeWidth="1.1"
        strokeLinecap="round"
        fill="none"
      />
      {/* Bandeau rouge */}
      <path d="M20 50.5h24" stroke="#C8102E" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
