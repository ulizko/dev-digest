import prettyMs from 'pretty-ms';

export function formatRunDuration(ms: number): string {
  return prettyMs(ms, { secondsDecimalDigits: 1 });
}
