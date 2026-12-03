"""Server errors to GlitchTip (open source, Sentry-compatible), 2026-12-03.

Off unless AUTOTRADER_ERROR_DSN is set to the GlitchTip project's DSN. When on, an
unhandled error is sent with its type, message and stack -- never cookies, headers, query
strings, request bodies, local variables, the user's address or the machine's name: the
privacy policy's crash-report list (web/public/privacy.html section 4), on the server too.
The browser's reports go to the same project through web/src/lib/crashReporter.ts.
"""

from collections.abc import Mapping

import sentry_sdk

_REQUEST_KEPT = ("url", "method")


def scrub(event: dict, _hint: dict) -> dict:
    """Keep what finds the fault, drop everything about the person or the machine."""
    req = event.get("request")
    if isinstance(req, dict):
        event["request"] = {k: req[k] for k in _REQUEST_KEPT if k in req}
    # Breadcrumbs are recent log lines (a URL with its query among them); extra holds the
    # server's command line. Neither is on the list.
    for key in ("user", "server_name", "breadcrumbs", "extra"):
        event.pop(key, None)
    return event


def init_error_tracking(env: Mapping[str, str]) -> bool:
    """Start reporting if a DSN is configured. True when it did."""
    dsn = (env.get("AUTOTRADER_ERROR_DSN") or "").strip()
    if not dsn:
        return False
    sentry_sdk.init(
        dsn=dsn,
        release=env.get("AUTOTRADER_COMMIT") or None,
        environment="production",
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        traces_sample_rate=0,
        before_send=scrub,
    )
    return True
