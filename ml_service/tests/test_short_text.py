import unittest
from unittest import mock

import analysis
from short_text import adjust_short, find_cues, word_count, MIN_WORDS


class TestShortTextGuard(unittest.TestCase):
    def test_word_count_ignores_links(self):
        self.assertEqual(word_count("hi, goto our website www.google.com"), 4)
        self.assertEqual(word_count("see https://example.com/a/b now"), 2)

    def test_long_messages_are_left_to_the_model(self):
        text = "the quarterly report is attached and we can go over the numbers in our meeting on thursday"
        self.assertGreaterEqual(word_count(text), MIN_WORDS)
        self.assertIsNone(adjust_short(99.0, text))

    def test_short_message_without_cues_is_capped_below_suspicious(self):
        for text in ["hello", "hi, goto our website www.google.com", "your order has shipped and will arrive on monday"]:
            r = adjust_short(98.0, text)
            self.assertLess(r["score"], 40, text)
            self.assertEqual(r["cues"], {})

    def test_one_cue_caps_at_suspicious(self):
        self.assertLess(adjust_short(1.2, "please update the doc today")["score"], 40)
        self.assertLessEqual(adjust_short(99.0, "your account profile has expired")["score"], 70)

    def test_real_short_phishing_wording_is_recognised(self):
        r = adjust_short(95.0, "your account has been temporarily restricted for verification")
        self.assertGreater(r["score"], 70)
        self.assertEqual(len(r["cues"]), 2)

    def test_long_non_latin_text_is_left_to_the_model(self):
        text = "尊敬的客户，您的账户因安全原因已被暂时冻结，请立即点击下面的链接验证您的身份信息，否则账户将在二十四小时内被永久关闭。" * 2
        self.assertLess(word_count(text), MIN_WORDS)
        self.assertIsNone(adjust_short(90.0, text))

    def test_two_or_three_cue_kinds_raise_the_score(self):
        self.assertGreaterEqual(adjust_short(10.0, "send me 5 gift cards, i'm in a meeting")["score"], 60)
        r = adjust_short(14.0, "your password expires today. update it at http://office365-reset.top")
        self.assertGreaterEqual(r["score"], 85)
        self.assertEqual(len(r["cues"]), 3)

    def test_model_can_still_score_higher_than_the_floor(self):
        self.assertEqual(adjust_short(99.9, "your account is suspended. verify now")["score"], 99.9)

    def test_cue_phrases_are_quoted(self):
        cues = find_cues("URGENT: confirm your bank details")
        self.assertEqual(cues["asks for credentials or payment details"], "bank details")


class TestShortTextInAnalyze(unittest.TestCase):
    """simple_analyze with a fake model that always says 98% phishing."""

    def setUp(self):
        model = mock.Mock()
        model.predict_proba.return_value = [[0.02, 0.98]]
        vec = mock.Mock()
        p = mock.patch.object(analysis, "load_model", return_value=(model, vec))
        p.start()
        self.addCleanup(p.stop)

    def test_short_harmless_email_is_legitimate(self):
        r = analysis.simple_analyze("email", "hi, goto our website www.google.com")
        self.assertEqual(r["classification"], "legitimate")
        self.assertEqual(r["explain"]["method"], "short_text")
        self.assertEqual(r["explain"]["phishing_probability"], 98.0)

    def test_long_email_keeps_model_verdict(self):
        text = "dear customer your account has been flagged and you must review the attached statement before the deadline next week"
        r = analysis.simple_analyze("email", text)
        self.assertEqual(r["classification"], "phishing")
        self.assertEqual(r["explain"]["method"], "trained_model")


if __name__ == "__main__":
    unittest.main()
