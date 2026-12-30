/**
 * SP-418: the paragraphs of a passage, as the page draws them and as the place of an offered picture
 * counts them. Blank lines separate them; a single line break belongs to its paragraph.
 */
export const paragraphsOf = (text: string): string[] =>
  text.split(/\r?\n(?:[^\S\n]*\n)+/).filter((paragraph) => paragraph !== '');
