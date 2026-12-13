import re
import os
import joblib
from urllib.parse import urlparse

try:  # works both as a package (ml_service.analysis) and as a script in ml_service/
    from .url_features import url_to_model_input
    from .short_text import adjust_short
except ImportError:
    from url_features import url_to_model_input
    from short_text import adjust_short

# Global model and vectorizer (lazy-loaded on first use)
_model = None
_vectorizer = None
MODEL_DIR = os.path.join(os.path.dirname(__file__), 'models')

_url_model = None
_url_vectorizer = None
URL_MODEL_DIR = os.path.join(os.path.dirname(__file__), 'models_url')

def load_url_model():
    """Load trained URL model and vectorizer if they exist; otherwise None"""
    global _url_model, _url_vectorizer
    if _url_model is not None and _url_vectorizer is not None:
        return _url_model, _url_vectorizer
    
    model_path = os.path.join(URL_MODEL_DIR, 'url_model.joblib')
    vectorizer_path = os.path.join(URL_MODEL_DIR, 'url_vectorizer.joblib')
    
    if os.path.exists(model_path) and os.path.exists(vectorizer_path):
        try:
            _url_model = joblib.load(model_path)
            _url_vectorizer = joblib.load(vectorizer_path)
            print(f"[ML] Loaded URL model from {URL_MODEL_DIR}")
            return _url_model, _url_vectorizer
        except Exception as e:
            print(f"[ML] Failed to load URL model: {e}")
    
    return None, None


def load_model():
    """Load trained model and vectorizer if they exist; otherwise None"""
    global _model, _vectorizer
    if _model is not None and _vectorizer is not None:
        return _model, _vectorizer
    
    model_path = os.path.join(MODEL_DIR, 'model.joblib')
    vectorizer_path = os.path.join(MODEL_DIR, 'vectorizer.joblib')
    
    if os.path.exists(model_path) and os.path.exists(vectorizer_path):
        try:
            _model = joblib.load(model_path)
            _vectorizer = joblib.load(vectorizer_path)
            print(f"[ML] Loaded model from {MODEL_DIR}")
            return _model, _vectorizer
        except Exception as e:
            print(f"[ML] Failed to load model: {e}")
    
    return None, None


def simple_analyze(input_type, raw):
    """
    Analyze text using trained model (if available) or heuristic fallback.
    
    Returns:
        {
            'classification': 'phishing'|'legitimate'|'unknown',
            'score': <0-100>,
            'explain': {
                'method': 'model'|'heuristic',
                ...
            }
        }
    """
    text = (raw or '').lower().strip()
    
    # 1. Quick Allowlist Check for URLs
    if input_type == 'url':
        try:
            # urlparse needs a scheme to properly parse the netloc
            parse_url = text if text.startswith('http') else 'http://' + text
            domain = urlparse(parse_url).netloc.split(':')[0]
            if domain.startswith('www.'):
                domain = domain[4:]
                
            allowlist = {
                # General / Social / Media
                'google.com', 'facebook.com', 'youtube.com', 'twitter.com', 'linkedin.com', 
                'instagram.com', 'reddit.com', 'bing.com', 'whatsapp.com', 'spotify.com', 
                'twitch.tv', 'netflix.com', 'wikipedia.org', 'yahoo.com', 'tiktok.com', 
                'pinterest.com', 'quora.com', 'vimeo.com', 'medium.com', 'nytimes.com',
                
                # Tech / Dev / Cloud
                'github.com', 'microsoft.com', 'apple.com', 'adobe.com', 'office.com', 
                'zoom.us', 'cloudflare.com', 'discord.com', 'slack.com', 'aws.amazon.com', 
                'dropbox.com', 'mongodb.com', 'vercel.com', 'render.com', 'netlify.com', 
                'heroku.com', 'docker.com', 'kubernetes.io', 'stackoverflow.com', 
                'gitlab.com', 'bitbucket.org', 'atlassian.com',
                
                # Study / Education
                'coursera.org', 'edx.org', 'udemy.com', 'khanacademy.org', 'quizlet.com', 
                'chegg.com', 'instructure.com', 'blackboard.com', 'mit.edu', 'stanford.edu', 
                'harvard.edu', 'researchgate.net', 'academia.edu',
                
                # Finance / Trust (Safe if exact match)
                'paypal.com', 'chase.com', 'bankofamerica.com', 'wellsfargo.com', 'stripe.com'
            }
            
            # Check if domain matches allowlist exactly OR is a valid subdomain
            is_allowed = False
            for allowed in allowlist:
                if domain == allowed or domain.endswith('.' + allowed):
                    is_allowed = True
                    break
            
            if is_allowed:
                return {
                    'classification': 'legitimate',
                    'score': 0,
                    'explain': {
                        'method': 'allowlist',
                        'message': f'Domain {domain} is explicitly trusted.'
                    }
                }
        except Exception:
            pass
    
    # 2. Try to use trained model first
    if input_type == 'url':
        model, vectorizer = load_url_model()
    else:
        model, vectorizer = load_model()
        
    if model and vectorizer:
        try:
            # The URL model is trained on hostnames only (see url_features.py)
            model_input = url_to_model_input(text) if input_type == 'url' else text
            vec = vectorizer.transform([model_input])
            proba = model.predict_proba(vec)[0]
            # proba[1] is phishing probability
            phishing_prob = proba[1] * 100
            explain = {
                'method': 'trained_model',
                'phishing_probability': round(phishing_prob, 2),
                'legitimate_probability': round(proba[0] * 100, 2)
            }
            if input_type != 'url':
                short = adjust_short(phishing_prob, text)
                if short is not None:
                    phishing_prob = short['score']
                    explain.update({
                        'method': 'short_text',
                        'word_count': short['word_count'],
                        'cues': short['cues'],
                        'message': short['message'],
                    })

            if phishing_prob > 70:
                classification = 'phishing'
            elif phishing_prob > 40:
                classification = 'unknown'
            else:
                classification = 'legitimate'
            
            return {
                'classification': classification,
                'score': int(phishing_prob),
                'explain': explain
            }
        except Exception as e:
            print(f"[ML] Model inference failed: {e}; falling back to heuristic")
    
    # Fallback to heuristic
    score = 0
    classification = 'unknown'
    
    suspicious_words = ['login', 'verify', 'confirm', 'account', 'password', 'update', 'bank', 'click', 'urgent']
    count = sum(1 for w in suspicious_words if w in text)
    
    urls = re.findall(r'https?://\S+', text)
    
    if count >= 2 or len(urls) >= 2:
        classification = 'phishing'
        score = 85
    elif count == 1 or len(urls) == 1:
        classification = 'unknown'
        score = 55
    else:
        classification = 'legitimate'
        score = 10
    
    return {
        'classification': classification,
        'score': score,
        'explain': {
            'method': 'heuristic',
            'suspicious_word_count': count,
            'urls_found': len(urls)
        }
    }
