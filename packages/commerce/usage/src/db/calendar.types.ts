/** The windows that are calendar periods (USG-5). */
export type CalendarWindow = 'day' | 'week' | 'month';

/** A half-open stretch of time, as ISO instants. */
export interface Period {
  readonly start: string;
  readonly end: string;
}

/** The platform's calendar periods around an instant (USG-5). */
export interface Calendar {
  readonly day: string;
  readonly weekStart: string;
  readonly monthStart: string;
  readonly periods: Readonly<Record<CalendarWindow, Period>>;
}

/** The time zone of the calendar periods (USG-5). */
export const PLATFORM_TIME_ZONE = 'Europe/Vilnius';
