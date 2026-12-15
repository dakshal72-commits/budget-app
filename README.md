# Budget

A small personal budget app that runs entirely in your browser.

- Import credit card (Amex activity export) and chequing account statements (.xlsx / .csv).
- Transactions are sorted into categories by editable rules; you can override any one.
- Overview per month: money in, spending, **saved** (money moved into savings accounts minus money taken out), and what isn't tracked.
- Monthly spending limits per category with progress bars.

## Privacy

There is no server. Statements are read in the browser and the data is stored in the browser's `localStorage`.
Nothing is uploaded. Use **Data → Download backup** to keep a copy or move it to another device.
Never commit statements or backup files to this repo (`.gitignore` blocks the usual ones).

## Run

Open the GitHub Pages site, or open `index.html` locally. The spreadsheet reader (SheetJS) loads from its CDN.
