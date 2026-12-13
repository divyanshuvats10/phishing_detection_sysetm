import unittest
from unittest import mock

import analysis
from analysis import simple_analyze

NO_MODEL = (None, None)


class TestHeuristicFallback(unittest.TestCase):
    """Used when no trained model is available: patch the loaders to return nothing."""

    def setUp(self):
        patches = [mock.patch.object(analysis, "load_model", return_value=NO_MODEL),
                   mock.patch.object(analysis, "load_url_model", return_value=NO_MODEL)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def test_legitimate_text(self):
        res = simple_analyze('email', 'Hello, this is a normal message with no suspicious content.')
        self.assertIn(res['classification'], ['legitimate', 'unknown'])
        self.assertIsInstance(res['score'], int)

    def test_phishing_text(self):
        res = simple_analyze('email', 'Please login to confirm your account: http://malicious.example.com')
        self.assertEqual(res['classification'], 'phishing')
        self.assertGreaterEqual(res['score'], 80)

    def test_urls_count(self):
        res = simple_analyze('url', 'Visit http://a.com and http://b.com')
        self.assertEqual(res['classification'], 'phishing')
        self.assertEqual(res['explain']['urls_found'], 2)


@unittest.skipUnless(analysis.load_model()[0] is not None, "trained email model not present")
class TestTrainedEmailModel(unittest.TestCase):

    def test_obvious_phishing_scores_high(self):
        text = ("Your account has been suspended. Verify your identity within 24 hours or it will be "
                "closed. Click here to confirm your password and billing details.")
        res = simple_analyze('email', text)
        self.assertEqual(res['explain']['method'], 'trained_model')
        self.assertGreaterEqual(res['score'], 70)

    def test_ordinary_email_scores_low(self):
        text = ("Hi team, attaching the minutes from Tuesday's project meeting. Please review the action "
                "items and let me know if I missed anything before Friday. Thanks, Priya")
        self.assertLess(simple_analyze('email', text)['score'], 40)


@unittest.skipUnless(analysis.load_url_model()[0] is not None, "trained URL model not present")
class TestTrainedUrlModel(unittest.TestCase):

    def test_deep_link_scores_like_its_homepage(self):
        # Regression test for the PhiUSIIL shortcut ("has a path -> phishing")
        home = simple_analyze('url', 'https://www.bbc.co.uk')['score']
        article = simple_analyze('url', 'https://www.bbc.co.uk/news/world-asia-india-68000000')['score']
        self.assertEqual(home, article)


if __name__ == '__main__':
    unittest.main()
