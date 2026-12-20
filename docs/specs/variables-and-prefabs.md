# Variables, prefabs and playable screens: change it once, try it for true

- **Status:** Approved on 2026-12-17, with every recommended answer to the open questions. Built: the
  seven steps in parallel lanes, then their joins (links on prefabs, "change a variant", the pipette's
  variables, the copies' remarks), the gallery and the bench's faults. What differs is in "As built".
- **Depends on:** the layers (`layers-and-modes.md`), the looks (`inspector-looks.md`), the board's colours
  (`free-values.md`), the page's colours and text styles (`page-settings.md`), the containers
  (`layouts-without-limits.md`), Insert (`icon-sets.md`), the agents' tools (`mcp-visual-settings.md`). All
  built.
- **Place in the plan:** the last of three, asked on 2026-12-16 to "push the Figma-like tools further": the
  layers (built), the looks (built), **this one**. Its variables are what the formulas, the next subject,
  will read.
- **Seen elsewhere:** Brilliant, looked at on 2026-12-17 at the user's request. What is taken from it is
  marked (B).

## Objective

A screen drawn on a board repeats itself: forty buttons, six cards, one violet. Today each is a copy of its
own. Changing the violet or the button's corners means changing them all, and an agent that redraws ten
screens gets ten slightly different buttons.

This step gives a project two things that are kept in one place:

- a **variable**: a value with a name, which bricks point to;
- a **prefab**: a piece of a board with a name, placed as many times as wanted, each copy following it.

And it lets what is drawn be tried: a button leads to a screen, a list scrolls, so that an idea is shown by
using it. With versions to go back to and remarks on the elements, a POC is made, tried and discussed in
one place.

It also makes nested things easier to take by hand, without which a placed prefab would come apart at the
first click.

## Use cases

1. **A brand's colour changes:** "Brand" goes from violet to green in the project's variables. Every
   button, title and gradient that uses it turns green, on every page.
2. **A screen recoloured:** with the frame of a phone's screen selected, its nine colours are in the
   inspector. The person drags the orange to a red: the buttons, the icons and the gradient in it follow at
   once. With nothing selected, the same gesture does the whole page.
3. **A kit:** a person selects a card they drew and makes it a prefab. It is in Insert, under "Prefabs",
   with its picture. They click it, then click six times on the board.
4. **Each copy says its own thing:** in the six cards, the text and the picture are changed. The prefab's
   corners then go from 12 to 20: the six follow and keep their texts and pictures.
5. **A copy out of step:** one card was given a red border. The inspector says "1 change"; one button
   gives it back its prefab's border, another gives that red border to the prefab.
6. **A button's states:** one prefab "Button" has Kind (Primary, Quiet) and State (Rest, Off). A copy is
   switched by two lists in the inspector.
7. **A dark page:** a page is set to Dark: what uses the variables is drawn in their dark values.
8. **An ERP, a drone:** the prefab is a machine, a sensor, a table's card. Nothing here is about screens
   alone.
9. **An agent builds a kit first:** it makes the variables and six prefabs, then draws ten screens by
   placing them. The person changes one prefab and the ten screens follow.
10. **An order placed, for true:** in Play, a person presses "Book" on the first phone; the dates slide in,
    then the summary. They scroll the list under its header, open a sheet, and go back. They show it to
    someone, who tries it alone.
11. **A machine's menu:** a drone's remote control is five screens and their buttons. It is tried before
    anything is built.
12. **Before the redesign:** a version is saved, an agent redraws twenty screens, two of the old ones are
    taken back from it.
13. **A review:** ten remarks left on a screen are read and dealt with by an agent, each marked done.

## Key functionality

### Step 1: taking things by hand

1. **A click takes the outer object first (B).** On what a frame holds, a click selects the frame at the
   level the person is at; a double click goes one level in, and the next clicks stay at that level.
   (Since `page-cards-names.md`, item 8, a double click goes straight to the object under the pointer.)
   Ctrl and a click take the deepest at once. A click on the empty board goes back out.
   A frame that lies straight on the page is not itself taken by a click on what it holds: its children
   are, as today, so that a large frame used as a screen does not get in the way.
2. **Enter goes in, Shift+Enter goes out, Tab goes to the next** at the same level (B). On an object that
   holds nothing, Enter opens its text as today.
3. **Hovering shows what a click would take**, in its outline (B).
4. **The menu has "Select layer"** (B): what lies under the pointer, the front first.
5. **Alt and a drag copy** what is dragged (B). Suspending the snap, which Alt does today, goes to Ctrl.
6. **Alt over another object shows the distances** to it from what is selected (B).
7. **Copy and paste a look:** Ctrl+Alt+C, Ctrl+Alt+V (B): fills, stroke, corners, effects, text's style.
8. **Picking, counting, measuring:**
   - a **pipette** in the colour picker takes any colour seen in the window; on a linked object it takes the
     variable (B);
   - a number's field **counts** (B): `+50`, `-8`, `*2`, `/3`, `50%` of what it holds, or `24*3+8`. With
     several objects, each starts from its own value;
   - **rulers** along the top and the left, shown by Ctrl+Alt+R, off at first; a **guide** is dragged out of
     one, moves snap to it, and it is dragged back to take it away. Guides belong to the page.

### Step 2: variables

9. **A variable belongs to the project**, not to a page. It has a name and one of three kinds: a
   **colour**, a **number**, a **text style** (family, weight, size, line height, letter spacing). "/" in a
   name makes a group: "Brand/Main".
10. **Where they are:** a "Variables" panel opened from the project's menu and from the page's
    inspector, by group, with what each is used by (a count; a press selects them on the page).
11. **Linking:** every colour picker shows the variables first. The fields of width, height, corners, gap,
    padding, stroke's width and text's size have a small icon that opens the numbers. A linked field shows
    the variable's name in place of the value.
12. **Unlinking:** typing a value, or picking a colour that is no variable, cuts the link of that field
    alone. Deleting a variable leaves its last value on what used it.
13. **The pages' colours and text styles become variables**, in a group of the page's name. What is drawn
    on that page in exactly one of those colours or styles is linked to it, so that it follows from the
    first day. Nothing changes on screen.
14. **Two values, light and dark (B):** a colour may have a second value. A page is Light or Dark, in its
    inspector; all that is linked on it follows. A colour without a second value is the same in both.

#### The colours, always in sight

Today the page's "Colours" are a list to pick from: changing one changes nothing that is drawn.

15. **With nothing selected,** the inspector's "Colours" section shows the page's colours in two parts: its
    variables, with their names, then the **other colours used on the page**, found by themselves, the most
    used first. Each has its count.
16. **With something selected,** the same section shows the colours of the selection **and of all it
    holds**, at any depth: fills, gradients' stops, strokes, texts, icons, shadows and arrows (B). A frame
    selected gives the colours of its whole screen. Pictures and logos in their own colours are left out.
17. **Changing a colour there changes everything that uses it,** live while the picker is dragged, in one
    step to undo:
    - a **variable**: everywhere in the project, whether something is selected or not;
    - **another colour**: on the whole page with nothing selected, in the selection and what it holds
      otherwise.
18. **The other way too:** an object drawn, recoloured or deleted changes the list and its counts at once.
19. **From a colour's row:** show what uses it (selects it), make it a variable (what uses it is then
    linked), or put a variable in its place. Two colours given the same value become one row.
20. **Text styles work the same:** changing a style in its list changes every text linked to it.
21. **In both modes:** in Simplified the section shows the swatches alone; in Advanced, the names and counts.

### Step 3: prefabs

22. **Make one:** a selection, then "Make a prefab" (menu, or Ctrl+Alt+K). What is not a frame is put in
    one. The selection becomes its first **original**, where it stands, marked by a diamond in the layers.
23. **Place one:** the Insert panel gains the tab "Prefabs": cards with a picture and a name, by group, with
    the search. A click then clicks on the board, or a drag onto it, as icons are placed. Duplicating or
    pasting an original or a copy gives a copy.
24. **A copy follows its original:** any change to the original (a value, an object added, taken away or
    moved in the order) is made to every copy, on every page, as one step to undo.
25. **A copy keeps its own changes:** what is changed in a copy is kept, setting by setting: the text
    changed, the original's font still comes through. Its place, its name and its lock are always its own.
    Its size too, once it is resized.
26. **Within a copy, values change but not the contents:** text, icon, picture, colours, what is hidden and
    sizes. Adding, removing or reordering needs the original, or **Detach**, which makes it ordinary
    objects again.
27. **The inspector of a copy** starts with a "Prefab" section: its name, "3 changes", and the buttons Go
    to the original, Give back the original's values, Give my changes to the original, Detach. A changed
    field has a dot; a press on it gives back that one value.
28. **A prefab in a prefab** is allowed; one that would hold itself is refused.
29. **The original deleted:** its copies stay as they are, and become ordinary objects.

### Step 4: variants

30. **A prefab may have several variants**, described by one to three properties, each with its names:
    Kind (Primary, Quiet), State (Rest, Off). Each variant is an original of its own, side by side in one
    frame (B).
31. **A copy chooses** by one list a property in its Prefab section. Its own changes are kept when the
    object they are on has the same name in the new variant.

### Step 5: playing the screens

32. **A link:** any object may have one, in the "Link" section of its inspector: a press on it, or the
    mouse over it, then an action. On the board a linked object selected shows a line to where it goes,
    and the handle at its edge is dragged onto a screen to make one.
33. **The actions:** go to a screen (a frame, of this page or another), open a frame over this one, close
    it, go back, change a variant (a switch goes to On), open a page of the project. A screen may come at
    once, by a fade, or by a slide from a side, in 200 ms by default.
34. **Play, in Advanced alone** (Simplified is a plain whiteboard: no button, no key, no handle that links
    an object to a screen, no Link nor Scroll in the inspector, no Prefab section either, counted on the
    inspector's last line as an advanced setting in use, decided on 2026-12-18): the button beside the switch of the
    modes, or Ctrl+Alt+P. It starts from the screen selected, else
    from the page's first one, marked by a flag. The frame alone fills the window, at its size or fitted; a
    thin bar, hidden when the mouse rests, has Start again, Back, the size and Close. Escape closes it.
35. **Nothing is changed by playing:** the variants switched, the frames opened and the scrolls are
    forgotten when it closes. A press where there is no link shows, for a moment, where the links are.
36. **A link belongs to a prefab too:** its copies have it, and may give it another target.
37. **A frame that scrolls:** up and down, across, or both, in its Layout section, for a frame that clips.
    What passes its edge is reached in Play by the wheel, a drag or a finger, and on the board as today:
    with the frame selected, its inspector has a field for where its scroll starts.
38. **A child that stays:** "Fixed" keeps it in place while the rest scrolls (a header, a tab bar);
    "Sticky" lets it scroll until it meets the edge, then keeps it there.

### Step 6: versions

39. **Save a version:** from the project's menu, with a name ("Before the redesign"). It holds the whole
    project as it is: its pages, pictures, variables and prefabs.
40. **The list of versions** gives their name, day and size. One is opened to be looked at, without
    changing anything; from it, an object or a page is copied and pasted in today's project.
41. **Going back to one** first saves today's state as a version, so that nothing is lost, then puts the
    project as it was.
42. **An agent may save one** before a large change, and its guidance asks it to. It may not go back to one
    nor delete one.

### Step 7: remarks

43. **A remark on an element:** what it should do, or what is wrong with it ("opens the basket, disabled
    when empty"). Added from the menu or Ctrl+Alt+M, on an object, an arrow, or a place of the page.
44. **It is not a drawing:** a small round mark on its object, of one size at every zoom, that follows it,
    and goes with it when it is deleted or copied. A press opens its text. The marks are shown or hidden in
    one press, and are in no preview, thumbnail nor in Play.
45. **The list of the page's remarks** is in the page's inspector: a press goes to one; "Done" puts it away
    without deleting it.
46. **For a person and for an agent:** each says who wrote it. An agent reads them with the object they are
    on, answers under them and marks them done: a person leaves ten remarks on a screen, then asks the
    agent to go through them.

### For the agents

47. `set_variables`, `read_variables`; a colour or a number may be given as `"$Brand/Main"` wherever a value
    is taken today.
48. `make_prefab`, `list_prefabs`; `edit_whiteboard` and `draw_diagram` place one by
    `"prefab": "Button"`, with `"texts"`, `"hidden"` and `"variant"`. `read_whiteboard` gives a copy as one
    object, with its changes, unless it is asked to open it.
49. Their guidance: read the variables and prefabs first, and make a kit before several screens.
50. `edit_whiteboard` and `draw_diagram` take `"link"`, `"scroll"` and `"fixed"`; `read_whiteboard` gives
    them with the remarks. `add_remark`, `answer_remark`, `finish_remark`, `save_version`.

## Technical requirements and design

### Variables

- **A colour variable is an entry of the board's colours** (`colour`, `free-values.md`), with a name and
  values that can change. A brick already holds the number of its colour, and every program reads it from
  one palette: changing a variable rewrites no brick and no chunk, only the palette. This is what makes
  it instant at a million bricks. The preview's tiles and the thumbnails that show it are painted again
  behind.
- **The limit:** the 247 colours a board may hold are shared with the variables. The colours nothing uses
  are freed when a board is near it.
- **Light and dark:** two palettes; a page says which.
- **The colours in use:** the server counts them by page from the bricks' and arrows' own columns and looks,
  once, then keeps the counts as changes come. The page adds its own unsaved changes. A selection's are
  counted on the page, over what it holds.
- **A colour that is no variable, changed on a whole page:** while the picker is dragged only the palette
  shown changes, so that it is seen at the next frame; on release the server writes it on the bricks, in
  one step. In a selection it is written on the live bricks, as a change of fill is today.
- **Numbers and text styles** are written on the bricks that use them, with the link kept beside
  (`brick_link`: brick, field, variable). A change goes to those bricks in one batch on the server.
- **Tables:** `variable` (id, name, kind, its colour's id, number or style, its dark value, order),
  `brick_link`, `page.dark`.

### Prefabs

- **A copy is made of real bricks.** The engine, the hit test, the layers, the chunks, the preview and the
  agents read them as they read any other: nothing to change on the hot paths.
- **What is added:** `prefab` (id, name, group, its original's brick, its variants' values), and for each
  brick of a copy a row in `prefab_part`: the copy's root, the original's brick it follows, and the fields
  changed in the copy.
- **The server carries a change of an original to its copies** in the same transaction, then lays their
  frames out again, as it does for an agent's change (`agents/layout.rs`). The pages open receive it by the
  log of changes. The page that made the change shows its own copies at once.
- **Undo:** the step holds the change to the original; the server carries the undo as it did the change.
- **Limits:** 500 objects in a prefab, 5 levels of prefabs one in another.

### Play and scrolling

- **`brick_link`** is the variables'; a link to a screen is **`brick_action`** (brick, on press or over, the
  action, its target, its transition). A target deleted leaves the link broken, shown as such in the
  inspector, and ignored in Play.
- **Play is the same engine,** with its view held on a frame: no second way to draw a brick. What it
  changes (variants, scrolls, frames opened) is laid over the page's state in memory and never sent.
- **A frame's scroll** is a shift read by the shaders beside its clip (`clips.ts`), so that scrolling a
  list of 10 000 bricks writes one value, not 10 000 bricks. Hits and the HTML texts read the same shift.
  A fixed child reads none; a sticky one, its own.

### Versions

- **A version is a copy of the project's file,** made by SQLite while it is in use, in a folder beside it
  (`<board>.versions/`), with its name and day in the project. It is opened by the same server, read only,
  on an address of its own.
- **Going back** copies the version over the project in one transaction, and the pages open load again.

### Remarks

- **`remark`** (id, page, its brick or arrow or place, text, author, day, done, the remark it answers).
  The marks are drawn by the overlay, for those in view alone; they cost nothing to a page without any.

### Performance

- A colour variable changed at 1 000 000 bricks, all linked: seen at the next frame while dragged in the
  picker.
- The colours of a page of 1 000 000 bricks: listed within 100 ms, changed at every frame while dragged.
- An original changed with 1 000 copies of 20 objects: its page's copies at the next frame, all saved
  within 2 s, no frame over 33 ms meanwhile.
- Play opens within 200 ms, and a screen change keeps every frame under 33 ms.
- A frame holding 10 000 bricks scrolls at the display's rate, none dropped.
- A version of a project of 1 000 000 bricks is saved in the background, without a dropped frame.
- A board that uses none of it: no figure moves, chunks and bricks as large as before.

## Tests and benchmark

- **Unit:** the link cut by a typed value; which changes of a copy are kept; a copy made again after each
  kind of change to its original; a prefab that would hold itself; the click's level.
- **Server:** the migration of the pages' lists; the change carried, undone and redone; an original
  deleted; the agents' tools.
- **E2E:** use cases 1 to 7, 10, 12 and 13, each read again after a reload.
- **Bench:** five scenarios: the three first figures above, the scroll and the save of a version.

## Acceptance criteria

1. The thirteen use cases, in the running app, the desktop one included.
2. A board made before draws the same pixels after the migration.
3. Nothing a person changed in a copy is lost by a change of its original.
4. Every action has an icon with its name and key in its tooltip, and is reached by the keyboard.
5. The gallery's "Northbound" uses variables and prefabs, and a Dark page of it, and its phones are played from
   the first screen to the last.
6. `pnpm check:full` passes, and the bench against its baseline.

## Out of scope

- **Formulas** between variables ("gap × 2"): the next subject, which starts from these numbers.
- **Prefabs shared between projects:** a copied prefab pasted in another project brings itself along; a
  library that updates comes later.
- **A part left open in a prefab** to drop anything in ("slot").
- **Exports, code, film, shaders, the pen's curves, masks and boolean shapes**, which Brilliant has.
- **In Play:** typing in fields, conditions ("if the basket is empty"), sounds, objects that morph from one
  screen to the next. Conditions come with the formulas.
- **Versions** saved by themselves at fixed times, and the differences between two of them.
- **Remarks** sent to someone, or by several people at once: with collaboration.

## Open questions

1. **Does a click take the outer object first?** It changes a habit: today it takes the deepest. Without
   it a copy comes apart when it is dragged. Recommended: yes, as described in 1.
2. **Alt copies, Ctrl suspends the snap?** Alt suspends it today. Recommended: yes, it is the habit of
   every such tool.
3. **Where does an original live?** Where it was drawn, or on a page of its own? Recommended: where it was
   drawn; the person moves it to a page "Kit" if they want one.
4. **Are light and dark in the first delivery?** The palette makes them cheap. Recommended: yes.
5. **Are the variants?** They are the largest part after the prefabs themselves. Recommended: yes, last, so
   that the rest is used before.

6. **A variable changed while an object is selected: everywhere, or in the selection alone?** Recommended:
   everywhere, as that is what a variable is for. Its row says how many objects follow ("42 in the
   project"), and "put another colour in its place" changes the selection alone.
7. **Versions beside the project's file, or in it?** In it, the project stays one file but grows by its whole
   size at each version. Recommended: beside, as the project's file is the one copied to another PC.
8. **In what order?** Recommended: as numbered, each step merged when it is done: the gestures, the
   variables, the prefabs, the variants, Play, the versions, the remarks.

## As built

Built as written, but for what follows.

### Taking things by hand

- **Ctrl frees a move** from the snap and the grid, since Alt copies. **Tab** goes from sibling to sibling
  only inside a frame.
- **A prefab's copy or original on the page is taken whole** by a click, as a frame in a frame is: it would
  come apart otherwise, and a label of an original dragged by mistake would move in every copy. Its empty
  inside takes it too, so a marquee starts there only once it is entered.
- **Alt and a drag** is Ctrl+D's code: it gives a copy of a prefab, with its links and its remarks. Objects
  in a copy dragged so without it are refused, as Ctrl+D refuses them.
- **The pipette is our own,** in every browser and in the desktop app: the system's does not say which
  object was pressed. It takes colours inside the window alone, shows by the pointer what a click would
  take (the variable's name with it), and links the variable of the object pressed; on a Dark page a
  variable is known by its dark value. Over the interface's letters, borders and shadows it gives the
  colour beneath them; far out, where a chunk is not loaded, the variable is found by its value.
- **Counting fields:** an ASCII `-8` counts down from each object's value, the displayed `−` types a
  negative number; `50 %` in the opacity's field is 50 % of opacity.
- **Guides** snap moves and resizes only, are hidden and snap nothing while the rulers are off, and each
  change of one is its own step to undo.

### Variables

- **Dark is the page's on screen:** the preview's tiles, the thumbnails and the cards keep the light values.
- **A page's colours** are counted again from the baked chunks after a change, not kept as changes come:
  some 40 ms at 1 000 000 bricks.
- Text style variables have no letter spacing. An effect's colour does not take `"$Name"` from agents.
- The agents' undo does not restore links to variables.
- "Make it a variable" names it `Colour`. The migration moves bricks onto the variable's own colour.
- A deleted page's variables are kept for undo: a new page of the same title is refused their names until
  they are deleted.

### Prefabs and variants

- **The changed fields** are listed with their dots in the Prefab section, not marked on each field.
- Undoing an original's deletion, by the page or by the agents, makes its frame the prefab's original
  again, its copies following it with their changes: the original deleted is kept aside (`prefab_gone`,
  the last 100) until a brick is made again from it. Undoing an agent's deletion of a copy brings it back
  as a copy, with its changes (`agents/journal.rs`).
- Undoing "Make a prefab" leaves the frame it drew, and `make_prefab` is not in the agents' journal.
- Arrows inside an original are not copied.
- Agents have no tool to make variants, to set a page Dark or to set its first screen.

### Play

- **A link is a field of a copy** like the others (`prefab_links.rs`): carried, kept, counted, given back,
  given to the original. One whose target is inside the prefab keeps that same target in the copies.
- **"Change a variant"** names the values of the prefab's properties. The server makes the switch as a
  person's, in a transaction it rolls back, and the page lays the bricks that differ over its own, in
  memory. It comes at once, without a transition, and does not see changes the page has not saved yet.
- An agent's change of a link is undone by the agents' undo, unless the link was changed since; a
  deletion's links come back.

### Versions and remarks

- A version is served on the same port, under `/v1/versions/{id}/view/…`, its page at `/?version=<id>`. A
  person can delete one. There is no "copy this page": Ctrl+A then Ctrl+C.
- Going back copies every table, and moves every counter and revision forward, so that nothing the
  browser kept is served again. For the same reason a new board file draws its first version at random.
- The remarks' marks are HTML over the canvas, updated only while the page has some; Shift+M shows or hides
  them, and both their keys do nothing in Play. Their changes are not steps of the agents' journal, those
  of deleted objects are kept hidden, and a paste copies them within the same window only.

### Seen at the first trial

- A prefab is violet on the board: its outline, its handles and its size, and the halo under the pointer.
  Its name is over its top-right corner: an original's on violet with a full diamond, a copy's on white
  with a hollow one, as in the layers. The inspector says "Copy" or "Original". Nothing is drawn while it
  is neither pointed at nor selected, and a layout's badge gives its place to the name.
- Ctrl+Z and Ctrl+Y are the board's wherever the keyboard is, a picker or the Variables panel included,
  but in a text being typed. A change made by the server is a step as soon as it is asked: an undo pressed
  before the answer waits for it.
- A field's link to a variable lies over the field's right end, shown when the field is pointed at: the
  value keeps its room.

### The gallery

Northbound is made of variables (with dark values) and 17 prefabs by the agents' own tools; "Northbound,
dark" is a Dark page of its five phones; on both pages they play from the first to the last and back, the
first one scrolling under its bars.

## Validation

Approved by the user on 2026-12-17: every open question takes its recommended answer. The steps are
built at once, in parallel where they do not depend on one another, rather than one after the other.
