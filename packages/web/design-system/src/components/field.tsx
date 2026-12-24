'use client';

import { Field as FieldPrimitive } from '@base-ui/react/field';
import { mergeClassName } from '../class-name';

const orientations = {
  vertical: 'flex-col *:w-full [&>.sr-only]:w-auto',
  horizontal: 'flex-row items-center *:data-[slot=field-label]:flex-auto',
};

/** Only the caller knows whether the value is wrong; `dirty` keeps Base UI from judging a required one. */
function Field({
  className,
  orientation = 'vertical',
  ...props
}: Omit<
  FieldPrimitive.Root.Props,
  | 'actionsRef'
  | 'dirty'
  | 'name'
  | 'touched'
  | 'validate'
  | 'validationDebounceTime'
  | 'validationMode'
> & { orientation?: keyof typeof orientations }) {
  return (
    <FieldPrimitive.Root
      data-slot="field"
      dirty={false}
      className={mergeClassName(
        `group/field flex w-full gap-2 data-invalid:text-destructive ${orientations[orientation]}`,
        className,
      )}
      {...props}
    />
  );
}

/** One option of a Radio Group with its own label. */
function FieldItem({ className, ...props }: FieldPrimitive.Item.Props) {
  return (
    <FieldPrimitive.Item
      data-slot="field-item"
      className={mergeClassName(
        `flex gap-2 ${orientations.horizontal}`,
        className,
      )}
      {...props}
    />
  );
}

const labelClassName =
  'flex w-fit items-center gap-2 text-sm/snug font-medium select-none data-disabled:opacity-50';

function FieldLabel({
  className,
  ...props
}: Omit<FieldPrimitive.Label.Props, 'nativeLabel' | 'render'>) {
  return (
    <FieldPrimitive.Label
      data-slot="field-label"
      className={mergeClassName(labelClassName, className)}
      {...props}
    />
  );
}

/** The name of a group: a `label` element can only name a single control. */
function FieldTitle({
  className,
  ...props
}: Omit<FieldPrimitive.Label.Props, 'nativeLabel' | 'render'>) {
  return (
    <FieldPrimitive.Label
      data-slot="field-title"
      nativeLabel={false}
      render={<div />}
      className={mergeClassName(labelClassName, className)}
      {...props}
    />
  );
}

function FieldDescription({
  className,
  ...props
}: FieldPrimitive.Description.Props) {
  return (
    <FieldPrimitive.Description
      data-slot="field-description"
      className={mergeClassName(
        'text-left text-sm/normal font-normal text-muted-foreground last:mt-0 nth-last-2:-mt-1 [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary',
        className,
      )}
      {...props}
    />
  );
}

/** Shown for as long as the caller renders it. */
function FieldError({
  className,
  ...props
}: Omit<FieldPrimitive.Error.Props, 'match'>) {
  return (
    <FieldPrimitive.Error
      match
      role="alert"
      data-slot="field-error"
      className={mergeClassName(
        'text-sm font-normal text-destructive',
        className,
      )}
      {...props}
    />
  );
}

export {
  Field,
  FieldDescription,
  FieldError,
  FieldItem,
  FieldLabel,
  FieldTitle,
};
