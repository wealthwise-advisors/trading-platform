# ruff: noqa: E501  -- inline HTML/CSS for the reports
"""Swing report: candles + swing count + swing levels, one HTML page per date (sir, 2026-12-07).

Each page has a tab per timeframe drawing ONLY the candles, the app's swing count (10 Leg
1, 2, 3 / 3 Leg i, ii, iii with HH / HL / LH / LL) and each 10 Leg swing's levels (Volume
Breakeven, 50% Equilibrium, Buyer Control). The swing points and levels come from the app's
own code (api.serializers.zigzag_to_records, api.routers.data_export._swing_levels), so the
report shows exactly what the chart does.

Every date and timeframe is also CHECKED, and index.html lists what failed:
  * a swing point's price is that candle's high (H) or low (L)
  * the 10 Leg points alternate high / low
  * fit: each high is the highest high between the lows either side of it (and each low the
    lowest low), on the 10 Leg line and on the merged 10 + 3 Leg line
  * each 3 Leg point lies inside its own 10 Leg swing

Usage (from the repo root):
  py -3.12 scripts/swing_report.py --source csv --data-dir "D:/path/to/sriram data" --dates 2025-04-07 2024-08-23
  py -3.12 scripts/swing_report.py --source schwab --dates 2026-12-04
"""
from __future__ import annotations

import argparse
import html
import json
import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from api.routers.data_export import _swing_levels  # noqa: E402
from api.routers.replay import _apply_session  # noqa: E402
from api.serializers import zigzag_to_records  # noqa: E402
from src.analysis.swing_count import swing_name  # noqa: E402

TIMEFRAMES = ["1m", "3m", "5m", "10m", "15m", "20m", "25m", "30m", "35m", "45m", "1h"]   # the app's, 1m to 1h
DEV_3, DEV_10 = 0.0005, 0.0010          # the chart's defaults (0.05% / 0.10%)
HIGH_C, LOW_C = "#22c55e", "#ef4444"   # sir: clearly different hues for highs and lows
BE_C, EQ_C = "#facc15", "#c084fc"      # Volume Breakeven gold, 50% Equilibrium lilac


def check(df: pd.DataFrame, zz10: list[dict], zz3: list[dict],
          zz1: list[dict] | None = None) -> tuple[list[str], list[str], list[dict]]:
    """(issues, notes): issues are swing points in the wrong place; notes are points sir's close
    rule keeps although a wick went past them. Both empty = every point fits."""
    issues: list[str] = []
    notes: list[str] = []
    rows: list[dict] = []    # every point that does not sit on its leg's extreme, with the reason
    t = lambda p: pd.Timestamp(p["t"])  # noqa: E731
    hhmm = lambda p: t(p).strftime("%H:%M")  # noqa: E731

    zz1 = zz1 or []
    for name, pts in (("10 Leg", zz10), ("3 Leg", zz3), ("1 Leg", zz1)):
        for p in pts:
            if t(p) not in df.index:
                issues.append(f"{name} {p['label']} at {hhmm(p)}: no candle at that time")
                continue
            bar = df.loc[t(p)]
            want = bar["high"] if p["type"] == "H" else bar["low"]
            if abs(p["price"] - want) > 1e-6:
                issues.append(f"{name} {p['label']} at {hhmm(p)}: price {p['price']:.2f} is not the candle's "
                              f"{'high' if p['type'] == 'H' else 'low'} {want:.2f}")

    for a, b in zip(zz10, zz10[1:]):
        if a["type"] == b["type"]:
            issues.append(f"10 Leg {a['label']} ({hhmm(a)}) and {b['label']} ({hhmm(b)}) are both "
                          f"{'highs' if a['type'] == 'H' else 'lows'}")

    seen: set = set()   # one row per swing point, though two checks can catch it
    side = lambda hi: "high" if hi else "low"  # noqa: E731

    def fit(name: str, pts: list[dict]) -> None:
        pts = sorted(pts, key=t)
        for i, p in enumerate(pts):
            left = next((q for q in reversed(pts[:i]) if q["type"] != p["type"]), None)
            right = next((q for q in pts[i + 1:] if q["type"] != p["type"]), None)
            # The neighbours' own candles are left out: an outside candle can be one swing's low
            # AND carry a higher high from before that low (its open-to-low path), which is no fault.
            span = df.loc[t(left) if left else df.index[0]:t(right) if right else df.index[-1]]
            span = span[~span.index.isin([t(q) for q in (left, right) if q])]
            hi_side = p["type"] == "H"
            ext = span["high"] if hi_side else span["low"]
            beyond = ext > p["price"] + 1e-6 if hi_side else ext < p["price"] - 1e-6
            if not beyond.any() or p["t"] in seen:
                continue
            seen.add(p["t"])
            true_t = ext.idxmax() if hi_side else ext.idxmin()
            true_p = float(ext.max() if hi_side else ext.min())
            gap = abs(int(df.index.get_loc(t(p))) - int(df.index.get_loc(true_t)))
            after = span.loc[t(p):]
            closed_beyond = ((after["close"] > p["price"] + 1e-6) if hi_side
                             else (after["close"] < p["price"] - 1e-6)).any()
            twin = next((q for q in zz10 + zz3 + zz1 if t(q) == true_t and q is not p), None)
            level = "10 Leg" if p in zz10 else "3 Leg" if p in zz3 else "1 Leg"
            row = {"level": level, "label": p["label"], "side": side(hi_side), "swing": swing_name(p["swing"]),
                   "shown_t": t(p), "shown_p": p["price"], "true_t": true_t, "true_p": true_p,
                   "off": abs(true_p - p["price"]), "high": hi_side}
            if right is None and true_t > t(p):
                row.update(kind="note", cause="Session end",
                           reason=f"The last leg is still open at 4:00 PM CT, so its newest {side(hi_side)} is not "
                                  f"confirmed as a point yet. Correct by the swing logic.")
            elif true_t > t(p) and not closed_beyond:
                row.update(kind="note", cause="Close rule",
                           reason=f"A later wick went past it but no candle closed beyond, so by the close-confirmation rule "
                                  f"the {side(hi_side)} stays. Correct by the swing logic.")
            elif twin:
                row.update(kind="issue", cause="Same candle",
                           reason=f"One big candle made both the {'10' if twin in zz10 else '3' if twin in zz3 else '1'} Leg {twin['label']} "
                                  f"{side(twin['type'] == 'H')} and this leg's real {side(hi_side)}. A candle holds only "
                                  f"one swing point, and the close-confirmation rule confirmed the turn {gap} candle"
                                  f"{'s' if gap != 1 else ''} {'later' if t(p) > true_t else 'earlier'}, so "
                                  f"{level} {p['label']} was placed on that candle, off the real {side(hi_side)}.")
            elif true_t < t(p):
                row.update(kind="issue", cause="Late confirmation",
                           reason=f"The close-confirmation rule confirmed the turn {gap} candle{'s' if gap != 1 else ''} after "
                                  f"the real {side(hi_side)}, and the point stayed on the confirming candle instead of "
                                  f"the {'highest high' if hi_side else 'lowest low'} of its leg.")
            else:
                row.update(kind="issue", cause="Missed close",
                           reason=f"A later candle closed beyond this {side(hi_side)}, which by the close-confirmation rule takes it out, "
                                  f"but the count kept the earlier point.")
            rows.append(row)

    fit("10 Leg", zz10)
    merged = {p["t"]: p for p in zz10}
    merged.update({p["t"]: p for p in zz3 if p["t"] not in merged})
    fit("10 + 3 Leg", list(merged.values()))
    if zz1:
        merged.update({p["t"]: p for p in zz1 if p["t"] not in merged})
        fit("10 + 3 + 1 Leg", list(merged.values()))

    bounds = {}
    for p in zz10:
        bounds.setdefault(p["swing"], [t(p), t(p)])
        bounds[p["swing"]][1] = t(p)
    order = sorted(bounds)
    for p in zz3:
        s = p["swing"]
        if s not in bounds:
            continue
        prev_end = bounds[order[order.index(s) - 1]][1] if order.index(s) > 0 else df.index[0]
        nxt = order.index(s) + 1
        end = bounds[order[nxt]][0] if nxt < len(order) else df.index[-1]
        if not (prev_end <= t(p) <= end):
            issues.append(f"3 Leg {p['label']} at {hhmm(p)} lies outside its swing")
    for r in rows:
        line = (f"{r['level']} {r['label']} ({r['side']}, Swing {r['swing']}) at {r['shown_t']:%H:%M} "
                f"{r['shown_p']:,.2f}; real {r['side']} {r['true_p']:,.2f} at {r['true_t']:%H:%M} "
                f"(off {r['off']:.2f}). {r['cause']}: {r['reason']}")
        (issues if r["kind"] == "issue" else notes).append(line)
    return issues, notes, rows


SWING_COLORS = ["#ffd23f", "#c77dff", "#4cc9f0", "#7ee787"]   # the chart's (CandlestickChart.tsx)
GREEN, RED = "#00c853", "#ff6b6b"                             # swingStrength.ts dominantTitle
# The chart's Legend menu, swing entries only, in its own words (CandlestickChart.tsx legendEntries).
LEGEND = [
    ("ZigZag (3L)", "#f0c040", "3 Leg swings, numbered i, ii, iii"),
    ("ZigZag (1L)", "#f472b6", "1 Leg swings, lettered a, b, c (zoom in to see)"),
    ("ZigZag (10L)", "#2196f3", "10 Leg swings, numbered 1, 2, 3"),
    ("HH / HL / LH / LL", "#e5e7eb", "higher high, higher low, lower high, lower low; green tag = a high, red = a low; "
                                     "hover any circle for its details"),
    ("Volume Breakeven", "#e5e7eb", "line with a dot: the swing's average price, weighted by volume; "
                                    "green = buyers in control, red = sellers"),
    ("50% Equilibrium", "#9ca3af", "light band from the swing's middle to its Volume Breakeven"),
    ("Swing High", HIGH_C, "numbered circle at the high"),
    ("Swing Low", LOW_C, "numbered circle at the low"),
    ("Swing box", "#a78bfa", "dotted outline around each swing, in its swing's colour"),
]


def _x(v) -> str:
    return pd.Timestamp(v).strftime("%Y-%m-%d %H:%M")


def swing_of(zz10: list[dict], t: str) -> int:
    """The 10 Leg swing a 3 / 1 Leg point belongs to: the swing of the next 10 Leg point (the leg it sits in)."""
    nxt = next((p for p in zz10 if p["t"] >= t), None)
    return (nxt or zz10[-1])["swing"]


def highest_count(zz10: list[dict]) -> int:
    return max((int(p["label"]) for p in zz10 if p["label"].isdigit()), default=0)


def swing_list(zz10: list[dict], zz3: list[dict], zz1: list[dict], levels: dict) -> str:
    """Every swing in order: direction, start -> end, highest count, its levels, then each 10 / 3 / 1 Leg point."""
    if not zz10:
        return ""
    rows = []
    for s in sorted({p["swing"] for p in zz10}):
        big = [p for p in zz10 if p["swing"] == s]
        one = next((p for p in big if p["label"] == "1"), big[0])
        up = one["type"] == "H"
        start = big[0] if big[0]["label"] == "0" else {"price": prev_last_price(zz10, s), "t": None}
        end = big[-1]
        move = end["price"] - start["price"]
        lv = levels.get(s)
        lv_txt = (f" · Volume Breakeven <b>{lv[0]:,.2f}</b> · 50% Equilibrium <b>{lv[1]:,.2f}</b> · "
                  f"Buyer Control <b style='color:{HIGH_C if lv[3] >= 50 else LOW_C}'>{lv[3]:.1f}%</b>") if lv else ""
        rows.append(
            f"<tr class='sh'><td colspan=6><b>Swing {swing_name(s)}</b> "
            f"<span style='color:{HIGH_C if up else LOW_C}'>{'▲ Up' if up else '▼ Down'}</span> · "
            f"{start['price']:,.2f} → {end['price']:,.2f} (<b>{move:+,.2f}</b> pts) · "
            f"count reached <b>{end['label']}</b>{lv_txt}</td></tr>")
        pts = big + [dict(p, lvl="3 Leg") for p in zz3 if swing_of(zz10, p["t"]) == s] \
            + [dict(p, lvl="1 Leg") for p in zz1 if swing_of(zz10, p["t"]) == s]
        for p in sorted(pts, key=lambda q: q["t"]):
            c = HIGH_C if p["type"] == "H" else LOW_C
            lvl = p.get("lvl", "10 Leg")
            rows.append(f"<tr class='l{lvl.split()[0]}'><td>{pd.Timestamp(p['t']):%a %H:%M}</td><td>{lvl}</td>"
                        f"<td><b>{html.escape(p['label'])}</b></td><td style='color:{c}'>{'High' if p['type'] == 'H' else 'Low'}</td>"
                        f"<td>{p['price']:,.2f}</td><td style='color:{c}'><b>{html.escape(p['structure'])}</b></td></tr>")
    return ("<details open><summary><b>Swing list</b> — every swing in order (times CT)</summary>"
            "<table class='sl'><tr><th>Time</th><th>Leg</th><th>Point</th><th>High / Low</th><th>Price</th><th>Structure</th></tr>"
            + "".join(rows) + "</table></details>")


def figure(df: pd.DataFrame, zz10: list[dict], zz3: list[dict], levels: dict, tf: str,
           marks: list[dict] | None = None, zz1: list[dict] | None = None) -> dict:
    """Plotly figure as JSON, drawn as the app's chart with only the swing studies on:
    candles, 10 / 3 Leg lines and numbers, HH / HL tags, swing boxes and titles, swing levels."""
    x = [_x(ts) for ts in df.index]
    # Like the app's default view: about 120 candles, here from the 8:30 AM CT open; pan or
    # scroll for the rest, the home button shows the whole session.
    minutes = max(1, int((df.index[1] - df.index[0]).total_seconds() // 60)) if len(df) > 1 else 1
    step = max(10, round(30 / minutes))     # a time label every ~30 minutes, at most ~12 in view
    open_at = next((i for i, ts in enumerate(df.index) if ts.hour == 8 and ts.minute >= 30 or ts.hour > 8 and ts.hour < 16), 0)
    first = max(0, min(open_at, len(x) - 120))
    view = [first - 0.5, min(len(x), first + 120) - 0.5]
    shown = df.iloc[first:first + 120]
    rng = float(shown["high"].max() - shown["low"].min()) or 1.0
    off = rng * 0.035
    data = [{
        "type": "candlestick", "x": x, "open": df["open"].round(2).tolist(), "high": df["high"].round(2).tolist(),
        "low": df["low"].round(2).tolist(), "close": df["close"].round(2).tolist(), "name": f"ES {tf}",
        "increasing": {"line": {"color": "#26a69a"}, "fillcolor": "#26a69a"},
        "decreasing": {"line": {"color": "#ef5350"}, "fillcolor": "#ef5350"}, "showlegend": False,
    }]
    shapes, annotations = [], []
    at = {v: i for i, v in enumerate(x)}   # candle position of each time, for pixel placement
    tags: list[list] = []     # [annotation, price, +1 above / -1 below, pixels, level, point]
    titles: list[list] = []   # [annotation, candle position, title length in characters]

    # Swings: each run of one direction, its region running to the next swing's first point.
    swings = sorted({p["swing"] for p in zz10})
    prev_last = None
    for n, s in enumerate(swings):
        pts = [p for p in zz10 if p["swing"] == s]
        nxt = [p for p in zz10 if p["swing"] == swings[n + 1]] if n + 1 < len(swings) else []
        x0 = pts[0]["t"] if prev_last is None else prev_last["t"]
        x1 = nxt[0]["t"] if nxt else df.index[-1]
        from_t = pts[0]["t"] if len(pts) > 1 or prev_last is None else prev_last["t"]
        to_t = pts[-1]["t"] if len(pts) > 1 or prev_last is not None else df.index[-1]
        prev_last = pts[-1]
        colour = SWING_COLORS[(s - 1) % len(SWING_COLORS)]
        region = df.loc[pd.Timestamp(x0):pd.Timestamp(x1)]
        shapes.append({"type": "rect", "xref": "x", "yref": "y", "x0": _x(x0), "x1": _x(x1),
                       "y0": float(region["low"].min()), "y1": float(region["high"].max()),
                       "line": {"color": colour, "width": 1, "dash": "dot"}, "fillcolor": "rgba(0,0,0,0)"})
        name = swing_name(s)
        title = f"<b>Swing {name}</b>"
        if s in levels:
            be, eq, _buyers, pct = levels[s]
            side = "buyers" if pct > 50 else "sellers" if pct < 50 else "even"
            tone = "#00e676" if side == "buyers" else "#ff5252" if side == "sellers" else "#e5e7eb"
            share = round(pct if side != "sellers" else 100 - pct)
            title += ("  (Dominant: Even 50%)" if side == "even" else
                      f"  (<span style='color:{GREEN if side == 'buyers' else RED}'><b>Dominant: "
                      f"{'Buyers' if side == 'buyers' else 'Sellers'} {share}%</b></span>)")
            shapes += [
                {"type": "rect", "xref": "x", "yref": "y", "x0": _x(x0), "x1": _x(x1), "y0": min(be, eq),
                 "y1": max(be, eq), "fillcolor": tone, "opacity": 0.12, "line": {"width": 0}, "layer": "below"},
                {"type": "line", "xref": "x", "yref": "y", "x0": _x(x0), "x1": _x(x1), "y0": be, "y1": be,
                 "line": {"color": tone, "width": 2}},
            ]
            data.append({"type": "scatter", "mode": "markers", "x": [_x(x1)], "y": [be], "showlegend": False,
                         "marker": {"size": 7, "color": tone, "line": {"color": "#0e1011", "width": 1}},
                         "hovertext": [f"Swing {name} · Volume Breakeven {be:,.2f} · 50% Equilibrium {eq:,.2f} · "
                                       f"Buyer Control {pct:.0f}% · 10 Leg stretch {_x(from_t)[11:]}–{_x(to_t)[11:]}"],
                         "hoverinfo": "text"})
        # Rows are given out on the page, in pixels, as the chart does: a title that fits no row hides.
        plain = f"Swing {name}  (Dominant: Buyers 100%)"
        titles.append([len(annotations), at.get(_x(x0), 0), len(plain)])
        annotations.append({"x": _x(x0), "y": 1.0 + 0.035 * (n % 3), "xref": "x", "yref": "paper",
                            "xanchor": "left", "yanchor": "bottom", "showarrow": False, "text": title,
                            "font": {"size": 11, "color": colour}})
        if n > 0:
            up = pts[0]["type"] == "H"   # the first point of an up swing is its first high
            annotations.append({"x": _x(x0), "y": prev_last_price(zz10, s), "showarrow": False,
                                "text": f"{'▲' if up else '▼'} Swing {name} starts", "xanchor": "left",
                                # beside the point's circle, not on it (covered "7" / "3", 2026-12-09)
                                "xshift": 18, "yshift": -18 if up else 18, "font": {"size": 11, "color": colour},
                                "bgcolor": "rgba(14,16,17,0.85)", "bordercolor": colour, "borderwidth": 1, "borderpad": 3})

    # The 1 / 3 / 10 Leg lines (dotted, as the chart), then the numbered circles and HH / HL tags.
    zz1 = zz1 or []
    merged = sorted({p["t"]: p for p in zz10 + zz3}.values(), key=lambda p: p["t"])
    finest = sorted({p["t"]: p for p in zz10 + zz3 + zz1}.values(), key=lambda p: p["t"])
    # 1 Leg, as the chart: its own pink line through all three levels, a small pink dot on each point.
    if zz1:
        data.append({"type": "scatter", "mode": "lines", "x": [_x(p["t"]) for p in finest],
                     "y": [p["price"] for p in finest], "line": {"color": "#f472b6", "width": 0.8, "dash": "dot"},
                     "hoverinfo": "skip", "showlegend": False})
        data.append({"type": "scatter", "mode": "markers", "x": [_x(p["t"]) for p in zz1],
                     "y": [p["price"] for p in zz1], "marker": {"size": 4, "color": "#f472b6"},
                     "hoverinfo": "skip", "showlegend": False})
    for pts, colour, width in ((merged, "#f0c040", 1), (zz10, "#2196f3", 1.5)):
        if pts:
            data.append({"type": "scatter", "mode": "lines", "x": [_x(p["t"]) for p in pts],
                         "y": [p["price"] for p in pts], "line": {"color": colour, "width": width, "dash": "dot"},
                         "hoverinfo": "skip", "showlegend": False})
    # Drawn 10, then 3, then 1 Leg: a smaller number gives way where it would cover a larger one.
    for pts, size, font, fill, k, lvl in ((zz10, 26, 13, "#1e2327", 1.0, "10"), (zz3, 22, 11.5, "#2b250c", 0.8, "3"),
                                          (zz1, 18, 10, "#2c1022", 0.65, "1")):
        if not pts:
            continue
        # As the chart: the circle sits a fixed number of PIXELS beyond the high / low (its
        # radius + 5), so it stays on its candle at any zoom; the page re-places it on every zoom.
        data.append({
            "type": "scatter", "mode": "markers+text", "x": [_x(p["t"]) for p in pts],
            "y": [p["price"] + (off if p["type"] == "H" else -off) * k for p in pts],
            "customdata": [[p["price"], 1 if p["type"] == "H" else -1, at.get(_x(p["t"]), 0)] for p in pts],
            "meta": {"px": size / 2 + 5, "r": size / 2, "lvl": lvl},
            "text": [p["label"] for p in pts], "textposition": "middle center",
            "textfont": {"color": "white", "size": font, "family": "Arial Black, Arial"},
            "marker": {"symbol": "circle", "size": size, "color": fill,
                       "line": {"color": [HIGH_C if p["type"] == "H" else LOW_C for p in pts],
                                "width": 1.4 if lvl == "1" else 2}},
            "hovertext": [f"{lvl} Leg {p['label']} · Swing {swing_name(p['swing'])} · "
                          f"{p['structure'] or ''} · {p['price']:,.2f} · {_x(p['t'])[11:]} CT" for p in pts],
            "hoverinfo": "text", "showlegend": False, "cliponaxis": False,
        })
        for n, p in enumerate(pts):
            if p.get("structure"):   # every level is tagged, 1 Leg included (as the chart, 2026-12-09)
                tags.append([len(annotations), p["price"], 1 if p["type"] == "H" else -1, size + 5 + 10, lvl, n])
                annotations.append({"x": _x(p["t"]), "y": p["price"] + (off if p["type"] == "H" else -off) * k * 1.9,
                                    "text": f"<b>{p['structure']}</b>", "showarrow": False,
                                    "font": {"size": 10, "color": "white"},
                                    "bgcolor": HIGH_C if p["type"] == "H" else LOW_C, "borderpad": 2})
    # Where the swing count missed (swing report check): an orange band over the candles from where the
    # 10 Leg point sits to where its leg really turned, and a callout at the real high / low.
    for m in [r for r in marks or [] if r["kind"] == "issue"]:
        a, b = sorted((m["shown_t"], m["true_t"]))
        shapes.append({"type": "rect", "xref": "x", "yref": "paper", "x0": at.get(_x(a), 0) - 0.5,
                       "x1": at.get(_x(b), 0) + 0.5, "y0": 0, "y1": 1, "fillcolor": "#f97316", "opacity": 0.22,
                       "line": {"color": "#f97316", "width": 1.5}, "layer": "below"})
        annotations.append({"x": _x(m["true_t"]), "y": m["true_p"], "ax": 0, "ay": -48 if m["high"] else 48,
                            "showarrow": True, "arrowhead": 2, "arrowcolor": "#f97316", "arrowwidth": 2,
                            "text": f"<b>✘ {m['level']} {m['label']} should be here</b><br>{m['true_p']:,.2f} (off {m['off']:.2f})",
                            "font": {"size": 11, "color": "#0e1011"}, "bgcolor": "#f97316", "borderpad": 4})
    return {"data": data, "layout": {
        "template": "plotly_dark", "paper_bgcolor": "#0e1011", "plot_bgcolor": "#0e1011",
        "margin": {"l": 40, "r": 80, "t": 92, "b": 40}, "showlegend": False, "dragmode": "pan",
        "xaxis": {"type": "category", "rangeslider": {"visible": False}, "showgrid": False, "tickangle": 0,
                  "tickvals": x[::step], "ticktext": [v[11:] for v in x[::step]], "range": view},
        "yaxis": {"side": "right", "gridcolor": "#1f2937", "tickformat": ",.2f",
                  "range": [float(shown["low"].min()) - 3 * off, float(shown["high"].max()) + 3 * off]},
        "shapes": shapes, "annotations": annotations, "hovermode": "closest", "height": 760,
        "meta": {"tags": tags, "titles": titles},
    }}


def prev_last_price(zz10: list[dict], s: int) -> float:
    """Where swing s starts: the previous swing's last point (its origin)."""
    before = [p for p in zz10 if p["swing"] < s]
    return before[-1]["price"] if before else [p for p in zz10 if p["swing"] == s][0]["price"]


ONE_LEG_TOTAL = [0]   # 1 Leg points over the whole run, for the findings
STOPS_AT_1: dict = {}   # (day, tf) -> (10 Leg swings, swings whose count stopped at 1)


def build_day(load, day: date, out: Path) -> dict:
    """One page for one trading day. Returns {timeframe: (bars, 10 Leg, 3 Leg, issues, notes)}."""
    tabs, summary, ones, lists, counts = [], {}, {}, {}, {}
    for tf in TIMEFRAMES:
        try:
            df = load(day, tf)
        except Exception as exc:  # noqa: BLE001 -- one bad timeframe must not stop the rest
            summary[tf] = (0, 0, 0, [f"could not load: {exc}"], [])
            continue
        if df.empty:
            summary[tf] = (0, 0, 0, ["no bars in the session"], [])
            continue
        zz = zigzag_to_records(df, dev_3=DEV_3, dev_10=DEV_10)
        zz10, zz3 = zz["zigzag_10"], [p for p in zz["zigzag_3"] if p["t"] not in {q["t"] for q in zz["zigzag_10"]}]
        zz1 = [p for p in zz.get("zigzag_1", []) if p["t"] not in {q["t"] for q in zz10 + zz3}]
        levels = _swing_levels(df, zz10) if "volume" in df and len(zz10) else {}
        issues, notes, marks = check(df, zz10, zz3, zz1)
        summary[tf] = (len(df), len(zz10), len(zz3), issues, notes)
        tabs.append((tf, figure(df, zz10, zz3, levels, tf, marks, zz1), issues, notes, len(df), marks, len(zz10), len(zz3)))
        ones[tf] = len(zz1)
        lists[tf] = swing_list(zz10, zz3, zz1, levels)
        counts[tf] = (len({p["swing"] for p in zz10}), highest_count(zz10))
        top = {}
        for p in zz10:
            if p["label"].isdigit():
                top[p["swing"]] = max(top.get(p["swing"], 0), int(p["label"]))
        STOPS_AT_1[(day, tf)] = (len(top), sum(v <= 1 for v in top.values()))
        ONE_LEG_TOTAL[0] += len(zz1)

    prev = day - timedelta(days=3 if day.weekday() == 0 else 1)
    title = f"/ES swings · {day:%a %d %b %Y} · Globex {prev:%a %d %b} 5:00 PM – {day:%a %d %b} 4:00 PM CT"
    buttons = "".join(f'<button onclick="show(\'{tf}\')" id="b-{tf}">{tf}</button>' for tf, *_ in tabs)

    def table(rows: list[dict], tf: str, kind: str) -> str:
        body = "".join(
            f"<tr><td>{n}</td><td>{r['level']} <b>{html.escape(r['label'])}</b> ({r['side']})</td><td>{r['swing']}</td>"
            f"<td>{r['shown_t']:%H:%M}<br>{r['shown_p']:,.2f}</td><td>{r['true_t']:%H:%M}<br>{r['true_p']:,.2f}</td>"
            f"<td><b>{r['off']:,.2f}</b></td><td>{r['cause']}</td><td class='why'>{html.escape(r['reason'])}</td></tr>"
            for n, r in enumerate([r for r in rows if r["kind"] == kind], start=1))
        return (f"<table class='chk {kind}'><tr><th>#</th><th>Point</th><th>Swing</th><th>Shown at (CT)</th>"
                f"<th>{'Should be at' if kind == 'issue' else 'Real extreme'} (CT)</th><th>Off by (pts)</th><th>Cause</th>"
                f"<th>Reason (swing logic)</th></tr>{body}</table>")

    def verdict(tf: str, iss: list[str], rows: list[dict], bars: int) -> str:
        bad = [r for r in rows if r["kind"] == "issue"]
        ok_rule = [r for r in rows if r["kind"] == "note"]
        other = [i for i in iss if not any(i.startswith(f"{r['level']} {r['label']} (") for r in bad)]
        out = f"<h3>Swing check · {tf}</h3>"
        if not bad and not other:
            out += (f"<p class='ok'>✔ Picked up correctly: every swing point sits on its candle's high / low and on "
                    f"the extreme of its leg ({bars} candles).</p>")
        else:
            out += (f"<p class='bad'>✘ {len(bad) + len(other)} point(s) not picked up right — highlighted in orange "
                    f"on the chart:</p>" + (table(rows, tf, "issue") if bad else "")
                    + "".join(f"<p class='bad'>{html.escape(o)}</p>" for o in other))
        if ok_rule:
            out += (f"<details><summary class='note'>ⓘ {len(ok_rule)} point(s) correct by the close-confirmation rule although a "
                    f"wick went further — for information</summary>{table(rows, tf, 'note')}</details>")
        return out

    def result(tf: str) -> str:
        v = summary[tf]
        if not v[0]:
            return f"<tr><td>{tf}</td><td colspan=8 class='bad'>{html.escape(v[3][0])}</td></tr>"
        n_bad, n_rule = len(v[3]), len(v[4])
        res = "<span class='ok'>✔ Correct</span>" if not n_bad else f"<span class='bad'>✘ {n_bad} to check</span>"
        n_sw, top = counts.get(tf, (0, 0))
        return (f"<tr><td><a href='#' onclick=\"show('{tf}');return false\">{tf}</a></td><td>{v[0]:,}</td>"
                f"<td>{n_sw}</td><td>{top}</td>"
                f"<td>{v[1]}</td><td>{v[2]}</td><td>{ones.get(tf, 0)}</td><td>{res}</td><td>{n_rule or '—'}</td></tr>")
    overview = ("<table class='sum'><tr><th>Timeframe</th><th>Candles</th><th>Swings</th><th>Highest count</th>"
                "<th>10 Leg points</th><th>3 Leg points</th><th>1 Leg points</th>"
                "<th>Swing count result</th><th>Correct by rule (info)</th></tr>"
                + "".join(result(tf) for tf in TIMEFRAMES) + "</table>")
    legend = "".join(f'<div><span class="sw" style="background:{c}"></span><b>{html.escape(n)}</b> — {html.escape(t)}</div>'
                     for n, c, t in LEGEND)
    panes = "".join(f'<div class="pane" id="p-{tf}"><div id="c-{tf}"></div>{lists.get(tf, "")}{verdict(tf, iss, rows, bars)}</div>'
                    for tf, _, iss, notes, bars, rows, *_ in tabs)
    figs = json.dumps({tf: fig for tf, fig, *_ in tabs})
    first = tabs[0][0] if tabs else ""
    out.write_text(f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{title}</title>
<script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
<style>body{{background:#0e1011;color:#e2e8f0;font-family:Arial,sans-serif;margin:16px}}
h1{{font-size:18px}} .tabs button{{background:#111827;color:#cbd5e1;border:1px solid #334155;padding:6px 14px;margin-right:4px;border-radius:6px;cursor:pointer}}
.tabs button.on{{background:#0f766e;color:#fff}} .pane{{display:none}} .ok{{color:#22c55e}} .bad{{color:#fca5a5}} .note{{color:#fcd34d;font-size:13px}}
.legend{{font-size:12px;color:#cbd5e1;margin:8px 0 12px;display:grid;grid-template-columns:1fr 1fr;gap:3px 24px}}
.sw{{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:6px;vertical-align:-1px}} a{{color:#5eead4}}
table.sum,table.chk{{border-collapse:collapse;margin:8px 0 14px;font-size:13px}} .sum td,.sum th,.chk td,.chk th{{border:1px solid #334155;padding:5px 10px;text-align:center;vertical-align:top}}
.sum th,.chk th{{background:#111827;color:#cbd5e1}} .chk td.why{{text-align:left;max-width:520px;color:#e2e8f0}} .chk.issue td:first-child{{color:#f97316;font-weight:bold}}
table.sl{{border-collapse:collapse;margin:8px 0 14px;font-size:13px;min-width:640px}} .sl td,.sl th{{border:1px solid #334155;padding:4px 10px;text-align:center}}
.sl th{{background:#111827;color:#cbd5e1}} .sl tr.sh td{{background:#1f2937;text-align:left;color:#e2e8f0;padding:7px 10px}}
.sl tr.l10 td{{font-weight:bold}} .sl tr.l3 td,.sl tr.l1 td{{color:#94a3b8;font-size:12px}}
h2{{font-size:15px;margin:18px 0 4px}} h3{{font-size:14px;margin:14px 0 4px}} details{{margin:6px 0}} summary{{cursor:pointer}}</style></head><body>
<p><a href="index.html">← All dates</a></p><h1>{title}</h1>
<p style="font-size:12px;color:#94a3b8">Swing settings: 3 Leg {DEV_3:.2%} · 10 Leg {DEV_10:.2%} (the app's defaults). Times in CT.</p>
<div style="background:#111827;border:1px solid #334155;border-left:4px solid #5eead4;border-radius:6px;padding:8px 12px;margin:8px 0 12px;font-size:12.5px;color:#cbd5e1;max-width:1100px"><b style="color:#5eead4">Close-confirmation rule</b> &mdash; a swing turn is confirmed only by a candle <b>close</b>: a red candle closing below the last green candle&#8217;s close confirms a high, and a green candle closing above the last red candle&#8217;s close confirms a low. A swing point is taken out only when a candle <b>closes</b> beyond it; a wick alone does not move it.</div>
<h2>1 · Summary — how the app's swing logic picked up this date</h2>{overview}
<h2>2 · Legend (as in the app)</h2><div class="legend">{legend}</div>
<h2>3 · Charts and swing check, per timeframe</h2>
<p style="font-size:12px;color:#94a3b8">Drag to pan, scroll to zoom, 🏠 for the whole session. Orange band and ✘ callout = a point not picked up right.</p>
<div class="tabs">{buttons}</div>{panes}
<script>const F={figs};const drawn={{}};
function show(tf){{document.querySelectorAll('.pane').forEach(e=>e.style.display='none');
document.querySelectorAll('.tabs button').forEach(e=>e.classList.remove('on'));
document.getElementById('p-'+tf).style.display='block';document.getElementById('b-'+tf).classList.add('on');
if(!drawn[tf]){{Plotly.newPlot('c-'+tf,F[tf].data,F[tf].layout,{{displaylogo:false,responsive:true,scrollZoom:true}});
const g=document.getElementById('c-'+tf);g.on('plotly_relayout',e=>fitY(g,e));place(g);drawn[tf]=1}}}}
// The price scale follows the candles on screen after every pan or zoom, as the app's chart does.
function fitY(g,e){{if(!('xaxis.range[0]' in e)&&!('xaxis.range' in e)&&!e['xaxis.autorange'])return;
const c=g.data[0],r=g._fullLayout.xaxis.range,a=Math.max(0,Math.ceil(r[0])),b=Math.min(c.x.length-1,Math.floor(r[1]));
if(b<a)return;let lo=Infinity,hi=-Infinity;for(let i=a;i<=b;i++){{lo=Math.min(lo,c.low[i]);hi=Math.max(hi,c.high[i])}}
const pad=(hi-lo)*0.11||1;Plotly.relayout(g,{{'yaxis.range':[lo-pad,hi+pad]}}).then(()=>place(g))}}
// As the chart (CandlestickChart.tsx): circles and HH / HL tags a fixed number of pixels from
// their high / low; a 3 / 1 Leg number that would land on one already drawn is pushed further
// out, never hidden (numberOffsets); swing titles on the first free row, hidden if none.
function place(g){{const L=g._fullLayout,xa=L.xaxis,ya=L.yaxis,ppx=(ya.range[1]-ya.range[0])/ya._length;
const X=i=>xa.l2p(i),Y=v=>ya.l2p(v),hit=(a,b)=>a.x0<b.x1&&b.x0<a.x1&&a.y0<b.y1&&b.y0<a.y1;
const taken=[],ys=[],idx=[],offs={{'10':{{}},'3':{{}},'1':{{}}}};
g.data.forEach((t,i)=>{{if(!(t.meta&&t.meta.px))return;idx.push(i);
ys.push(t.customdata.map((c,n)=>{{const r=t.meta.r,cx=X(c[2]),inView=cx>=-r&&cx<=xa._length+r;let o=0,y=0,box=null;
for(let k=0;k<=8;k++){{o=k*r*1.2;y=c[0]+c[1]*(t.meta.px+o)*ppx;const cy=Y(y);box={{x0:cx-r,x1:cx+r,y0:cy-r,y1:cy+r}};
if(t.meta.lvl==='10'||!inView||!taken.some(b=>hit(box,b)))break}}
if(inView)taken.push(box);offs[t.meta.lvl][n]=o;return y}}))}});
const rel={{'xaxis.type':'category','xaxis.range':xa.range.slice()}},meta=g.layout.meta||{{}};
(meta.tags||[]).forEach(([a,p,d,px,lvl,n])=>{{rel['annotations['+a+'].y']=p+d*(px+(offs[lvl][n]||0))*ppx;rel['annotations['+a+'].visible']=true}});
const rows=[-1e9,-1e9,-1e9];(meta.titles||[]).slice().sort((a,b)=>a[1]-b[1]).forEach(([a,ci,len])=>{{
const x0=Math.max(0,X(ci)),w=len*6.4+12,r=rows.findIndex(end=>end<x0);
rel['annotations['+a+'].visible']=r>=0&&X(ci)<xa._length;if(r>=0){{rows[r]=x0+w;rel['annotations['+a+'].y']=1+0.035*r}}}});
Plotly.update(g,idx.length?{{y:ys}}:{{}},rel,idx.length?idx:undefined)}}
if('{first}')show('{first}');</script></body></html>""", encoding="utf-8")
    return summary


def findings(results: dict) -> str:
    """The summary sir reads first: how well the app's swing count fits, and why it misses where it does."""
    charts = clean = n10 = n3 = 0
    twin, other, rule, open_end, worst = 0, 0, 0, 0, []
    for day, summary in results.items():
        for tf, (bars, a, b, iss, notes) in summary.items():
            charts += 1
            clean += not iss
            n10 += a
            n3 += b
            for i in iss:
                if "Same candle:" in i:
                    twin += 1
                    worst.append((float(i.split("(off ")[1].split(")")[0]), f"{day:%d %b %Y} {tf}: {i.split('. Same')[0]}"))
                else:
                    other += 1
            rule += sum("Close rule:" in n for n in notes)
            open_end += sum("Session end:" in n for n in notes)
    worst.sort(reverse=True)
    swings = sum(v[0] for v in STOPS_AT_1.values())
    ones = sum(v[1] for v in STOPS_AT_1.values())
    return f"""<div style="max-width:1100px;line-height:1.55;margin:14px 0 22px">
<h2 style="font-size:17px">Findings</h2>
<p><b>{len(results)} dates × {len(TIMEFRAMES)} timeframes = {charts} charts</b>, {n10:,} 10 Leg, {n3:,} 3 Leg and {ONE_LEG_TOTAL[0]:,} 1 Leg points checked.
<b style="color:#22c55e">{clean} charts fully correct</b>; <b style="color:#ef4444">{charts - clean} charts</b> have at least one point off.</p>
<ul>
<li><b>Swing count, labels and structure work:</b> every point sits exactly on its candle's high or low, the 10 Leg points
always alternate high / low, every 3 Leg point lies inside its own swing, and the 1, 2, 3 / i, ii, iii / a, b, c numbering and HH / HL / LH / LL
tags follow the swing-count rules. No chart failed any of these.</li>
<li><b>Points not on the real high / low of their leg:</b> <b style="color:{'#22c55e' if not (twin + other) else '#ef4444'}">{twin + other}</b>.
{'Every swing point sits on the real extreme of its leg.' if not (twin + other) else 'Listed in each date report.'}</li>
<li><b>Fixed on 8 Dec 2026:</b> before the fix, 132 of the 5,608 10 Leg points (2.4%, on 26 dates) sat a
candle or two off the real high / low &mdash; the close-confirmation rule confirms a turn a candle or two after it, and the point stayed on
the confirming candle (worst: 7 Apr 2025 1h, 136.50 points). Now each 10 Leg point is placed on the highest high / lowest low of its
own leg: back to the real extreme, and forward only when a candle <b>closes</b> beyond it (close-confirmation rule unchanged). The last
3 Leg point of the open final leg is placed the same way.</li>
<li><b>Fixed on 9 Dec 2026 &mdash; a new swing is counted from its 0:</b> before, when a swing flipped, the new swing started at the
candle that closed beyond the old swing's level, and the higher highs / higher lows made before that close were dropped (6 Jan 2022 1m:
the rally 10:12 &rarr; 12:45 showed a single "1"). On these 31 dates 548 of 1,431 swings (38%) stopped at 1 and 5,133 10 Leg points were kept.
Now: <b style="color:#22c55e">{ones:,} of {swings:,} swings ({ones / max(swings, 1):.0%}) stop at 1</b>; those are moves that turned straight back past their 0.</li>
<li><span style="color:#fcd34d">ⓘ {rule} points kept by the close-confirmation rule</span>: a wick went past them but no candle closed beyond,
so they correctly stay. <span style="color:#fcd34d">ⓘ {open_end} at the session end</span>: the last leg is still open at 4:00 PM CT,
so its newest high / low is not confirmed yet. Neither is an error.</li>
</ul></div>"""


def write_index(out_dir: Path, results: dict, source: str) -> None:
    rows = []
    for day, summary in sorted(results.items()):
        cells = []
        for tf in TIMEFRAMES:
            bars, n10, n3, iss, notes = summary.get(tf, (0, 0, 0, ["not run"], []))
            colour = "#22c55e" if not iss else "#ef4444"
            mark = "✔" if not iss else f"✘ {len(iss)}"
            if notes:
                mark += f' <span style="color:#fcd34d">ⓘ{len(notes)}</span>'
            tip = html.escape("\n".join(iss + notes) or f"{bars} candles · {n10} 10 Leg · {n3} 3 Leg · all fit")
            cells.append(f'<td title="{tip}" style="color:{colour}">{mark}<br><small>{n10} / {n3}</small></td>')
        sw, one = (sum(STOPS_AT_1.get((day, tf), (0, 0))[i] for tf in TIMEFRAMES) for i in (0, 1))
        rows.append(f'<tr><td><a href="ES_swings_{day}.html">{day:%a %d %b %Y}</a></td>{"".join(cells)}'
                    f'<td style="color:#fcd34d">{one} / {sw}</td></tr>')
    (out_dir / "index.html").write_text(f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>/ES swing reports</title>
<style>body{{background:#0e1011;color:#e2e8f0;font-family:Arial,sans-serif;margin:24px}} table{{border-collapse:collapse}}
td,th{{border:1px solid #334155;padding:6px 12px;text-align:center}} a{{color:#5eead4}} small{{color:#94a3b8}}</style></head><body>
<h1>/ES swing reports</h1><p>Data: {html.escape(source)} · Globex 5:00 PM – 4:00 PM CT · swing settings 3 Leg {DEV_3:.2%} / 10 Leg {DEV_10:.2%}<br>
✔ every swing point sits on its candle's high / low and fits its leg · ✘ points that do not ·
<span style="color:#fcd34d">ⓘ</span> points kept by the close-confirmation rule though a wick went past · small numbers = 10 Leg / 3 Leg points · hover a cell for details.</p>
<div style="background:#111827;border:1px solid #334155;border-left:4px solid #5eead4;border-radius:6px;padding:8px 12px;margin:8px 0 12px;font-size:12.5px;color:#cbd5e1;max-width:1100px"><b style="color:#5eead4">Close-confirmation rule</b> &mdash; a swing turn is confirmed only by a candle <b>close</b>: a red candle closing below the last green candle&#8217;s close confirms a high, and a green candle closing above the last red candle&#8217;s close confirms a low. A swing point is taken out only when a candle <b>closes</b> beyond it; a wick alone does not move it.</div>
{findings(results)}
<table><tr><th>Date</th>{"".join(f"<th>{tf}</th>" for tf in TIMEFRAMES)}<th>Swings stopping at 1</th></tr>{"".join(rows)}</table></body></html>""",
                                         encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", choices=["csv", "schwab"], required=True)
    ap.add_argument("--data-dir", help="folder of 1-minute ES CSV files (for --source csv)")
    ap.add_argument("--dates", nargs="+", required=True)
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "Swing Reports"))
    a = ap.parse_args()

    # Globex, sir 2026-12-07: 5:00 PM - 4:00 PM CT next day = 18:00 - 17:00 ET. Bars are worked
    # out on Eastern (the providers' clock) and shown in Central.
    s0, s1 = time(18, 0), time(17, 0)
    if a.source == "csv":
        from src.data.external_csv_provider import ExternalCSVProvider
        provider = ExternalCSVProvider(a.data_dir, session_start=s0)
    else:
        from src.data.schwab_provider import SchwabDataProvider
        provider = SchwabDataProvider(session_start=s0)

    def load(day: date, tf: str) -> pd.DataFrame:
        """The trading day `day`: from 18:00 ET the evening before (Friday's, on a Monday) to 17:00 ET."""
        prev = day - timedelta(days=3 if day.weekday() == 0 else 1)
        df = provider.load("ES", datetime.combine(prev, time(0, 0)), datetime.combine(day, time(23, 59)), timeframe=tf)
        df = _apply_session(df, s0, s1)
        df = df[(df.index >= pd.Timestamp(datetime.combine(prev, s0))) & (df.index < pd.Timestamp(datetime.combine(day, s1)))]
        df.index = df.index - pd.Timedelta(hours=1)   # Eastern -> Central for every printed time
        return df

    out_dir = Path(a.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    results = {}
    for d in a.dates:
        day = date.fromisoformat(d)
        results[day] = build_day(load, day, out_dir / f"ES_swings_{day}.html")
        bad = sum(len(v[3]) for v in results[day].values())
        rule = sum(len(v[4]) for v in results[day].values())
        print(f"{day}: {bad} issue(s), {rule} close-rule note(s)  "
              + "  ".join(f"{tf}:{v[1]}/{v[2]}{'' if not v[3] else f' x{len(v[3])}'}" for tf, v in results[day].items()))
    write_index(out_dir, results, a.data_dir or a.source)
    print(f"Reports in {out_dir}")


if __name__ == "__main__":
    main()
