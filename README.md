# Bolikhata — Voice-First Digital Ledger for India’s Kirana Economy

**India doesn’t type its business. India speaks it.**

**Bolikhata** is a voice-first digital *khata* (ledger) built for small Indian shopkeepers during the **Scaler × Wispr Flow Hackathon 2026 (*India Runs on Voice*)**. Instead of stopping to type names, items, and amounts during rush hour, merchants simply speak in natural Hinglish—and Bolikhata converts speech into structured, auditable ledger entries in real time.

**Demo Video:** - https://youtu.be/zkSCVJBnJ3Y 
**Pitch Deck:** [View PDF](#)  

---

## The Problem
Existing digital khata apps replaced paper notebooks for storage, not data entry. At 8 PM rush hour with five customers in line, typing names, items, and amounts on a small phone screen is too slow—pushing millions of shopkeepers back to scrap paper, memory, and monthly revenue leakage.

## The Solution
Bolikhata turns everyday shop-floor speech into verified ledger records in **3–5 seconds**:
1. **Speak naturally in Hinglish** via a single tap-to-speak mic interface.
2. **Structured intent extraction** parses customer name, amount, transaction type (*udhaar* vs. *jama*), and item notes.
3. **Confirm-before-commit guardrail** displays a clear visual summary before saving, preventing silent errors in noisy shop environments.

---

## Key Features

| Workflow | Example Hinglish Command | System Action |
|---|---|---|
| **Add Credit (*Udhaar*)** | *"Ramesh bhai ke khate mein 450 rupaye aata aur chawal ke likh do"* | Creates/matches customer, logs ₹450 debit + item note, updates balance |
| **Record Payment (*Jama*)** | *"Ramesh ne 200 rupaye jama kar diye"* | Deducts ₹200 from running balance with timestamp |
| **Voice Balance Query** | *"Ramesh ka total kitna baaki hai?"* / *"Aaj ka total udhaar dikhao"* | Surfaces exact real-time dues without scrolling |

---

## Tech Stack

* **Frontend:** React.js, Vite
* **Backend:** Node.js, Express.js (REST API)
* **Database:** MongoDB
* **Voice & AI Layer:** `[Add your exact STT + LLM/NLP services here, e.g., Wispr Flow / Web Speech API + Gemini API]`
* **Containerization:** Docker & Docker Compose

---

## Architecture & Resilience

```text
[Merchant Voice Input (Hinglish)]
        │
        ▼
[Speech-to-Text Layer (Swappable Provider Adapter)]
        │
        ▼
[Intent & Entity Parser (Structured JSON Extraction)]
        │
        ▼
[UI Visual Confirmation Guardrail] ──► [Express API] ──► [MongoDB Ledger]
