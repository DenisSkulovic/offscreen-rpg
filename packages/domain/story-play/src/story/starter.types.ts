/** A starter as the host read it; only one with a setup can begin a story (SP-443). */
export interface Starter {
  /** The Story Prompt that the setup was written for. */
  readonly text: string;
  readonly setup?:
    | {
        readonly documents: readonly {
          readonly path: string;
          readonly text: string;
        }[];
        readonly atHand: readonly string[];
      }
    | undefined;
}

/** A starter that a story can begin from. */
export type PreparedStarter = Starter & {
  readonly setup: NonNullable<Starter['setup']>;
};

/** The starters that the API has read. */
export interface Starters {
  getTemplate(key: string): Starter | undefined;
}
