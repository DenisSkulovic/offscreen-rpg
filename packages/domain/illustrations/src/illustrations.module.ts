import type { Db } from '@offscreen/db';
import type { ImageJobConsumer } from '@offscreen/image-jobs';
import { IllustrationJobService } from './jobs/illustration-job.service.js';
import { IllustrationOfferService } from './offers/illustration-offer.service.js';
import { OfferRepository } from './offers/offer.repository.js';
import { IllustrationRepository } from './records/illustration.repository.js';
import type {
  IllustratedStory,
  PassageDescriber,
} from './records/illustration.types.js';
import { IllustrationRecordsService } from './records/illustration-records.service.js';

type Records = ConstructorParameters<typeof IllustrationRecordsService>;

/** The services of a passage's offers and illustrations, over what its consumer gives. */
export function createIllustrationServices(given: {
  readonly db: Db;
  readonly clock: () => Date;
  readonly operations: Records[1];
  readonly imageJobs: Records[2];
  readonly routes: Records[3];
}) {
  const offers = new IllustrationOfferService(new OfferRepository(given.db));
  return {
    offers,
    records: new IllustrationRecordsService(
      new IllustrationRepository(given.db, given.clock),
      given.operations,
      given.imageJobs,
      given.routes,
      offers,
    ),
  };
}

/** What answers the image job of an illustration, with what a story answers to it. */
export function createIllustrationJobConsumer(given: {
  readonly db: Db;
  readonly clock: () => Date;
  readonly story: IllustratedStory;
  readonly describer: PassageDescriber;
}): ImageJobConsumer {
  return new IllustrationJobService(
    new IllustrationRepository(given.db, given.clock),
    given.story,
    given.describer,
    new IllustrationOfferService(new OfferRepository(given.db)),
  );
}
