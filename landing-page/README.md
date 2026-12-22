# Daily Haulage React Integration

Both supplied HTML pages are included in one Vite + React project.

## Run locally
1. Install Node.js (LTS).
2. Open this folder in VS Code.
3. Open the terminal in this folder and run:

```bash
npm install
npm run dev
```

4. Open the local URL printed by Vite (usually http://localhost:5173).

## Production build

```bash
npm run build
npm run preview
```

The production-ready site is generated in `dist/`.

## React integration completed
- Both original page layouts and their CSS are retained.
- The top React page switcher lets you open either page.
- Fleet subscription plan buttons preselect the enquiry plan.
- Subscription enquiry form validates, displays the original demo success message, and resets.
- Main website quote form validates the name and opens WhatsApp with the enquiry prefilled.
- Vehicle attachment form validates required fields and opens WhatsApp with the vehicle details prefilled.

## Important
The subscription enquiry form is still a front-end demo and does not save/send data to a backend. The other two forms open WhatsApp; the visitor must press Send in WhatsApp. Connect a backend/API if enquiries must be stored automatically.
