/** Too many open subscriptions; the host answers 429. Nothing was opened. */
export class SubscriptionLimitReached extends Error {
  readonly code = 'rate_limited';
  constructor() {
    super('story play: too many open subscriptions');
    this.name = 'SubscriptionLimitReached';
  }
}
