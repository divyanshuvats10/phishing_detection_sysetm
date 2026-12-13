"""
Train the URL phishing classifier on the PhiUSIIL dataset.

    python train_url.py --data ../DataSet/phiusiil+phishing+url+dataset/PhiUSIIL_Phishing_URL_Dataset.csv

The model scores the HOSTNAME only (see url_features.py for why: PhiUSIIL's legitimate
URLs are all bare https://www.<domain> homepages, so whole-URL models learn
"has a path -> phishing"). Hosts are deduplicated before splitting so the same host
never appears in both train and test.

Evaluation mirrors train.py: 70/10/20 split, model chosen on validation F1, test scored
once. A small "sanity set" of real-world URLs is scored too and saved with the metrics.

Saves url_model.joblib + url_vectorizer.joblib (loaded by analysis.py) and metrics.json.
"""

import argparse
import json
import os
import time
from datetime import datetime, timezone

import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split

from train import SEED, fmt, scores
from url_features import url_to_model_input

HERE = os.path.dirname(os.path.abspath(__file__))

# Real URLs, not from the dataset: a smoke test for shortcut learning.
SANITY = [
    ("https://www.bbc.com/news/world-asia-india-68000000", 0),
    ("https://docs.python.org/3/library/csv.html", 0),
    ("https://www.amazon.in/dp/B0CX23V2ZK", 0),
    ("https://www.irctc.co.in/nget/train-search", 0),
    ("https://timesofindia.indiatimes.com/india/article123.cms", 0),
    ("https://www.onlinesbi.sbi/", 0),
    ("http://example.org", 0),
    ("http://paypal-login.verify-account.xyz/signin", 1),
    ("https://secure-sbi-netbanking.top/login.php", 1),
    ("http://192.168.13.7/hdfc/kyc-update", 1),
    ("https://appleid.apple.com.account-locked.support/", 1),
    ("https://amaz0n-refund-claims.online/", 1),
]


def make_vectorizer():
    return TfidfVectorizer(analyzer="char", ngram_range=(2, 5), max_features=20000,
                           min_df=2, sublinear_tf=True)


def candidates():
    return {
        "LogisticRegression": lambda: LogisticRegression(max_iter=2000, C=4.0, solver="liblinear"),
        "RandomForest": lambda: RandomForestClassifier(n_estimators=200, n_jobs=-1, random_state=SEED),
    }


def load_hosts(path):
    df = pd.read_csv(path, usecols=["URL", "label"])
    # PhiUSIIL uses 1 = legitimate, 0 = phishing; this project uses 1 = phishing
    df["label"] = 1 - df["label"].astype(int)
    df["host"] = df["URL"].astype(str).map(url_to_model_input)
    df = df[df["host"].str.len() > 0]
    conflicting = df.groupby("host")["label"].transform("nunique") > 1
    print(f"Loaded {len(df)} URLs -> {df['host'].nunique()} unique hosts "
          f"({df.loc[conflicting, 'host'].nunique()} hosts with both labels dropped)")
    hosts = df[~conflicting].drop_duplicates("host")[["host", "label"]].reset_index(drop=True)
    print(f"Hosts: {len(hosts)}  labels={hosts['label'].value_counts().to_dict()}")
    return hosts


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=os.path.join(HERE, "..", "DataSet", "phiusiil+phishing+url+dataset",
                                                   "PhiUSIIL_Phishing_URL_Dataset.csv"))
    ap.add_argument("--model_dir", default=os.path.join(HERE, "models_url"))
    args = ap.parse_args()

    df = load_hosts(args.data)
    train_df, test_df = train_test_split(df, test_size=0.2, random_state=SEED, stratify=df["label"])
    fit_df, val_df = train_test_split(train_df, test_size=0.125, random_state=SEED, stratify=train_df["label"])
    print(f"Split: train={len(fit_df)} validation={len(val_df)} test={len(test_df)}")

    vec = make_vectorizer()
    X_fit, X_val = vec.fit_transform(fit_df["host"]), None
    X_val = vec.transform(val_df["host"])

    print("\nValidation (used to choose the model):")
    val_results, factories = {}, candidates()
    for name, factory in factories.items():
        t0 = time.time()
        model = factory().fit(X_fit, fit_df["label"])
        val_results[name] = scores(val_df["label"].to_numpy(), model.predict_proba(X_val)[:, 1])
        val_results[name]["train_seconds"] = round(time.time() - t0, 1)
        print("  " + fmt(name, val_results[name]) + f"  [{val_results[name]['train_seconds']}s]")

    best = max(val_results, key=lambda n: val_results[n]["f1"])
    print(f"\nChosen by validation F1: {best}")

    final_vec = make_vectorizer()
    final_model = factories[best]().fit(final_vec.fit_transform(train_df["host"]), train_df["label"])
    test_scores = scores(test_df["label"].to_numpy(),
                         final_model.predict_proba(final_vec.transform(test_df["host"]))[:, 1])
    print("\nTest (scored once):")
    print("  " + fmt(best, test_scores))

    print("\nSanity set (real URLs, not in the dataset):")
    sanity = []
    for url, label in SANITY:
        p = float(final_model.predict_proba(final_vec.transform([url_to_model_input(url)]))[0, 1])
        sanity.append({"url": url, "expected": "phishing" if label else "legitimate", "phishing_probability": round(p, 3)})
        print(f"  {p * 100:5.1f}% phishing  (expected {'phishing' if label else 'legitimate':10})  {url}")

    os.makedirs(args.model_dir, exist_ok=True)
    joblib.dump(final_model, os.path.join(args.model_dir, "url_model.joblib"), compress=3)
    joblib.dump(final_vec, os.path.join(args.model_dir, "url_vectorizer.joblib"), compress=3)
    with open(os.path.join(args.model_dir, "metrics.json"), "w", encoding="utf-8") as f:
        json.dump({
            "trained_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
            "input": "hostname only (url_features.url_to_model_input)",
            "dataset": {"unique_hosts": int(len(df)), "labels": {str(k): int(v) for k, v in df["label"].value_counts().items()}},
            "split": {"train": len(fit_df), "validation": len(val_df), "test": len(test_df), "seed": SEED},
            "validation": val_results,
            "chosen_model": best,
            "test": test_scores,
            "sanity_set": sanity,
        }, f, indent=2)
    print(f"\nSaved {best} URL model, vectorizer and metrics.json to {args.model_dir}")


if __name__ == "__main__":
    main()
