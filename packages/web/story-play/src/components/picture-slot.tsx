'use client';

import {
  ActionButton,
  Alert,
  AlertTitle,
  Button,
} from '@offscreen/design-system';
import type { Passage } from '@offscreen/story-play/schemas';
import { type RefObject, useRef, useState } from 'react';
import { useFocusHandover } from '../hooks/use-focus-handover';
import {
  type IllustrationRequest,
  useIllustrationRequest,
} from '../hooks/use-illustration-request';
import { offerImagePath } from '../illustration-requests';
import { illustrationFailureText } from '../story-text';

type Picture = NonNullable<Passage['pictures']>[number];

export interface PictureAsking {
  storyId: string;
  ownerTag: string;
  /** Nothing paid can be started from this page now (SPW-10). */
  disabled: boolean;
}

interface PictureSlotProps extends PictureAsking {
  passage: number;
  picture: Picture;
  /** The story no longer gives it. */
  isGone: boolean;
}

/**
 * The place of one offered picture in the text: a quiet line, or the frame that a press opened
 * there. A picture that was already asked for when it first stood on the screen has its frame from
 * the start; nothing but a press opens one later, so the text does not move by itself (SPW-118,
 * SPW-120, SPW-121).
 */
export function PictureSlot(props: PictureSlotProps) {
  const { storyId, ownerTag, passage, picture, isGone, disabled } = props;
  const [isOpen, setIsOpen] = useState(() => picture.state !== 'offered');
  const placeRef = useRef<HTMLDivElement>(null);
  const request = useIllustrationRequest({
    ownerTag,
    storyId,
    passage,
    offer: offerOf(picture),
  });
  const isOffered = picture.state === 'offered';
  if (!isOpen && (isGone || (isOffered && !picture.canAsk))) {
    return null;
  }
  const title = picture.title ?? `Picture ${String(picture.number)}`;
  // One element for the line and the frame, so that the focus of the pressed line has where to go.
  return (
    <div
      ref={placeRef}
      tabIndex={-1}
      data-scenery
      {...(isOpen && {
        role: 'group',
        'aria-label': title,
        'data-shape': picture.shape,
        className: `relative flex w-full flex-col items-center justify-center gap-2 rounded-lg border p-4 text-center ${SHAPES[picture.shape]}`,
      })}
    >
      {isOpen ? (
        <Frame {...props} title={title} request={request} placeRef={placeRef} />
      ) : (
        <Line
          title={title}
          state={picture.state}
          disabled={isOffered && disabled}
          placeRef={placeRef}
          onPress={() => {
            setIsOpen(true);
            if (isOffered) {
              request.ask();
            }
          }}
        />
      )}
    </div>
  );
}

/** A request names the latest attempt that was seen, or none (SP-420). */
const offerOf = (picture: Picture) => ({
  number: picture.number,
  lastAttempt: ('attempt' in picture ? picture.attempt : undefined) ?? null,
});

const SHAPES = {
  landscape: 'aspect-4/3',
  portrait: 'mx-auto max-w-sm aspect-3/4',
  square: 'mx-auto max-w-md aspect-square',
};

/** What a line says of a picture that was asked for elsewhere (SPW-121). */
const LINE_STATES = {
  pending: 'being drawn',
  shown: 'ready',
  failed: 'failed',
};

function Line({
  title,
  state,
  disabled,
  placeRef,
  onPress,
}: {
  title: string;
  state: Picture['state'];
  disabled: boolean;
  placeRef: RefObject<HTMLDivElement | null>;
  onPress: () => void;
}) {
  const buttonRef = useFocusHandover<HTMLButtonElement>(placeRef);
  return (
    <Button
      ref={buttonRef}
      variant="ghost"
      size="choice"
      disabled={disabled}
      onClick={onPress}
    >
      <span dir="auto">{title}</span>{' '}
      {/* Every state has its room from the start, so the line keeps its height. */}
      <span className="grid text-muted-foreground">
        {Object.entries(LINE_STATES).map(([name, words]) => (
          <span
            key={name}
            aria-hidden={name !== state}
            className={`col-start-1 row-start-1 ${name === state ? '' : 'invisible'}`}
          >
            {words}
          </span>
        ))}
      </span>
    </Button>
  );
}

type FrameProps = PictureSlotProps & {
  title: string;
  request: IllustrationRequest;
  placeRef: RefObject<HTMLDivElement | null>;
};

/** What becomes of a picture; none of it is announced as a story event (SPW-119). */
function Frame(props: FrameProps) {
  const { picture, isGone, title, placeRef } = props;
  if (isGone) {
    return <p>This picture is unavailable.</p>;
  }
  if (picture.state === 'shown') {
    return <Drawing {...props} />;
  }
  return (
    <>
      <p dir="auto" className="font-medium">
        {title}
      </p>
      {picture.state === 'pending' && (
        <p className="text-sm text-muted-foreground">
          Being drawn. Asked for {ago(picture.askedMsAgo)}.
        </p>
      )}
      {picture.state === 'failed' && <p>This picture could not be drawn.</p>}
      <Asking {...props} placeRef={placeRef} />
    </>
  );
}

function ago(milliseconds: number): string {
  const minutes = Math.floor(milliseconds / 60_000);
  if (minutes === 0) {
    return 'less than a minute ago';
  }
  return minutes === 1 ? '1 minute ago' : `${String(minutes)} minutes ago`;
}

/** The control to ask, where the story says so, and what became of a press (SPW-122, SPW-123). */
function Asking({ picture, disabled, request, placeRef }: FrameProps) {
  const failure =
    request.error &&
    illustrationFailureText(request.error, 'order the same picture');
  if (picture.state !== 'pending' && picture.canAsk) {
    return (
      <AskButton
        status={request.status}
        failure={failure}
        disabled={disabled}
        onClick={request.ask}
        placeRef={placeRef}
      >
        {picture.state === 'failed' || failure
          ? 'Ask again'
          : 'Ask for the picture'}
      </AskButton>
    );
  }
  return (
    failure && (
      <Alert role="alert" variant="destructive">
        <AlertTitle>{failure}</AlertTitle>
      </Alert>
    )
  );
}

function AskButton({
  status,
  failure,
  disabled,
  onClick,
  placeRef,
  children,
}: {
  status: IllustrationRequest['status'];
  failure: string | null;
  disabled: boolean;
  onClick: () => void;
  placeRef: RefObject<HTMLDivElement | null>;
  children: string;
}) {
  const buttonRef = useFocusHandover<HTMLButtonElement>(placeRef);
  return (
    <ActionButton
      ref={buttonRef}
      status={status}
      pendingLabel="Sending your request."
      failure={failure}
      variant="outline"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </ActionButton>
  );
}

/** The drawn picture; one that cannot be loaded is loaded again, which orders nothing (SPW-124). */
function Drawing({
  storyId,
  ownerTag,
  passage,
  picture,
  placeRef,
}: FrameProps) {
  const [isBroken, setIsBroken] = useState(false);
  if (isBroken) {
    return (
      <>
        <p>The picture could not be loaded.</p>
        <LoadAgain
          placeRef={placeRef}
          onClick={() => {
            setIsBroken(false);
          }}
        />
      </>
    );
  }
  return (
    <img
      src={offerImagePath(ownerTag, storyId, passage, picture.number)}
      alt={picture.description ?? `Illustration of passage ${String(passage)}`}
      loading="lazy"
      className="absolute inset-0 size-full rounded-lg object-contain"
      onError={() => {
        setIsBroken(true);
      }}
    />
  );
}

function LoadAgain({
  placeRef,
  onClick,
}: {
  placeRef: RefObject<HTMLDivElement | null>;
  onClick: () => void;
}) {
  const buttonRef = useFocusHandover<HTMLButtonElement>(placeRef);
  return (
    <Button ref={buttonRef} variant="outline" size="touch" onClick={onClick}>
      Load it again
    </Button>
  );
}
