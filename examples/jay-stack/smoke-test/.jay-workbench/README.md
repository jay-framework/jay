# .jay-workbench

Saved design state, such as page freezes (`freezes/`). Jay's dev server and editor tools manage this folder.

- **Commit it.** The files are made by hand and can't be regenerated. This is not build output.
- **It can contain private data.** A freeze stores everything the page was showing, which can include a
  logged-in member's details or form input. Git history keeps a freeze after it is deleted, so check
  new files before committing them.
- On a merge conflict, keep one whole file.
