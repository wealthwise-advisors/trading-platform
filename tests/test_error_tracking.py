"""Server errors to GlitchTip (2026-12-03): off unless AUTOTRADER_ERROR_DSN is set, and never
carries cookies, headers, query strings, request bodies or local variables."""

import sentry_sdk

from api import error_tracking


def test_off_without_a_dsn(monkeypatch):
    calls = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: calls.append(kw))
    assert error_tracking.init_error_tracking({}) is False
    assert error_tracking.init_error_tracking({"AUTOTRADER_ERROR_DSN": "  "}) is False
    assert calls == []


def test_on_with_a_dsn_and_nothing_personal(monkeypatch):
    calls = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: calls.append(kw))
    assert error_tracking.init_error_tracking({"AUTOTRADER_ERROR_DSN": "https://k@errors.example.com/7",
                                               "AUTOTRADER_COMMIT": "abc"}) is True
    kw = calls[0]
    assert kw["dsn"] == "https://k@errors.example.com/7" and kw["release"] == "abc"
    assert kw["send_default_pii"] is False and kw["include_local_variables"] is False
    assert kw["max_request_body_size"] == "never" and kw["traces_sample_rate"] == 0
    assert kw["before_send"] is error_tracking.scrub


def test_scrub_keeps_the_error_and_drops_the_rest():
    event = {"exception": {"values": [{"type": "KeyError"}]}, "server_name": "my-laptop", "user": {"ip_address": "1.2.3.4"},
             "breadcrumbs": {"values": [{"message": "GET /x?token=1"}]}, "extra": {"sys.argv": ["uvicorn"]},
             "request": {"url": "http://x/api/data/export", "method": "GET", "query_string": "symbol=ES",
                         "cookies": {"a": "b"}, "headers": {"Host": "x"}, "data": "{...}", "env": {"REMOTE_ADDR": "1"}}}
    out = error_tracking.scrub(event, {})
    assert out["exception"] == {"values": [{"type": "KeyError"}]}
    assert out["request"] == {"url": "http://x/api/data/export", "method": "GET"}
    assert not {"user", "server_name", "breadcrumbs", "extra"} & set(out)


def test_an_unhandled_route_error_reaches_glitchtip_scrubbed(monkeypatch):
    """End to end: a route that blows up is captured once, tagged with the error id the user sees."""
    from fastapi.testclient import TestClient
    from sentry_sdk.transport import Transport

    from api.main import app
    from api.routers import backtests

    sent = []

    class Capture(Transport):
        def capture_envelope(self, envelope):
            sent.extend(item.payload.json for item in envelope.items if item.headers.get("type") == "event")

    real_init = sentry_sdk.init
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: real_init(transport=Capture, **kw))
    error_tracking.init_error_tracking({"AUTOTRADER_ERROR_DSN": "https://k@errors.example.com/7"})
    try:
        def boom(*_a, **_k):
            raise RuntimeError("disk on fire")
        monkeypatch.setattr(backtests.store, "get", boom)
        secret = "".join(["zq", "7", "xv"])           # built here, so it is in no source line of a frame
        r = TestClient(app, raise_server_exceptions=False).get(f"/api/backtests/AT-x?token={secret}",
                                                               cookies={"c": secret})
        assert r.status_code == 500
        sentry_sdk.flush()
        events = [e for e in sent if "disk on fire" in str(e.get("exception"))]
        assert len(events) >= 1
        ev = events[0]
        assert ev["tags"]["error_id"] == r.json()["error_id"]
        assert secret not in str(ev)                     # no query string, cookie or log line with them
        assert not {"user", "server_name", "breadcrumbs", "extra"} & set(ev)
    finally:
        sentry_sdk.init(dsn=None)       # back to off for every other suite
