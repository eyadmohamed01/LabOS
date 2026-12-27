---
title: What to check in the app
---

# What to check in the app

The automated tests cover the logic in `frontend/lib/` and the API. These checks cover what they cannot: the running app in a browser. Every protocol written by `make test` lists them, so a numbered item added here appears in the next protocol.

Run the app with `make dev`, open `http://localhost:3000`, and go through the list in order. Keep each item to one numbered line.

1. Open /overview directly. The dashboard loads without errors in the browser console.
2. Use the sidebar to open Tasks and Overview. Browser Back and Forward return to the previous page.
3. Capture a task with Quick Capture. It appears in Tasks, Attention, global search and notifications after navigation.
4. Submit Quick Capture with blank input. Nothing is created and a hint is shown.
5. Resolve an attention item, then use Undo. The item returns to its previous state.
6. Search for an existing task, then for a word that matches nothing. Results and the no-results state are shown.
7. Open an event and a project detail dialog. Both close with the close button and with Escape.
8. Switch the language to DE. Labels and dates are German and long German strings do not overflow.
9. Change the text size. The layout adapts and nothing is cut off.
10. Navigate with the keyboard only. Focus is always visible and every control can be reached.
11. Narrow the window to phone width. The sidebar collapses and the page does not scroll horizontally.
12. Refresh the page. Sample edits are reset.
