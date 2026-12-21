"""The Export Data file carries what the chart shows, not only OHLC (2026-11-23).

Each study column must equal the chart's own series for the same bars -- the
chart gets them from api/serializers.py, so that is what the export is held to --
the swing columns must equal the chart's swing points (zigzag_to_records), and
columns carry the chart Legend's names.
"""

import io
from datetime import timedelta

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from api import serializers
from api.main import app
from src.analysis.indicators import calc_volume_profile

client = TestClient(app)

PARAMS = {"symbol": "ES", "timeframe": "5m", "data_source": "synthetic", "start": "2026-11-16",
          "end": "2026-11-20", "session_start": "09:30", "session_end": "16:00"}
LEVELS = (0.5, 1, 1.5, 2, 2.5, 3, 4, 5)
BANDS = [f"VWAP {s} {'+' if s == 'Upper' else '-'}{lv:.1f}σ" for lv in LEVELS for s in ("Upper", "Lower")]
COLUMNS = (["Open", "High", "Low", "Close", "Volume", "VolumeAvg (20)", "Buyers %", "Buyers", "Sellers",
            "EMA 9", "EMA 20", "EMA 50", "VWAP"] + BANDS
           + ["RSI(2)", "FullK", "FullD", "RSI(13)", "MFI",
              "Volume Delta", "Delta %", "CVD",
              "EMA spread %", "EMA 9 − EMA 20", "ATR(14)", "vs ATR(14)", "EMA Cluster",
              "Price Zone", "VAHigh", "VAH Match", "POC", "POC Match", "VALow", "VAL Match",
              "Swing", "10 Leg", "10 Leg Tag", "3 Leg", "3 Leg Tag",
              "Volume Breakeven", "50% Equilibrium", "Buyer Control", "Buyer Control %"])


def _export(fmt="csv", **extra):
    r = client.get("/api/data/export", params={**PARAMS, "format": fmt, **extra})
    assert r.status_code == 200, r.text[:300]
    return r


def _read(text):
    return pd.read_csv(io.StringIO(text), index_col=0, parse_dates=True,
                       keep_default_na=False, na_values=[""], dtype={"10 Leg": str, "3 Leg": str})


@pytest.fixture(scope="module")
def table():
    return _read(_export().text)


@pytest.fixture(scope="module")
def bars(table):
    return table[["Open", "High", "Low", "Close", "Volume"]].set_axis(["open", "high", "low", "close", "volume"],
                                                                         axis=1)


def test_columns_are_the_charts_studies_in_order(table):
    assert table.index.name == "Time (ET)"
    assert list(table.columns) == COLUMNS


def test_studies_equal_the_charts_series(table, bars):
    ind = serializers.price_data_to_response(bars, pd.Timestamp("09:30").time())["indicators"]
    for col, key in [("RSI(2)", "rsi2"), ("RSI(13)", "rsi13"), ("FullK", "stochrsi_k"), ("FullD", "stochrsi_d"),
                     ("MFI", "mfi"), ("VWAP", "vwap"), ("VWAP Upper +2.0σ", "vwap_upper"),
                     ("VWAP Lower -2.0σ", "vwap_lower"), ("EMA 9", "ema9"),
                     ("Volume Delta", "delta"), ("Delta %", "delta_pct"), ("CVD", "cvd")]:
        chart = np.array([np.nan if v is None else v for v in ind[key]], dtype=float)
        got = table[col].to_numpy(dtype=float)
        assert np.array_equal(np.isnan(chart), np.isnan(got)), col
        assert np.nanmax(np.abs(chart - got)) <= 0.005 + 1e-9, col   # rounded to 2 decimals


def test_bands_are_vwap_plus_level_times_sigma(table):
    sigma = (table["VWAP Upper +2.0σ"] - table["VWAP"]) / 2
    for lv in LEVELS:
        assert (table[f"VWAP Upper +{lv:.1f}σ"] - (table["VWAP"] + lv * sigma)).abs().max() <= 0.05   # each rounded to 2 decimals


def test_swing_columns_equal_the_charts_swing_points(table, bars):
    zz = serializers.zigzag_to_records(bars, dev_3=0.0005, dev_10=0.0010)
    for level, col in (("zigzag_10", "10 Leg"), ("zigzag_3", "3 Leg")):
        want = {pd.Timestamp(p["t"]): (p["label"], p["structure"]) for p in zz[level]}
        got = {ts: (str(v), table.at[ts, f"{col} Tag"]) for ts, v in table[col].dropna().items()}
        assert want and got == want, col


def test_poc_vah_val_are_the_market_grids_per_candle_profile(table, bars):
    # Sir, 2026-11-26: "where is POC match, VAH, VAL". The Market Grid profiles each
    # candle over its timeframe's own days (5m: 2 calendar days) up to and including it.
    for i in (5, len(bars) // 2, len(bars) - 1):
        ts = bars.index[i]
        upto = bars.iloc[:i + 1]
        win = upto[upto.index.normalize() >= ts.normalize() - pd.Timedelta(days=1)]
        vp = calc_volume_profile(win["high"], win["low"], win["close"], win["volume"])
        assert table["POC"].iloc[i] == round(vp["poc"], 2)
        assert table["VAHigh"].iloc[i] == round(vp["vah"], 2) and table["VALow"].iloc[i] == round(vp["val"], 2)
    for v, m in (("POC", "POC Match"), ("VAHigh", "VAH Match"), ("VALow", "VAL Match")):
        ok = table[v].notna()
        assert (table.loc[ok, m] == np.trunc(table.loc[ok, v])).all()   # the whole number, as POC Match groups


def test_price_zone_follows_the_grids_rule(table):
    for _, r in table.dropna(subset=["VAHigh", "VALow", "VWAP"]).iterrows():
        want = ("Buy / Reversal" if r.Close >= r.VAHigh else "Short / Reversal" if r.Close <= r.VALow
                else "Breakout" if r.Close >= r.VWAP else "No trade")
        assert r["Price Zone"] == want


def test_swing_levels_are_sirs_formulas_over_each_swing(table, bars):
    # Volume Breakeven, 50% Equilibrium, Buyer Control: one value per 10 Leg swing,
    # on every candle of that swing (web/src/lib/swingStrength.ts swingBreakeven).
    tagged = table.dropna(subset=["Volume Breakeven"])
    assert len(tagged) and tagged["Swing"].notna().all()
    for name, g in tagged.groupby("Swing"):
        assert g["Volume Breakeven"].nunique() == 1 and g["50% Equilibrium"].nunique() == 1
    zz = serializers.zigzag_to_records(bars, dev_3=0.0005, dev_10=0.0010)["zigzag_10"]
    pts = [p for p in zz if p["swing"] == zz[-1]["swing"]] or zz[-1:]
    if len(pts) > 1:
        s = bars.loc[pd.Timestamp(pts[0]["t"]):pd.Timestamp(pts[-1]["t"])]
        tp = (s["high"] + s["low"] + s["close"]) / 3
        row = table.loc[pd.Timestamp(pts[-1]["t"])]
        assert row["Volume Breakeven"] == pytest.approx((tp * s["volume"]).sum() / s["volume"].sum(), abs=0.006)
        assert row["50% Equilibrium"] == pytest.approx((s["high"].max() + s["low"].min()) / 2, abs=0.006)
        assert 0 <= row["Buyer Control %"] <= 100


def test_central_time_moves_only_the_clock(table):
    ct = _read(_export(tz_offset=-60).text)
    assert ct.index.name == "Time (CT)"
    assert list(ct.index) == [t - timedelta(hours=1) for t in table.index]
    pd.testing.assert_frame_equal(ct.reset_index(drop=True), table.reset_index(drop=True))


def test_unknown_zone_is_refused():
    assert client.get("/api/data/export", params={**PARAMS, "tz_offset": 30}).status_code == 400


def test_excel_sheets_and_levels(bars):
    wb = load_workbook(io.BytesIO(_export("xlsx").content))
    assert wb.sheetnames == ["Price & Studies", "Swing Points", "Levels", "Key"]
    ws = wb["Price & Studies"]
    assert [c.value for c in ws[4]] == ["Time (ET)"] + COLUMNS
    assert ws.freeze_panes == "B5" and ws.max_row == 4 + len(bars)
    assert [c.value for c in wb["Swing Points"][4]] == ["Time (ET)", "Swing", "Level", "Number", "High/Low",
                                                         "Price", "Tag"]
    lv = wb["Levels"]
    assert lv["A5"].value == "Whole range"
    vp = calc_volume_profile(bars["high"], bars["low"], bars["close"], bars["volume"])
    assert lv["D5"].value == round(vp["poc"], 2) and lv["E5"].value == round(vp["vah"], 2)
    assert lv.max_row == 5 + len(set(bars.index.date))          # whole range + one row per day


@pytest.mark.parametrize("fmt", ["pdf", "docx"])
def test_pdf_and_word_still_build(fmt):
    assert len(_export(fmt).content) > 1000


def test_ema_cluster_columns_use_the_apps_words(table):
    """EMA Cluster (2026-12-03): the export says what the chart's Data panel says."""
    words = {"Compression", "Neutral", "Healthy trend", "Overextended", "Tight cluster", "Not clustered"}
    vals = table["EMA Cluster"].dropna()
    assert len(vals) and set(vals) <= words
    ok = table["ATR(14)"].notna() & table["EMA 9 − EMA 20"].notna()
    assert ((table.loc[ok, "vs ATR(14)"] - table.loc[ok, "EMA 9 − EMA 20"] / table.loc[ok, "ATR(14)"]).abs() < 0.01).all()


def test_ema_cluster_follows_the_apps_settings():
    """The export takes the EMA Cluster gear's settings (2026-12-03): zones by points instead of
    ATR(14), and the delta for timeframes without zones."""
    def zones(**extra):
        return _read(_export(**extra).text)["EMA Cluster"].dropna()
    by_atr, by_pts = zones(), zones(ema_by="points")
    assert len(by_atr) == len(by_pts) and (by_atr != by_pts).any()
    tight = lambda z: (z == "Tight cluster").sum()                                   # noqa: E731
    assert tight(zones(timeframe="3m", ema_delta=0.05)) > tight(zones(timeframe="3m", ema_delta=0.0001))
    assert client.get("/api/data/export", params={**PARAMS, "ema_by": "volume"}).status_code == 422


def test_session_end_is_exclusive_like_the_chart():
    """2026-12-03 audit: the export kept the candle opening at 16:00 (391 one-minute rows) while
    the chart, backtest and replay end at 15:59 (390). A candle opening on the end closes after it."""
    r = _export(timeframe="1m", start="2026-11-17", end="2026-11-17", session_end="10:00")
    times = _read(r.text).index.time
    assert max(times) < pd.Timestamp("10:00").time()
    assert min(times) >= pd.Timestamp("09:30").time()
    assert len(times) == 30          # 09:30 ... 09:59


def test_an_empty_cell_is_blank_in_word_and_pdf_not_the_word_none():
    """A candle with no swing point, or a study with no value yet, printed "None" / "NaT" / "nan" (2026-12-22)."""
    import docx

    from api.export import formats
    df = pd.DataFrame({"Leg": [None, "ii"], "RSI": [float("nan"), 51.25], "At": [pd.NaT, pd.Timestamp("2008-03-17 09:30")]},
                      index=pd.Index(["first", "second"], name="Row"))
    table = docx.Document(io.BytesIO(formats.docx_bytes("t", [("s", df)]))).tables[0]
    assert [[c.text for c in r.cells] for r in table.rows] == [
        ["Row", "Leg", "RSI", "At"], ["first", "", "", ""], ["second", "ii", "51.25", "2008-03-17 09:30:00"]]
    assert formats._cells(df).values.tolist()[0] == ["first", "", "", ""]     # the PDF draws these same cells


def test_a_loss_is_written_minus_dollar_not_dollar_minus():
    """The reports printed "$-758" (2026-12-22)."""
    assert serializers.dollars(-758.4) == "-$758"
    assert serializers.dollars(1200, sign=True) == "+$1,200"
    assert serializers.dollars(99242) == "$99,242"


def test_a_large_volume_is_exported_whole():
    """Rounded to the cent while still float32 (as the CSV files load), 801,119 contracts became 801,119.06 (1h, 8 Jan 2008)."""
    from api.routers.data_export import _with_studies
    idx = pd.date_range("2008-01-08 09:00", periods=3, freq="1h")
    df = pd.DataFrame({"open": 1400.0, "high": 1401.0, "low": 1399.0, "close": 1400.5, "volume": 801119.0}, index=idx).astype("float32")
    table, _ = _with_studies(df, None, 0.0005, 0.001, "1h", "ES")
    assert table["Volume"].tolist() == [801119.0] * 3
