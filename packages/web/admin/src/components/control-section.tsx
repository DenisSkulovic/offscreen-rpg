import { useId, type ReactNode } from 'react';

interface ControlSectionProps {
  title: string;
  level: 2 | 3;
  children: ReactNode;
}

/** A part of a Control page: a region named by its heading (ADW-27). */
export function ControlSection({
  title,
  level,
  children,
}: ControlSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="space-y-3">
      {level === 2 ? (
        <h2 id={headingId} className="text-lg font-semibold">
          {title}
        </h2>
      ) : (
        <h3 id={headingId} className="font-semibold">
          {title}
        </h3>
      )}
      {children}
    </section>
  );
}
