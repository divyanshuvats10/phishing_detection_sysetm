# Training the ML models

The ML service uses two scikit-learn classifiers, each with a rule-based fallback:

| Model | Files loaded by `analysis.py` | Trained by |
|---|---|---|
| Email / message text | `models/model.joblib` + `models/vectorizer.joblib` | `build_email_dataset.py`, then `train.py` |
| URL (hostname) | `models_url/url_model.joblib` + `models_url/url_vectorizer.joblib` | `train_url.py` |

Each training run also writes `metrics.json` next to the model, with the dataset size, every candidate's validation scores, the chosen model, test scores and extra checks. The README's [Model evaluation](../README.md#-model-evaluation) section summarises them.

## Setup

```powershell
cd D:\Study\BTech\CapStone\Project\ml_service
.\venv\Scripts\activate
pip install -r requirements.txt
```

Datasets go in `DataSet/` at the project root (git-ignored):

- `DataSet/8339691/*.csv`: email corpora (CEAS_08, Enron, Ling, Nazario, Nigerian_Fraud, SpamAssasin, TREC_05/06/07), with columns `subject`, `body`, `label`
- `DataSet/phiusiil+phishing+url+dataset/PhiUSIIL_Phishing_URL_Dataset.csv`

## Email model

```powershell
python build_email_dataset.py     # -> data/email_dataset.csv (~207k emails, ~1 min)
python train.py                   # ~10 min; add --skip-rf to skip Random Forest (~1 min total)
```

`build_email_dataset.py`:
- **keeps each corpus's own labels** (`1` = phishing/spam, `0` = legitimate). Most corpora contain both classes, so labelling a whole file as one class is wrong. An earlier script did that and mislabelled ~100k emails.
- builds `text` from the subject and body, drops near-empty messages, and removes exact duplicates (after normalising case and whitespace) so the same email can't sit in both train and test
- skips `Nazario_5` and `Nigerian_5`, which are resampled copies of other files
- keeps a `source` column for the cross-corpus check

`train.py`:
1. Splits 70% train / 10% validation / 20% test (stratified, seed 42).
2. Fits TF-IDF (word 1–2-grams, 20k features) on the training split only.
3. Trains Logistic Regression, Complement Naive Bayes and Random Forest, and **chooses by validation F1**.
4. Refits the winner on train + validation and scores the **test split once**.
5. **Cross-corpus check:** retrains with each large corpus held out and scores on it. This is the best estimate of performance on unfamiliar mail.

## URL model

```powershell
python train_url.py               # ~10 min (Random Forest is the slow part)
```

The URL model scores the **hostname only**: lowercased, with scheme, credentials, port, path, query and `www.` removed (`url_features.py`). `analysis.py` applies the same function at prediction time.

Why: in PhiUSIIL every legitimate URL is a bare `https://www.<domain>` homepage, so a model given whole URLs learns "has a path / no www / http → phishing". It reached 99.8% accuracy that way but flagged ordinary article links as phishing. On hostnames the honest test accuracy is ~88% (F1 0.82). `train_url.py` also scores a small set of real-world URLs (`SANITY` in the script) and records the results in `metrics.json`, to catch shortcut learning early.

Hosts are deduplicated before splitting, and hosts seen with both labels are dropped.

## Using new models

`analysis.py` loads the models once, lazily. Restart the ML service after retraining:

```powershell
python app.py
```

## Tests

```powershell
$env:PYTHONPATH='.'; python -m unittest discover -s tests -t tests
```

These cover the heuristic fallback, the URL normalisation, and behaviour checks on the trained models. One of them is a regression test that a homepage and a deep link on the same site get the same URL score.

## Notes

- Scores above 70 are classified `phishing`, 40–70 `unknown`, below 40 `legitimate`.
- Retrain if you add data. The cross-corpus numbers show performance drops on mail unlike the training data, so newer and more varied samples help most.
- The email corpora mostly label spam as positive, not phishing alone, so the model flags malicious or unwanted email in general.

## Known limitation: short messages

About 80% of training rows with 12 words or fewer are labelled phishing (mostly short spam from the TREC and CEAS corpora), so the email model learned that a short message is probably phishing: on its own it scores "hello" at about 99%. `short_text.py` corrects this at prediction time for English text under 12 words and 120 characters:

| Phishing cue kinds in the text | Effect on the model's score |
|---|---|
| none | capped at 35 (clean); the verdict rests on any links, which the server scores separately |
| one | capped at 69 (at most suspicious) |
| two | at least 60 |
| three or more | at least 85 |

Cue kinds: asks for credentials or payment details; asks the reader to act on their account; threatens or rushes; offers money or prizes; asks for secrecy. Mostly non-Latin text is left to the model unchanged. Measured on the dataset's short rows: legitimate messages flagged as phishing fell from 86 to 1 (of 1,299); of the 18 short emails from the Nazario phishing corpus, 15 are still flagged phishing or suspicious. The 3 it misses are an HTML fragment, an encoded subject line and a short Chinese message. The proper fix is training data with realistic short legitimate messages.
