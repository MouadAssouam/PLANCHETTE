// The Clock_Line's minute ticker (task 14.5; Requirement 4.2). The only file that turns the device clock into a
// refresh signal for the Clock_Line: within 1 second of each minute change, with no flash (the renderer only rewrites
// the text when it differs). The device's time-zone offset is read here and passed to the pure clock code.

export type ClockTicker = {
  /** The device's UTC offset in minutes, as Date.getTimezoneOffset() reports it (negative for ahead of UTC). */
  readonly utcOffsetMin: number;
  /** Stops the ticker. */
  stop(): void;
};

export function createClockTicker(onMinute: (utcOffsetMin: number) => void): ClockTicker {
  const utcOffsetMin = -new Date().getTimezoneOffset();
  let timer = 0;
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    const now = new Date();
    const msIntoMinute = (now.getSeconds() * 1000) + now.getMilliseconds();
    onMinute(utcOffsetMin);
    // Wake just after the next minute boundary, so the new minute is shown within 1 s of it (4.2).
    timer = setTimeout(tick, 60_000 - msIntoMinute + 50);
  };
  timer = setTimeout(tick, 50);

  return { utcOffsetMin, stop: () => { stopped = true; clearTimeout(timer); } };
}
