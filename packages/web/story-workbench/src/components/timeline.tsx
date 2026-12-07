import type {
  InspectionEffect,
  InspectionStep,
  WorkbenchSection,
} from '@offscreen/story-play/schemas';
import { CoverageLabel } from './coverage-label';

function Section({
  title,
  section,
  children,
}: Readonly<{
  title: string;
  section: WorkbenchSection;
  children: React.ReactNode;
}>) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className="font-semibold">
        {title}{' '}
        {section.state === 'available' ? (
          `(${section.count})`
        ) : (
          <CoverageLabel coverage={section.coverage} />
        )}
      </h3>
      {children}
    </section>
  );
}

/** Steps and effects are numbered separately: no order between the lists is claimed. */
export function Timeline({
  sections,
  steps,
  effects,
}: Readonly<{
  sections: { steps: WorkbenchSection; effects: WorkbenchSection };
  steps: readonly InspectionStep[];
  effects: readonly InspectionEffect[];
}>) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Section title="Steps" section={sections.steps}>
        <ul className="space-y-1">
          {steps.map((step) => (
            <li key={step.ordinal} className="break-all">
              {step.ordinal}. {step.stepId} · {step.status}
              {step.reason && ` · ${step.reason}`}
              {step.parentEffectKey && ` · child of ${step.parentEffectKey}`}
              {` · ${step.createdAt}`}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Tool calls" section={sections.effects}>
        <ul className="space-y-1">
          {effects.map((effect) => (
            <li key={effect.ordinal} className="break-all">
              {effect.ordinal}. {effect.toolName}@{effect.toolVersion} ·{' '}
              {effect.status}
              {effect.receiptRef && ` · receipt ${effect.receiptRef}`}
              {` · ${effect.updatedAt}`}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
