"""Guard for very short emails/messages.

The email model is trained on corpora where short messages are mostly spam
(about 80% of training rows with 12 words or fewer are labelled phishing), so
for a short message its output is mostly that prior: "hello" scores ~99%.
Below MIN_WORDS the model's score is graded by the phishing cues in the text:
no cue caps it below "suspicious", one kind of cue caps it at "suspicious",
and two or more kinds let the model decide (with a floor). Links inside the
message are scanned separately by the server, so a short message with a bad
link is still caught there.
"""
import os
import re

MIN_WORDS = int(os.environ.get('EMAIL_MIN_WORDS', '12'))
# Text must also be short in characters: word_count only sees Latin letters, so
# a long Chinese, Korean or encoded email must not be mistaken for a short one.
MAX_SHORT_CHARS = 120
# Text with this many non-Latin letters (Chinese, Korean, Arabic...) is left to
# the model as before: the cue lists are English, so the guard can't judge it.
NON_LATIN_LETTERS = 20

# Caps on the model's score for short text (the verdict cut-offs are 40 and 70).
NO_CUE_CAP = 35    # stays "legitimate"
ONE_CUE_CAP = 69   # at most "suspicious"

CUES = {
    'asks for credentials or payment details': re.compile(
        r"\b(passwords?|passcode|otp|one[- ]time code|pin|login details|credentials|bank details|card details|"
        r"card number|cvv|kyc|ssn|social security|account number|security questions?|"
        r"billing (information|info|details)|payment (information|details|method))\b"),
    'asks the reader to act on their account': re.compile(
        r"\b(verif\w*|confirm\w*|validat\w*|unlock|re-?activat\w*|updat\w*|claim|log ?in|sign ?in|"
        r"register your|re-?enter|click (here|below|the link))\b"),
    'threatens or rushes the reader': re.compile(
        r"\b(suspend\w*|restrict\w*|limited access|block(ed)?|lock(ed)?|clos(ed|ure|ing)|shut ?down|"
        r"deactivat\w*|terminat\w*|expir\w*|unauthori[sz]ed|untrusted|unusual (activity|sign-?in)|"
        r"suspicious activity|having (some )?trouble with your|urgent(ly)?|immediately|asap|final notice|"
        r"action required|within \d+ ?(hours?|hrs?|minutes?|mins?|days?))\b"),
    'offers money or prizes': re.compile(
        r"(\bgift ?cards?\b|\byou (have )?won\b|\bwinner\b|\bprize\b|\blottery\b|\breward\b|\brefund\b|"
        r"\bcash ?back\b|\bwire transfer\b|[$£€₹]\s?\d|\brs\.? ?\d)"),
    'asks for secrecy': re.compile(
        r"\b(confidential|don'?t tell|keep this between us|in a (board )?meeting|can'?t talk)\b"),
}


def word_count(text):
    """Words of 2+ letters, ignoring links (they are scored separately)."""
    no_links = re.sub(r"\S*(https?://|www\.)\S*", " ", text or '')
    return len(re.findall(r"[a-z]{2,}", no_links.lower()))


def visible_chars(text):
    """Non-space characters outside links."""
    no_links = re.sub(r"\S*(https?://|www\.)\S*", " ", text or '')
    return len(re.sub(r"\s+", "", no_links))


def non_latin_letters(text):
    return sum(1 for ch in (text or '') if ch.isalpha() and not ch.isascii())


def find_cues(text):
    """Return {category: matched phrase} for every cue category present."""
    lowered = (text or '').lower()
    found = {}
    for label, pattern in CUES.items():
        m = pattern.search(lowered)
        if m:
            found[label] = m.group(0).strip()
    return found


def adjust_short(phishing_prob, text):
    """
    For a message under MIN_WORDS words, turn the model's phishing probability
    (0-100) into a score backed by cues. Returns None when the message is long
    enough for the model to be trusted as is.
    """
    words = word_count(text)
    if (words >= MIN_WORDS or visible_chars(text) > MAX_SHORT_CHARS
            or non_latin_letters(text) >= NON_LATIN_LETTERS):
        return None
    cues = find_cues(text)
    k = len(cues)
    if k >= 3:
        score = max(phishing_prob, 85)
    elif k == 2:
        score = max(phishing_prob, 60)
    elif k == 1:
        score = min(phishing_prob, ONE_CUE_CAP)
    else:
        score = min(phishing_prob, NO_CUE_CAP)
    return {
        'score': score,
        'word_count': words,
        'cues': cues,
        'message': (
            f'Only {words} words: too short for the text model alone. '
            + (f'{k} kinds of phishing cue found.' if k >= 2
               else 'One kind of phishing cue found, so it can be at most suspicious.' if k == 1
               else 'No phishing cues found, so the verdict rests on any links.')
        ),
    }
