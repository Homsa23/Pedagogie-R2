/**
 * Logo officiel de l'Université Badji Mokhtar — Annaba.
 * Rendu circulaire par défaut (compact et adapté aux en-têtes/badges),
 * ou rectangulaire arrondi avec `shape="rect"`.
 */
export default function UniversityEmblem({
  className = "h-10 w-10",
  inverted = false,
  shape = "circle",
  title,
}) {
  const isCircle = shape === "circle";

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ${
        isCircle ? "rounded-full" : "rounded-lg"
      } ${
        inverted ? "border border-white/35" : "border border-slate-200"
      } ${className}`}
    >
      <img
        src="/ubma-logo.png"
        alt={title ?? "Université Badji Mokhtar — Annaba"}
        aria-hidden={title ? undefined : "true"}
        className={`h-full w-full object-contain ${
          isCircle ? "scale-[1.38]" : "p-0.5"
        }`}
      />
    </span>
  );
}
