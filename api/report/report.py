"""
Generate a self-contained HTML backtest report.

The output file:
  - Loads Plotly JS from CDN (works in any browser with internet; ~3 MB saved vs bundled)
  - Contains all charts, metrics, and the full trade log
  - Is a single file you can share via email, Slack, Google Drive
  - Opens in any modern browser — no Python or server required
  - Full zoom/pan support: scroll to zoom, drag to pan, range buttons to jump
"""

from src.analysis.swing_count import calc_swing_count, swing_name
from datetime import datetime, timedelta
from pathlib import Path
import re
import numpy as np
import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import plotly.io as pio

from src.backtesting.results import BacktestResults
from api.serializers import dollars, profit_factor_label
from src.analysis.indicators import calc_rsi as _calc_rsi, calc_stochrsi as _calc_stochrsi

from datetime import time as time_type
from src.analysis.indicators import (
    calc_vwap_bands, calc_mfi, calc_volume_avg, calc_volume_split, compute_rangebreaks,
)
from api.schemas.chart_settings import ChartSettings
from src.data.resample import bars_are_daily_or_longer
from src.data.warmup import with_warmup
from api.report.chart_settings_draw import (
    OSC_LEVELS, OSC_TITLE, ROW_SPACING,
    active_oscillator_rows, draw_volume_profile, oscillator_row_heights,
)
from src.analysis.candlestick_patterns import detect_candlestick_patterns
from src.analysis.chart_patterns import find_chart_patterns

_SWING_COLORS = ["#f0c040", "#bb86fc", "#42a5f5", "#66bb6a"]

_CLOCK = re.compile(r"^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}")


def shift_figure_times(fig: go.Figure, minutes: int) -> go.Figure:
    """Move every time on a finished figure by `minutes` -- the printed clock only.

    The figure is built on Eastern bars (VWAP anchors, sessions, swings); the live
    chart shifts its times after the fact too (ZonedCandlestickChart). Anything
    that is not a time (prices, volumes, month names) is left as it is.
    """
    if not minutes:
        return fig
    d = timedelta(minutes=minutes)

    def one(v):
        if isinstance(v, (datetime, np.datetime64)):
            return pd.Timestamp(v) + d
        if isinstance(v, str) and _CLOCK.match(v):
            return str(pd.Timestamp(v) + d)
        return v

    def many(xs):
        if xs is None:
            return None
        if isinstance(xs, np.ndarray) and xs.dtype.kind == "M":
            return xs + np.timedelta64(minutes, "m")
        return [one(v) for v in xs]

    for tr in fig.data:
        if getattr(tr, "x", None) is not None:
            tr.x = many(tr.x)
    for s in fig.layout.shapes or ():
        s.x0, s.x1 = one(s.x0), one(s.x1)
    for a in fig.layout.annotations or ():
        a.x = one(a.x)
    for ax in fig.select_xaxes():
        if ax.range is not None:
            ax.range = many(ax.range)
        if ax.rangebreaks:
            ax.rangebreaks = [{**rb.to_plotly_json(), "bounds": many(rb.bounds)} if rb.bounds else rb
                              for rb in ax.rangebreaks]
    return fig


_G      = "#3fb950"
_R      = "#f85149"
_B      = "#58a6ff"
_BG     = "#0d1117"
_GRID   = "#21262d"
_SURFACE = "#161b22"
_TEXT   = "#e6edf3"
_MUTED  = "#8b949e"
_MARKER_BG = "#1e1e2e"  # solid fill so boundary lines don't bleed through circles

# Plotly JS config injected into every chart div.
# scrollZoom is the key setting — without it mouse-wheel does nothing.
_CHART_CFG = {
    "scrollZoom": True,
    "displayModeBar": True,
    "displaylogo": False,
    "modeBarButtonsToRemove": ["lasso2d", "select2d", "autoScale2d"],
    "toImageButtonOptions": {
        "format": "png",
        "filename": "autotrader_chart",
        "height": 900,
        "width": 1800,
        "scale": 2,
    },
}

# Default initial view for the candlestick chart -- see _candlestick_chart's
# _initial_range for why this exists (avoids opening on the fully-crammed
# "All" view for anything longer than a few weeks of bars). ~150 bars reads
# comfortably regardless of timeframe (5m, 1h, 1d, ...) -- the "All" range
# button still shows everything, this only changes the FIRST render.
_DEFAULT_VIEW_BARS = 150

# Quick-jump buttons rendered above each time-series chart.
_RANGE_SELECTOR = dict(
    buttons=[
        dict(count=1,  label="1D",  step="day",   stepmode="backward"),
        dict(count=5,  label="5D",  step="day",   stepmode="backward"),
        dict(count=1,  label="1M",  step="month", stepmode="backward"),
        dict(count=3,  label="3M",  step="month", stepmode="backward"),
        dict(count=6,  label="6M",  step="month", stepmode="backward"),
        dict(step="all", label="All"),
    ],
    bgcolor=_BG,
    activecolor="#3d3d5c",
    font=dict(color=_TEXT, size=11),
    x=0, y=1.02, xanchor="left",
)

# Crosshair spike lines shown on hover.
_SPIKE = dict(
    showspikes=True,
    spikemode="across",
    spikesnap="cursor",
    spikethickness=1,
    spikedash="dot",
    spikecolor="#6b6b8a",
)


# ─────────────────────────────────────────────────────────────────────────────
# Shared layout base
# ─────────────────────────────────────────────────────────────────────────────

def _layout(title: str = "", height: int = 500, dragmode: str = "pan",
            hovermode: str = "x unified") -> dict:
    return dict(
        title=dict(text=title, font=dict(size=14, color=_TEXT)) if title else {},
        paper_bgcolor=_BG,
        plot_bgcolor=_BG,
        font=dict(color=_TEXT, size=12),
        dragmode=dragmode,       # "pan" for time-series, "zoom" for histograms/heatmaps
        hovermode=hovermode,
        legend=dict(bgcolor="rgba(0,0,0,0)", borderwidth=0),
        modebar=dict(
            bgcolor="rgba(0,0,0,0)",
            color=_MUTED,
            activecolor=_TEXT,
            orientation="v",
        ),
        margin=dict(l=65, r=30, t=55, b=45),
        height=height,
    )


# web/src/lib/volumeAverage.ts's colours.
VOLUME_UP, VOLUME_DOWN, VOLUME_FLAT, VOLUME_AVG_COLOR = "#00c853", "#ff6b6b", "#22d3ee", "#e040fb"

# ─────────────────────────────────────────────────────────────────────────────
# Chart builders
# ─────────────────────────────────────────────────────────────────────────────

def _candlestick_chart(results: BacktestResults, zz_deviation: float = 0.0010,
                        zz_deviation_3: float = 0.0005,
                        session_start: time_type | None = None,
                        chart_settings: ChartSettings | None = None) -> go.Figure:
    df = results.price_data
    trades = results.trades
    ts_set = set(df.index)
    # The live chart's own settings, sent with the Export Report request. None
    # means the chart's factory defaults -- what the chart shows untouched.
    chart_settings = chart_settings or ChartSettings()

    # ── Price, then whichever oscillator rows the chart has switched on ─────
    # Order, row heights (price 0.68, the rest shared equally) and spacing
    # match web/src/components/charts/CandlestickChart.tsx. The dashboard and
    # this exported report draw the same chart from separate code, so a change
    # to one that skips the other leaves the two looking different for the
    # same backtest -- which is exactly what happened on the first pass.
    osc_rows = active_oscillator_rows(chart_settings)
    row_of = {key: i + 2 for i, key in enumerate(osc_rows)}
    # VolumeAvg is the bottom row, as on the chart, and has nothing to draw
    # without volume.
    vol_settings = chart_settings.volume_avg
    has_volume = "volume" in df and bool((df["volume"].fillna(0) > 0).any())
    if vol_settings.on and has_volume:
        row_of["vol"] = 2 + len(osc_rows)
    row_heights = oscillator_row_heights(len(row_of))
    fig = make_subplots(
        rows=1 + len(row_of), cols=1, shared_xaxes=True,
        row_heights=row_heights,
        vertical_spacing=ROW_SPACING,
    )

    # Row 1 — Candlestick
    fig.add_trace(go.Candlestick(
        x=df.index, open=df["open"], high=df["high"],
        low=df["low"], close=df["close"],
        increasing_line_color=_G, decreasing_line_color=_R,
        name="Price", showlegend=False,
    ), row=1, col=1)

    full = with_warmup(df, getattr(results, "warmup", None))   # the chart's studies start on earlier candles
    for span, color in [(9, "#ffa657"), (20, "#a3e635"), (50, "#c4b5fd")]:
        ema = full["close"].ewm(span=span, adjust=False).mean().reindex(df.index)
        fig.add_trace(go.Scatter(
            x=df.index, y=ema, line=dict(color=color, width=1.2),
            name=f"EMA{span}",
        ), row=1, col=1)

    # ── Session VWAP +/-2 sigma ─────────────────────────────────────────
    # Mirrors CandlestickChart.tsx so an exported report matches the
    # dashboard. Skipped entirely when the dataset carries no volume --
    # calc_vwap_bands returns all-NaN there rather than inventing a series.
    # session_start anchors the daily reset; without it an overnight session
    # resets at midnight, mid-session -- see calc_vwap_bands.
    _vwap, _vwap_u, _vwap_l = calc_vwap_bands(
        df["high"], df["low"], df["close"], df["volume"] if "volume" in df else None,
        session_start=session_start, price=df["vwap_price"] if "vwap_price" in df else None,
    )
    # Not on daily or weekly bars, where each bar is a whole session and VWAP
    # would only retrace it -- the same rule api/serializers.py applies.
    if _vwap.notna().any() and not bars_are_daily_or_longer(df.index):
        # Three solid lines of comparable weight, each its own colour --
        # matching CandlestickChart.tsx and the broker-platform treatment of
        # VWAP / UpperBand / LowerBand. Dotted bands with a fill between them
        # read as shading, not as levels you can price off.
        #
        # The label is inside each hovertemplate on purpose: hovermode is
        # "x unified", and <extra></extra> suppresses the box Plotly would
        # otherwise put the trace name in -- without it the three values
        # arrive as unlabelled numbers stacked together.
        fig.add_trace(go.Scatter(
            x=df.index, y=_vwap_u, name="UpperBand", legendgroup="vwap",
            hovertemplate="<b>UpperBand</b>: %{y:.2f}<extra></extra>",
            line=dict(color="#fde047", width=1.5),
        ), row=1, col=1)
        fig.add_trace(go.Scatter(
            x=df.index, y=_vwap_l, name="LowerBand", legendgroup="vwap",
            hovertemplate="<b>LowerBand</b>: %{y:.2f}<extra></extra>",
            line=dict(color="#f472b6", width=1.5),
        ), row=1, col=1)
        fig.add_trace(go.Scatter(
            x=df.index, y=_vwap, name="VWAP", legendgroup="vwap",
            hovertemplate="<b>VWAP</b>: %{y:.2f}<extra></extra>",
            line=dict(color="#e879f9", width=1.8),
        ), row=1, col=1)


    # ── Volume Profile ──────────────────────────────────────────────────
    # Drawn with the chart's settings -- bins, value area, opacity, time per
    # profile, and each plot's colour, style, width, draw-as, name, bubble and
    # title -- by api/report/chart_settings_draw.py, which mirrors the web code
    # line for line. The histogram sits on the reversed overlay axis x9; before
    # that module it was added with row=1, which silently moved it onto the
    # price row's date axis, where it never drew where the chart draws it.
    _vp_drawing = draw_volume_profile(fig, df, chart_settings.volume_profile)

    longs  = [t for t in trades if t.direction == "LONG"  and t.entry_time in ts_set]
    shorts = [t for t in trades if t.direction == "SHORT" and t.entry_time in ts_set]
    exits  = [t for t in trades if t.exit_time is not None and t.exit_time in ts_set]

    if longs:
        fig.add_trace(go.Scatter(
            x=[t.entry_time for t in longs],
            y=[t.entry_price * 0.9985 for t in longs],
            mode="markers",
            marker=dict(symbol="triangle-up", size=13, color=_G,
                        line=dict(color="white", width=1)),
            name="Long Entry",
            hovertemplate="<b>LONG ENTRY</b><br>%{x}<br>@ %{y:.2f}<extra></extra>",
        ), row=1, col=1)

    if shorts:
        fig.add_trace(go.Scatter(
            x=[t.entry_time for t in shorts],
            y=[t.entry_price * 1.0015 for t in shorts],
            mode="markers",
            marker=dict(symbol="triangle-down", size=13, color=_R,
                        line=dict(color="white", width=1)),
            name="Short Entry",
            hovertemplate="<b>SHORT ENTRY</b><br>%{x}<br>@ %{y:.2f}<extra></extra>",
        ), row=1, col=1)

    if exits:
        ec = [_G if t.pnl >= 0 else _R for t in exits]
        fig.add_trace(go.Scatter(
            x=[t.exit_time for t in exits],
            y=[t.exit_price for t in exits],
            mode="markers",
            marker=dict(symbol="x-thin", size=12, color=ec,
                        line=dict(color=ec, width=2)),
            name="Exit",
            customdata=[(dollars(t.pnl, sign=True), t.direction) for t in exits],
            hovertemplate="<b>EXIT %{customdata[1]}</b><br>%{x}<br>@ %{y:.2f}<br>P&L %{customdata[0]}<extra></extra>",
        ), row=1, col=1)

    for t in trades:
        if t.exit_time is None or t.entry_time not in ts_set or t.exit_time not in ts_set:
            continue
        color = _G if t.pnl >= 0 else _R
        fig.add_trace(go.Scatter(
            x=[t.entry_time, t.exit_time], y=[t.entry_price, t.exit_price],
            mode="lines", line=dict(color=color, width=1, dash="dot"),
            showlegend=False, hoverinfo="skip",
        ), row=1, col=1)

    # ── Oscillator rows: only those switched on in the chart ───────────────
    # A row that is off gets no trace, no level lines and no swing circles;
    # its space goes to price and the rows that remain, as on the chart. The
    # value each swing circle sits at is kept per row for the mirror below.
    osc_values: dict[str, pd.Series] = {}

    # RSI(2)
    if "rsi2" in row_of:
        rsi2 = _calc_rsi(full["close"], 2).reindex(df.index)
        osc_values["rsi2"] = rsi2
        fig.add_trace(go.Scatter(
            x=df.index, y=rsi2, line=dict(color="#bb86fc", width=1.2),
            name="RSI(2)", showlegend=True,
        ), row=row_of["rsi2"], col=1)

    # StochRSI (RSI 14, K 3, D 3, Wilder's). The same function and defaults as
    # api/serializers.py, which feeds the live chart; see
    # tests/test_oscillator_report_parity.py.
    if "stochrsi" in row_of:
        stochrsi_k, stochrsi_d = (x.reindex(df.index) for x in _calc_stochrsi(full["close"]))
        osc_values["stochrsi"] = stochrsi_k
        fig.add_trace(go.Scatter(
            x=df.index, y=stochrsi_k, line=dict(color="#42a5f5", width=1.2),
            name="FullK", showlegend=True,
        ), row=row_of["stochrsi"], col=1)
        fig.add_trace(go.Scatter(
            x=df.index, y=stochrsi_d, line=dict(color="#ef9a9a", width=1.0, dash="dash"),
            name="FullD", showlegend=True,
        ), row=row_of["stochrsi"], col=1)

    # RSI(13)
    if "rsi13" in row_of:
        rsi13 = _calc_rsi(full["close"], 13).reindex(df.index)
        osc_values["rsi13"] = rsi13
        fig.add_trace(go.Scatter(
            x=df.index, y=rsi13, line=dict(color="#ffb74d", width=1.2),
            name="RSI(13)", showlegend=True,
        ), row=row_of["rsi13"], col=1)

    # MoneyFlowIndex (length 20, levels 80/20). Needs volume: without a volume
    # column calc_mfi returns all-NaN and no line is drawn, the same rule VWAP
    # follows above. The level lines stay, so an empty panel still reads as MFI
    # rather than as a panel that failed to render.
    if "mfi" in row_of:
        mfi = calc_mfi(full["high"], full["low"], full["close"], full["volume"] if "volume" in full else None).reindex(df.index)
        osc_values["mfi"] = mfi
        if mfi.notna().any():
            fig.add_trace(go.Scatter(
                x=df.index, y=mfi, line=dict(color="#facc15", width=1.2),
                name="MoneyFlowIndex", showlegend=True,
            ), row=row_of["mfi"], col=1)

    # VolumeAvg: bars by close against the previous close, the average, and
    # buyers/sellers in the hover -- CandlestickChart.tsx's row.
    if "vol" in row_of:
        volume = df["volume"]
        change = df["close"].diff().fillna(0)
        colours = [VOLUME_UP if c > 0 else VOLUME_DOWN if c < 0 else VOLUME_FLAT for c in change]
        pct, buyers, sellers = calc_volume_split(df["high"], df["low"], df["close"], volume)
        fig.add_trace(go.Bar(
            x=df.index, y=volume, marker=dict(color=colours), name="Vol", showlegend=False,
            customdata=list(zip(buyers, pct * 100, sellers, (1 - pct) * 100)),
            hovertemplate="Vol: %{y:,.0f}<br>Buyers: %{customdata[0]:,.0f} (%{customdata[1]:.2f}%)"
                          "<br>Sellers: %{customdata[2]:,.0f} (%{customdata[3]:.2f}%)<extra></extra>",
        ), row=row_of["vol"], col=1)
        fig.add_trace(go.Scatter(
            x=df.index,
            y=calc_volume_avg(volume, vol_settings.length, getattr(results, "volume_context", None)),
            line=dict(color=VOLUME_AVG_COLOR, width=1.2), name="VolAvg", showlegend=False,
            hovertemplate="VolAvg: %{y:,.2f}<extra></extra>",
        ), row=row_of["vol"], col=1)

    # Overbought / oversold lines for the rows drawn. RSI(2) 94/5 and RSI(13)
    # 55/45 match thinkorswim -- see OSC_LEVELS.
    for key in osc_rows:
        overbought, oversold = OSC_LEVELS[key]
        fig.add_hline(y=overbought, line=dict(color=_R, width=0.8, dash="dash"), row=row_of[key], col=1)
        fig.add_hline(y=oversold,   line=dict(color=_G, width=0.8, dash="dash"), row=row_of[key], col=1)

    # ── ZigZag swing overlay ──────────────────────────────────────────────────
    has_headers = False
    try:
        # Sir's swing count (src/analysis/swing_count.py): big count on the
        # 10 Leg turns, small count on the 3 Leg turns inside each big swing.
        zz, zz3 = calc_swing_count(df["high"], df["low"], df["close"], dev_10=zz_deviation, dev_3=zz_deviation_3,
                                   open_=df["open"] if "open" in df else None)
        if not zz.empty:
            has_headers = True

            # ── 3-Leg ZigZag: short-term overlay, letter-labeled (A, B, C...),
            # computed INDEPENDENTLY within each 10-leg swing's own window
            # (calc_nested_zigzag) -- containment is a property of the data
            # itself, not a post-hoc time-boundary lookup. Points that
            # coincide with a 10-leg pivot are excluded (already marked by
            # the 10-leg's own circle).
            region_letters_by_swingnum: dict = {}
            if not zz3.empty:
                zz10_time_set = set(zz.index)
                zz3_labelable = zz3[~zz3.index.isin(zz10_time_set)].sort_index()
                # Per parent swing (keyed by swing_num), the ordered list of
                # 3-leg letters inside it -- lets the swing header show
                # "3 Leg Dev (A to H)" alongside the existing "(1.1 to 1.5)"
                # range.
                region_letters_by_swingnum = {
                    sn: list(grp["label"]) for sn, grp in zz3_labelable.groupby("swing")
                }

                fig.add_trace(go.Scatter(
                    x=zz3.index, y=zz3["price"], mode="lines",
                    line=dict(color="#f0c040", width=1.0, dash="dot"),
                    name="ZigZag (3L)", showlegend=True, hoverinfo="skip",
                ), row=1, col=1)

                for ptype, color in (("H", "#ff6b6b"), ("L", "#69f0ae")):
                    pts = zz3_labelable[zz3_labelable["type"] == ptype]
                    if not pts.empty:
                        fig.add_trace(go.Scatter(
                            x=pts.index, y=pts["price"], mode="markers+text",
                            marker=dict(symbol="circle", size=23, color=_MARKER_BG,
                                        line=dict(color=color, width=1.6)),
                            text=pts["label"],
                            textposition="middle center",
                            # "l" (50) with a tail: in Arial "liv" read as "Iiv" (2026-12-13)
                            textfont=dict(color="white", size=10, family="Trebuchet MS, Consolas, monospace"),
                            showlegend=False,
                            hovertemplate=f"<b>{'High' if ptype=='H' else 'Low'} (3L) %{{text}}</b><br>%{{x}}<br>@ %{{y:.2f}}<extra></extra>",
                        ), row=1, col=1)

            color_map = {s: _SWING_COLORS[i % len(_SWING_COLORS)]
                         for i, s in enumerate(sorted(zz["swing"].unique()))}
            border_colors = [color_map[s] for s in zz["swing"]]

            # ZigZag dotted gold line on price panel (10-leg / long-term)
            fig.add_trace(go.Scatter(
                x=zz.index, y=zz["price"], mode="lines",
                line=dict(color="#2196f3", width=1.5, dash="dot"),
                name="ZigZag (10L)", showlegend=True,
            ), row=1, col=1)

            # Swing circles on price panel
            fig.add_trace(go.Scatter(
                x=zz.index, y=zz["price"], mode="markers+text",
                marker=dict(symbol="circle", size=30, color=_MARKER_BG,
                            line=dict(color=border_colors, width=1.8)),
                text=zz["label"], textposition="middle center",
                textfont=dict(color="white", size=9, family="Arial"),
                showlegend=False,
                hovertemplate="<b>Swing %{text}</b><br>%{x}<br>@ %{y:.2f}<extra></extra>",
            ), row=1, col=1)

            # Swing circles on whichever oscillator rows are drawn
            for row_n, row_y in [(row_of[key], osc_values[key]) for key in osc_rows]:
                vals = row_y.reindex(zz.index)
                fig.add_trace(go.Scatter(
                    x=zz.index, y=vals, mode="markers+text",
                    # Same size as the live chart's (CandlestickChart.tsx): 8px was hard to read.
                    marker=dict(size=24, color=_MARKER_BG,
                                line=dict(color=border_colors, width=2)),
                    text=zz["label"], textposition="middle center",
                    textfont=dict(size=13, color="white", family="Arial Black, Arial"),
                    showlegend=False,
                    hovertemplate="<b>Swing %{text}</b><br>%{y:.1f}<extra></extra>",
                ), row=row_n, col=1)

            # Swing region boundaries + headers.
            #
            # PERFORMANCE: these are accumulated into lists and applied in ONE
            # update_layout call rather than via per-swing add_shape/
            # add_annotation. Both of those are quadratic in plotly.py -- each
            # call re-validates the whole layout -- and a large backtest
            # produces a lot of swings. Measured: 1,000 add_annotation calls
            # take 141s, and a 78k-bar backtest yields 2,509 swings (~890s
            # extrapolated), which is what made /report time out. The single
            # assignment below does 2,000 in 0.4s. Output is unchanged.
            swing_shapes, swing_annotations = [], []
            for swing_num, grp in zz.groupby("swing"):
                color = _SWING_COLORS[(swing_num - 1) % len(_SWING_COLORS)]
                x0 = grp.index[0]
                x1 = grp.index[-1]
                x_mid = grp.index[len(grp) // 2]
                first_label = grp["label"].iloc[0]
                last_label  = grp["label"].iloc[-1]

                swing_shapes.append(dict(
                    type="rect", xref="x", yref="paper",
                    x0=x0, x1=x1, y0=0, y1=1,
                    fillcolor="rgba(0,0,0,0)",
                    line=dict(color=color, width=1.5, dash="dot"),
                    layer="below",
                ))
                letters = region_letters_by_swingnum.get(swing_num, [])
                leg_part = f" | 3 Leg Dev ({letters[0]} to {letters[-1]})" if letters else ""
                swing_annotations.append(dict(
                    x=x_mid, y=1.005, xref="x", yref="paper", yanchor="bottom",
                    text=f"<b>Swing {swing_name(int(swing_num))}</b><br>({first_label} to {last_label}){leg_part}",
                    showarrow=False, font=dict(color=color, size=11),
                    align="center",
                ))

            # Append, never replace: the RSI/Stoch hlines added earlier are
            # also layout shapes and must survive.
            if swing_shapes or swing_annotations:
                fig.update_layout(
                    shapes=list(fig.layout.shapes) + swing_shapes,
                    annotations=list(fig.layout.annotations) + swing_annotations,
                )
    except Exception:
        has_headers = False

    # Range-selector y is measured against the PRICE ROW's domain, not the
    # paper, so it has to be recomputed whenever row_heights change -- 1.15
    # meant something different when the price row was 0.55. Converting a
    # paper-sized offset through the row's share keeps "same strip as the
    # modebar" true at any row split. t drops with it: the buttons now sit on
    # the toolbar's row instead of occupying a band of their own.
    _PRICE_ROW_FRACTION = row_heights[0] / sum(row_heights) * (1 - len(row_of) * ROW_SPACING)
    _rangebreaks = compute_rangebreaks(df.index)
    _t = 120 if has_headers else 55
    _rs_y = (1 + 0.115 / _PRICE_ROW_FRACTION) if has_headers else 1.02
    _ylabel = dict(font=dict(size=9, color=_MUTED), standoff=4)
    # "Show input names" appends VolumeProfile(...) to the title, as on the chart.
    _base = _layout(f"{results.symbol} — {results.strategy_name}{_vp_drawing.title_suffix}", height=920)
    _base["margin"] = dict(l=60, r=12, t=_t, b=8)
    # Default view: the most recent DEFAULT_VIEW_BARS bars, not the whole
    # series -- with no explicit range, Plotly renders every bar (and every
    # swing header, which are pinned to a shared paper-space strip) crammed
    # into one view, which for anything longer than a few weeks makes the
    # candles themselves shrink to invisible slivers behind the swing
    # overlay. The full series is still one click away via the "All" range
    # button (unchanged) -- this only changes what's shown on first render.
    _initial_range = (
        [df.index[max(0, len(df) - _DEFAULT_VIEW_BARS)], df.index[-1]]
        if len(df) > _DEFAULT_VIEW_BARS else None
    )
    fig.update_layout(
        **_base,
        xaxis=dict(
            gridcolor=_GRID, rangeslider_visible=False,
            # Skip the non-trading voids so candles read as one series -- see
            # compute_rangebreaks(). Without this an 09:30-16:00 session leaves
            # an ~18h blank every night and the chart looks like islands.
            rangebreaks=_rangebreaks,
            rangeselector={**_RANGE_SELECTOR, "y": _rs_y},
            range=_initial_range,
            **_SPIKE,
        ),
        # "Left axis" in the Volume Profile dialog moves the price scale, as on the chart.
        yaxis=dict(gridcolor=_GRID, title=dict(text="Price", **_ylabel), fixedrange=False,
                   side="left" if chart_settings.volume_profile.left_axis else "right"),
        **{
            axis: spec
            for key in osc_rows
            for axis, spec in (
                (f"xaxis{row_of[key]}", dict(gridcolor=_GRID, rangebreaks=_rangebreaks, **_SPIKE)),
                (f"yaxis{row_of[key]}", dict(gridcolor=_GRID, title=dict(text=OSC_TITLE[key], **_ylabel),
                                             fixedrange=True, range=[-5, 105])),
            )
        },
    )
    if "vol" in row_of:
        n = row_of["vol"]
        fig.update_layout(**{
            f"xaxis{n}": dict(gridcolor=_GRID, rangebreaks=_rangebreaks, **_SPIKE),
            f"yaxis{n}": dict(gridcolor=_GRID, fixedrange=True, tickformat=",.0f", rangemode="tozero",
                              title=dict(text=f"VolumeAvg ({vol_settings.length})", **_ylabel)),
        })
    # Reversed overlay axis for the whole-chart profile, when it is drawn.
    if _vp_drawing.overlay_axis is not None:
        fig.update_layout(xaxis9=_vp_drawing.overlay_axis)

    return fig


_EW_COLORS = {
    "impulse": "#ff8c42",
    "leading_diagonal": "#c084fc",
    "ending_diagonal": "#f472b6",
    "zigzag": "#38bdf8",
    "flat": "#a3e635",
    "flat_running": "#fbbf24",
}
_EW_PRETTY = {
    "impulse": "Impulse",
    "leading_diagonal": "Leading Diagonal",
    "ending_diagonal": "Ending Diagonal",
    "zigzag": "Zigzag",
    "flat": "Flat",
    "flat_running": "Running Flat",
}


def _elliott_wave_chart(results: BacktestResults, ew: dict) -> go.Figure:
    """Single-panel Elliott Wave chart for the static report.

    Mirrors the live tab: candlesticks plus one connected path per structure,
    running from its start through each labelled leg in order, so the wave
    sequence reads as a sequence rather than as scattered points.

    FE-3 applies here exactly as it does live -- a partial analysis must not
    look complete in the exported file either. Confirmed structures draw
    solid; UNDECIDABLE ones draw dashed, dimmed, are labelled "(undecidable)"
    in the legend, and carry their blocked_by reasons in the hover text.

    ``ew`` is the SAME payload the live endpoint returns (produced by
    api/serializers.py::elliott_wave_to_records). The report never runs a
    second, separately-configured analysis -- that is the live/report
    classification-parity requirement.
    """
    df = results.price_data
    fig = go.Figure()

    fig.add_trace(go.Candlestick(
        x=df.index, open=df["open"], high=df["high"], low=df["low"], close=df["close"],
        increasing_line_color=_G, decreasing_line_color=_R,
        name="Price", showlegend=False,
    ))

    by_id = {w["id"]: w for w in ew["waves"]}
    structures = [w for w in ew["waves"] if w["structure_type"]]
    seen_legend: set[str] = set()

    for s in structures:
        legs = [by_id[c] for c in s["child_ids"] if c in by_id]
        if not legs:
            continue
        xs = [s["start_t"]] + [leg["end_t"] for leg in legs]
        ys = [s["start_price"]] + [leg["end_price"] for leg in legs]
        labels = [""] + [leg["label"] or "" for leg in legs]

        undecided = s["state"] == "undecidable"
        stype = s["structure_type"]
        color = _EW_COLORS.get(stype, "#94a3b8")
        pretty = _EW_PRETTY.get(stype, stype)
        legend_name = f"{pretty} (undecidable)" if undecided else pretty

        blocked = (f"<br><b>Blocked by:</b> {', '.join(s['blocked_by'])}"
                   if s["blocked_by"] else "")
        measures = "".join(
            f"<br>{k}: {v:.3f}" if isinstance(v, float) else f"<br>{k}: {v}"
            for k, v in s["measurements"].items()
        )

        fig.add_trace(go.Scatter(
            x=xs, y=ys, mode="lines+markers+text",
            text=labels, textposition="top center",
            textfont=dict(color=color, size=9, family="Arial"),
            line=dict(color=color, width=1.2 if undecided else 2.2,
                      dash="dot" if undecided else "solid"),
            marker=dict(symbol="circle-open" if undecided else "diamond",
                        size=7 if undecided else 9,
                        color=color if undecided else _BG,
                        line=dict(color=color, width=1.6)),
            opacity=0.55 if undecided else 1.0,
            name=legend_name, legendgroup=legend_name,
            showlegend=legend_name not in seen_legend,
            hovertemplate=(f"<b>{pretty}</b> — scale {s['scale']}"
                           f"<br>state: <b>{s['state']}</b>{blocked}{measures}"
                           "<br>%{x}<br>%{y:.2f}<extra></extra>"),
        ))
        seen_legend.add(legend_name)

    base = _layout(f"{results.symbol} — Elliott Wave "
                   f"(engine {ew['engine_version']})", height=620)
    base["margin"] = dict(l=60, r=12, t=55, b=8)
    fig.update_layout(
        **base,
        xaxis=dict(gridcolor=_GRID, rangeslider=dict(visible=False),
                   rangeselector=_RANGE_SELECTOR, **_SPIKE),
        yaxis=dict(gridcolor=_GRID, title=dict(text="Price"), **_SPIKE),
    )
    return fig


def _elliott_wave_panel(ew: dict) -> str:
    """The completeness panel that sits beside the Elliott chart.

    FE-3.2: blocked_rules and scope notes are surfaced in the static report,
    not left in the API payload, so a reader of the exported file can see what
    was NOT evaluated rather than assuming the analysis is complete.
    """
    counts = ew["counts"]
    gated = counts["structures_by_state"].get("gated", 0)
    undecidable = counts["structures_by_state"].get("undecidable", 0)

    by_type = "".join(
        f"<tr><td>{_EW_PRETTY.get(k, k)}</td><td style='text-align:right'>{v}</td></tr>"
        for k, v in sorted(counts["structures_by_type"].items())
    ) or "<tr><td colspan='2' style='color:#8b949e'>No structures found</td></tr>"

    notes = "".join(f"<li>{n}</li>" for n in ew["notes"])
    blocked = "".join(
        f"<li><code style='color:#ffcc80'>{b['oq']}</code> "
        f"<span style='color:#8b949e'>{', '.join(b['rules'])}</span><br>"
        f"<span style='color:#6e7681'>{b['reason']}</span></li>"
        for b in ew["blocked_rules"]
    )

    return f"""
<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px">
  <div>
    <h4 style="margin:0 0 8px">Structures found</h4>
    <table style="width:100%;border-collapse:collapse">{by_type}
      <tr style="border-top:1px solid #21262d">
        <td><b>Confirmed</b></td><td style="text-align:right"><b>{gated}</b></td></tr>
      <tr><td style="color:#8b949e">Undecidable (dashed on chart)</td>
        <td style="text-align:right;color:#8b949e">{undecidable}</td></tr>
    </table>
    <p style="color:#8b949e;margin-top:12px">
      This analysis is <b style="color:#e6edf3">partial by design</b>.
      <b style="color:#e6edf3">{counts['blocked_rule_ids']}</b> reference rules could not be
      evaluated because the source material does not define them precisely enough.
      Structures shown dashed are <b>undecidable</b>: they passed every gate the engine can
      evaluate, but acceptance depends on a blocked rule.
    </p>
    <h4 style="margin:14px 0 6px">Scope notes</h4>
    <ul style="color:#8b949e;padding-left:18px;margin:0">{notes}</ul>
  </div>
  <div>
    <h4 style="margin:0 0 8px">Unevaluated rules ({len(ew['blocked_rules'])} groups)</h4>
    <ul style="padding-left:18px;margin:0;max-height:460px;overflow-y:auto">{blocked}</ul>
  </div>
</div>"""


def _equity_chart(results: BacktestResults) -> go.Figure:
    eq = results.equity_curve
    dd = (eq - eq.cummax()) / eq.cummax() * 100

    fig = make_subplots(
        rows=2, cols=1, shared_xaxes=True,
        row_heights=[0.65, 0.35], vertical_spacing=0.04,
    )

    fig.add_trace(go.Scatter(
        x=eq.index, y=eq.values, name="Portfolio",
        line=dict(color=_B, width=2),
        fill="tozeroy", fillcolor="rgba(88,166,255,0.1)",
    ), row=1, col=1)
    fig.add_hline(y=results.initial_capital,
                  line=dict(color=_MUTED, dash="dash", width=1), row=1, col=1)

    fig.add_trace(go.Scatter(
        x=dd.index, y=dd.values, name="Drawdown %",
        line=dict(color=_R, width=1.5),
        fill="tozeroy", fillcolor="rgba(248,81,73,0.15)",
    ), row=2, col=1)

    fig.update_layout(
        **_layout("Equity Curve & Drawdown", height=430),
        xaxis=dict(
            gridcolor=_GRID,
            rangeselector=_RANGE_SELECTOR,
            **_SPIKE,
        ),
        xaxis2=dict(gridcolor=_GRID, **_SPIKE),
        yaxis=dict(gridcolor=_GRID, title="Value ($)",    fixedrange=False),
        yaxis2=dict(gridcolor=_GRID, title="Drawdown (%)", fixedrange=False),
    )
    return fig


def _pnl_hist(results: BacktestResults) -> go.Figure:
    if not results.trades:
        return go.Figure()
    pnls = [t.pnl for t in results.trades]
    fig = go.Figure(go.Histogram(
        x=pnls, nbinsx=25,
        marker_color=[_G if p >= 0 else _R for p in pnls],
        hovertemplate="P&L: %{x:$,.0f}<br>Count: %{y}<extra></extra>",
    ))
    fig.add_vline(x=0, line=dict(color="white", dash="dash", width=1))
    fig.update_layout(
        **_layout("P&L Distribution", height=310, dragmode="zoom", hovermode="closest"),
        xaxis=dict(gridcolor=_GRID, title="P&L ($)", fixedrange=False),
        yaxis=dict(gridcolor=_GRID, title="Count",   fixedrange=False),
    )
    return fig


def _monthly_heatmap(results: BacktestResults) -> go.Figure:
    if results.equity_curve.empty:
        return go.Figure()
    eq = results.equity_curve.resample("ME").last()
    monthly = eq.pct_change() * 100
    monthly.index = monthly.index.to_period("M")
    years = sorted({p.year for p in monthly.index})
    month_names = ["Jan","Feb","Mar","Apr","May","Jun",
                   "Jul","Aug","Sep","Oct","Nov","Dec"]
    z, text = [], []
    for y in years:
        row, rt = [], []
        for m in range(1, 13):
            p = pd.Period(year=y, month=m, freq="M")
            v = monthly.get(p)
            row.append(float(v) if v is not None else None)
            rt.append(f"{v:.1f}%" if v is not None else "")
        z.append(row)
        text.append(rt)

    fig = go.Figure(go.Heatmap(
        z=z, x=month_names, y=[str(y) for y in years],
        text=text, texttemplate="%{text}",
        colorscale=[[0, _R], [0.5, "#21262d"], [1, _G]], zmid=0,
        hovertemplate="%{y} %{x}: <b>%{z:.1f}%</b><extra></extra>",
    ))
    fig.update_layout(
        **_layout("Monthly Returns (%)", height=max(200, 65 * len(years) + 100),
                  dragmode="zoom", hovermode="closest"),
        xaxis=dict(gridcolor=_GRID, fixedrange=False),
        yaxis=dict(gridcolor=_GRID, fixedrange=False),
    )
    return fig


# ─────────────────────────────────────────────────────────────────────────────
# Pattern tables (candlestick / chart patterns) -- mirrors
# CandlestickPatternsTable.tsx / ChartPatternsTable.tsx in the live app.
# ─────────────────────────────────────────────────────────────────────────────

_CANDLE_PATTERN_LABELS = {
    "doji": "Doji", "hammer": "Hammer",
    "bullish_engulfing": "Bullish Engulfing", "bearish_engulfing": "Bearish Engulfing",
    "morning_star": "Morning Star", "evening_star": "Evening Star",
}
_CHART_PATTERN_LABELS = {
    "double_top": "Double Top", "double_bottom": "Double Bottom",
    "head_and_shoulders": "Head & Shoulders",
    "inverse_head_and_shoulders": "Inverse Head & Shoulders", "triangle": "Triangle",
}


def _direction_color(direction: str) -> str:
    if direction == "bullish":
        return _G
    if direction == "bearish":
        return _R
    return _TEXT


def _candlestick_patterns_table(results: BacktestResults, min_confidence: float = 70.0,
                                shift: timedelta = timedelta(0)) -> str:
    patterns = [p for p in detect_candlestick_patterns(results.price_data) if p.confidence >= min_confidence]
    patterns.sort(key=lambda p: p.confidence, reverse=True)
    if not patterns:
        return '<p style="color:#8b949e;padding:12px">No candlestick patterns at this confidence threshold.</p>'
    rows = []
    for p in patterns:
        color = _direction_color(p.direction)
        rows.append(
            f"<tr><td>{(p.timestamp + shift).strftime('%Y-%m-%d %H:%M')}</td>"
            f"<td>{_CANDLE_PATTERN_LABELS.get(p.pattern, p.pattern)}</td>"
            f"<td style='color:{color}'>{p.direction}</td>"
            f"<td style='text-align:right'>{p.confidence:.0f}%</td></tr>"
        )
    return (
        '<div style="max-height:480px;overflow-y:auto">'
        '<table><thead><tr><th>Time</th><th>Pattern</th><th>Direction</th>'
        '<th style="text-align:right">Confidence</th></tr></thead>'
        f'<tbody>{"".join(rows)}</tbody></table></div>'
        f'<p style="color:#8b949e;font-size:0.78rem;padding:8px 12px">'
        f'{len(patterns)} patterns at ≥{min_confidence:.0f}% confidence — rule-based candle geometry, no ML.</p>'
    )


def _chart_patterns_table(results: BacktestResults, shift: timedelta = timedelta(0)) -> str:
    df = results.price_data
    patterns = find_chart_patterns(df, left=2, right=2, min_move=0.0)
    if not patterns:
        return '<p style="color:#8b949e;padding:12px">No chart patterns detected in this period.</p>'
    rows = []
    for p in patterns:
        color = _direction_color(p.direction)
        metrics = " · ".join(f"{k}: {v:.2f}" if isinstance(v, float) else f"{k}: {v}" for k, v in p.metrics.items())
        rows.append(
            f"<tr><td>{_CHART_PATTERN_LABELS.get(p.pattern, p.pattern)}</td>"
            f"<td style='color:{color}'>{p.direction}</td>"
            f"<td>{(df.index[p.start_index] + shift).strftime('%Y-%m-%d %H:%M')}</td>"
            f"<td>{(df.index[p.end_index] + shift).strftime('%Y-%m-%d %H:%M')}</td>"
            f"<td style='text-align:right'>{p.neckline:.2f}</td>"
            f"<td style='color:#8b949e;font-size:0.8rem'>{metrics}</td></tr>"
        )
    return (
        '<div style="max-height:480px;overflow-y:auto">'
        '<table><thead><tr><th>Pattern</th><th>Direction</th><th>Start</th><th>End</th>'
        '<th style="text-align:right">Neckline</th><th>Metrics</th></tr></thead>'
        f'<tbody>{"".join(rows)}</tbody></table></div>'
    )


# ─────────────────────────────────────────────────────────────────────────────
# HTML template
# ─────────────────────────────────────────────────────────────────────────────

_HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html {{ scroll-behavior: smooth; }}
  body {{ background: #0a0e16; color: #e6edf3;
         font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
         font-feature-settings: "tnum" 1; }}
  .mono {{ font-family: 'JetBrains Mono', ui-monospace, monospace; }}
  .page {{ max-width: 1440px; margin: 0 auto; padding: 28px 28px 56px; }}

  /* ── header ── */
  header {{ padding-bottom: 20px; margin-bottom: 18px; position: relative; }}
  header::after {{
    content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1px;
    background: linear-gradient(90deg, #58a6ff55, #21262d 35%, transparent 80%);
  }}
  .eyebrow {{ font-size: 0.72rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase;
              color: #58a6ff; margin-bottom: 6px; display: flex; align-items: center; gap: 8px; }}
  .eyebrow .dot {{ width: 6px; height: 6px; border-radius: 50%; background: #3fb950;
                   box-shadow: 0 0 0 3px #3fb95022; }}
  header h1 {{ font-size: 1.85rem; font-weight: 800; letter-spacing: -0.02em;
               background: linear-gradient(90deg, #e6edf3, #a8c7ff);
               -webkit-background-clip: text; background-clip: text; color: transparent; }}
  header p  {{ color: #8b949e; font-size: 0.85rem; margin-top: 10px; }}
  .badge {{ display: inline-flex; align-items: center; gap: 5px; background: #161b22;
            border: 1px solid #21262d; border-radius: 999px;
            padding: 4px 12px; font-size: 0.78rem; color: #c9d1d9; margin-right: 8px; }}
  .badge b {{ color: #58a6ff; font-weight: 600; }}

  /* ── sticky section nav ── */
  nav.toc {{
    position: sticky; top: 0; z-index: 50; background: #0a0e16ee;
    backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
    border-bottom: 1px solid #21262d; margin: 0 -28px 22px; padding: 10px 28px;
    display: flex; gap: 4px; overflow-x: auto; scrollbar-width: thin;
  }}
  nav.toc::-webkit-scrollbar {{ height: 4px; }}
  nav.toc::-webkit-scrollbar-thumb {{ background: #30363d; border-radius: 4px; }}
  nav.toc a {{
    flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px;
    color: #8b949e; text-decoration: none; font-size: 0.78rem; font-weight: 500;
    padding: 6px 12px; border-radius: 6px; white-space: nowrap;
    transition: background 0.15s, color 0.15s;
  }}
  nav.toc a:hover {{ background: #161b22; color: #e6edf3; }}

  /* ── zoom/controls hint bar ── */
  .controls-hint {{
    display: flex; gap: 20px; flex-wrap: wrap; align-items: center;
    background: #10151f; border: 1px solid #1c2333; border-radius: 10px;
    padding: 11px 18px; margin-bottom: 24px; font-size: 0.8rem; color: #8b949e;
  }}
  .controls-hint span {{ display: flex; align-items: center; gap: 6px; }}
  .kbd {{
    display: inline-block; background: #21262d; border: 1px solid #3a4150;
    border-radius: 5px; padding: 1px 7px; font-size: 0.75rem;
    color: #cdd6f4; font-family: 'JetBrains Mono', monospace; box-shadow: 0 1px 0 #000a;
  }}

  /* ── metric cards ── */
  .metrics {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
              gap: 12px; margin-bottom: 28px; }}
  .metric-card {{
    position: relative; background: #10151f; border: 1px solid #1c2333; border-radius: 10px;
    padding: 15px 16px 15px 18px; overflow: hidden;
    transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s;
  }}
  .metric-card::before {{
    content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  }}
  .metric-card.positive::before {{ background: #3fb950; }}
  .metric-card.negative::before {{ background: #f85149; }}
  .metric-card.neutral::before  {{ background: #3a4150; }}
  .metric-card:hover {{
    transform: translateY(-2px); border-color: #30363d;
    box-shadow: 0 8px 20px -8px #000a;
  }}
  .metric-card .label {{ font-size: 0.7rem; color: #8b949e; text-transform: uppercase;
                          letter-spacing: 0.07em; margin-bottom: 6px; font-weight: 600; }}
  .metric-card .value {{ font-size: 1.4rem; font-weight: 700; font-family: 'JetBrains Mono', monospace; }}
  .positive {{ color: #3fb950; }}
  .negative {{ color: #f85149; }}
  .neutral  {{ color: #e6edf3; }}

  /* ── section titles ── */
  .section-title {{
    display: flex; align-items: center; gap: 9px;
    font-size: 0.95rem; font-weight: 700; color: #e6edf3;
    margin: 40px 0 12px; padding-bottom: 8px; border-bottom: 1px solid #1c2333;
    scroll-margin-top: 58px;
  }}
  .section-title .icon {{ font-size: 1.05rem; }}
  .section-title .tag {{
    margin-left: auto; font-size: 0.68rem; font-weight: 600; color: #8b949e;
    text-transform: uppercase; letter-spacing: 0.06em; background: #161b22;
    border: 1px solid #21262d; border-radius: 999px; padding: 2px 10px;
  }}

  /* ── chart containers ── */
  .chart-box {{
    background: #0d1117; border: 1px solid #1c2333; border-radius: 12px;
    padding: 4px; margin-bottom: 20px; overflow: hidden;
    box-shadow: 0 1px 0 #ffffff05 inset;
  }}

  /* ── trade log table ── */
  table {{ width: 100%; border-collapse: collapse; font-size: 0.83rem; }}
  thead tr {{ background: #161b22; }}
  th {{ padding: 10px 14px; text-align: left; color: #8b949e; font-weight: 600;
        font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.07em;
        border-bottom: 1px solid #21262d; }}
  tbody tr {{ border-bottom: 1px solid #161b22; transition: background 0.1s; }}
  tbody tr:hover {{ background: #10151f; }}
  td {{ padding: 8px 14px; font-family: 'JetBrains Mono', monospace; font-size: 0.8rem; }}
  .pnl-pos {{ color: #3fb950; font-weight: 600; }}
  .pnl-neg {{ color: #f85149; font-weight: 600; }}
  .dir-long  {{ color: #3fb950; font-weight: 600; }}
  .dir-short {{ color: #f85149; font-weight: 600; }}

  /* ── layout helpers ── */
  .two-col {{ display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }}
  @media (max-width: 768px) {{ .two-col {{ grid-template-columns: 1fr; }} }}

  footer {{
    margin-top: 48px; padding-top: 18px; border-top: 1px solid #1c2333;
    color: #6e7681; font-size: 0.78rem; text-align: center; letter-spacing: 0.02em;
  }}
  footer b {{ color: #8b949e; }}
</style>
</head>
<body>
<div class="page">

<header>
  <div class="eyebrow"><span class="dot"></span> Backtest Report</div>
  <h1>{title}</h1>
  <p>
    <span class="badge">Symbol <b>{symbol}</b></span>
    <span class="badge">Timeframe <b>{timeframe}</b></span>
    <span class="badge">{start} → {end}</span>
    <span class="badge">Times in {zone}</span>
    <span class="badge">Generated {generated}</span>
  </p>
</header>

<nav class="toc">
  <a href="#price-chart">📊 Price &amp; Trades</a>
  <a href="#equity-curve">📈 Equity</a>
  <a href="#pnl-distribution">📈 P&amp;L</a>
  <a href="#monthly-returns">📅 Monthly</a>
  <a href="#trade-log">📋 Trade Log</a>
  <a href="#candlestick-patterns">🕯️ Candlesticks</a>
  <a href="#chart-patterns">📐 Chart Patterns</a>
  <a href="#elliott-wave">🌊 Elliott Wave</a>
</nav>

<!-- ── controls hint ── -->
<div class="controls-hint">
  <span>🖱️ <strong style="color:#cdd6f4">Chart Controls</strong></span>
  <span><kbd class="kbd">Scroll</kbd> Zoom in / out</span>
  <span><kbd class="kbd">Click + Drag</kbd> Pan</span>
  <span><kbd class="kbd">Double-click</kbd> Reset zoom</span>
  <span><kbd class="kbd">Shift + Drag</kbd> Box zoom</span>
  <span>Use the <strong style="color:#cdd6f4">1D / 1M / All</strong> buttons above each chart to jump to a time window</span>
  <span>📷 Camera icon → save PNG</span>
</div>

<div class="metrics">
{metric_cards}
</div>

<div class="section-title" id="price-chart"><span class="icon">📊</span> Price Chart, Indicators &amp; Trades</div>
<div class="chart-box">{chart_candle}</div>

<div class="section-title" id="equity-curve"><span class="icon">📈</span> Equity Curve</div>
<div class="chart-box">{chart_equity}</div>

<div class="two-col">
  <div>
    <div class="section-title" id="pnl-distribution"><span class="icon">📈</span> P&amp;L Distribution</div>
    <div class="chart-box">{chart_pnl}</div>
  </div>
  <div>
    <div class="section-title" id="monthly-returns"><span class="icon">📅</span> Monthly Returns</div>
    <div class="chart-box">{chart_monthly}</div>
  </div>
</div>

<div class="section-title" id="trade-log"><span class="icon">📋</span> Trade Log <span class="tag">{trade_count} trades</span></div>
<div class="chart-box" style="padding:0; overflow-x:auto">
<table>
  <thead>
    <tr>
      <th>#</th><th>Direction</th><th>Entry Time</th><th>Entry $</th>
      <th>Exit Time</th><th>Exit $</th><th>Duration</th><th>P&amp;L</th>
    </tr>
  </thead>
  <tbody>
{trade_rows}
  </tbody>
</table>
</div>

<div class="section-title" id="candlestick-patterns"><span class="icon">🕯️</span> Candlestick Patterns</div>
<div class="chart-box" style="padding:0">{candlestick_patterns_table}</div>

<div class="section-title" id="chart-patterns"><span class="icon">📐</span> Chart Patterns</div>
<div class="chart-box" style="padding:0">{chart_patterns_table}</div>

<div class="section-title" id="elliott-wave"><span class="icon">🌊</span> Elliott Wave <span class="tag">{ew_tag}</span></div>
<div class="chart-box">{chart_elliott}</div>
<div class="chart-box">{elliott_panel}</div>

<footer><b>AutoTrader</b> Backtest Report &mdash; {title} &mdash; Generated {generated}</footer>
</div>
</body>
</html>
"""


def _metric_card(label: str, value: str, positive: bool | None = None) -> str:
    cls = "positive" if positive is True else ("negative" if positive is False else "neutral")
    return (
        f'<div class="metric-card {cls}">'
        f'<div class="label">{label}</div>'
        f'<div class="value {cls}">{value}</div>'
        f'</div>'
    )


def _fig_to_div(fig: go.Figure, first: bool = False) -> str:
    """Convert a figure to an HTML div with scroll-zoom enabled."""
    return pio.to_html(
        fig,
        include_plotlyjs="cdn" if first else False,
        full_html=False,
        config=_CHART_CFG,
    )


def generate_html_report(results: BacktestResults, output_path: str | None = None,
                         zz_deviation: float = 0.0010, zz_deviation_3: float = 0.0005,
                         session_start: time_type | None = None,
                         chart_settings: ChartSettings | None = None,
                         tz_offset: int = 0, zone: str = "ET") -> str:
    """
    `tz_offset` (minutes added to Eastern) and `zone` are the sidebar's "Times in"
    choice: only the printed times move. Daily bars stay put, as on the chart.

    Build a self-contained HTML report from BacktestResults. Defaults match
    the live chart's own hardcoded query (ResultsPage.tsx's api.getZigZag
    call) -- previously 0.015/0.003 here vs 0.003/0.003 live, so a report
    generated for the same backtest showed a DIFFERENT major-swing structure
    than what the live chart displayed for it (2026-08-02, full-audit).

    Returns the HTML string. Optionally writes it to output_path.
    """
    r = results
    if bars_are_daily_or_longer(r.price_data.index):
        tz_offset, zone = 0, "ET"
    shift = timedelta(minutes=tz_offset)

    cards = [
        _metric_card("Total Return",  f"{r.total_return_pct:+.1f}%",  r.total_return_pct >= 0),
        _metric_card("Total P&L",     dollars(r.total_pnl, sign=True),        r.total_pnl >= 0),
        _metric_card("Final Capital", dollars(r.final_capital)),
        _metric_card("Sharpe Ratio",  f"{r.sharpe_ratio:.2f}",         r.sharpe_ratio >= 1),
        _metric_card("Max Drawdown",  f"{r.max_drawdown_pct:.1f}%",    False),
        _metric_card("Win Rate",      f"{r.win_rate:.0f}%",            r.win_rate >= 50),
        # >= 1.5 is still the "good" test: inf passes it and nan fails it,
        # which is exactly right for unbounded and undefined respectively.
        _metric_card("Profit Factor", profit_factor_label(r.profit_factor), r.profit_factor >= 1.5),
        _metric_card("Total Trades",  str(r.total_trades)),
        _metric_card("Avg Win",       dollars(r.avg_win),            True),
        _metric_card("Avg Loss",      dollars(r.avg_loss),           False),
        _metric_card("Sortino Ratio", f"{r.sortino_ratio:.2f}",        r.sortino_ratio >= 1),
        _metric_card("Avg Duration",  f"{r.avg_trade_duration_min:.0f} min"),
    ]

    trade_rows = []
    for i, t in enumerate(r.trades, 1):
        pnl_cls = "pnl-pos" if t.pnl >= 0 else "pnl-neg"
        dir_cls = "dir-long" if t.direction == "LONG" else "dir-short"
        dur = f"{t.duration_minutes:.0f}m" if t.duration_minutes else "—"
        exit_price_str = f"{t.exit_price:.2f}" if t.exit_price is not None else "—"
        exit_time_str  = (t.exit_time + shift).strftime("%Y-%m-%d %H:%M") if t.exit_time else "—"
        trade_rows.append(
            f"<tr>"
            f"<td>{i}</td>"
            f"<td class='{dir_cls}'>{t.direction}</td>"
            f"<td>{(t.entry_time + shift).strftime('%Y-%m-%d %H:%M')}</td>"
            f"<td>{t.entry_price:.2f}</td>"
            f"<td>{exit_time_str}</td>"
            f"<td>{exit_price_str}</td>"
            f"<td>{dur}</td>"
            f"<td class='{pnl_cls}'>{dollars(t.pnl, sign=True)}</td>"
            f"</tr>"
        )

    # First chart bundles Plotly.js from CDN; subsequent charts reuse it.
    chart_candle  = _fig_to_div(shift_figure_times(_candlestick_chart(
        r, zz_deviation=zz_deviation, zz_deviation_3=zz_deviation_3,
        session_start=session_start, chart_settings=chart_settings,
    ), tz_offset), first=True)
    chart_equity  = _fig_to_div(shift_figure_times(_equity_chart(r), tz_offset))
    chart_pnl     = _fig_to_div(_pnl_hist(r))
    chart_monthly = _fig_to_div(_monthly_heatmap(r))

    # Everything the live app's remaining tabs show, added here so the
    # exported file is a complete standalone copy of the whole dashboard,
    # not just the original 4 charts + trade log.
    candlestick_patterns_table = _candlestick_patterns_table(r, shift=shift)
    chart_patterns_table = _chart_patterns_table(r, shift=shift)

    # Elliott Wave. Uses the SAME serializer the live endpoint calls, so the
    # report can never disagree with the live tab about what was classified
    # (live/report parity). Wrapped defensively, matching the ZigZag overlay's
    # own pattern: a rendering failure here must never break the whole report.
    try:
        from api import serializers as _serializers
        from src.analysis.elliott_wave import (
            DEFAULT_RATIO, DEFAULT_SCALES, DEFAULT_THETA_BASE,
        )
        _ew = _serializers.elliott_wave_to_records(
            r.price_data, DEFAULT_THETA_BASE, DEFAULT_RATIO, DEFAULT_SCALES,
        )
        chart_elliott = _fig_to_div(shift_figure_times(_elliott_wave_chart(r, _ew), tz_offset))
        elliott_panel = _elliott_wave_panel(_ew)
        _c = _ew["counts"]
        ew_tag = (f"{_c['structures']} structures · "
                  f"{_c['structures_by_state'].get('gated', 0)} confirmed · "
                  f"{_c['structures_by_state'].get('undecidable', 0)} undecidable")
    except Exception as exc:
        chart_elliott = ""
        elliott_panel = (
            "<p style='color:#f85149'>Elliott Wave analysis could not be rendered "
            f"for this backtest: {type(exc).__name__}. The rest of this report is "
            "unaffected.</p>"
        )
        ew_tag = "unavailable"

    title = f"{r.strategy_name} — {r.symbol}"
    html = _HTML_TEMPLATE.format(
        title=title,
        symbol=r.symbol,
        timeframe=r.timeframe,
        start=r.start_date.strftime("%Y-%m-%d"),
        end=r.end_date.strftime("%Y-%m-%d"),
        generated=datetime.now().strftime("%Y-%m-%d %H:%M"),
        zone=zone,
        metric_cards="\n".join(cards),
        chart_candle=chart_candle,
        chart_equity=chart_equity,
        chart_pnl=chart_pnl,
        chart_monthly=chart_monthly,
        trade_count=len(r.trades),
        trade_rows="\n".join(trade_rows),
        candlestick_patterns_table=candlestick_patterns_table,
        chart_patterns_table=chart_patterns_table,
        chart_elliott=chart_elliott,
        elliott_panel=elliott_panel,
        ew_tag=ew_tag,
    )

    if output_path:
        Path(output_path).write_text(html, encoding="utf-8")

    return html
