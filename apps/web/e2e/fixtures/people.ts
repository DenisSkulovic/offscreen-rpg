// Arrange: the people of a case. Each is new, so cases share nothing and nothing is cleaned up.
import type { APIRequestContext, BrowserContext } from '@playwright/test';
import { readMe } from '../support/api';
import { fundUser } from '../support/funding';
import type { StackState } from '../support/state';
import type { Sessions } from './auth';

export interface Person {
  readonly userId: string;
  readonly name: string;
  /** The API as this person: their session's cookie and the headers their own pages send. */
  readonly api: PersonApi;
}

export interface PersonOptions {
  readonly name?: string;
  /** Whether the allowance pays for a step; a used-up one pays for none. */
  readonly allowance?: 'ample' | 'used up';
}

/** The public API with one person's session. */
export class PersonApi {
  constructor(
    private readonly request: APIRequestContext,
    private readonly headers: Record<string, string>,
  ) {}

  get(path: string) {
    return this.request.get(path, { headers: this.headers });
  }

  post(path: string, data: unknown) {
    return this.request.post(path, { headers: this.headers, data });
  }
}

export class People {
  constructor(
    private readonly stack: StackState,
    private readonly sessions: Sessions,
  ) {}

  /** The same person signs in once more, under a new session. */
  async signInAgain(context: BrowserContext, { userId }: Person) {
    await this.sessions.signInAs(context, userId);
  }

  /** Signs a new person in to the browser context; whoever was signed in there is replaced. */
  async signIn(
    context: BrowserContext,
    { name = 'E2E Reader', allowance = 'ample' }: PersonOptions = {},
  ): Promise<Person> {
    const user = await this.sessions.signIn(context, name);
    await fundUser(
      this.stack.funding,
      user.userId,
      allowance === 'used up' ? 1n : undefined,
    );
    const { ownerTag } = await readMe(context.request);
    return {
      ...user,
      api: new PersonApi(context.request, {
        'x-offscreen-owner': ownerTag,
        origin: this.stack.origin,
      }),
    };
  }
}
