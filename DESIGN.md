# Design

The web of News Radar, as built in [style.css](src/web/style.css) and [views.ts](src/web/views.ts).

## Idea

A calm reading app: menu, list and story side by side. The strip of seven days filters the list. The owner chose this layout over a newspaper style front page with large headlines; refine it in small steps, do not replace it.

## Color

The page is grey, white and ink. All colors are tokens on `:root`, each with a light and a dark value through `light-dark()`. Earlier versions with a green menu and blue, red and gold marks were too colorful for the owner; do not bring those back.

- The menu (`--rail`) is a light grey, split from the list by one line.
- Green (`--accent`) is the only accent: selection, today, the main button.
- Red (`--danger`) means exploited, highest importance or an error. Nothing else.
- Categories, prices, dates and weekdays have no color of their own. Weight and position tell them apart.
- Text is at least 4.5:1 on its ground in both themes.

## Type

Be Vietnam Pro in 400, 500, 600 and 700. Body .9375rem, row titles 1rem, story title 1.5rem, day numbers 1.25rem. Digits that line up are tabular. Monospace only for codes.

## Layout

- From 1100px: menu 232px, list, and a side pane of 400 to 540px. The side pane shows the highlights until a story is opened, so the list never moves.
- Below: one column. The menu is a side sheet, a story takes the whole screen.
- `--tap` is the height of controls: 44px on touch, 36px on a computer.

## Filters

- One rule everywhere: category, day, quick view and source add up. Choosing the same one again takes it off. Search starts over in everything.
- The number beside a choice is what it would show under the other conditions; 0 is dimmed, never hidden.
- Every condition except the category is a chip with a cross above the list, with "Xóa hết" from two on.
- An empty list offers the single conditions to drop, with the number each brings.
- Below 1100px the quick views are a row under the tabs, and the tabs stay on top while scrolling.

## Rules

- A mark appears only when it changes what the reader does.
- No category bars, no cards around rows, no pictures. Rows are split by one line.
- Icons are drawn in `ICONS`, 24px grid, 1.8 stroke, round ends.
- Motion is limited to color, position of controls and a small give on press, 150 ms at most.
