// The Clock_Line text (task 10.1, Requirements 4.1, 4.2, 17.12, 18.7). Pure: the time and the time-zone offset are
// inputs, and this file never reads the clock. The English names come from the Copy_Module (20.5, 20.6).

import { MONTH_NAMES, WEEKDAY_NAMES } from '../copy/index.ts';

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 24 * 60;

/** The wall-clock fields of a time, shifted by the offset. Date's UTC getters then read the local fields. */
function wallClock(tMs: number, utcOffsetMin: number): Date {
  return new Date(tMs + utcOffsetMin * MS_PER_MINUTE);
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

/**
 * HH:MM of a time, seconds dropped, for the care message's resume time (18.7) and the Unconfirmed_Notice times
 * (17.12). "03:22" for 3:22:59 local time. Hours use the 24-hour clock.
 */
export function timeText(tMs: number, utcOffsetMin: number): string {
  const minutesIntoDay = Math.floor((tMs + utcOffsetMin * MS_PER_MINUTE) / MS_PER_MINUTE);
  const wrapped = ((minutesIntoDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}

/**
 * The Clock_Line (4.1): the full weekday, the day of the month, the month as a word and HH:MM, for example
 * "Friday 27 November 14:05". The day of the month has no leading zero.
 */
export function clockText(tMs: number, utcOffsetMin: number): string {
  const wall = wallClock(tMs, utcOffsetMin);
  const weekday = WEEKDAY_NAMES[wall.getUTCDay()];
  const month = MONTH_NAMES[wall.getUTCMonth()];
  return `${weekday} ${wall.getUTCDate()} ${month} ${timeText(tMs, utcOffsetMin)}`;
}
