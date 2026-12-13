"""
Build the email training set from the raw corpora in DataSet/8339691.

Replaces prep_raw_dataset.py, which overwrote every file's own labels with one
label per file (e.g. all of Enron -> legitimate, all of CEAS_08 -> phishing).
Those corpora contain both classes, so that mapping mislabelled ~100k emails and
taught the model "which corpus is this from" instead of "is this malicious".

This script:
  - keeps each file's own `label` column (1 = phishing/spam, 0 = legitimate)
  - builds `text` as subject + body
  - drops empty texts, then exact duplicates after normalising whitespace/case
    (duplicates across the train/test split inflate accuracy); texts that appear
    with BOTH labels are dropped entirely
  - keeps a `source` column so training can test cross-corpus generalisation

Output: ml_service/data/email_dataset.csv (git-ignored)

Usage:
    python build_email_dataset.py [--raw-dir ../DataSet/8339691] [--out data/email_dataset.csv]
"""

import argparse
import csv
import glob
import os
import re

import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_RAW = os.path.join(HERE, "..", "DataSet", "8339691")
DEFAULT_OUT = os.path.join(HERE, "data", "email_dataset.csv")

# Files that are subsets/duplicates of other files are skipped to avoid double counting.
SKIP = {"Nazario_5", "Nigerian_5"}  # 50/50 resamples of Nazario / Nigerian_Fraud mixed with ham

_ws = re.compile(r"\s+")


def load_corpus(path):
    df = pd.read_csv(path, engine="python")  # some bodies are too large for the C parser
    subject = df["subject"].fillna("").astype(str) if "subject" in df else ""
    body = df["body"].fillna("").astype(str)
    out = pd.DataFrame({
        "text": (subject + "\n" + body).str.strip(),
        "label": pd.to_numeric(df["label"], errors="coerce"),
        "source": os.path.splitext(os.path.basename(path))[0],
    })
    return out.dropna(subset=["label"]).astype({"label": int})


def build(raw_dir):
    csv.field_size_limit(2**31 - 1)
    frames = []
    for path in sorted(glob.glob(os.path.join(raw_dir, "*.csv"))):
        name = os.path.splitext(os.path.basename(path))[0]
        if name in SKIP:
            print(f"skip   {name} (resampled subset of another file)")
            continue
        df = load_corpus(path)
        print(f"load   {name:16} {len(df):7} rows  labels={df['label'].value_counts().to_dict()}")
        frames.append(df)

    data = pd.concat(frames, ignore_index=True)
    data = data[data["label"].isin([0, 1])]
    data = data[data["text"].str.len() >= 20]  # near-empty messages carry no signal

    key = data["text"].str.lower().str.replace(_ws, " ", regex=True).str.strip()
    conflicting = data["label"].groupby(key).transform("nunique") > 1
    before = len(data)
    data = data[~conflicting].assign(_key=key).drop_duplicates("_key").drop(columns="_key")
    print(f"\ndedupe {before} -> {len(data)} rows "
          f"({int(conflicting.sum())} rows had conflicting labels and were dropped)")
    print(f"final  labels={data['label'].value_counts().to_dict()}")
    print(data.groupby("source")["label"].agg(rows="size", phishing="sum").to_string())
    return data.reset_index(drop=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw-dir", default=DEFAULT_RAW)
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()

    dataset = build(args.raw_dir)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    dataset.to_csv(args.out, index=False)
    print(f"\nwrote {args.out}")
