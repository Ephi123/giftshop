// Shared numbers and helpers for live delivery tracking.

/** "Nearly there": the recipient is texted to get ready. */
export const NEARBY_METERS = 1000;
/** "Arrived": the driver is at the pinned spot (allowing for GPS error). */
export const ARRIVED_METERS = 150;
/** A fix less precise than this can't mark an arrival (it could be blocks away). */
export const ARRIVAL_ACCURACY_METERS = 200;
/** A position older than this is not shown as "live". */
export const LIVE_FOR_MS = 15 * 60_000;

export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
