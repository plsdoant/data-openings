/* The leaves, as path data. Each blade starts at 0,0 (where it meets its twig)
   and runs along +x. To swap in hand-drawn leaves, trace them at this size and
   replace the entries; nothing else needs to change.

     blade   the outline, printed in the key colour (and once more, offset, in
             the flat colour underneath)
     light   cuts through to the page: the midrib
     flat    cuts and turned-over parts that show the flat colour             */

export interface LeafShape {
  blade: string;
  light: string;
  flat: string;
  /** Set when the blade itself is printed in colour: all of its dark parts. */
  ink?: string;
  /** Tip distance, used to keep leaves clear of the text. */
  length: number;
}

const LEAVES: LeafShape[] = [
  // broad, seen face on
  {
    length: 53,
    blade:
      "M0 0L3.6 -3.4L10 -6.5L18.4 -7.7L28 -6.1L38.6 -3L53 1.7L42 3.5L31 5.4L19.5 7.1L9.4 5.8L3 2.5Z",
    light: "M2.4 -.1L14 -.6L47 1.3L14 1Z",
    flat: "M8.4 1.9L13 3.4L18.4 5.4L12.6 4.7ZM16.6 2L22 3.2L29 4.5L21.6 4.6ZM25.8 2L31 2.6L38 3.4L31 3.9ZM14 -2.1L19.6 -4.4L25.6 -5L20 -3.2Z",
  },
  // long, tip sagging
  {
    length: 60,
    blade:
      "M0 0L4.2 -3.6L12 -6L24 -5.9L36.4 -3.2L48 1.9L60 9.4L47.4 7L35.8 5.2L22.6 6.2L10.8 5L3.2 2.2Z",
    light: "M2.6 0L17 -.8L37 1.3L54.6 7L36.4 2.8L17 .9Z",
    flat: "M9.6 1.9L15.4 2.8L21 4.6L14.6 4.1ZM19.4 1.9L25.6 2.5L32 4.1L25 4ZM30.6 2.6L36 3.4L43 5.6L35.6 4.5Z",
  },
  // arched over, back showing at the far end
  {
    length: 55,
    blade:
      "M0 0L4 -4.6L12.4 -8.8L23 -10L34 -7.4L44.6 -1.4L55 7.8L44 4L33.4 .4L22 -.9L11.4 1.3L3.8 1.9Z",
    light: "M2.6 -.8L12 -4.4L24 -5.5L36 -2.7L49 4L35.4 -1.5L23.6 -4L12.6 -2.9Z",
    flat: "M10 -1.4L16 -2.5L22.6 -2.2L16 -1.2ZM21 -2.4L27.4 -2L34.6 -.3L27 -.8ZM34 -.9L40 .8L46.6 4L39.4 1.9Z",
  },
  // pointing towards you, so it looks short
  {
    length: 34,
    blade:
      "M0 0L3 -5L9.6 -8.2L18 -7.4L26 -3.4L34 4.6L25 5.7L15.4 7.9L6.4 6.4L1.8 3Z",
    light: "M2 .2L11.4 -.9L29.4 3.4L11.6 .9Z",
    flat: "M7 2.4L11 4L15 6.2L9.8 5.2ZM14.6 2.2L18.6 3.2L23.4 4.9L18 4.7ZM11 -3L16 -5.4L20.6 -4.8L16.4 -3.8Z",
  },
  // almost edge on, underside turned out
  {
    length: 58,
    blade:
      "M0 0L6 -2.7L17 -4.6L31 -4.1L45 -1.2L58 3.9L45.4 2.9L32 1.9L15 2.1L4 1.4Z",
    light: "M3.4 -.4L18 -1.3L48 1.3L18 0Z",
    flat: "M7.4 1.2L18.6 1.5L31 1.3L46.6 2.2L35 5L21.6 5.6L12.4 4Z",
  },
  // a small nick in the upper edge
  {
    length: 50,
    blade:
      "M0 0L3.8 -3.8L10.6 -6.7L17.6 -7.3L21.8 -6.1L24.6 -6.4L33 -4.4L41 -1.2L50 3.8L40.6 4.5L30 6.2L18.4 7L8.4 5.4L2.8 2.4Z",
    light: "M2.6 0L13 -.7L44.6 3L13 1Z",
    flat: "M8.8 2L13.4 3.4L18.6 5.3L12.8 4.7ZM18.2 2.2L23.4 3.4L29.4 4.7L22.8 4.6ZM27.6 2.5L32.6 3.2L38.6 4L32.2 4.3Z",
  },
  // twisted halfway: face, then back
  {
    length: 56,
    blade:
      "M0 0L4 -3.2L11.6 -5.7L20 -5.4L28.6 -3L37 -2.9L46.4 .4L56 6L45.4 5.6L36.6 4.6L28 2.8L18.6 5.6L9.6 5L3 2.2Z",
    light: "M2.6 0L12.6 -.6L27 -.2L12.6 .9Z",
    flat: "M30.4 .2L37.4 -1.2L45.4 1.4L51.6 4.4L44 3.9L36.6 3ZM9 1.8L14 2.6L18.6 4L13 3.9Z",
  },
  // slender, slightly lifted
  {
    length: 48,
    blade:
      "M0 0L4 -2.9L11 -5.6L20 -6.6L30 -5.7L39.6 -4L48 -3.4L39 -.6L29 2.5L18.4 4.4L8.6 4L2.8 1.9Z",
    light: "M2.4 -.2L13 -1L43 -2.8L13 .5Z",
    flat: "M9 1.2L14.4 1.8L19.4 2.9L13.4 2.9ZM17.8 .7L23.6 .8L28.8 1.3L23 1.9ZM26.4 -.4L32 -.7L37.4 -.6L31.6 .5Z",
  },
];

/** Older leaves: narrower, hooked and split as they dry. */
const DRY: LeafShape[] = [
  {
    length: 50,
    blade:
      "M0 0L4 -3L12 -5.2L22.6 -5L33 -1.7L42 4.4L47.4 11.6L50 19L43.6 12.6L36.4 7.2L27 4.2L16.6 4.5L7.4 3.9L2.4 1.8Z",
    light: "M2.4 0L15 -1L30 1L41 7.2L29 2.6L15 .7Z",
    flat: "M8 1.5L14 1.9L20 3L13.4 3ZM18.6 1.4L25 2.1L31.6 4.4L24.6 3.4ZM31.4 3.6L36.6 6.1L41.6 10L35.4 7Z",
  },
  {
    length: 54,
    blade:
      "M0 0L5 -2.7L14 -4.7L26 -3.9L38 -.4L54 6.2L40.6 3.9L33 3.1L44.4 9.6L30.6 5.4L18.4 4.6L8 3.8L2.8 1.7Z",
    light: "M2.8 0L16 -.9L43 3L16 .7Z",
    flat: "M8.6 1.5L14.6 1.8L20.8 2.9L14 2.9ZM20 1.6L26.4 2L33 3.1L26 3.2Z",
  },
  {
    length: 45,
    blade:
      "M0 0L3.6 -4L11 -6.6L20 -6L28.6 -2L36 4.4L45 13.8L34.4 8.6L26.6 5.9L16.6 1.8L8.4 2.4L2.8 2Z",
    light: "M2.6 -.6L13 -2.8L25 .4L38.6 9L24 2.5L13 -1.1Z",
    flat: "M8 .2L14 -.2L20 1.5L14 1ZM21.8 1.9L27 4L33 7L26.4 4.9Z",
  },
];

/** New since the last visit: open and still soft, so mostly colour, with the
    dark only along the lower edge and in a few veins. */
const FRESH: LeafShape[] = [
  {
    length: 54,
    blade:
      "M0 0L4 -4.4L11 -8L20 -9.2L30.4 -7.4L41 -3.7L54 1.6L43 4L31.6 6.4L20 8L9.6 6.7L3 3Z",
    light: "M2.6 0L15 -.7L47.6 1.3L15 1.1Z",
    flat: "",
    ink: "M3 2.6L9.6 6.9L20 8.4L31.6 6.7L43 4.2L54 1.6L42 2.7L31 4.4L20.4 5.7L10.4 4.7ZM.4 -.6L4 -4.8L11 -8.5L20 -9.7L11.4 -7.3L4.6 -3.8ZM25 -8.8L41 -4.2L54 1.4L40.6 -3ZM9 -2.4L15.4 -5.2L21 -6.2L15.6 -4.2ZM20.4 -2L27.4 -4.6L33 -5L27.4 -3.4ZM14 2.8L20 3.6L25.6 3.2L20 4.6Z",
  },
  {
    length: 58,
    blade:
      "M0 0L4.6 -4.8L12.8 -8.2L24 -8.4L36 -5.2L47.4 -.2L58 7.2L46.4 6.3L35 5.6L22.4 7.6L10.6 6.3L3.2 2.9Z",
    light: "M2.6 0L17 -1L38 1L53 5.6L37 2.4L17 .9Z",
    flat: "",
    ink: "M3.2 2.5L10.6 6.6L22.4 8L35 5.9L46.4 6.6L58 7.2L46 4.7L34.6 3.7L22.4 5.2L11.4 4.2ZM.4 -.6L4.6 -5.2L12.8 -8.7L24 -8.9L13 -7.4L5.2 -4.1ZM30 -7.4L47.4 -.7L58 7L46.6 .7ZM10 -2.8L16.6 -5.4L23 -5.8L17 -4.2ZM24 -2.6L31 -3.6L37 -2.6L31 -2.4Z",
  },
  {
    length: 47,
    blade:
      "M0 0L3.4 -5L10 -9L18.6 -9.6L28 -6.8L37.4 -2.2L47 4.6L37 5.6L27 7.7L16.4 8.4L7.4 6.6L2.2 3.1Z",
    light: "M2.2 .1L13 -.9L41 3.5L13.4 1Z",
    flat: "",
    ink: "M2.2 2.7L7.4 6.9L16.4 8.8L27 8L37 5.9L47 4.6L36.6 4.1L26.6 5.4L16.8 6L8.2 4.7ZM.3 -.7L3.4 -5.5L10 -9.5L18.6 -10.1L10.6 -8.2L4.2 -4.3ZM23.6 -8.8L37.4 -2.8L47 4.4L36.8 -1.4ZM8 -3L13.4 -6L18.8 -6.8L14 -4.8Z",
  },
  {
    length: 52,
    blade:
      "M0 0L4.2 -3.7L11.4 -7.2L21 -8.8L32 -8L42.4 -6L52 -5.4L42 -1.6L31 2.4L19.4 5.4L9 5.3L2.8 2.5Z",
    light: "M2.4 -.2L14 -1.2L46 -4.6L14 .4Z",
    flat: "",
    ink: "M2.8 2.2L9 5.6L19.4 5.8L31 2.7L42 -1.3L52 -5.4L41 -3L30 .4L19.4 3L9.8 3.3ZM.4 -.5L4.2 -4.1L11.4 -7.7L21 -9.3L11.8 -6.5L4.8 -3.1ZM27 -9L42.4 -6.5L52 -5.6L42 -5.3ZM10 -3L16 -5.4L22 -6.4L17 -4.4Z",
  },
];

export const LEAF_SETS = { leaf: LEAVES, dry: DRY, fresh: FRESH } as const;
export type LeafKind = keyof typeof LEAF_SETS;
