# BoliBook architecture

## Request flow

1. The browser captures a spoken or typed phrase.
2. `/api/interpret` extracts a transaction type, amount, and customer where possible. Low speech confidence, missing amounts, or missing credit customers trigger a warning.
3. The shop owner can correct the fields and confirms the entry.
4. The frontend sends the confirmed transaction to FastAPI.
5. FastAPI stores it in SQLite and returns the saved record.
6. The frontend reloads the list, customer balances, and today's summary.
7. A spoken question goes to `/api/ask`; the response is based on the database and is read aloud by browser speech synthesis.

## First endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check that the API is running |
| GET | `/api/transactions` | List saved transactions |
| POST | `/api/transactions` | Validate and save an entry |
| DELETE | `/api/transactions/{id}` | Remove an entry in the prototype |
| GET | `/api/summary` | Today's totals by transaction type |
| POST | `/api/interpret` | Extract fields from a voice transcript (prototype rules) |
| POST | `/api/ask` | Answer supported shop questions from saved records |
| GET/POST | `/api/customers` | List customers and add a customer |
| GET | `/api/customers/{id}/transactions` | Read a customer's khata ledger |
| GET | `/api/reports` | Today or seven-day totals |
| GET/PUT | `/api/settings` | Read or update shop details and opening cash |
| GET | `/api/products` | List products (inventory UI is not built yet) |

## Transaction fields

- `kind`: `sale`, `purchase`, `expense`, `credit_given`, or `credit_received`
- `amount_paise`: positive integer; rupees are stored as paise to avoid decimal rounding issues
- `customer`: optional customer name for khata entries
- `product_id`: optional product relation for future stock tracking
- `payment_method`: `cash`, `upi`, `bank`, or `credit`
- `source_text`: optional original words, used to show what was interpreted
- `created_at`: timestamp with the India UTC+05:30 offset
- `voided_at`: soft-void timestamp; voided entries are excluded from normal views and totals

The schema has `users`, `customers`, `transactions`, and `products` tables. The prototype uses one seeded shop owner row and has no sign-in yet.

## Product direction

Keep the spoken workflow short: capture speech, show the interpreted type/amount/customer, ask for confirmation when uncertain, then give a clear result. The current interpreter is deterministic phrase matching. A language model can replace it behind the same backend endpoint after the provider, privacy behavior, and credentials are agreed. Avoid storing real shop information in public demos until authentication, access controls, backups, and privacy handling are ready.
