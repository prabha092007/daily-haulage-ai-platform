# Daily Haulage AI Platform

Combined repository containing the **Daily Haulage AI Assistant** (`chatbot/`) and the **Daily Haulage Official Landing Page** (`landing-page/`) with a secure customer-only floating chatbot widget.

## Structure

```text
daily-haulage-ai-platform/
├── chatbot/        # Node.js AI Assistant, customer embed (/embed.html), & Operations Console
├── landing-page/   # React + Vite landing page with floating ChatbotWidget
├── README.md
└── .gitignore
```

## Setup & Run

### 1. Chatbot (`chatbot/`)
```bash
cd chatbot
npm install
# Configure ADMIN_PASSCODE, STAFF_PASSCODE, VIEWER_PASSCODE (32+ chars each)
npm start
```
- Full interface (with Operations Console): `http://localhost:3000/`
- Customer-only embed interface: `http://localhost:3000/embed.html`
- Run tests: `npm test`

### 2. Landing Page (`landing-page/`)
```bash
cd landing-page
npm install
npm run dev
```
- Local dev server: `http://localhost:5173/` (connects to `http://localhost:3000/embed.html` in dev mode, and `https://daily-haulage-ai-assistant.onrender.com/embed.html` in production builds)
- Production build: `npm run build`
