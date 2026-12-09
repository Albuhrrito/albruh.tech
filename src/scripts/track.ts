/** Progress (0..1) through a sticky track, measured against the real pin length. */
export function trackProgress(track: HTMLElement): number {
  const sticky = (track.querySelector<HTMLElement>('[data-sticky]') ?? track.firstElementChild) as HTMLElement | null;
  const span = track.offsetHeight - (sticky?.offsetHeight ?? innerHeight);
  if (span <= 0) return 0;
  return Math.min(1, Math.max(0, -track.getBoundingClientRect().top / span));
}
