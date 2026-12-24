/** The Web Vitals a browser reports and the report endpoint accepts (WEB-51, WEB-52). */
export const VITAL_NAMES = ['LCP', 'INP', 'CLS'] as const;

export type VitalName = (typeof VITAL_NAMES)[number];
