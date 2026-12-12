/** The mark: the parcel, and the way back. public/favicon.svg draws the same paths. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="3" d="M26 13.5V10a5.5 5.5 0 0 0-5.5-5.5H11" />
      <path fill="currentColor" d="M5 4.5 13 .5v8Z" />
      <g stroke="var(--paper)" strokeWidth="1" strokeLinejoin="round">
        <path fill="var(--accent)" d="M16 13.5 27 19 16 24.5 5 19Z" />
        <path fill="currentColor" d="M5 19 16 24.5v7L5 26Z" />
        <path fill="currentColor" d="M16 24.5 27 19v7l-11 5.5Z" />
      </g>
    </svg>
  );
}
