"""Fetch real historical OHLCV candles and orderbooks via CCXT into Parquet/JSON offline snapshots."""

from __future__ import annotations

import json
from pathlib import Path

import ccxt
import pandas as pd

PAIRS = ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BTC/EUR"]
TIMEFRAMES = ["1h", "5m"]
DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "offline_sessions"


def fetch_and_save() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    kraken = ccxt.kraken({"enableRateLimit": True})
    binance = ccxt.binance({"enableRateLimit": True})

    snapshots: dict[str, dict] = {"orderbooks": {}, "tickers": {}}

    for pair in PAIRS:
        for tf in TIMEFRAMES:
            rows = None
            source_ex = "kraken"
            try:
                rows = kraken.fetch_ohlcv(pair, timeframe=tf, limit=300)
            except ccxt.BaseError:
                source_ex = "binance"
                rows = binance.fetch_ohlcv(pair, timeframe=tf, limit=300)

            df = pd.DataFrame(rows, columns=["ms", "open", "high", "low", "close", "volume"])
            df["time"] = (df["ms"] // 1000).astype("int64")
            df = df[["time", "open", "high", "low", "close", "volume"]].drop_duplicates(subset=["time"]).sort_values("time")

            out_file = DATA_DIR / f"{pair.replace('/', '_')}_{tf}.parquet"
            df.to_parquet(out_file, index=False)
            print(f"Saved {len(df)} bars from {source_ex} -> {out_file.name}")

        # Capture real order book + ticker comparison snapshot
        for ex_name, ex in [("kraken", kraken), ("binance", binance)]:
            try:
                ob = ex.fetch_order_book(pair, limit=20)
                tk = ex.fetch_ticker(pair)
                snapshots["orderbooks"][f"{ex_name}:{pair}"] = ob
                snapshots["tickers"][f"{ex_name}:{pair}"] = tk
                print(f"Captured {ex_name} ticker & orderbook for {pair}")
            except ccxt.BaseError as exc:
                print(f"Warning: {ex_name} {pair} capture skipped ({exc})")

    (DATA_DIR / "market_snapshots.json").write_text(json.dumps(snapshots, indent=2), encoding="utf-8")
    print("Offline real-data market_snapshots.json saved.")


if __name__ == "__main__":
    fetch_and_save()
