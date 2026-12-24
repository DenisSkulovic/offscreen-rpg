/** The way past a layout's header, to the element with the id `content` around its page (WEB-67). */
export function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only focus:not-sr-only focus:absolute focus:inset-s-2 focus:top-2 focus:bg-background focus:px-4 focus:py-2 focus:underline"
    >
      Skip to content
    </a>
  );
}
