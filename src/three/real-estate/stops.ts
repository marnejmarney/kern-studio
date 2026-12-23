/**
 * The walk as the page and the scene both need it: progress of the hero and of
 * the five stops, and the hour at each of them. Nothing from three.js in here.
 */
export const STOPS: readonly number[] = [0, 0.155, 0.325, 0.5, 0.7, 0.93];
export const STOP_HOURS: readonly number[] = [7.33, 8.2, 13, 19.2, 20.35, 20.95];
/** The picture holds still this far on both sides of a stop. */
export const HOLD = 0.045;

/** 19.2 -> 19:10, rounded to five minutes. */
export function clock(hour: number): string {
  const minutes = Math.round((hour * 60) / 5) * 5;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
