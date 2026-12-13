# PhishCease — Phishing Detection & Reporting System

**🔗 Live demo:** https://phishing-detection-sysetm.vercel.app

![React](https://img.shields.io/badge/React-20232A?logo=react) ![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white) ![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white) ![scikit-learn](https://img.shields.io/badge/scikit--learn-F7931E?logo=scikitlearn&logoColor=white) ![MongoDB](https://img.shields.io/badge/MongoDB-47A248?logo=mongodb&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

![PhishCease scanner](docs/screenshot.png)

### Highlights

- **Email classifier: 98.4% accuracy, 0.983 F1, 1.7% false-positive rate** on a held-out test set of 41k emails (TF-IDF + Logistic Regression, trained on 207k deduplicated emails from 9 public corpora). It beat Random Forest (F1 0.977, 40× slower to train) and Naive Bayes (0.948) on a separate validation split. Tested on a corpus it never saw, F1 ranges from 0.85 to 0.97. Details in [Model evaluation](#-model-evaluation).
- **URL classifier** scoring the hostname (character n-grams), designed to avoid a known shortcut in the PhiUSIIL dataset. Allowlist and heuristics run in front of it, and VirusTotal alongside.
- **4 Docker services** (React client, Node API, Flask ML service, MongoDB) started with one `docker compose up`.
- **Hands-free email scanning:** forward a suspicious email to the project's inbox and get an HTML threat report back.

## 🏗️ Architecture

```mermaid
flowchart LR
    U[User] -->|URL / email / file| C[React client<br/>Vercel]
    M[Gmail inbox] -->|poll Gmail API| W[Mail worker<br/>Node.js]
    C -->|REST + JWT| S[Node.js / Express API]
    W --> S
    S -->|POST /analyze| ML[Flask ML service<br/>email + URL classifiers]
    S -->|lookup| VT[VirusTotal / HIBP]
    S <-->|ScanLog, users| DB[(MongoDB)]
    W -->|HTML threat report| M
```


PhishCease is a comprehensive, full-stack application designed to detect and report phishing threats in real-time. By combining a modern web interface, a robust backend API, and a dedicated Machine Learning microservice, the system analyzes URLs, emails, and SMS messages for malicious intent.

## 🚀 Features

- **Real-Time Threat Analysis:** Submit URLs, emails, or messages for instant analysis.
- **Custom Local Machine Learning:** Dedicated Python microservice with two scikit-learn classifiers trained locally: one for email/message text (207k emails) and one for URLs (219k hostnames).
- **Automated Threat Intelligence Mailbox:** A zero-touch asynchronous Node.js worker that monitors a Gmail inbox via the Gmail REST API, automatically scans incoming emails, and replies with formatted HTML threat reports.
- **Interactive Dashboard:** View historical scan logs, data visualizations, and overall security posture.
- **Educational Module:** A comprehensive 7-Module Cybersecurity Education Series to train users on recognizing advanced threats (AI Deepfakes, Vishing, etc.).
- **Incident Simulator:** An interactive "Choose Your Own Adventure" gamified simulator to test users against real-world social engineering scenarios.
- **Secure Authentication:** User authentication and session management using JWT (JSON Web Tokens) to protect sensitive logs and personalize the user experience.
- **Containerized Deployment:** Fully Dockerized stack for seamless setup and environment consistency.

## 🛠️ Technology Stack

- **Frontend:** React.js, TailwindCSS, HTML5, CSS3, JavaScript
- **Backend:** Node.js, Express.js
- **Database:** MongoDB
- **Machine Learning:** Python, Flask, Scikit-Learn, XGBoost, Pandas, NumPy
- **Deployment:** Docker, Docker Compose

### Request flow

1. The user submits suspicious content via the **React Frontend**, OR forwards an email to the **Automated Threat Mailbox**.
2. The **Node.js Backend** receives the payload and logs a preliminary `ScanLog` to **MongoDB**.
3. The backend forwards the content to the **Python ML Microservice** for deep predictive analysis (email and URL classifiers).
4. The backend concurrently queries **Threat Intelligence APIs** (e.g., VirusTotal) for existing vulnerability reports.
5. All insights are consolidated, updated in the database, and returned to the user's dashboard (or emailed back automatically via the Gmail REST API).

## 📊 Model evaluation

Both models are retrained with `ml_service/build_email_dataset.py`, `train.py` and `train_url.py`. Each run writes its full numbers to `metrics.json` next to the model. Models are chosen on a validation split; the test split is scored once, afterwards.

### Email / message text

| | Accuracy | Precision | Recall | F1 | Legit mail flagged (FPR) |
|---|---|---|---|---|---|
| **Logistic Regression** (chosen), test set n=41,343 | **98.4%** | 98.1% | 98.5% | **0.983** | **1.7%** |
| Random Forest, validation | 97.8% | 97.7% | 97.6% | 0.977 | 2.1% |
| Complement Naive Bayes, validation | 95.2% | 96.5% | 93.2% | 0.948 | 3.1% |

**Cross-corpus check.** The model is retrained with one whole corpus left out, then scored on that corpus. This is closer to meeting a new organisation's mail:

| Held-out corpus | F1 | Recall | FPR |
|---|---|---|---|
| Enron | 0.97 | 98.0% | 2.8% |
| TREC 2005 | 0.93 | 92.2% | 5.0% |
| TREC 2007 | 0.92 | 90.9% | 7.3% |
| TREC 2006 | 0.88 | 96.5% | 7.0% |
| Ling | 0.87 | 91.5% | 3.6% |
| SpamAssassin | 0.85 | 95.5% | 11.9% |
| CEAS 2008 | 0.85 | 79.0% | 9.6% |

**Limits:** most corpora label *spam* as positive, not phishing specifically, so the model detects malicious or unwanted email in general. The corpora are 2000s–2008 era, so the cross-corpus numbers are a better guide to real-world performance than the 98%.

> **Data fix (Dec 2026):** an earlier prep script overwrote each corpus's own labels with one label per file (e.g. all of Enron → legitimate, all of CEAS → phishing), mislabelling ~100k emails. The previous 95.3% Random Forest figure was measured on those labels and has been withdrawn. `build_email_dataset.py` keeps the original labels and removes duplicates.

### URLs

| | Accuracy | Precision | Recall | F1 | FPR |
|---|---|---|---|---|---|
| **Logistic Regression** on hostnames (chosen), test set n=43,808 | **87.7%** | 91.8% | 74.7% | **0.824** | 4.2% |
| Random Forest on hostnames, validation | 87.3% | 94.8% | 70.7% | 0.810 | 2.4% |

**Why hostnames only:** in PhiUSIIL, every legitimate URL is a bare `https://www.<domain>` homepage: 0% have a path, 100% use https and start with `www.`. The earlier whole-URL model reported 99.8% accuracy by learning "has a path → phishing". It scored `https://www.bbc.com` as 0% phishing but a BBC article as 99.5%. Scoring the hostname removes that shortcut. The model still catches lookalike and throwaway domains (`paypal-login.verify-account.xyz` 100%, `appleid.apple.com.account-locked.support` 98.5%, raw IP addresses 98%). It is less sure about some legitimate domains it hasn't seen (`amazon.in` 88%), which is why the allowlist and VirusTotal sit alongside it. Real-world sanity checks are in `ml_service/models_url/metrics.json`.

## ⚙️ Prerequisites

- [Node.js](https://nodejs.org/) (v16+)
- [Python](https://www.python.org/) (v3.9+)
- [Docker & Docker Compose](https://www.docker.com/)
- [MongoDB](https://www.mongodb.com/) (Local or Atlas, if running locally without Docker)

## 🐳 Quick Start (Docker - Recommended)

The easiest way to run the entire stack (Frontend, Backend, ML Service, and MongoDB) is using Docker Compose.

```bash
# Clone the repository
git clone https://github.com/divyanshuvats10/phishing_detection_sysetm.git
cd phishing_detection_sysetm

# Build and start all services
docker compose up --build
```

Once started, the services will be available at:
- **Frontend UI:** `http://localhost:3000`
- **Backend API:** `http://localhost:5000`
- **ML Microservice:** `http://localhost:9000`

## 💻 Local Development Setup

If you prefer to run the services individually without Docker, follow these steps:

### 1. Backend Setup

```bash
cd server
npm install

# Setup environment variables
cp .env.example .env 
# Edit .env to include your local MONGO_URI and API keys

# Start the development server
npm run dev
```

### 2. Frontend Setup

```bash
cd client
npm install

# Start the React app
npm start
```

### 3. Machine Learning Service Setup

```bash
cd ml_service

# Create and activate a virtual environment
python -m venv venv
# On Windows:
venv\Scripts\activate
# On macOS/Linux:
source venv/bin/activate

# Install required ML libraries
pip install -r requirements.txt

# Start the Flask ML API
python app.py
```
*(Ensure `ML_SERVICE_URL` is correctly pointed to `http://localhost:9000` in the backend's `.env` file).*

### Demo data

To fill the Logs page and Admin dashboard, seed demo accounts (1 admin, 6 users, 4 guest sessions) and ~120 scans of real sites, look-alike phishing URLs, normal emails and phishing emails, spread over the last 30 days. Scans go through the running API, so each log holds the real model verdict.

```bash
cd server
npm run seed:demo -- --reset      # --days 45 --scans 200 to change the volume
```

Logins: `admin@demo.local` / `admin123` (users: `priya@demo.local`, `arjun@demo.local`, … same password). The simple password is only used for a local database; anywhere else a random one is generated and printed (set `SEED_PASSWORD` to choose one). It refuses a non-local `MONGO_URI` unless you pass `--yes`. With `VIRUSTOTAL_KEY` set, each scan also waits on VirusTotal's free-tier limit (4 requests a minute), so seed with the key unset or expect it to take a while.

## 🔐 Environment Variables

To fully enable Threat Intelligence integrations, configure the following keys in `server/.env`:

```env
MONGO_URI=mongodb://localhost:27017/phishing_db
PORT=5000
ML_SERVICE_URL=http://localhost:9000

# AI explanations (optional; see explainer/README.md). Empty = off.
EXPLAINER_URL=http://localhost:8000
EXPLAIN_RATE_LIMIT=10

# Threat Intelligence APIs
VIRUSTOTAL_KEY=<your_virustotal_api_key>
HIBP_API_KEY=<your_hibp_api_key>

# Automated Mailbox API (Google Cloud Console)
GMAIL_CLIENT_ID=<your_gmail_client_id>
GMAIL_CLIENT_SECRET=<your_gmail_client_secret>
GMAIL_REFRESH_TOKEN=<your_gmail_refresh_token>
```
*Note: The backend gracefully handles missing keys, but will skip external API/Mailbox features.*

Optional tuning:
- `VT_MAX_URLS_PER_EMAIL` (default 3): how many links per email are sent to VirusTotal; the ML model still checks all of them.
- `GMAIL_TLS_INSECURE` (default false): disables TLS certificate checks for Gmail. Only for local debugging behind TLS-intercepting antivirus.

## 📚 API Endpoints

- `POST /api/scan`: Accepts `{ inputType, raw, hibpAccount? }` (`hibpAccount` is an optional email address to check with Have I Been Pwned; the mail worker sends the forwarder's address). Analyzes the input using the ML service and Threat Intel APIs, then saves the consolidated result as a `ScanLog` in MongoDB.
