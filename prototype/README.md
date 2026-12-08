# BoliBook

BoliBook is a voice-first bookkeeping prototype for kirana shops. A shopkeeper can say or type a transaction, review the interpreted entry, and save it to today's activity.

## Run it

Open `index.html` in a modern browser. Browser speech recognition works only in browsers that support the Web Speech API and may require microphone access. If voice input is unavailable, type into the entry box or use Wispr Flow to dictate into it.

## Prototype features

- Shop overview for sales, purchases, expenses, and customer credit
- Speech recognition language choices for Hindi, Gujarati, and English (India)
- A confirmation screen before an entry is saved
- Local browser storage, so saved entries remain on this device
- Responsive layout for desktop and mobile screens

## Current prototype limits

This first version uses lightweight phrase matching to demonstrate the flow; it does not yet call an AI model or connect to a database. It handles one transaction per entry and can misread complex or mixed-language phrases. Always review the detected type and amount before saving. Multi-transaction parsing, improved language understanding, customer history, and a real backend are good next steps.
