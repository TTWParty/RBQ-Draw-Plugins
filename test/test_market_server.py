"""Security regression tests for server/server.py (RBQ Prompt Market Node).

Run:  python3 test/test_market_server.py
Uses a temporary data directory and an ephemeral local port; never touches market.rbq.my.
"""
import base64
import importlib.util
import json
import os
import re
import shutil
import struct
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zlib
from http.server import ThreadingHTTPServer

sys.dont_write_bytecode = True  # keep server/__pycache__ out of the repo
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix='rbq-market-test-')
os.environ['MARKET_DATA_DIR'] = os.path.join(TMP, 'data')
os.environ['MARKET_UPLOADS_DIR'] = os.path.join(TMP, 'uploads')
os.environ.pop('MARKET_ADMIN_KEY', None)

spec = importlib.util.spec_from_file_location('rbq_market_server', os.path.join(ROOT, 'server', 'server.py'))
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)

OWNER_KEY = 'RBQ-U-00112233aabbccdd'
OTHER_KEY = 'RBQ-U-ffffffffffffffff'


def make_png_bytes(width=64, height=64):
    def chunk(ctype, data):
        body = ctype + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xFFFFFFFF)
    ihdr = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    raw_scan = b'\x00' + (b'\x80\x40\xc0' * width)
    idat = zlib.compress(raw_scan * height)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', idat) + chunk(b'IEND', b'')


def make_webp_bytes(width=64, height=64):
    vp8x_payload = struct.pack('<I', 0) + (width - 1).to_bytes(3, 'little') + (height - 1).to_bytes(3, 'little')
    body = b'WEBP' + b'VP8X' + struct.pack('<I', len(vp8x_payload)) + vp8x_payload
    return b'RIFF' + struct.pack('<I', len(body)) + body


def make_jpeg_bytes(width=64, height=64):
    sof0_payload = struct.pack('>BHHB', 8, height, width, 1) + b'\x01\x11\x00'
    sof0 = b'\xff\xc0' + struct.pack('>H', len(sof0_payload) + 2) + sof0_payload
    sos_payload = b'\x01\x01\x00\x00\x3f\x00'
    sos = b'\xff\xda' + struct.pack('>H', len(sos_payload) + 2) + sos_payload + b'\x00\x00'
    return b'\xff\xd8' + sof0 + sos + b'\xff\xd9'


VALID_PNG_RAW = make_png_bytes(64, 64)
VALID_PNG_B64 = 'data:image/png;base64,' + base64.b64encode(VALID_PNG_RAW).decode('ascii')
VALID_WEBP_RAW = make_webp_bytes(64, 64)
VALID_JPG_RAW = make_jpeg_bytes(64, 64)


class QuietHandler(server.MarketHandler):
    def log_message(self, *args):
        pass


class MarketServerSecurityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
        cls.httpd.daemon_threads = True
        cls.base = f'http://127.0.0.1:{cls.httpd.server_address[1]}'
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        shutil.rmtree(TMP, ignore_errors=True)

    def setUp(self):
        os.environ.pop('MARKET_ADMIN_KEY', None)
        server.save_presets([])
        server.reset_rate_limits()
        self._upload_seq = 0

    # ── helpers ──
    def request(self, method, path, body=None, headers=None):
        data = json.dumps(body).encode('utf-8') if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers or {})
        if data is not None:
            req.add_header('Content-Type', 'application/json')
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                raw = res.read().decode('utf-8')
                return res.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raw = e.read().decode('utf-8')
            return e.code, json.loads(raw) if raw else None

    def upload(self, **over):
        self._upload_seq += 1
        body = {
            'title': '测试 <style>水彩</style>',
            'author': '作者A',
            'positive': f'<artist>wlop</artist>, 1girl, solo, seq_{self._upload_seq}',
            'negative': 'lowres',
            'model': 'v5',
            'tags': ['NAI V5', 'x' * 100],
            'creatorKey': OWNER_KEY,
            'previewUrl': 'javascript:alert(1)',
            'referenceUrl': 'data:text/html,<script>alert(1)</script>',
            'previewBase64': VALID_PNG_B64,
            'params': {'scale': 5.5, 'sampler': 'k_euler', 'steps': 28, 'cfgRescale': 0, 'evil': '<script>'},
        }
        body.update(over)
        status, data = self.request('POST', '/api/upload', body)
        self.assertEqual(status, 200, data)
        return data['item']

    def assert_no_secrets(self, obj):
        text = json.dumps(obj, ensure_ascii=False)
        self.assertNotIn('creatorKey', text)
        self.assertNotIn('liked_by', text)
        self.assertNotIn('_uploaderIp', text)
        self.assertNotIn(OWNER_KEY, text)
        self.assertNotIn(OTHER_KEY, text)

    # ── creatorKey must never be public ──
    def test_upload_response_has_no_creator_key(self):
        item = self.upload()
        self.assert_no_secrets(item)
        self.assertTrue(item['hasOwner'])
        # stored server-side for auth
        stored = server.load_presets()[0]
        self.assertEqual(stored['creatorKey'], OWNER_KEY)

    def test_list_has_no_creator_key_or_liked_by(self):
        item = self.upload()
        # a like with the creator key as clientId must not surface either
        status, _ = self.request('POST', '/api/like', {'id': item['id'], 'clientId': OTHER_KEY})
        self.assertEqual(status, 200)
        status, data = self.request('GET', '/api/presets')
        self.assertEqual(status, 200)
        self.assertIsInstance(data, list)
        self.assertEqual(len(data), 1)
        self.assert_no_secrets(data)
        self.assertTrue(data[0]['hasOwner'])
        self.assertEqual(data[0]['likes'], 1)

    def test_legacy_unbound_preset_reports_has_owner_false(self):
        server.save_presets([{'id': 'legacy-1', 'title': 't', 'positive': 'p', 'author': '老作者'}])
        status, data = self.request('GET', '/api/presets')
        self.assertEqual(status, 200)
        self.assertFalse(data[0]['hasOwner'])

    def test_upload_sanitises_urls_and_limits_fields(self):
        item = self.upload(title='T' * 500, positive='P' * 20000)
        self.assertTrue(item['previewUrl'].startswith(f'{server.PUBLIC_ORIGIN}/previews/{item["id"]}.png'))
        self.assertEqual(item['referenceUrl'], '')
        self.assertEqual(len(item['title']), server.MAX_TITLE)
        self.assertEqual(len(item['positive']), server.MAX_PROMPT)
        self.assertTrue(all(len(t) <= server.MAX_TAG_LEN for t in item['tags']))
        self.assertNotIn('evil', item['params'])
        # Text is stored as-is (escaping is the client's job); legit <artist> prompts survive.
        self.assertIn('<artist>wlop</artist>', self.upload()['positive'])

    # ── /api/my-presets ──
    def test_my_presets_endpoint(self):
        mine = self.upload()
        other = self.upload(creatorKey=OTHER_KEY, title='other')
        status, data = self.request('GET', '/api/my-presets', headers={'Authorization': f'Bearer {OWNER_KEY}'})
        self.assertEqual(status, 200)
        self.assertEqual(data, {'success': True, 'ids': [mine['id']]})
        status, data = self.request('GET', '/api/my-presets', headers={'X-Creator-Key': OTHER_KEY})
        self.assertEqual((status, data['ids']), (200, [other['id']]))
        status, data = self.request('POST', '/api/my-presets', {'creatorKey': OWNER_KEY})
        self.assertEqual((status, data['ids']), (200, [mine['id']]))
        status, data = self.request('GET', '/api/my-presets', headers={'Authorization': 'Bearer RBQ-U-nobody'})
        self.assertEqual((status, data['ids']), (200, []))
        status, data = self.request('GET', '/api/my-presets')
        self.assertEqual(status, 401)
        self.assertFalse(data['success'])

    # ── edit / delete still require the key ──
    def test_update_with_wrong_key_is_forbidden(self):
        item = self.upload()
        status, data = self.request('POST', '/api/update', {'id': item['id'], 'creatorKey': OTHER_KEY, 'title': 'hacked'})
        self.assertEqual(status, 403, data)
        status, data = self.request('POST', '/api/update', {'id': item['id'], 'creatorKey': '', 'title': 'hacked'})
        self.assertEqual(status, 403, data)
        self.assertEqual(server.load_presets()[0]['title'], item['title'])

    def test_update_with_right_key_works_and_hides_key(self):
        item = self.upload()
        status, data = self.request('POST', '/api/update', {'id': item['id'], 'creatorKey': OWNER_KEY, 'title': '新标题'})
        self.assertEqual(status, 200, data)
        self.assertEqual(data['item']['title'], '新标题')
        self.assert_no_secrets(data)

    def test_delete_with_wrong_key_is_forbidden_right_key_works(self):
        item = self.upload()
        status, _ = self.request('POST', '/api/delete', {'id': item['id'], 'creatorKey': OTHER_KEY, 'author': '作者A'})
        self.assertEqual(status, 403)
        status, data = self.request('POST', '/api/delete', {'id': item['id'], 'creatorKey': OWNER_KEY})
        self.assertEqual(status, 200, data)
        self.assertEqual(server.load_presets(), [])

    def test_claim_cannot_steal_bound_preset(self):
        item = self.upload()
        status, _ = self.request('POST', '/api/claim', {'id': item['id'], 'creatorKey': OTHER_KEY})
        self.assertEqual(status, 403)
        self.assertEqual(server.load_presets()[0]['creatorKey'], OWNER_KEY)

    # ── admin key: env only, disabled when unset ──
    def test_no_hardcoded_admin_key(self):
        with open(os.path.join(ROOT, 'server', 'server.py'), encoding='utf-8') as f:
            src = f.read()
        self.assertNotRegex(src, r"MARKET_ADMIN_KEY'\s*,\s*'[^']+'")
        self.assertEqual(server.get_admin_key(), '')

    def test_admin_disabled_without_env(self):
        self.upload()
        for key in ['', 'anything', '1200']:
            status, _ = self.request('POST', '/api/delete', {'id': '__ALL__', 'adminKey': key})
            self.assertEqual(status, 403)
        item = server.load_presets()[0]
        status, _ = self.request('POST', '/api/update', {'id': item['id'], 'adminKey': 'anything', 'title': 'x'})
        self.assertEqual(status, 403)
        self.assertEqual(len(server.load_presets()), 1)

    def test_admin_empty_env_is_disabled(self):
        os.environ['MARKET_ADMIN_KEY'] = '   '
        self.upload()
        status, _ = self.request('POST', '/api/delete', {'id': '__ALL__', 'adminKey': ''})
        self.assertEqual(status, 403)
        status, _ = self.request('POST', '/api/delete', {'id': '__ALL__', 'adminKey': '   '})
        self.assertEqual(status, 403)

    def test_admin_enabled_with_env(self):
        os.environ['MARKET_ADMIN_KEY'] = 'test-admin-secret-xyz'
        item = self.upload()
        status, _ = self.request('POST', '/api/update', {'id': item['id'], 'adminKey': 'wrong', 'title': 'x'})
        self.assertEqual(status, 403)
        status, data = self.request('POST', '/api/update', {'id': item['id'], 'adminKey': 'test-admin-secret-xyz', 'title': '管理改'})
        self.assertEqual(status, 200, data)
        self.assert_no_secrets(data)
        status, _ = self.request('POST', '/api/delete', {'id': '__ALL__', 'adminKey': 'test-admin-secret-xyz'})
        self.assertEqual(status, 200)
        self.assertEqual(server.load_presets(), [])

    def test_keys_equal_uses_constant_time_and_rejects_empty(self):
        self.assertTrue(server.keys_equal('abc', 'abc'))
        self.assertFalse(server.keys_equal('', ''))
        self.assertFalse(server.keys_equal(None, None))
        self.assertFalse(server.keys_equal('abc', 'abd'))
        with open(os.path.join(ROOT, 'server', 'server.py'), encoding='utf-8') as f:
            self.assertIn('hmac.compare_digest', f.read())

    # ── /api/rotate-key (换码) ──
    def my_ids(self, key):
        status, data = self.request('GET', '/api/my-presets', headers={'Authorization': f'Bearer {key}'})
        self.assertEqual(status, 200)
        return sorted(data['ids'])

    def test_rotate_moves_all_presets_to_new_key(self):
        a = self.upload(title='画风A')
        b = self.upload(title='画风B')
        c = self.upload(title='画风C', creatorKey=OTHER_KEY)
        new_key = 'RBQ-U-0123456789abcdef'
        status, data = self.request('POST', '/api/rotate-key', {'oldKey': OWNER_KEY, 'newKey': new_key})
        self.assertEqual(status, 200, data)
        self.assertEqual(data, {'success': True, 'moved': 2})
        self.assertEqual(self.my_ids(new_key), sorted([a['id'], b['id']]))
        self.assertEqual(self.my_ids(OWNER_KEY), [])
        self.assertEqual(self.my_ids(OTHER_KEY), [c['id']], 'other creators untouched')
        # old key can no longer edit or delete
        status, _ = self.request('POST', '/api/update', {'id': a['id'], 'creatorKey': OWNER_KEY, 'title': '修改标题'})
        self.assertEqual(status, 403)
        status, _ = self.request('POST', '/api/delete', {'id': a['id'], 'creatorKey': OWNER_KEY})
        self.assertEqual(status, 403)
        # new key can
        status, _ = self.request('POST', '/api/update', {'id': a['id'], 'creatorKey': new_key, 'title': '新标题'})
        self.assertEqual(status, 200)
        # the public list still hides keys
        status, listing = self.request('GET', '/api/presets')
        self.assertNotIn(new_key, json.dumps(listing))

    def test_rotate_wrong_old_key_moves_nothing(self):
        a = self.upload()
        status, data = self.request('POST', '/api/rotate-key', {'oldKey': OTHER_KEY, 'newKey': 'RBQ-U-aaaaaaaaaaaaaaaa'})
        self.assertEqual((status, data), (200, {'success': True, 'moved': 0}))
        self.assertEqual(self.my_ids(OWNER_KEY), [a['id']])
        self.assertEqual(self.my_ids('RBQ-U-aaaaaaaaaaaaaaaa'), [])

    def test_rotate_accepts_old_key_from_header(self):
        a = self.upload()
        status, data = self.request('POST', '/api/rotate-key', {'newKey': 'RBQ-U-bbbbbbbbbbbbbbbb'},
                                    headers={'Authorization': f'Bearer {OWNER_KEY}'})
        self.assertEqual((status, data['moved']), (200, 1))
        self.assertEqual(self.my_ids('RBQ-U-bbbbbbbbbbbbbbbb'), [a['id']])

    def test_rotate_same_key_is_noop(self):
        a = self.upload()
        status, data = self.request('POST', '/api/rotate-key', {'oldKey': OWNER_KEY, 'newKey': OWNER_KEY})
        self.assertEqual((status, data['success'], data['moved']), (200, True, 0))
        self.assertEqual(self.my_ids(OWNER_KEY), [a['id']])

    def test_rotate_rejects_bad_input(self):
        self.upload()
        for body in [{'oldKey': OWNER_KEY, 'newKey': ''}, {'oldKey': OWNER_KEY, 'newKey': 'short'},
                     {'oldKey': OWNER_KEY, 'newKey': 'RBQ-U-<script>xx'}, {'oldKey': OWNER_KEY, 'newKey': 'x' * 65},
                     {'oldKey': '', 'newKey': 'RBQ-U-cccccccccccccccc'}]:
            status, data = self.request('POST', '/api/rotate-key', body)
            self.assertEqual(status, 400, body)
            self.assertFalse(data['success'])
        self.assertEqual(len(self.my_ids(OWNER_KEY)), 1)
        # legacy 8-hex keys are still accepted as a target for compat
        status, data = self.request('POST', '/api/rotate-key', {'oldKey': OWNER_KEY, 'newKey': 'RBQ-U-12345678'})
        self.assertEqual((status, data['moved']), (200, 1))

    def test_rotate_migrates_likes_made_with_old_key(self):
        a = self.upload(creatorKey=OTHER_KEY)
        self.request('POST', '/api/like', {'id': a['id'], 'clientId': OWNER_KEY})
        status, _ = self.request('POST', '/api/rotate-key', {'oldKey': OWNER_KEY, 'newKey': 'RBQ-U-dddddddddddddddd'})
        self.assertEqual(status, 200)
        stored = server.load_presets()[0]
        self.assertEqual(stored['liked_by'], ['RBQ-U-dddddddddddddddd'])
        self.assertEqual(stored['likes'], 1)
        self.assertEqual(stored['creatorKey'], OTHER_KEY)

    def test_rotate_is_rate_limited(self):
        for i in range(server.ROTATE_MAX_PER_WINDOW):
            status, _ = self.request('POST', '/api/rotate-key', {'oldKey': f'RBQ-U-guess{i:04d}', 'newKey': 'RBQ-U-eeeeeeeeeeeeeeee'})
            self.assertEqual(status, 200)
        status, data = self.request('POST', '/api/rotate-key', {'oldKey': OWNER_KEY, 'newKey': 'RBQ-U-eeeeeeeeeeeeeeee'})
        self.assertEqual(status, 429)
        self.assertFalse(data['success'])

    # ── HTML 注入拦截（保护旧 1.1.30 客户端） ──
    PAYLOADS = [
        '<script>alert(1)</script>',
        '<img src=x onerror=alert(1)>',
        '<IMG SRC=x>',
        '<svg/onload=alert(1)>',
        '<iframe srcdoc="x">',
        '<a href="https://evil">x</a>',
        '< /script >',
        '<object data=x>', '<embed src=x>', '<link rel=stylesheet href=x>', '<meta http-equiv=refresh>',
        '<form>', '<input autofocus>', '<button>', '<video>', '<audio>', '<source>', '<base href=x>',
        '<math>', '<details open>', '<marquee>', '<body>', '<html>',
        '<style media=all>x</style>', '<style/x>', '<style>@import "//evil/x.css"</style>',
        '<style> body{background:url(//evil/x)} </style>',
        '<artist onmouseover=alert(1)>wlop</artist>',
        '<custom data-x=1>',
        'text onclick=alert(1)',
        'javascript:alert(1)', 'JaVaScRiPt :alert(1)', 'vbscript:msgbox', 'data:text/html,<b>x</b>',
        '&#x3c;script&#x3e;', '&#60;img&#62;',
        'a<b>x</b>', '<div>hi</div>', '<h1>pwn</h1>', '<span>x</span>',
    ]
    LEGIT = [
        '<artist> artist:wlop </artist>, <style> year 2024, -2::simple illustration:: </style>, solo, 0.7::close-up::',
        '{{{{1girl}}}}, [[lowres]], 1.2::blue eyes::, <lora:abc:0.8>, artist:a_tarapisu153',
        'one piece, button eyes, ponytail, only, a girl, <artists></artists>, <Style>X</Style>, <styles>y</styles>',
        'heart (symbol), :3, >_<, <3, a < b, 1girl, masterpiece',
    ]

    def test_legit_prompt_syntax_is_accepted(self):
        for legit in self.LEGIT:
            server.reset_rate_limits()
            item = self.upload(positive=legit, negative=legit, description='说明 <style> 风格 </style>')
            self.assertEqual(item['positive'], legit, 'legit prompt must round-trip unchanged')
            status, data = self.request('POST', '/api/update', {'id': item['id'], 'creatorKey': OWNER_KEY, 'positive': legit, 'tags': ['<artist>', 'NAI V5']})
            self.assertEqual(status, 200, (legit, data))
            self.assertEqual(data['item']['positive'], legit)

    def test_upload_rejects_dangerous_html_in_every_text_field(self):
        for payload in self.PAYLOADS:
            for field in ('title', 'author', 'description', 'positive', 'negative'):
                server.reset_rate_limits()
                body = {field: payload + ' 1girl, masterpiece'}
                if field == 'title':
                    body['title'] = payload[:40]
                status, data = self.request('POST', '/api/upload', dict(
                    {'title': '正常标题', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64}, **body))
                self.assertEqual(status, 400, (field, payload, data))
                self.assertIn('不安全的 HTML', data['error'])
            server.reset_rate_limits()
            status, data = self.request('POST', '/api/upload', {
                'title': '正常标题', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64, 'tags': ['ok', payload],
            })
            self.assertEqual(status, 400, ('tags', payload))
            server.reset_rate_limits()
            status, data = self.request('POST', '/api/upload', {
                'title': '正常标题', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64, 'params': {'sampler': payload},
            })
            self.assertEqual(status, 400, ('params', payload))
        self.assertEqual(server.load_presets(), [])

    def test_update_rejects_dangerous_html(self):
        item = self.upload()
        for payload in self.PAYLOADS:
            server.reset_rate_limits()
            status, data = self.request('POST', '/api/update', {'id': item['id'], 'creatorKey': OWNER_KEY, 'positive': payload})
            self.assertEqual(status, 400, (payload, data))
        self.assertEqual(server.load_presets()[0]['positive'], item['positive'])
        # wrong key still gets 403 (auth is checked first)
        status, _ = self.request('POST', '/api/update', {'id': item['id'], 'creatorKey': OTHER_KEY, 'positive': '<script>'})
        self.assertEqual(status, 403)

    def test_stored_dangerous_content_is_neutralized_in_public_list(self):
        legit = self.LEGIT[0]
        server.save_presets([{
            'id': 'old-bad', 'title': '<img src=x onerror=alert(1)>', 'author': '<script>alert(1)</script>',
            'positive': legit + ', <svg/onload=alert(1)>', 'negative': 'javascript:alert(1)',
            'description': '<style>@import "//evil/x.css"</style>', 'tags': ['<a href=x>t</a>', 'ok'],
            'params': {'sampler': '<iframe srcdoc=x>'}, 'previewUrl': 'javascript:alert(1)',
            'referenceUrl': 'data:text/html,<script>x</script>', 'creatorKey': OWNER_KEY,
        }, {'id': 'old-good', 'title': '好', 'positive': legit, 'previewUrl': 'https://market.rbq.my/previews/a.webp'}])
        status, data = self.request('GET', '/api/presets')
        self.assertEqual(status, 200)
        bad, good = data
        blob = json.dumps(bad, ensure_ascii=False)
        for needle in ('<img', '<script', '<svg', '<a ', '<iframe', 'onerror=', 'onload=', 'javascript:', 'data:text', 'srcdoc=', '<style>@import'):
            self.assertNotIn(needle, blob, needle)
        self.assertTrue(bad['positive'].startswith(legit), 'legit part of the prompt kept verbatim')
        self.assertEqual(bad['previewUrl'], server.DEFAULT_PREVIEW_URL)
        self.assertEqual(bad['referenceUrl'], '')
        self.assertEqual(good['positive'], legit)
        self.assertEqual(good['previewUrl'], 'https://market.rbq.my/previews/a.webp')
        # storage itself is untouched (neutralization only on output)
        self.assertIn('<svg/onload', server.load_presets()[0]['positive'])
        self.assert_no_secrets(data)

    # ── 新增安全与健壮性回归测试 ──
    def test_like_rejects_bad_client_id_and_rate_limits(self):
        item = self.upload()
        for bad_cid in ['A' * 100, "' OR 1=1--", "{'a': 1}", '<script>', 'x y', 123]:
            status, data = self.request('POST', '/api/like', {'id': item['id'], 'clientId': bad_cid})
            self.assertEqual(status, 400, (bad_cid, data))
        self.assertEqual(server.load_presets()[0]['likes'], 0)

        server.reset_rate_limits()
        for i in range(60):
            status, _ = self.request('POST', '/api/like', {'id': item['id'], 'clientId': f'c-{i:04d}'})
            self.assertEqual(status, 200)
        status, data = self.request('POST', '/api/like', {'id': item['id'], 'clientId': 'c-over'})
        self.assertEqual(status, 429, data)

    def test_upload_rate_limit_and_image_magic_validation(self):
        # Reject invalid base64 / non-image bytes masquerading as webp
        fake_b64 = 'data:image/webp;base64,' + base64.b64encode(b'<html>not really webp image bytes</html>').decode('ascii')
        status, data = self.request('POST', '/api/upload', {
            'title': '伪图测试', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': fake_b64,
        })
        self.assertEqual(status, 400, data)
        self.assertEqual(server.load_presets(), [])

        # Reject zero-padded fake PNG header (like Dec 8 vulnprobe-zs)
        zero_png_b64 = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'\x00' * 40).decode('ascii')
        status, data = self.request('POST', '/api/upload', {
            'title': '空壳伪图', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': zero_png_b64,
        })
        self.assertEqual(status, 400, data)

        # Reject PNG + appended PHP webshell polyglot (like Dec 7 qa30163b)
        polyglot_png = make_png_bytes(64, 64) + b"\n<?php system($_GET['c']); ?>\n"
        polyglot_b64 = 'data:image/png;base64,' + base64.b64encode(polyglot_png).decode('ascii')
        status, data = self.request('POST', '/api/upload', {
            'title': '畸形马图', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': polyglot_b64,
        })
        self.assertEqual(status, 400, data)

        # Reject 1x1 tiny probe pixel PNG
        tiny_b64 = 'data:image/png;base64,' + base64.b64encode(make_png_bytes(1, 1)).decode('ascii')
        status, data = self.request('POST', '/api/upload', {
            'title': '极小探针图', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY, 'previewBase64': tiny_b64,
        })
        self.assertEqual(status, 400, data)

        # Reject JPEG with appended trailing script
        polyglot_jpg = make_jpeg_bytes(64, 64) + b'<?php echo 1; ?>'
        status, data = self.request('POST', '/api/upload', {
            'title': '畸形JPG', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY,
            'previewBase64': 'data:image/jpeg;base64,' + base64.b64encode(polyglot_jpg).decode('ascii'),
        })
        self.assertEqual(status, 400, data)

        status, _ = self.request('POST', '/api/upload', {
            'title': '坏参考图', 'positive': '1girl, masterpiece, best quality', 'creatorKey': OWNER_KEY,
            'previewBase64': VALID_PNG_B64, 'referenceBase64': 'not-base64!!!',
        })
        self.assertEqual(status, 400)

        # Real server/kami-preview.webp must pass strict validation
        kami_path = os.path.join(ROOT, 'server', 'kami-preview.webp')
        if os.path.exists(kami_path):
            with open(kami_path, 'rb') as f:
                kami_b64 = 'data:image/webp;base64,' + base64.b64encode(f.read()).decode('ascii')
            ext, _ = server.decode_image_base64(kami_b64)
            self.assertEqual(ext, 'webp')

        # Rate limit 3 successful uploads / 10 min per IP
        server.reset_rate_limits()
        for i in range(server.UPLOAD_IP_SHORT_LIMIT[0]):
            status, data = self.request('POST', '/api/upload', {
                'title': f'正常画风{i}', 'positive': f'artist:style_{i}, 1girl, masterpiece',
                'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64,
            })
            self.assertEqual(status, 200, data)
        status, _ = self.request('POST', '/api/upload', {
            'title': '超限画风', 'positive': 'artist:over_limit, 1girl, masterpiece',
            'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64,
        })
        self.assertEqual(status, 429)

    def test_upload_and_update_images_cache_buster_and_cleanup(self):
        # Claim wrong header MIME; magic bytes should dictate saved extension!
        webp_b64 = 'data:image/png;base64,' + base64.b64encode(VALID_WEBP_RAW).decode('ascii')
        jpg_b64 = 'data:image/jpeg;base64,' + base64.b64encode(VALID_JPG_RAW).decode('ascii')
        item = self.upload(previewBase64=webp_b64, referenceBase64=jpg_b64)
        pid = item['id']
        self.assertEqual(item['previewUrl'], f'{server.PUBLIC_ORIGIN}/previews/{pid}.webp')
        self.assertEqual(item['referenceUrl'], f'{server.PUBLIC_ORIGIN}/previews/{pid}_ref.jpg')
        self.assertTrue(os.path.exists(os.path.join(server.UPLOADS_DIR, f'{pid}.webp')))
        self.assertTrue(os.path.exists(os.path.join(server.UPLOADS_DIR, f'{pid}_ref.jpg')))

        # Replace preview with PNG -> gets ?v= cache buster, removes old .webp file
        status, data = self.request('POST', '/api/update', {
            'id': pid, 'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64, 'referenceBase64': '',
        })
        self.assertEqual(status, 200, data)
        self.assertRegex(data['item']['previewUrl'], rf'^{re.escape(server.PUBLIC_ORIGIN)}/previews/{pid}\.png\?v=\d+$')
        self.assertEqual(data['item']['referenceUrl'], '')
        self.assertFalse(os.path.exists(os.path.join(server.UPLOADS_DIR, f'{pid}.webp')))
        self.assertTrue(os.path.exists(os.path.join(server.UPLOADS_DIR, f'{pid}.png')))
        self.assertFalse(os.path.exists(os.path.join(server.UPLOADS_DIR, f'{pid}_ref.jpg')))

        # GET /previews/<name>?v=... serves with correct MIME
        req = urllib.request.urlopen(self.base + f'/previews/{pid}.png?v=12345')
        self.assertEqual(req.status, 200)
        self.assertEqual(req.headers.get('Content-Type'), 'image/png')
        self.assertEqual(req.read(), VALID_PNG_RAW)

    def test_anti_spam_gates_ssrf_url_blocking_dedup_and_admin_batch_delete(self):
        # 1. Anonymous / empty creatorKey / 1-char creatorKey rejected
        for bad_key in ('', 'x', 'short77', 'bad key!!'):
            server.reset_rate_limits()
            status, _ = self.request('POST', '/api/upload', {
                'title': '正常标题', 'positive': 'artist:wlop, 1girl, masterpiece',
                'creatorKey': bad_key, 'previewBase64': VALID_PNG_B64,
            })
            self.assertEqual(status, 400, bad_key)

        # 2. Missing previewBase64 rejected for non-admin
        server.reset_rate_limits()
        status, _ = self.request('POST', '/api/upload', {
            'title': '无图测试', 'positive': 'artist:wlop, 1girl, masterpiece',
            'creatorKey': OWNER_KEY, 'previewUrl': 'http://127.0.0.1:2019/config/',
        })
        self.assertEqual(status, 400)

        # 3. Short spam title / positive ('q', 'p', 'abc') rejected
        for t, p in (('q', 'artist:wlop, 1girl, masterpiece'), ('正常标题', 'p'), ('正常标题', 'abc')):
            server.reset_rate_limits()
            status, _ = self.request('POST', '/api/upload', {
                'title': t, 'positive': p, 'creatorKey': OWNER_KEY, 'previewBase64': VALID_PNG_B64,
            })
            self.assertEqual(status, 400, (t, p))

        # 4. SSRF / loopback / external previewUrl & referenceUrl are NEVER stored or returned
        server.reset_rate_limits()
        item = self.upload(
            previewUrl='http://127.0.0.1:2019/config/',
            referenceUrl='http://10.255.255.1:9/x',
        )
        self.assertTrue(item['previewUrl'].startswith(f'{server.PUBLIC_ORIGIN}/previews/'))
        self.assertEqual(item['referenceUrl'], '')
        # Stored legacy SSRF URLs are neutralized on GET /api/presets too
        server.save_presets([{
            'id': 'pm-ssrf', 'title': 'a<b>x</b>', 'positive': 'artist:wlop, 1girl',
            'previewUrl': 'http://127.0.0.1:2019/config/',
            'referenceUrl': 'https://evil.example/tracker.png',
            '_uploaderIp': '188.166.81.129',
        }])
        status, listing = self.request('GET', '/api/presets')
        self.assertEqual(status, 200)
        self.assertEqual(listing[0]['previewUrl'], server.DEFAULT_PREVIEW_URL)
        self.assertEqual(listing[0]['referenceUrl'], '')
        self.assertNotIn('<b>', listing[0]['title'])
        self.assertNotIn('_uploaderIp', json.dumps(listing))

        # 5. Duplicate positive prompt rejected (409)
        server.save_presets([])
        server.reset_rate_limits()
        self.upload(positive='artist:unique_style, 1girl, masterpiece')
        status, _ = self.request('POST', '/api/upload', {
            'title': '重复画风', 'positive': '  ARTIST:UNIQUE_STYLE,   1girl, masterpiece ',
            'creatorKey': OTHER_KEY, 'previewBase64': VALID_PNG_B64,
        })
        self.assertEqual(status, 409)

        # 6. X-Forwarded-For leftmost spoofed IP cannot bypass rate limit
        server.save_presets([])
        server.reset_rate_limits()
        for i in range(server.UPLOAD_IP_SHORT_LIMIT[0]):
            status, _ = self.request('POST', '/api/upload', {
                'title': f'直连防刷{i}', 'positive': f'artist:xff_test_{i}, 1girl, masterpiece',
                'creatorKey': f'RBQ-U-000000000000000{i}', 'previewBase64': VALID_PNG_B64,
            }, headers={'X-Forwarded-For': f'1.2.3.{i}, 198.51.100.9'})
            self.assertEqual(status, 200)
        status, _ = self.request('POST', '/api/upload', {
            'title': '伪造XFF超限', 'positive': 'artist:xff_over, 1girl, masterpiece',
            'creatorKey': 'RBQ-U-0000000000000099', 'previewBase64': VALID_PNG_B64,
        }, headers={'X-Forwarded-For': '9.9.9.9, 198.51.100.9'})
        self.assertEqual(status, 429)

        # 7. Admin batch delete + adminKey brute-force rate limit
        server.save_presets([])
        server.reset_rate_limits()
        os.environ['MARKET_ADMIN_KEY'] = 'super-strong-admin-secret'
        a = self.upload(title='垃圾1')
        b = self.upload(title='垃圾2')
        c = self.upload(title='保留3')
        status, _ = self.request('POST', '/api/delete', {'ids': [a['id'], b['id']], 'adminKey': 'wrong'})
        self.assertEqual(status, 403)
        status, data = self.request('POST', '/api/delete', {'ids': [a['id'], b['id']], 'adminKey': 'super-strong-admin-secret'})
        self.assertEqual(status, 200, data)
        self.assertEqual(data['deletedCount'], 2)
        self.assertEqual(data['remaining'], 1)
        self.assertEqual([p['id'] for p in server.load_presets()], [c['id']])
        self.assertFalse(os.path.exists(os.path.join(server.UPLOADS_DIR, f"{a['id']}.png")))
        # Brute-forcing wrong adminKey hits 429
        server.reset_rate_limits()
        for _ in range(server.ADMIN_AUTH_FAIL_LIMIT[0]):
            status, _ = self.request('POST', '/api/delete', {'id': c['id'], 'adminKey': 'bad-guess'})
            self.assertEqual(status, 403)
        status, _ = self.request('POST', '/api/delete', {'id': c['id'], 'adminKey': 'bad-guess'})
        self.assertEqual(status, 429)

    def test_unowned_preset_blocks_anonymous_claim_update_delete(self):
        server.save_presets([{'id': 'pm-unowned', 'title': '老预设', 'positive': '1girl', 'author': '公开作者名', 'creatorKey': ''}])
        status, _ = self.request('POST', '/api/claim', {'id': 'pm-unowned', 'creatorKey': OTHER_KEY})
        self.assertEqual(status, 403)
        status, _ = self.request('POST', '/api/update', {
            'id': 'pm-unowned', 'creatorKey': '', 'originalAuthor': '公开作者名', 'author': '公开作者名', 'title': '篡改',
        })
        self.assertEqual(status, 403)
        status, _ = self.request('POST', '/api/delete', {'id': 'pm-unowned', 'creatorKey': '', 'author': '公开作者名'})
        self.assertEqual(status, 403)
        # Admin can still claim / update / delete
        os.environ['MARKET_ADMIN_KEY'] = 'adm-secret-test'
        status, data = self.request('POST', '/api/claim', {'id': 'pm-unowned', 'creatorKey': OWNER_KEY, 'adminKey': 'adm-secret-test'})
        self.assertEqual(status, 200, data)
        self.assertEqual(server.load_presets()[0]['creatorKey'], OWNER_KEY)

    def test_protocol_and_corrupt_storage_guards(self):
        import re as _re  # noqa: F401
        # Non-dict JSON rejected cleanly
        req = urllib.request.Request(self.base + '/api/upload', data=b'[1, 2, 3]', method='POST',
                                     headers={'Content-Type': 'application/json'})
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(req, timeout=5)
        self.assertEqual(ctx.exception.code, 400)

        # HEAD returns 200 with empty body and GET /robots.txt works
        req_head = urllib.request.Request(self.base + '/api/health', method='HEAD')
        with urllib.request.urlopen(req_head, timeout=5) as res:
            self.assertEqual(res.status, 200)
            self.assertEqual(res.read(), b'')
        with urllib.request.urlopen(self.base + '/robots.txt', timeout=5) as res:
            self.assertEqual(res.status, 200)
            self.assertIn('User-agent:', res.read().decode('utf-8'))

        # Corrupted presets.json raises instead of wiping storage to []
        with open(server.PRESETS_FILE, 'w', encoding='utf-8') as f:
            f.write('{corrupt json')
        with self.assertRaises(Exception):
            server.load_presets()

    def test_share_deep_link_og_meta_and_security(self):
        webp_b64 = 'data:image/webp;base64,' + base64.b64encode(VALID_WEBP_RAW).decode('ascii')
        item = self.upload(
            title='测试 "双引号" <style>水彩</style>',
            author='整理者A',
            description='测试简介 & 更多',
            tags=['水彩', '萝莉', 'NAI V5'],
            previewBase64=webp_b64,
        )
        pid = item['id']

        for url in (f'/p/{pid}', f'/?preset={pid}'):
            with urllib.request.urlopen(self.base + url, timeout=5) as res:
                self.assertEqual(res.status, 200)
                self.assertIn('text/html', res.headers.get('Content-Type', ''))
                body = res.read().decode('utf-8')
            self.assertIn('<title>测试 &quot;双引号&quot; &lt;style&gt;水彩&lt;/style&gt; - RBQ 提示词工坊</title>', body)
            self.assertIn('property="og:title" content="测试 &quot;双引号&quot; &lt;style&gt;水彩&lt;/style&gt; - RBQ 提示词工坊"', body)
            self.assertIn(f'property="og:url" content="{server.PUBLIC_ORIGIN}/p/{pid}"', body)
            self.assertIn(f'property="og:image" content="{item["previewUrl"]}"', body)
            self.assertIn('测试简介 &amp; 更多', body)
            head_part = body.split('</head>', 1)[0]
            self.assertNotIn('creatorKey', head_part)
            self.assertNotIn('liked_by', head_part)
            self.assertNotIn(OWNER_KEY, body)

        req_head = urllib.request.Request(self.base + f'/p/{pid}', method='HEAD')
        with urllib.request.urlopen(req_head, timeout=5) as res:
            self.assertEqual(res.status, 200)
            self.assertEqual(res.read(), b'')

        with urllib.request.urlopen(self.base + '/p/nonexistent-id-123', timeout=5) as res:
            self.assertEqual(res.status, 200)
            body = res.read().decode('utf-8')
            self.assertIn('<title>RBQ 提示词工坊 | Prompt Market</title>', body)

        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(self.base + '/p/a/b', timeout=5)
        self.assertEqual(ctx.exception.code, 404)

        # Stored dangerous HTML title must be both neutralized and HTML-escaped in OG tags
        server.save_presets([{
            'id': 'pm-xss-share',
            'title': '<img src=x onerror=alert(1)>',
            'author': '恶搞"作者',
            'positive': '1girl',
            'creatorKey': OWNER_KEY,
        }])
        with urllib.request.urlopen(self.base + '/p/pm-xss-share', timeout=5) as res:
            self.assertEqual(res.status, 200)
            body = res.read().decode('utf-8')
        head_part = body.split('</head>', 1)[0]
        self.assertNotIn('<img src=x', body)
        self.assertNotIn('onerror=alert', body)
        self.assertNotIn(OWNER_KEY, body)
        self.assertNotIn('creatorKey', head_part)


if __name__ == '__main__':
    import re
    unittest.main(verbosity=2)
