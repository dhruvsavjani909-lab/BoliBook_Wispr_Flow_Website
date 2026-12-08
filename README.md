# BoliBook

BoliBook is a voice-first bookkeeping website for kirana shops. It is being built as a full-stack project: a React frontend, a Python/FastAPI backend, and a SQLite database.

## Current stage

The core hackathon demo flow is now represented in the full-stack app:

- A responsive shop dashboard reads today's totals and recent entries from the API.
- Shop owners can enter sales, purchases, expenses, customer credit, and repayments by typing or supported browser speech recognition.
- The backend interpreter extracts the entry type, numeric amount, and a Latin-script customer name, then flags uncertain/missing details for review.
- Every interpreted entry is shown in an editable confirmation form before it is saved.
- The API stores transactions, customer records, shop settings, and a products table in SQLite.
- The dashboard calculates today's sales, expenses, cash balance, and outstanding customer credit.
- Customer khata balances combine credit given with repayments.
- Transaction history supports search, type filtering, editing, and voiding. Voided entries are hidden from totals but remain in the database.
- Weekly reports and voice questions use saved records; answers can be read aloud using browser speech synthesis.

Speech transcription uses the browser's Web Speech API. Interpretation currently uses transparent phrase-matching rules in the backend, not a hosted AI model. It handles one transaction per utterance and numeric amounts. Hindi/Gujarati phrase coverage is a prototype; customer names in Gujarati script and complex code-switching need better handling. Recognition quality depends on the browser, microphone, language setting, accent, and surrounding noise. Low-confidence speech asks the shopkeeper to review the details; Wispr Flow can dictate into the text field.

The app does not send shop entries to a third-party AI service. A real model can be added behind `/api/interpret` once the team chooses a provider and explicitly decides what shop data may be sent to it.

## Requirements

- Node.js 20 or newer
- Python 3.10 or newer

## Start the backend (PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
python -m uvicorn app.main:app --reload
```

The API runs at `http://localhost:8000`. Interactive endpoint docs are at `http://localhost:8000/docs`. SQLite creates `backend/data/bolibook.db` when the API starts.

## Start the frontend (a second terminal)

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Open the local URL Vite prints (usually `http://localhost:5173`). Keep both development servers running while using the website.

## Project map

```text
backend/       FastAPI routes, validation, SQLite access
frontend/      React app, styles, and API client
docs/          Architecture and product notes
prototype/     The original standalone visual prototype
```

See [docs/architecture.md](docs/architecture.md) and [docs/hackathon-demo.md](docs/hackathon-demo.md). The SQLite database is local development storage with a single demo shop; before real shops use this, we still need authentication, multi-shop ownership, backups, export, and deployment configuration.
