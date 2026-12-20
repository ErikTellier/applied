# Simplified and advanced: one switch, a Figma-like tree, layers

- **Status:** Approved (2026-12-16), with the recommended answers to the open questions. Both steps,
  the panels and the layers, are built (see As built).
- **Depends on:** the shell (`whiteboard-shell.md`), the tree (`page-tree.md`,
  `page-tree-nesting.md`, `page-tree-sections.md`, `page-tree-figma.md`), the inspector
  (`inspector-figma.md`), the real containers and the clips (`layouts-without-limits.md`, steps 2 and
  3), the lock (`lock.md`), the agents' tools (`mcp-visual-settings.md`). All built.
- **Place in the plan:** the first of three, asked on 2026-12-16 to "push the Figma-like tools
  further": this one, then the settings the inspector lacks, then linked variables and prefabs.
- **Design:** https://claude.ai/artifact/6ZxcAhJ96A8AKeVg6JL8TZ, three artboards: the app (its switch
  and its search work), the tree's states, the inspectors side by side.

## Objective

The inspector now sets nearly everything a layout needs, which is too much for someone who draws three
boxes. And a screen of 300 objects, one over the other, has no list of what it holds: an object behind
another is hard to reach, and none can be hidden or given a name.

The app gets two modes, one switch for both panels. **Simplified**, the one it starts in, shows the
pages and the settings changed all the time. **Advanced** shows every setting, and the **layers** of the
page. The tree's header and its search are laid out as Figma's, and the two panels become a pair: each
takes the window's whole height, the top bar between them.

## Use cases

1. **A quick diagram:** the user draws a box, picks a yellow among the swatches, rounds its corners. No
   number is typed, nothing else is on the panel.
2. **A mock-up:** one press on the switch. Width, angle, shadow and font are there, and the page's
   objects are listed under the pages.
3. **An object under others:** the user presses its row in the layers: it is selected on the board, and
   the view goes to it if it was out of sight.
4. **Working behind a panel:** its eye is pressed, the panel is gone from the board; pressed again, it is
   back at the same place.
5. **Finding something:** the user presses the magnifier, types "arrow": the pages, then what the page
   shown holds, then what the others hold. Enter goes to the first.
6. **An agent** names what it draws ("Header", "Price"), and the person finds those names in the layers.
7. **Opened by someone in Simplified,** a box whose shadow was set in Advanced keeps it, and the panel says
   that an advanced setting is in use.

## Key functionality

### The two modes

1. **One switch for the whole app:** the inspector and the tree change together. A button of the
   inspector's header (two sliders), blue in Advanced, and Ctrl+Shift+A. Ctrl+K has it too.
2. **Simplified the first time,** then the last mode chosen, remembered by the app on this computer. It is
   never part of the project: a project opened elsewhere follows that app's mode.
3. **A mode hides settings, it never changes an object.** Every key, gesture and menu works in both.
4. **What Simplified shows:**

   | Selected          | Simplified                                                                                          |
   | ----------------- | --------------------------------------------------------------------------------------------------- |
   | A box             | Shape, corners (four icons, a rectangle only); fill; stroke and its style; text                     |
   | A note            | Its colours; text                                                                                   |
   | A text            | Text                                                                                                |
   | A frame           | Layout mode, gap, padding (and a grid's columns, a graph's direction); corners; fill; stroke, style |
   | An arrow          | Path, ends, stroke and its style, thin or thick                                                     |
   | A picture         | Stroke, original proportions                                                                        |
   | An icon           | Colour, Replace                                                                                     |
   | A page card       | Open page, fill                                                                                     |
   | A pencil's stroke | Kind, colour, width                                                                                 |
   | Several kinds     | Align and distribute, then what they share of the above                                             |
   | Nothing           | The page: folder, dates, background, grid                                                           |

   **Text** is the style, the size, the alignment, the lines' style where it is shown today, and the
   colour. **Arrange** (order, group, lock, move to a page, delete) ends the panel in both modes.

5. **Colours in Simplified are swatches:** one press sets one. The page's own colours first, then the
   theme's, six at most, then a "+" that opens today's picker. A colour that is none of them is shown
   first, as the one chosen.
6. **Advanced is today's inspector,** section by section. No setting moves nor goes.
7. **The last line of Simplified** opens Advanced. It reads "Advanced settings", or "2 advanced settings
   in use" when the selection has values set that the panel does not show: an angle, an opacity, a
   shadow, a font or a weight, a line height, a size that fills or hugs, a least or a largest size,
   a padding by side, a wrap, a distribution, a clip, an absolute position, a picture as a fill.

### The two panels

8. **The same height:** the tree and the inspector go from the top to the bottom of the window. The top
   bar is over the board only. The three headers are 52 px high, so one line crosses the window.
9. **The inspector's header:** the button that hides the panel (Ctrl+I) and the switch at its left, on the
   board's side as the tree's own button is (moved there on 2026-12-17), then, against the
   window's edge, the name of what is selected, its kind with its icon under it. A picture's Download goes to its File section.
10. **The tree's header:** the project's name with its menu; under it the saving's state, which leaves the
    foot of the tree; the button that hides the tree (Ctrl+Shift+\\).
11. **A panel hidden leaves its button in the top bar,** at the end it was on. While the panel is shown the
    bar does not have it. The switch is in the inspector
    alone: hidden with it (changed on 2026-12-17), it stays reached by Ctrl+Shift+A.
12. **Insert** takes the inspector's place as today, at its full height, with the same header's height.

### The tree

13. **"Pages"** is a title, with the magnifier and "+" at its right. "+" opens today's New page menu.
14. **Folders are rows as the others:** the swatch of their colour, their name, the chevron at the right. No
    more line between two folders. The count of pages shows while a folder is folded.
15. All the rest of the tree is kept: a click, the keys, the drags, the menus, the pinned rows.

### The search

16. **In place:** the magnifier, or Ctrl+F, puts a field where the title was, and the results where the
    pages were. The tree is shown if it was hidden. Escape, or the cross, gives back the tree as it was.
17. **What it finds,** as one types, upper and lower case and accents alike: pages by title; on the page
    shown, then on the others, objects by their name or their text, and arrows by their name or label.
    Twenty a group, with a line that says there are more. The letters found are marked; under each, its
    page, or its frame on the page shown.
18. **Up and Down, then Enter,** or a press: the page is opened, the object selected and brought in view.
    The results stay, so the next one is a press away.
19. **Ctrl+K does not change:** pages, texts and commands.

### The layers, in Advanced

20. **A "Layers" section under the pages,** in the same column. The edge between the two is dragged, and its
    place remembered. Each scrolls by itself.
21. **A row** is an icon (the object's kind, a frame's layout), and a name: the one given, else the first
    line of its text, else its kind ("Rectangle"). A frame's name is its title, as on the board.
22. **The order is the board's, the front first.** Under a frame that lays out its children, theirs is
    the order they are read in: the first one first.
23. **A frame unfolds** what it holds; a group, its members. All are folded when a page opens. What is
    selected on the board is shown: its frames unfold, its row comes in view.
24. **Arrows** are gathered in one row, "Arrows" and their count, first of their page or of the frame that
    holds both their ends, folded. One alone is its own row.
25. **The selection is one:** a press selects on the board, Shift takes the rows between, Ctrl one more.
    A row under the pointer outlines its object on the board. A double press on a row's icon brings
    the object in view.
26. **Names:** a double press on the name, or F2. Enter keeps it, Escape does not. An empty name gives back
    the text. For a frame it is its title that changes.
27. **Hide:** the eye, under the pointer, or Ctrl+Shift+H for the selection.
    - A hidden object is not drawn, nor met by a press, a marquee, Select all, the guides or the arrows'
      paths. A hidden frame hides all it holds, at any depth.
    - In a layout it leaves its slot, and takes it back when shown.
    - An arrow is hidden with either of its ends.
    - Its row stays, grey, the eye closed. Selected from there, it has a grey outline on the board.
    - With nothing selected, the inspector says "3 hidden objects" and offers "Show all", in both modes:
      nothing is lost for someone who never opens the layers.
28. **Lock:** the padlock, under the pointer, as Ctrl+Shift+L today. A row locked or hidden keeps its icon
    shown. A locked object can be renamed and hidden.
29. **Dragging rows:** between two rows, the object takes that place in the order; onto a frame, it goes in
    it. In a frame with a layout, it takes that slot; elsewhere it does not move on the board. Several
    rows selected go together. Each is one step to undo.
30. **The menu of a row** is the board's for the selection, with Rename and Hide.
31. **A page of 1 000 000 objects** lists as a small one does: only the rows in view are drawn, and only the
    blocks looked at are read.

### For the agents

32. `name` and `hidden` are fields of a brick and of an arrow in `edit_whiteboard` and `draw_diagram`.
    `read_whiteboard` gives them back. Their guidance asks for a name on what makes a screen.

## Technical requirements and design

### Data

- **`brick.name`** (TEXT, 200 characters at most, '' for none), **`brick.hidden`** (0 or 1), and the same
  on `arrow`, all NOT NULL with a default, and in the change tables. A frame's name stays its `text`, so it
  has one title: the server refuses a `name` on it.
- **Changes:** two optional fields, in the history, the clipboard and the copies.
- **The chunk stays at version 24.** The list after the large bricks has a byte of flags a brick: bit 3 says
  hidden, bit 4 says a name follows, written as the layouts' settings are. A chunk with neither is byte
  for byte today's. The arrows' snapshot becomes version 13, with a sparse list of the same two. Both
  languages, over shared fixtures.
- **The lock:** the server lets a locked object take a name or be hidden, as it lets it take an order.

### Drawing what is hidden

- A hidden brick's instance is put out of the clip space, as a brick drawn live is today: no branch a
  pixel, no buffer rebuilt.
- **What a hidden frame holds** is cut by the table of the clips (`clips.ts`): the frame has a slot whose
  outline holds no point. Hiding one writes one slot, whatever it holds. That slot counts at any depth,
  while only the four innermost clips do: a frame under a hidden one is given an empty outline too.
- `clips.rs` does the same for the preview, the thumbnails and the agents.
- `layouts.ts` and `agents/layout.rs` pass over the hidden children. The same cases in `layouts.json`.
- The hit test, the marquee, the snapping, the arrows' obstacles, "Fit all" and the bounds of a
  thumbnail leave the hidden out.

### The lists

- The page holds only the chunks in view, so the layers are read from the server:
  `GET /v1/pages/{id}/layers?in=<frame or group>&after=<cursor>`, 200 rows a block, in the order of item 22.
  A row has the id, the kind, the name or the first line of text, the order, the flags, and how many it
  holds.
- The rows read are then kept up by the page's own changes, at once, and read again when the board's
  description says another page or an agent wrote.
- Two indexes may be needed, on the bricks in no frame by order, and on those of a frame by order. They
  are added only if measured useful, and their cost on an edit measured as well.
- **`/v1/search`** takes `page`, looks in the names and the arrows as well, and answers in three groups.
  Without `page` it answers as today, for Ctrl+K.

### The front

- `ui/shell/mode.ts`: the mode and its storage. The inspector's panels read it, each section saying what it
  shows in which mode, so a setting added later has to say so.
- `ui/shell/layers.tsx`, `layers-rows.ts` (the rows, pure and unit tested) and `tree-search.tsx`. The layers
  are loaded on first use: the first JavaScript, past its bound already (401 kB), must not grow by more
  than 5 kB.
- `board-page.tsx`: the row of three columns. `top-bar.tsx`, `page-tree.tsx`, `inspector/index.tsx`: the
  headers.

### Performance

- The panels do not redraw during a drag on the board: the layers follow at the drop.
- The bench gains two scenarios at 1 000 000 bricks: the layers of a page scrolled from top to bottom, and
  a frame of 1 000 children hidden and shown at every frame.
- Aimed at: a block of layers in under 50 ms; a page opened as fast in Advanced as in Simplified, within the
  baseline's tolerance.

## Order

Two steps, each on its own branch, checked and merged before the next.

1. **The panels:** items 1 to 19. No change of the data, but the search reads the arrows' labels. The names
   join it in step 2.
2. **The layers:** items 20 to 32, the data, the drawing, the agents.

## Acceptance criteria

1. The seven use cases, in the running app.
2. At 1440 × 900 the three headers share one line, with each panel shown or hidden.
3. Every setting of today's inspector is in Advanced, and none is in Simplified but those of item 4.
4. Changing the mode changes no object and adds no step to undo.
5. A board made before gives the same pixels at three zooms.
6. An object hidden is in no pixel: the board, the preview from afar, the thumbnails, the cards.
7. The bench passes against its baseline, its two new scenarios with a median frame of 16.7 ms at most and
   under 1 % dropped.
8. Every control has a name for a screen reader and is reached by the keyboard: Up, Down, Left, Right and
   Enter in the layers as in the pages.
9. `pnpm check:full` passes.

## Out of scope

- The settings the inspector lacks (gradients, a border by side, several fills, blur…): the next spec.
- Linked variables and prefabs: the one after.
- Layers to draw over a board, as a sketchbook has: a subject of its own.
- A mode a project, a page or a person at a time; a panel made of chosen settings.
- Replacing a text from the search.

## Open questions

1. **Can a group be named?** It is a number on its members, with no row of its own to hold a name.
   Recommended: not here. Its row says "Group" and how many it holds; a frame is what has a title.
2. **An arrow with one end hidden:** hidden as well, or drawn to nothing? Recommended: hidden, as an arrow
   to nothing reads as a mistake.
3. **Ctrl+F leaves Ctrl+K's window for the tree's search.** Recommended: yes, as Figma. Ctrl+K still finds
   texts.
4. **The arrows gathered in one row.** The render showed a single arrow, listed by itself. A diagram has 40,
   which would push the objects out of sight. Recommended: gathered.

## Validation

- Unit tests in both languages on shared fixtures: the chunk, the arrows' snapshot, the layouts with a
  hidden child. On the front: the rows, the mode, what each panel shows, the advanced settings counted.
- Server tests: the migration, the layers' blocks and their cursor, the search's groups, a locked object
  named and hidden, each field of the agents.
- E2E: the switch and a reload; the search to an object of another page; hide, reload, show; a row dragged
  in a frame, undone.
- The gallery and Northline opened by the version before and by the new one, compared.
- In the running app: both modes for each kind of item 4, each panel hidden, a long list of layers.

## As built

### Step 1, the panels (2026-12-16)

Items 1 to 19, with these differences and additions:

- **The mode** is a store of its own (`ui/shell/mode.ts`), kept under `applied.mode` in the browser's
  storage. The sections read it where they are drawn: one set of panels, not two.
- **A box's kind is its shape's name** in the header ("Rectangle", "Cylinder") in place of "Shape".
- **A fill and a stroke** are taken away and given back by a "−" and a "+" in their section's title in
  Simplified, where Advanced has the "−" in the colour's row.
- **The search reads no name yet:** objects have none before step 2. It finds bricks by their text and
  arrows by their label. A rich text is listed as it reads, without its markers.
- **Where the keyboard goes** after a result: it stays in the field after Enter, for the next result; it goes
  to the board after a press.
- **Ctrl+K and Ctrl+F take the first letters typed.** The first time either opened, React kept an empty
  fallback for about 300 ms and the letters went to the board, as its tools' keys. What they open is now
  drawn at once (`ui/loaded.ts`): 42 and 20 ms measured in the development app, 326 ms before for Ctrl+F.
- **The old search box** (`ui/search-box.tsx`), no longer shown since the shell, is removed. What it
  shared is in `ui/found-text.tsx`.
- **Insert's margins** are given back: they were the inspector's, which lost them when it was redone, and
  the icons touched the panel's edge.
- The e2e suite runs in Advanced (`playwright.config.ts`); `board-modes.spec.ts` starts as a person does,
  in Simplified.

First JavaScript: 406.4 kB compressed, 404.9 before. The bench was not run: nothing of the drawing, the
loading or the saving of the board changed.

### Step 2, the layers (2026-12-16)

Items 20 to 32, with these differences and additions:

- **A block is read by its index** (`from`), not after a cursor: a list scrolled far jumps straight to its
  rows. `/layers/arrows` counts the arrows of each list, `/layers/path` says where an object is, for the
  row of what is selected on the board, and `/layers/hidden` gives the hidden of a page.
- **At most four blocks are asked at once,** for the lines in view. Scrolled fast, a page of a million
  asked for all it passed over, and its last rows came 2.3 s after the scroll stopped.
- **After a change** the rows shown follow the page's own objects at once (name, eye, padlock), and the
  lists are read again 200 ms after the save: a row dropped takes its new place then.
- **Arrows' rows are not dragged:** their place in the order is the stacking commands'.
- **A row dragged into or out of an unfolded group** joins or leaves it.
- **The height of the section** is also set by the keyboard, Up and Down on its edge. A double press gives
  back the first height.
- **A name typed then left by Escape was kept** when the field lost the keyboard as it closed. Fixed, for
  the pages as well.
- **The inspector's header** shows the name given, else the text.
- **The bench** looks for a brick to drag nearer the edges in its HTML texts' scenario: since a page opens
  whole, none lay in the part it looked in.

Measured at 1 000 000 bricks (`pnpm bench:quick`, 180 Hz display): the layers scrolled from top to bottom,
median 5.6 ms a frame, none dropped, the last rows there when the scroll stops; a block of 200 rows in
8 ms; a frame of 1 000 hidden and shown at every frame, median 5.6 ms, none dropped; a page opened in
353 ms in Advanced, 356 in Simplified. First JavaScript: 410 kB compressed, 406.4 before.

The bench's baseline gains these four figures alone. The figures worse than the baseline of version 1.0
(the first JavaScript, the bytes of a page, the bake of a chunk) were so before this step and are left for a
decision of their own.

### Drags in the desktop app (2026-12-17)

No row could be dragged in the desktop app, neither a page nor a layer, though both could in a browser,
where the tests run: on Windows, Tauri takes the window's drags for itself unless told otherwise
(`disable_drag_drop_handler`, `apps/desktop/src-tauri/src/main.rs`).
