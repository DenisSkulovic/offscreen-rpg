export type LogLevel = 'info' | 'warn' | 'error';

export type FieldSpec<V extends readonly string[] = readonly string[]> = Readonly<{
  readonly values: V;
  readonly required?: boolean;
  readonly promote?: 'errorKind';
}>;

export type EventFieldMap = Readonly<Record<string, FieldSpec<readonly string[]>>>;

export type RuntimeEventDefinition = Readonly<{
  readonly level: LogLevel;
  readonly message: string;
  readonly fields?: EventFieldMap;
}>;

export type RuntimeEventCatalog = Readonly<
  Record<string, RuntimeEventDefinition>
>;

type FieldValues<F extends FieldSpec<readonly string[]>> = F['values'][number];

type RequiredFieldKeys<M extends EventFieldMap | undefined> = M extends EventFieldMap
  ? {
      [K in keyof M]: M[K] extends FieldSpec<infer V>
        ? M[K]['required'] extends true
          ? K
          : never
        : never;
    }[keyof M]
  : never;

type OptionalFieldKeys<M extends EventFieldMap | undefined> = M extends EventFieldMap
  ? {
      [K in keyof M]: M[K] extends FieldSpec<infer V>
        ? M[K]['required'] extends true
          ? never
          : K
        : never;
    }[keyof M]
  : never;

type EmitShape<M extends EventFieldMap | undefined> = M extends EventFieldMap
  ? {
      [K in RequiredFieldKeys<M>]: M[K] extends FieldSpec<infer V>
        ? FieldValues<M[K]>
        : never;
    } & {
      [K in OptionalFieldKeys<M>]?: M[K] extends FieldSpec<infer V>
        ? FieldValues<M[K]>
        : never;
    }
  : Record<string, never>;

export type EmitPayload<
  D extends RuntimeEventDefinition,
> = EmitShape<D['fields']>;

export type EmitPayloadFor<
  C extends RuntimeEventCatalog,
  E extends keyof C & string,
> = EmitPayload<C[E]>;