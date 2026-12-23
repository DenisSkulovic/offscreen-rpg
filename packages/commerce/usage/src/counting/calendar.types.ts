export interface Calendar {
  readonly day: string;
  readonly weekStart: string;
  readonly monthStart: string;
  readonly periods: Record<
    'day' | 'week' | 'month',
    { readonly start: string; readonly end: string }
  >;
}
