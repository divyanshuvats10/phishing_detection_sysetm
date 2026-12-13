import unittest

from url_features import url_to_model_input


class TestUrlToModelInput(unittest.TestCase):

    def test_strips_scheme_www_path_query_and_case(self):
        self.assertEqual(url_to_model_input("https://www.BBC.com/news/x?y=1#top"), "bbc.com")

    def test_homepage_and_deep_link_look_the_same(self):
        # The dataset shortcut: legit URLs were all bare homepages. Both must map to the same input.
        self.assertEqual(url_to_model_input("https://www.bbc.com"),
                         url_to_model_input("https://www.bbc.com/news/world-asia-india-68000000"))

    def test_http_vs_https_is_ignored(self):
        self.assertEqual(url_to_model_input("http://example.org"), url_to_model_input("https://example.org"))

    def test_drops_credentials_and_port_keeps_deceptive_host(self):
        self.assertEqual(url_to_model_input("http://user:pw@paypal.com.evil.xyz:8080/a"), "paypal.com.evil.xyz")

    def test_bare_domain_and_ip(self):
        self.assertEqual(url_to_model_input("192.168.1.1/login"), "192.168.1.1")
        self.assertEqual(url_to_model_input("www.example.org."), "example.org")

    def test_empty(self):
        self.assertEqual(url_to_model_input(""), "")
        self.assertEqual(url_to_model_input(None), "")


if __name__ == "__main__":
    unittest.main()
