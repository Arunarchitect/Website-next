/** Round tick used for finished lessons and modules. */
export default function Check({ done }: { done: boolean }) {
  return (
    <span className={`crs-check${done ? " done" : ""}`} aria-hidden="true">
      {done && (
        <svg viewBox="0 0 12 12" fill="none">
          <path d="M2 6.2L4.6 9L10 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}
