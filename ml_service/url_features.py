"""
What the URL model sees. Used by BOTH train_url.py and analysis.py, so training and
inference always transform URLs identically.

The model scores the hostname only, lowercased, with the scheme, credentials, port,
path, query and a leading "www." removed.

Why: in the PhiUSIIL dataset every legitimate URL is a bare homepage
("https://www.<domain>"): 0% have a path, 100% use https and 100% start with www.
A model trained on whole URLs learns "has a path / no www / http -> phishing", e.g. it
scored https://www.bbc.com as 0% phishing but a BBC article URL as 99.5%. Stripping those
parts removes the shortcut and leaves real signals in the hostname: odd TLDs, hyphens,
brand names inside other domains, long subdomain chains, raw IP addresses.
Path-based signals (/login.php, @ tricks) are left to the heuristics and VirusTotal.
"""

from urllib.parse import urlsplit


def url_to_model_input(url: str) -> str:
    raw = (url or "").strip().lower()
    if not raw:
        return ""
    if "://" not in raw:
        raw = "http://" + raw
    try:
        host = urlsplit(raw).hostname or ""
    except ValueError:
        host = ""
    if not host:  # unparseable: fall back to the text before the first slash
        host = raw.split("://", 1)[-1].split("/", 1)[0].split("@")[-1].split(":")[0]
    if host.startswith("www."):
        host = host[4:]
    return host.rstrip(".")
