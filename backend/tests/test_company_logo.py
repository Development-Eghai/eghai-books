"""The business's own logo: only real PNG / JPEG / WebP images up to 300 KB, shown to members, removable."""
import base64

from tests.test_books_flow import biz, ok  # noqa: F401  (biz is a fixture)

PNG_1PX = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")


def test_logo_upload_check_show_and_remove(biz):
    assert ok(biz.get("/app/context"))["company"]["logo_version"] is None
    assert biz.get("/app/company/logo").status_code == 404
    r = biz.put("/app/company/logo", {"data": "data:image/svg+xml;base64," + base64.b64encode(b"<svg onload=alert(1)></svg>").decode()})
    assert r.status_code == 422 and "logo" in r.json()["error"]["fields"]                        # judged by content, not the name
    r = biz.put("/app/company/logo", {"data": base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 310_000).decode()})
    assert r.status_code == 422                                                                    # too big
    v = ok(biz.put("/app/company/logo", {"data": "data:image/png;base64," + base64.b64encode(PNG_1PX).decode()}))["logo_version"]
    assert v and ok(biz.get("/app/context"))["company"]["logo_version"] == v
    img = biz.get("/app/company/logo")
    assert img.status_code == 200 and img.headers["content-type"] == "image/png" and img.content == PNG_1PX
    assert biz.delete("/app/company/logo").status_code == 204
    assert ok(biz.get("/app/context"))["company"]["logo_version"] is None
