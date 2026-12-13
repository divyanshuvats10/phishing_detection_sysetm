"""
Train the email phishing/spam classifier.

    python build_email_dataset.py          # once: builds data/email_dataset.csv
    python train.py [--data data/email_dataset.csv] [--model_dir ./models] [--skip-rf]

Evaluation is set up so the reported numbers are honest:
  - split 70% train / 10% validation / 20% test (stratified, fixed seed)
  - TF-IDF is fitted on the training split only
  - the model is CHOSEN by F1 on the validation split; the test split is scored once,
    after the choice, so the test numbers aren't tuned to it
  - a cross-corpus check retrains the chosen model type with one whole corpus held out
    and scores it on that corpus: a much harder test of whether it generalises to email
    it has never seen the like of

Saves model.joblib + vectorizer.joblib (the pair analysis.py loads) and metrics.json.
"""

import argparse
import json
import os
import time
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score,
                             precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import ComplementNB

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = 42


def make_vectorizer():
    return TfidfVectorizer(max_features=20000, ngram_range=(1, 2), min_df=3, max_df=0.9,
                           sublinear_tf=True, strip_accents="unicode")


def candidates(skip_rf):
    models = {
        "LogisticRegression": lambda: LogisticRegression(max_iter=2000, C=4.0, solver="liblinear"),
        "ComplementNB": lambda: ComplementNB(alpha=0.3),
    }
    if not skip_rf:
        models["RandomForest"] = lambda: RandomForestClassifier(
            n_estimators=150, n_jobs=-1, random_state=SEED, min_samples_leaf=1)
    return models


def scores(y_true, proba, threshold=0.5):
    y_pred = (proba >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    out = {
        "accuracy": accuracy_score(y_true, y_pred),
        "precision": precision_score(y_true, y_pred, zero_division=0),
        "recall": recall_score(y_true, y_pred, zero_division=0),
        "f1": f1_score(y_true, y_pred, zero_division=0),
        # share of legitimate mail wrongly flagged: the number users feel most
        "false_positive_rate": fp / (fp + tn) if (fp + tn) else None,
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
        "n": int(len(y_true)),
    }
    if len(set(y_true)) == 2:
        out["roc_auc"] = roc_auc_score(y_true, proba)
    return {k: (round(float(v), 4) if isinstance(v, (float, np.floating)) else v) for k, v in out.items()}


def fmt(name, s):
    fpr = f"{s['false_positive_rate']:.4f}" if s.get("false_positive_rate") is not None else "  n/a "
    auc = f"{s['roc_auc']:.4f}" if "roc_auc" in s else "  n/a "
    return (f"{name:22} acc={s['accuracy']:.4f} prec={s['precision']:.4f} rec={s['recall']:.4f} "
            f"f1={s['f1']:.4f} fpr={fpr} auc={auc}  (n={s['n']})")


def cross_corpus(df, model_factory, min_rows=2000):
    """Leave-one-corpus-out: train on everything else, score on the held-out corpus."""
    results = {}
    for source in sorted(df["source"].unique()):
        test = df[df["source"] == source]
        if len(test) < min_rows:
            continue  # tiny corpora are still in training; too small to score alone
        train = df[df["source"] != source]
        vec = make_vectorizer()
        model = model_factory()
        model.fit(vec.fit_transform(train["text"]), train["label"])
        proba = model.predict_proba(vec.transform(test["text"]))[:, 1]
        results[source] = scores(test["label"].to_numpy(), proba)
        print("  " + fmt(f"held out {source}", results[source]))
    return results


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default=os.path.join(HERE, "data", "email_dataset.csv"))
    ap.add_argument("--model_dir", default=os.path.join(HERE, "models"))
    ap.add_argument("--skip-rf", action="store_true", help="skip RandomForest (slowest to train)")
    ap.add_argument("--skip-cross-corpus", action="store_true")
    args = ap.parse_args()

    df = pd.read_csv(args.data).dropna(subset=["text", "label"])
    df["label"] = df["label"].astype(int)
    print(f"Loaded {len(df)} emails: {df['label'].value_counts().to_dict()}")

    train_df, test_df = train_test_split(df, test_size=0.2, random_state=SEED, stratify=df["label"])
    fit_df, val_df = train_test_split(train_df, test_size=0.125, random_state=SEED, stratify=train_df["label"])
    print(f"Split: train={len(fit_df)} validation={len(val_df)} test={len(test_df)}")

    vec = make_vectorizer()
    X_fit = vec.fit_transform(fit_df["text"])
    X_val = vec.transform(val_df["text"])

    print("\nValidation (used to choose the model):")
    val_results, fitted, factories = {}, {}, candidates(args.skip_rf)
    for name, factory in factories.items():
        t0 = time.time()
        model = factory().fit(X_fit, fit_df["label"])
        val_results[name] = scores(val_df["label"].to_numpy(), model.predict_proba(X_val)[:, 1])
        val_results[name]["train_seconds"] = round(time.time() - t0, 1)
        fitted[name] = model
        print("  " + fmt(name, val_results[name]) + f"  [{val_results[name]['train_seconds']}s]")

    best = max(val_results, key=lambda n: val_results[n]["f1"])
    print(f"\nChosen by validation F1: {best}")

    # Refit the chosen model on train+validation, then score the untouched test split once
    final_vec = make_vectorizer()
    X_train = final_vec.fit_transform(train_df["text"])
    final_model = factories[best]().fit(X_train, train_df["label"])
    test_proba = final_model.predict_proba(final_vec.transform(test_df["text"]))[:, 1]
    test_scores = scores(test_df["label"].to_numpy(), test_proba)
    print("\nTest (scored once):")
    print("  " + fmt(best, test_scores))

    cross = {}
    if not args.skip_cross_corpus:
        print(f"\nCross-corpus check ({best}, one corpus held out at a time):")
        cross = cross_corpus(df, factories[best])

    os.makedirs(args.model_dir, exist_ok=True)
    joblib.dump(final_model, os.path.join(args.model_dir, "model.joblib"), compress=3)
    joblib.dump(final_vec, os.path.join(args.model_dir, "vectorizer.joblib"), compress=3)
    metrics = {
        "trained_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
        "dataset": {"rows": int(len(df)), "labels": {str(k): int(v) for k, v in df["label"].value_counts().items()},
                    "sources": df["source"].value_counts().to_dict()},
        "split": {"train": len(fit_df), "validation": len(val_df), "test": len(test_df), "seed": SEED},
        "vectorizer": {"type": "TF-IDF word 1-2 grams", "max_features": 20000},
        "validation": val_results,
        "chosen_model": best,
        "test": test_scores,
        "cross_corpus": cross,
    }
    with open(os.path.join(args.model_dir, "metrics.json"), "w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2)
    print(f"\nSaved {best} model, vectorizer and metrics.json to {args.model_dir}")


if __name__ == "__main__":
    main()
