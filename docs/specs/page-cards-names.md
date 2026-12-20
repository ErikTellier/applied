# Page cards: the name first, and three faults put right

## Status

Built (2026-12-20), approved the same day. Design chosen the same day: A, "The name first", with the count of B
(design canvas "Page cards, redesigned").

## Depends on

- `page-cards-tile.md`: the card as a brick, its tile and its colours. This spec replaces its tile's layout
  (item 2) and adds a row to its table of page types (item 3); all else stays.
- `variables-and-prefabs.md`, item 1: what a click and a double click take in frames.
- `formulas-for-people.md`, item 47: a double click on a box's title or on its content.

## Objective

A board full of cards is read by their names. Today the name shrinks with the card and goes out at about a
third of the zoom, which is what the gallery opens at in a small window; and every page says "Whiteboard", a
variables page too. The name becomes the card's largest text and stays readable as long as there is room for
it. Two faults of the double click found on the gallery are put right with it.

## Use cases

1. **The gallery in a small window.** Welcome opens at 41 %: every card's name is read. At 25 %, still.
2. **Telling pages apart.** "Numbers" has a table as its icon and says "Variables · 24 values"; "The airframe"
   says "Whiteboard · 212 objects".
3. **A button in a phone's screen.** It lies in a row, which lies in the screen. One double click selects the
   button; the person drags it.
4. **A value changed.** A double click on "12 m", under its title "Span", opens the 12.

## Key functionality

### The card

1. **At full size,** the name is at the top left, 25 high and semibold, on two lines at most. At the bottom
   left are the type's icon (18) and one line: the type and what the page holds (13).
2. **The name stops shrinking.** It follows the zoom down to 11.5 px on the screen and keeps that size below,
   wrapping on two lines, then 10 px on the smallest cards. What does not fit is cut with "…", never in the middle of a letter.
3. **The rest gives way to it,** in this order as the card gets smaller on the screen: the line at the bottom,
   its icon, then the margins. Under about 40 × 14 px on the screen the name goes too, and the card is its colour.
4. **The type is the page's own:** a whiteboard or a variables page, each with the icon it has in the page tree.
5. **What the page holds:** "1 object", "212 objects", "24 values"; the type alone for an empty page. Only
   the page's own objects are counted, not those of the pages it leads to. The count follows the page as it is saved.
6. **The colours stay:** the card's fill, or the page's own background, with a text that reads on it.
7. **Renaming** writes over the name where it now is. A double click elsewhere on the card opens the page.

### The double click

8. **One double click reaches the object under the pointer,** however many frames hold it; a press then drags
   it. The next double click opens its text. This changes `variables-and-prefabs.md`, item 1, which went in one
   frame at a time. To stop at a frame in between: Enter goes in one level, Shift+Enter comes out, and the menu
   has "Select layer". A click alone still takes the outer object.
9. **A double click on a value opens the value,** and on a title the title, by the lines as they are drawn: a
   text at the top or the bottom of its box, a title on two lines, a turned box.

## Technical requirements and design

- **`card-tile.ts`** gives the layout from the card's size **on the screen**, not only on the board: which
  parts show, and the name's size and lines. It stays without PixiJS, so it is unit tested.
- **`board-portals.ts`** keeps the texts' size constant on the screen once at their floor: laid out again at
  steps of the zoom and never per frame. Texts are drawn at the screen's resolution or more, without the 1/8
  floor suspected of cutting letters today.
- **The count:** the description has one per card, with every level below; it gains the page's own. A
  variables page counts its lines, which the page already has.
- **The double click:** `selection.ts` enters the frame that holds the object met. `block-layer.tsx` reads the
  title's place from the text's drawn lines: today it supposes that they stand in the box's middle, unwrapped.
- **Performance:** nothing is allocated per frame; the page and portal scenarios of the bench are no slower.

## Acceptance criteria

1. On the gallery's Welcome, every card shows its name, whole or cut with "…", at 41 % and at 25 %.
2. No name is under 10 px on the screen, or cut in the middle of a letter, at any zoom.
3. A variables page's card has the table icon and "Variables"; counts are right after an object is added.
4. One double click, then a drag, moves an object held by two frames, in a prefab's copy too.
5. A double click on a value's line opens the value, and on its title the title, for each vertical alignment.
6. `pnpm check:full` passes, and `pnpm bench:merge` shows no slowdown.

## Out of scope

- A picture of the page in the card (option C).
- A card's size when it is made, and icons chosen per page.

## Open questions

None. Proposed here and worth a look: item 8, one double click instead of one per frame.

## Validation

- Unit: the layout at each step of the size, the cutting of the name, the types' table, what a double click takes
  two frames deep, the title's place by alignment.
- E2E: names at two zooms, a variables page's card, a nested object dragged after one double click, a value
  opened by a double click.
- In the app: the gallery at 100 %, 41 % and 25 %, on light and dark pages.

## As built

- **The last letters lost came from the font.** At the first display a name was measured before Inter had
  arrived, in a narrower font, and PixiJS keeps a measure for good: "The idea" was "The ide" at every zoom. The names
  now wait for their font.
- **The zoom goes by steps,** eight to a doubling: a card is laid out again at a step, and only drawn larger until the
  next. At its least size a name is so between 11.5 and 12.5 px, or 10 and 11 on a low card.
- **A name on two lines in a low card** (under 126 high) takes all its parts a little smaller, so as to keep
  some room over the icon.
- **Renaming by a double click** is on the name's words alone, and only while they are at their own size: at the
  least size the name takes most of its card, and a double click there opens the page.
- **The count** is of the boxes, texts, pictures and drawings as last baked, a few seconds after a change; the arrows are
  not counted.
- **The first script** had grown by 1 kB with the cards, past what the bench allows. The project menu's lines
  (`project-menu-list.tsx`), the palette's commands (`command-list.tsx`) and the tile of a page being dragged
  (`card-drop.tsx`) now come once the board is shown: it is 1 kB lighter than before this work.
