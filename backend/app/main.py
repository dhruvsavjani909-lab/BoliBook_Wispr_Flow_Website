from __future__ import annotations

import os
import re
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
configured_database = Path(os.getenv("DATABASE_PATH", "data/bolibook.db"))
DATABASE_PATH = configured_database if configured_database.is_absolute() else ROOT / configured_database
INDIA_TIME = timezone(timedelta(hours=5, minutes=30))
TRANSACTION_KINDS = ("sale", "purchase", "expense", "credit_given", "credit_received")
Kind = Literal["sale", "purchase", "expense", "credit_given", "credit_received"]
PaymentMethod = Literal["cash", "upi", "bank", "credit"]


def connect_db() -> sqlite3.Connection:
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


@contextmanager
def db_session():
    db = connect_db()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def initialize_db() -> None:
    now = datetime.now(INDIA_TIME).isoformat(timespec="seconds")
    with db_session() as db:
        db.execute("""CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY CHECK (id = 1), display_name TEXT NOT NULL,
            shop_name TEXT NOT NULL, city TEXT NOT NULL DEFAULT '',
            currency TEXT NOT NULL DEFAULT 'INR', opening_cash_paise INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
            phone TEXT, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)""")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_name ON customers(name COLLATE NOCASE)")
        db.execute("""CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
            sku TEXT UNIQUE, sale_price_paise INTEGER NOT NULL DEFAULT 0,
            stock_quantity REAL NOT NULL DEFAULT 0, unit TEXT NOT NULL DEFAULT 'piece',
            reorder_level REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL)""")
        db.execute("""CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            kind TEXT NOT NULL CHECK (kind IN ('sale','purchase','expense','credit_given','credit_received')),
            amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
            customer TEXT, customer_id INTEGER REFERENCES customers(id),
            product_id INTEGER REFERENCES products(id),
            payment_method TEXT NOT NULL DEFAULT 'cash', source_text TEXT,
            created_at TEXT NOT NULL, voided_at TEXT)""")
        columns = {row["name"] for row in db.execute("PRAGMA table_info(transactions)")}
        if "customer_id" not in columns:
            db.execute("ALTER TABLE transactions ADD COLUMN customer_id INTEGER REFERENCES customers(id)")
        if "product_id" not in columns:
            db.execute("ALTER TABLE transactions ADD COLUMN product_id INTEGER REFERENCES products(id)")
        if "voided_at" not in columns:
            db.execute("ALTER TABLE transactions ADD COLUMN voided_at TEXT")
        db.execute("CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at DESC)")
        db.execute("CREATE INDEX IF NOT EXISTS idx_transactions_customer ON transactions(customer_id)")
        db.execute("INSERT OR IGNORE INTO users (id, display_name, shop_name, city, created_at) VALUES (1, 'Rajesh Sharma', 'Sharma General Store', 'Ahmedabad, Gujarat', ?)", (now,))
        # Backfill customer records created by the earlier prototype schema.
        legacy_names = db.execute("SELECT DISTINCT customer FROM transactions WHERE customer IS NOT NULL AND trim(customer) != ''").fetchall()
        for item in legacy_names:
            db.execute("INSERT OR IGNORE INTO customers (name, created_at) VALUES (?, ?)", (item["customer"].strip(), now))
        db.execute("""UPDATE transactions SET customer_id = (
            SELECT id FROM customers WHERE customers.name = transactions.customer COLLATE NOCASE
        ) WHERE customer_id IS NULL AND customer IS NOT NULL""")


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_db()
    yield


app = FastAPI(title="BoliBook API", version="0.2.0", lifespan=lifespan)
frontend_origin = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_origin, "http://127.0.0.1:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


class TransactionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    kind: Kind
    amount_paise: int = Field(gt=0, le=100_000_000_00)
    customer: str | None = Field(default=None, max_length=120)
    product_id: int | None = None
    payment_method: PaymentMethod = "cash"
    source_text: str | None = Field(default=None, max_length=500)


class TransactionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    kind: Kind | None = None
    amount_paise: int | None = Field(default=None, gt=0, le=100_000_000_00)
    customer: str | None = Field(default=None, max_length=120)
    product_id: int | None = None
    payment_method: PaymentMethod | None = None


class CustomerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    notes: str = Field(default="", max_length=500)


class SettingsUpdate(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)
    shop_name: str = Field(min_length=1, max_length=120)
    city: str = Field(default="", max_length=120)
    opening_cash_paise: int = Field(default=0, ge=0, le=100_000_000_00)


class InterpretRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    language: Literal["hi-IN", "gu-IN", "en-IN"] = "hi-IN"
    speech_confidence: float | None = Field(default=None, ge=0, le=1)


class QuestionRequest(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    language: Literal["hi-IN", "gu-IN", "en-IN"] = "hi-IN"


def customer_id_for(db: sqlite3.Connection, name: str | None) -> int | None:
    if not name or not name.strip():
        return None
    clean_name = name.strip()
    row = db.execute("SELECT id FROM customers WHERE name = ? COLLATE NOCASE", (clean_name,)).fetchone()
    if row:
        return row["id"]
    cursor = db.execute("INSERT INTO customers (name, created_at) VALUES (?, ?)", (clean_name, datetime.now(INDIA_TIME).isoformat(timespec="seconds")))
    return cursor.lastrowid


def fetch_transaction(db: sqlite3.Connection, transaction_id: int) -> sqlite3.Row | None:
    return db.execute("""SELECT t.*, COALESCE(c.name, t.customer) AS customer_name,
        p.name AS product_name FROM transactions t
        LEFT JOIN customers c ON c.id = t.customer_id
        LEFT JOIN products p ON p.id = t.product_id WHERE t.id = ?""", (transaction_id,)).fetchone()


def row_to_transaction(row: sqlite3.Row) -> dict:
    keys = set(row.keys())
    customer_name = row["customer_name"] if "customer_name" in keys else (row["customer"] if "customer" in keys else None)
    return {
        "id": row["id"], "title": row["title"], "description": row["description"],
        "kind": row["kind"], "amount_paise": row["amount_paise"],
        "amount_rupees": row["amount_paise"] / 100, "customer": customer_name,
        "product_id": row["product_id"] if "product_id" in keys else None,
        "product": row["product_name"] if "product_name" in keys else None,
        "payment_method": row["payment_method"], "source_text": row["source_text"],
        "created_at": row["created_at"],
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "bolibook-api"}


@app.get("/api/settings")
def get_settings() -> dict:
    with db_session() as db:
        row = db.execute("SELECT display_name, shop_name, city, currency, opening_cash_paise FROM users WHERE id = 1").fetchone()
    return dict(row)


@app.put("/api/settings")
def update_settings(payload: SettingsUpdate) -> dict:
    with db_session() as db:
        db.execute("UPDATE users SET display_name = ?, shop_name = ?, city = ?, opening_cash_paise = ? WHERE id = 1",
                   (payload.display_name.strip(), payload.shop_name.strip(), payload.city.strip(), payload.opening_cash_paise))
    return get_settings()


@app.get("/api/transactions")
def list_transactions(
    limit: int = Query(default=100, ge=1, le=500), offset: int = Query(default=0, ge=0),
    kind: str | None = None, q: str | None = Query(default=None, max_length=120),
    start_date: date | None = None, end_date: date | None = None,
) -> dict:
    if kind and kind not in TRANSACTION_KINDS:
        raise HTTPException(status_code=422, detail="Unknown transaction type.")
    clauses, params = ["t.voided_at IS NULL"], []
    if kind:
        clauses.append("t.kind = ?"); params.append(kind)
    if q and q.strip():
        clauses.append("(t.title LIKE ? OR t.description LIKE ? OR COALESCE(c.name, t.customer, '') LIKE ?)")
        wildcard = f"%{q.strip()}%"; params.extend([wildcard, wildcard, wildcard])
    if start_date:
        clauses.append("substr(t.created_at, 1, 10) >= ?"); params.append(start_date.isoformat())
    if end_date:
        clauses.append("substr(t.created_at, 1, 10) <= ?"); params.append(end_date.isoformat())
    with db_session() as db:
        count = db.execute("SELECT COUNT(*) FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id WHERE " + " AND ".join(clauses), params).fetchone()[0]
        rows = db.execute("""SELECT t.*, COALESCE(c.name, t.customer) AS customer_name,
            p.name AS product_name FROM transactions t LEFT JOIN customers c ON c.id=t.customer_id
            LEFT JOIN products p ON p.id=t.product_id WHERE """ + " AND ".join(clauses) +
            " ORDER BY t.created_at DESC, t.id DESC LIMIT ? OFFSET ?", [*params, limit, offset]).fetchall()
    return {"items": [row_to_transaction(row) for row in rows], "total": count, "limit": limit, "offset": offset}


@app.post("/api/transactions", status_code=201)
def create_transaction(payload: TransactionCreate) -> dict:
    created_at = datetime.now(INDIA_TIME).isoformat(timespec="seconds")
    try:
        with db_session() as db:
            customer_id = customer_id_for(db, payload.customer)
            if payload.product_id is not None and not db.execute("SELECT id FROM products WHERE id=?", (payload.product_id,)).fetchone():
                raise HTTPException(status_code=404, detail="Product not found.")
            cursor = db.execute("""INSERT INTO transactions
                (title, description, kind, amount_paise, customer, customer_id, product_id, payment_method, source_text, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (payload.title.strip(), payload.description.strip(), payload.kind, payload.amount_paise,
                 payload.customer.strip() if payload.customer else None, customer_id, payload.product_id,
                 payload.payment_method, payload.source_text, created_at))
            row = fetch_transaction(db, cursor.lastrowid)
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=400, detail="This entry could not be saved. Check its customer or product.") from exc
    return row_to_transaction(row)


@app.put("/api/transactions/{transaction_id}")
def update_transaction(transaction_id: int, payload: TransactionUpdate) -> dict:
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=400, detail="Make at least one change.")
    with db_session() as db:
        existing = fetch_transaction(db, transaction_id)
        if not existing or existing["voided_at"]:
            raise HTTPException(status_code=404, detail="Entry not found.")
        mapping = {"title": "title", "description": "description", "kind": "kind", "amount_paise": "amount_paise", "payment_method": "payment_method", "product_id": "product_id"}
        updates = []
        values = []
        for key, column in mapping.items():
            if key in fields:
                updates.append(f"{column} = ?"); values.append(fields[key])
        if "customer" in fields:
            customer_id = customer_id_for(db, fields["customer"])
            updates.extend(["customer = ?", "customer_id = ?"])
            values.extend([fields["customer"].strip() if fields["customer"] else None, customer_id])
        values.append(transaction_id)
        db.execute(f"UPDATE transactions SET {', '.join(updates)} WHERE id = ?", values)
        row = fetch_transaction(db, transaction_id)
    return row_to_transaction(row)


@app.delete("/api/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: int) -> None:
    with db_session() as db:
        cursor = db.execute("UPDATE transactions SET voided_at = ? WHERE id = ? AND voided_at IS NULL",
                            (datetime.now(INDIA_TIME).isoformat(timespec="seconds"), transaction_id))
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Entry not found.")


def customer_balance(db: sqlite3.Connection, customer_id: int) -> int:
    row = db.execute("""SELECT COALESCE(SUM(CASE kind WHEN 'credit_given' THEN amount_paise
        WHEN 'credit_received' THEN -amount_paise ELSE 0 END), 0) AS balance
        FROM transactions WHERE customer_id = ? AND voided_at IS NULL""", (customer_id,)).fetchone()
    return row["balance"]


@app.get("/api/customers")
def list_customers(q: str | None = Query(default=None, max_length=120)) -> dict:
    with db_session() as db:
        rows = db.execute("""SELECT c.id, c.name, c.phone, c.notes, c.created_at,
            COALESCE(SUM(CASE t.kind WHEN 'credit_given' THEN t.amount_paise
                WHEN 'credit_received' THEN -t.amount_paise ELSE 0 END), 0) AS balance_paise,
            COUNT(t.id) AS transaction_count, MAX(t.created_at) AS last_activity
            FROM customers c LEFT JOIN transactions t ON t.customer_id = c.id AND t.voided_at IS NULL
            WHERE (? IS NULL OR c.name LIKE ? OR COALESCE(c.phone, '') LIKE ?)
            GROUP BY c.id ORDER BY balance_paise DESC, c.name COLLATE NOCASE""",
            (q.strip() if q and q.strip() else None, f"%{q.strip()}%" if q and q.strip() else "%", f"%{q.strip()}%" if q and q.strip() else "%")).fetchall()
    return {"items": [dict(row) for row in rows]}


@app.post("/api/customers", status_code=201)
def create_customer(payload: CustomerCreate) -> dict:
    try:
        with db_session() as db:
            cursor = db.execute("INSERT INTO customers (name, phone, notes, created_at) VALUES (?, ?, ?, ?)",
                (payload.name.strip(), payload.phone.strip() if payload.phone else None, payload.notes.strip(), datetime.now(INDIA_TIME).isoformat(timespec="seconds")))
            row = db.execute("SELECT id, name, phone, notes, created_at FROM customers WHERE id=?", (cursor.lastrowid,)).fetchone()
    except sqlite3.IntegrityError as exc:
        raise HTTPException(status_code=409, detail="A customer with this name already exists.") from exc
    return {**dict(row), "balance_paise": 0, "transaction_count": 0, "last_activity": None}


@app.get("/api/customers/{customer_id}/transactions")
def customer_transactions(customer_id: int, limit: int = Query(default=100, ge=1, le=500)) -> dict:
    with db_session() as db:
        customer = db.execute("SELECT id, name FROM customers WHERE id=?", (customer_id,)).fetchone()
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found.")
        rows = db.execute("""SELECT t.*, c.name AS customer_name, p.name AS product_name FROM transactions t
            LEFT JOIN customers c ON c.id=t.customer_id LEFT JOIN products p ON p.id=t.product_id
            WHERE t.customer_id=? AND t.voided_at IS NULL ORDER BY t.created_at DESC LIMIT ?""",
            (customer_id, limit)).fetchall()
        balance = customer_balance(db, customer_id)
    return {"customer": dict(customer), "balance_paise": balance, "items": [row_to_transaction(row) for row in rows]}


@app.get("/api/products")
def list_products() -> dict:
    with db_session() as db:
        rows = db.execute("SELECT * FROM products ORDER BY name COLLATE NOCASE").fetchall()
    return {"items": [dict(row) for row in rows]}


def calculate_summary(db: sqlite3.Connection, summary_date: str) -> dict:
    rows = db.execute("""SELECT kind, COALESCE(SUM(amount_paise),0) AS total, COUNT(*) AS count
        FROM transactions WHERE substr(created_at,1,10)=? AND voided_at IS NULL GROUP BY kind""", (summary_date,)).fetchall()
    totals = {kind: {"amount_paise": 0, "count": 0} for kind in TRANSACTION_KINDS}
    for row in rows:
        totals[row["kind"]] = {"amount_paise": row["total"], "count": row["count"]}
    flow = db.execute("""SELECT COALESCE(SUM(CASE
        WHEN kind IN ('sale','credit_received') AND payment_method != 'credit' THEN amount_paise
        WHEN kind IN ('purchase','expense') AND payment_method != 'credit' THEN -amount_paise
        ELSE 0 END),0) FROM transactions
        WHERE substr(created_at,1,10)=? AND voided_at IS NULL""", (summary_date,)).fetchone()[0]
    outstanding = db.execute("""SELECT COALESCE(SUM(CASE kind WHEN 'credit_given' THEN amount_paise
        WHEN 'credit_received' THEN -amount_paise ELSE 0 END),0) FROM transactions WHERE voided_at IS NULL""").fetchone()[0]
    settings = db.execute("SELECT opening_cash_paise FROM users WHERE id=1").fetchone()
    opening_cash = settings["opening_cash_paise"] if settings else 0
    return {"date": summary_date, "totals": totals, "cash_flow_paise": flow,
            "cash_balance_paise": opening_cash + flow, "credit_outstanding_paise": outstanding}


@app.get("/api/summary")
def summary() -> dict:
    today = datetime.now(INDIA_TIME).date().isoformat()
    with db_session() as db:
        return calculate_summary(db, today)


@app.get("/api/reports")
def reports(period: Literal["today", "week"] = "today") -> dict:
    today = datetime.now(INDIA_TIME).date()
    start = today if period == "today" else today - timedelta(days=6)
    with db_session() as db:
        days = []
        for offset in range((today - start).days + 1):
            target = (start + timedelta(days=offset)).isoformat()
            days.append(calculate_summary(db, target))
    return {"period": period, "start_date": start.isoformat(), "end_date": today.isoformat(), "days": days}


@app.post("/api/interpret")
def interpret(payload: InterpretRequest) -> dict:
    text = payload.text.strip()
    normalized = text.lower()
    # Prefer the corrected amount in common self-correction phrases (e.g. "500 nahi, 300").
    amount_pattern = re.compile(r"(?:₹|rs\.?\s*|rupees?\s*)?(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lac)?", re.I)
    matches = list(amount_pattern.finditer(text))
    chosen = matches[-1] if matches and re.search(r"nahi|nahin|not|instead|correction|matlab", normalized) else (matches[0] if matches else None)
    amount_rupees = 0
    if chosen:
        multiplier = 1000 if (chosen.group(2) or "").lower() in ("k", "thousand") else 100000 if (chosen.group(2) or "").lower() in ("lakh", "lac") else 1
        amount_rupees = round(float(chosen.group(1).replace(",", "")) * multiplier)
    customer = None
    latin_customer = (re.search(r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:ko|ne)\b", text, re.I)
                     or re.search(r"(?:to|for|from|paas|ne)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)", text, re.I))
    if latin_customer:
        candidate = latin_customer.group(1).strip()
        if candidate.lower() not in {"rupees", "rupaye", "sales", "sale", "udhaar", "credit"}:
            customer = candidate
    kind: Kind = "sale"
    if re.search(r"udhaar|credit|lend|khata|ઉધાર|ખાતે|લખી દો", normalized):
        kind = "credit_given"
    elif re.search(r"paid back|received.*(?:back|payment)|collected|recovered|payment from|wapas|jama|પાછા આપ્યા|જમા કરાવ્યા", normalized):
        kind = "credit_received"
    elif re.search(r"purchase|bought|buy|restock|kharid|kharida|supplier|maal liya|ખરીદી|ખરીદ્યું", normalized):
        kind = "purchase"
    elif re.search(r"expense|spent|fare|bill|rent|bijli|petrol|kharch|ખર્ચ|ભાડું|વીજળી", normalized):
        kind = "expense"
    titles = {"sale": "Shop sales", "purchase": "Shop purchase", "expense": "Shop expense", "credit_given": f"Credit for {customer or 'customer'}", "credit_received": f"Payment from {customer or 'customer'}"}
    descriptions = {"sale": "Counter sale", "purchase": "Stock purchase", "expense": "Shop expense", "credit_given": f"Customer credit{f' · {customer}' if customer else ''}", "credit_received": f"Credit payment{f' · {customer}' if customer else ''}"}
    confidence = payload.speech_confidence if payload.speech_confidence is not None else 0.8
    if not amount_rupees:
        confidence = min(confidence, 0.35)
    needs_confirmation = confidence < 0.65 or not amount_rupees or (kind.startswith("credit") and not customer)
    return {"title": titles[kind], "description": descriptions[kind], "kind": kind,
            "amount_paise": amount_rupees * 100, "customer": customer,
            "payment_method": "credit" if kind == "credit_given" else "cash",
            "source_text": text, "confidence": confidence,
            "needs_confirmation": needs_confirmation,
            "clarification": "Please confirm or correct the amount and customer." if needs_confirmation else None,
            "language": payload.language, "interpreter": "prototype-rules"}


@app.post("/api/ask")
def ask_question(payload: QuestionRequest) -> dict:
    question = payload.question.strip()
    normalized = question.lower()
    today = datetime.now(INDIA_TIME).date().isoformat()
    with db_session() as db:
        customer_match = (re.search(r"\b([A-Z][a-z]+)\s+(?:ka|ki|ke)\s+(?:udhaar|credit|balance|khata|due)", question, re.I)
                         or re.search(r"\b(?:for|from|of|about)\s+([A-Z][a-z]+)", question, re.I))
        if customer_match and re.search(r"udhaar|credit|balance|khata|due|owe", normalized):
            name = customer_match.group(1)
            customer_row = db.execute("SELECT id, name FROM customers WHERE name LIKE ? ORDER BY id LIMIT 1", (name + "%",)).fetchone()
            balance = customer_balance(db, customer_row["id"]) if customer_row else 0
            name = customer_row["name"] if customer_row else name
            if payload.language == "hi-IN":
                answer = f"{name} ka baaki udhaar {balance / 100:,.0f} rupaye hai."
            elif payload.language == "gu-IN":
                answer = f"{name}નું બાકી ઉધાર {balance / 100:,.0f} રૂપિયા છે."
            else:
                answer = f"{name}'s outstanding credit is ₹{balance / 100:,.0f}."
            return {"answer": answer, "amount_paise": balance, "customer": name, "metric": "customer_credit", "language": payload.language}
        data = calculate_summary(db, today)
    if re.search(r"sales|sale|વેચાણ", normalized):
        amount, metric = data["totals"]["sale"]["amount_paise"], "sales"
    elif re.search(r"expense|spent|ખર્ચ", normalized):
        amount, metric = data["totals"]["expense"]["amount_paise"], "expenses"
    elif re.search(r"purchase|ખરીદી", normalized):
        amount, metric = data["totals"]["purchase"]["amount_paise"], "purchases"
    elif re.search(r"cash|balance|રોકડ", normalized):
        amount, metric = data["cash_balance_paise"], "cash_balance"
    elif re.search(r"credit|udhaar|khata|ઉધાર", normalized):
        amount, metric = data["credit_outstanding_paise"], "credit_outstanding"
    else:
        amount, metric = data["totals"]["sale"]["amount_paise"], "sales"
    rupee_text = f"₹{amount / 100:,.0f}"
    if payload.language == "hi-IN":
        labels = {"sales": "Aaj ki total sales", "expenses": "Aaj ke kharche", "purchases": "Aaj ki purchases", "cash_balance": "Aaj ka cash balance", "credit_outstanding": "Total baaki udhaar"}
        answer = f"{labels[metric]} {amount / 100:,.0f} rupaye hai."
    elif payload.language == "gu-IN":
        labels = {"sales": "આજનું કુલ વેચાણ", "expenses": "આજનો ખર્ચ", "purchases": "આજની ખરીદી", "cash_balance": "આજનું રોકડ બેલેન્સ", "credit_outstanding": "કુલ બાકી ઉધાર"}
        answer = f"{labels[metric]} {amount / 100:,.0f} રૂપિયા છે."
    else:
        labels = {"sales": "Today's total sales", "expenses": "Today's expenses", "purchases": "Today's purchases", "cash_balance": "Today's cash balance", "credit_outstanding": "Total outstanding credit"}
        answer = f"{labels[metric]} are {rupee_text}." if metric in ("sales", "expenses", "purchases") else f"{labels[metric]} is {rupee_text}."
    return {"answer": answer, "amount_paise": amount, "metric": metric, "language": payload.language}
