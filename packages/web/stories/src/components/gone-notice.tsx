const takeFocus = (notice: HTMLParagraphElement | null) => {
  notice?.focus();
};

/**
 * What was looked into is gone (STW-68). It takes the focus, because what it replaces may have
 * held it: the button of a further page, for one.
 */
export function GoneNotice({ text }: { text: string }) {
  return (
    <p ref={takeFocus} role="status" tabIndex={-1}>
      {text}
    </p>
  );
}
