# Design

The web of News Radar, as built in [web/app.css](web/app.css) and [web/app/](web/app/). The same rules, written for reuse in other projects, are in [docs/khuon-dashboard.md](docs/khuon-dashboard.md).

## Idea

A clean dashboard in the manner of PaceUI: a compact menu, a top bar with search, and cards on one ground. The owner chose this on 2026-12-23 after finding the grey ground with raised panels and a dark green accent cheap looking. Reading stays what it was: list and story side by side, with a strip of seven days that filters the list.

## Color

All colors are tokens on `:root` and `.dark`.

- One ground: white, near black in the dark theme. Menu, top bar and content share it and are split by one hairline. Cards have a 1px border and no shadow; in the dark theme they are one step lighter than the ground.
- Greys are neutral, without a blue cast.
- Blue (`--accent`, `#2563eb`, `#3b82f6` in the dark theme) is the only accent: the chosen tab and day, the main button, links under the pointer, bars. A second series in a chart is the light step of the same blue (`--accent-soft`), never grey.
- Red means exploited, highest importance or an error. Green means a source works or a number rose. Amber means a limit is reached. None of them decorates.
- Categories and weekdays have no color of their own. A deal's value is blue, and the head of its calendar page is filled blue so the date is found at a glance. A deal on its last day says so in amber. The count of exploited vulnerabilities in the menu is red while it is above zero.
- In the dark theme hairlines are `#2c2c31` and the light blue step is `#2f5cab`: the owner found the earlier, darker ones too faint to see.
- Text is at least 4.5:1 on its ground in both themes.

Earlier versions with several mark colors were too colorful for the owner; do not bring those back.

## Type

Be Vietnam Pro in 400, 500 and 600. Body 14px; menu, buttons and labels 13px; notes 12px. Page title 18px, card title 15px, figures 28px, story title 24px. Digits that line up are tabular. Monospace only for codes.

## Layout

- From 1024px: menu 224px with rows of 32px, top bar 56px, content with 24px around and 16px between cards, at most 1344px wide.
- Overview: four figures, then the chart of 14 days beside the sections, then highlights, ending deals and the state of the radar. Cards in one row are equally high, and a card with little in it spreads its rows.
- News: the list and, from 1280px, a side pane of 384 to 512px. The pane shows the highlights until a story is opened, so the list never moves.
- Below 1024px: one column. The menu is a side sheet, a story takes the whole screen.
- Controls are 34px high, 44px on touch.

## Filters

- One rule everywhere: category, day, quick view and source add up. Choosing the same one again takes it off. Search starts over in everything.
- The number beside a choice is what it would show under the other conditions; 0 is dimmed, never hidden.
- Every condition except the category is a chip with a cross above the list, with "Xóa hết" from two on.
- An empty list offers the single conditions to drop, with the number each brings.

## Rules

- A mark appears only when it changes what the reader does.
- No pictures. Rows have no card of their own; the open row has a grey ground and a blue bar.
- What can be done with a story is one row of buttons right under its summary.
- Icons come from lucide, 16px.
- Components copied from beUI (MIT), in `web/components` and `web/lib`, keep their licence in [web/components/LICENSE-beui.txt](web/components/LICENSE-beui.txt). PaceUI was studied for layout only; none of its code is here.

## Motion

Buttons answer clearly; the owner asked for this. Nothing moves by itself. With reduced motion set on the device, sliding and scaling stop and only fades remain.

- Buttons rise 1.5px under the pointer and shrink to 95% when pressed, on a spring.
- One choice out of a few (menu, sections, day, sort, theme): one ground slides from the old choice to the new.
- Cards fade in and rise 12px when a page opens, one after another. Figures count to their value, bars grow from zero.
- Save: the bookmark fills and jumps, at once, before the server answers; a toast offers to undo.
- A new theme opens as a circle from the place that was pressed.
- A thin bar on top shows loading, only after 0.15 s.
