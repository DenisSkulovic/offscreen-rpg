/** The calendar of `day`, `week` and `month` windows (USG-5). */
export const PLATFORM_TIME_ZONE = 'Europe/Vilnius';

/** The platform's calendar periods around an instant (USG-5). */
export interface Calendar {
  readonly day: string;
  readonly weekStart: string;
  readonly monthStart: string;
  readonly periods: Record<
    'day' | 'week' | 'month',
    { readonly start: string; readonly end: string }
  >;
}
