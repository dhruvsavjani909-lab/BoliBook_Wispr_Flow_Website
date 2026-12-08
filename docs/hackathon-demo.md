# BoliBook demo sequence

Use a clean local database for a predictable walkthrough. Keep the frontend and backend running.

1. In the voice assistant, say **“Aaj 2500 ki sales hui.”** Review the detected sale and ₹2,500 amount, then confirm.
2. Show today's sales and cash balance update on the dashboard.
3. Say **“Ramesh ko 300 rupaye ka udhaar diya.”** Review the customer and amount, then confirm.
4. Open Customers and show Ramesh's ₹300 outstanding balance.
5. Ask **“Aaj ki total sales kitni hai?”** BoliBook answers from the saved records and speaks the answer.
6. Optionally say **“Ramesh ne 100 rupaye wapas diye.”** Show the outstanding balance fall to ₹200.

## Prototype caveats

- Browser speech recognition availability depends on the browser and permission settings. Wispr Flow can be used to dictate into the text input.
- The interpreter is rule-based, not a hosted generative AI service. It is intended to demonstrate the data flow and review step.
- Use numeric amounts in the demo. Confirm the customer and amount in the review dialog before saving.
- Shop data stays in the local SQLite database; there is no authentication or multi-shop isolation yet.
