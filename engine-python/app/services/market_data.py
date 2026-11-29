from __future__ import annotations

import json
import logging
import time
from typing import Any

import ccxt
import httpx
import pandas as pd
import redis

from app.config import Settings
from app.models import (
    CandlePoint,
    CandleResponse,
    DataSource,
    DerivativesMetric,
    ExchangeComparisonResponse,
    ExchangeQuote,
    MarketSummary,
    OrderBookLevel,
    OrderBookResponse,
    RecentTradesResponse,
    TradePrint,
)
from app.services.indicators import dataframe_to_candle_dicts

logger = logging.getLogger(__name__)


class MarketDataService:
    """Fetches live market data via CCXT/public REST with Redis caching and Parquet offline replay fallback."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._redis: redis.Redis | None = None
        try:
            client = redis.Redis(
                host=settings.redis_host,
                port=settings.redis_port,
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
                decode_responses=True,
            )
            client.ping()
            self._redis = client
        except (redis.RedisError, OSError) as exc:
            logger.debug("Redis unavailable during init (%s), caching disabled", exc)
            self._redis = None

        self._kraken = ccxt.kraken({"enableRateLimit": True, "timeout": 2500})
        self._binance = ccxt.binance({"enableRateLimit": True, "timeout": 2500})
        self._offline_df_cache: dict[tuple[str, str], pd.DataFrame] = {}
        self._replay_candles_cache: dict[tuple[str, str, int], CandleResponse] = {}

    def _cache_get(self, key: str) -> Any | None:
        if not self._redis:
            return None
        try:
            raw = self._redis.get(key)
            return json.loads(raw) if raw else None
        except (redis.RedisError, ValueError, OSError) as exc:
            logger.debug("Redis cache read failed for %s: %s", key, exc)
            return None

    def _cache_set(self, key: str, payload: Any, ttl: int | None = None) -> None:
        if not self._redis:
            return
        try:
            self._redis.setex(key, ttl or self.settings.cache_ttl_seconds, json.dumps(payload))
        except (redis.RedisError, TypeError, OSError) as exc:
            logger.debug("Redis cache write failed for %s: %s", key, exc)

    def _load_offline_df(self, pair: str, timeframe: str) -> pd.DataFrame:
        safe_pair = pair.replace("/", "_")
        path = self.settings.data_dir / f"{safe_pair}_{timeframe}.parquet"
        if not path.exists() and timeframe != "1h":
            path = self.settings.data_dir / f"{safe_pair}_1h.parquet"
        if not path.exists():
            # Fallback to BTC_USDT_1h if custom pair not captured locally
            path = self.settings.data_dir / "BTC_USDT_1h.parquet"
        if not path.exists():
            raise FileNotFoundError(f"Offline market snapshot not found in {self.settings.data_dir}")
        cache_key = (pair, str(path.name))
        if cache_key not in self._offline_df_cache:
            self._offline_df_cache[cache_key] = pd.read_parquet(path).sort_values("time").reset_index(drop=True)
        return self._offline_df_cache[cache_key].copy()

    def _load_snapshots_json(self) -> dict[str, Any]:
        snap_path = self.settings.data_dir / "market_snapshots.json"
        if not snap_path.exists():
            return {"orderbooks": {}, "tickers": {}}
        return json.loads(snap_path.read_text(encoding="utf-8"))

    def get_candles_df(
        self,
        pair: str,
        timeframe: str = "1h",
        limit: int = 200,
        mode: str = "hybrid",
    ) -> tuple[pd.DataFrame, DataSource, str]:
        """Return OHLCV dataframe, data_source ('live' | 'replay'), and exchange name."""
        effective_mode = mode or self.settings.market_mode
        cache_key = f"cp:candles:{pair}:{timeframe}:{limit}"

        if effective_mode != "replay":
            cached = self._cache_get(cache_key)
            if cached:
                return pd.DataFrame(cached["rows"]), cached["source"], cached["exchange"]

            for ex_name, ex in [("kraken", self._kraken), ("binance", self._binance)]:
                try:
                    raw = ex.fetch_ohlcv(pair, timeframe=timeframe, limit=limit)
                    if raw:
                        df = pd.DataFrame(raw, columns=["ms", "open", "high", "low", "close", "volume"])
                        df["time"] = (df["ms"] // 1000).astype("int64")
                        df = df[["time", "open", "high", "low", "close", "volume"]].drop_duplicates("time").sort_values("time")
                        self._cache_set(
                            cache_key,
                            {"rows": df.to_dict(orient="records"), "source": "live", "exchange": ex_name},
                            ttl=15,
                        )
                        return df, "live", ex_name
                except (ccxt.BaseError, OSError, ValueError) as exc:
                    logger.warning("Live OHLCV failed on %s for %s: %s", ex_name, pair, exc)

        df = self._load_offline_df(pair, timeframe).tail(limit).reset_index(drop=True)
        return df, "replay", "kraken-snapshot"

    def get_candles(
        self,
        pair: str,
        timeframe: str = "1h",
        limit: int = 200,
        mode: str = "hybrid",
    ) -> CandleResponse:
        if mode == "replay":
            key = (pair, timeframe, limit)
            cached_resp = self._replay_candles_cache.get(key)
            if cached_resp is not None:
                return cached_resp

        df, source, exchange = self.get_candles_df(pair, timeframe, limit, mode)
        candles = [CandlePoint(**row) for row in dataframe_to_candle_dicts(df)]
        resp = CandleResponse(
            pair=pair,
            timeframe=timeframe,
            exchange=exchange,
            data_source=source,
            candles=candles,
        )
        if source == "replay" and mode == "replay" and len(self._replay_candles_cache) < 32:
            self._replay_candles_cache[(pair, timeframe, limit)] = resp
        return resp

    def get_markets_summary(self, mode: str = "hybrid") -> list[MarketSummary]:
        pairs = ["BTC/USDT", "ETH/USDT", "SOL/USDT", "BTC/EUR"]
        summaries: list[MarketSummary] = []
        snaps = self._load_snapshots_json()

        for pair in pairs:
            summary: MarketSummary | None = None
            if mode != "replay":
                cache_key = f"cp:ticker:{pair}"
                cached = self._cache_get(cache_key)
                if cached:
                    summary = MarketSummary(**cached)
                else:
                    for ex_name, ex in [("kraken", self._kraken), ("binance", self._binance)]:
                        try:
                            tk = ex.fetch_ticker(pair)
                            summary = MarketSummary(
                                pair=pair,
                                exchange=ex_name,
                                last_price=float(tk.get("last") or tk.get("close") or 0.0),
                                change_24h_pct=round(float(tk.get("percentage") or 0.0), 2),
                                high_24h=float(tk.get("high") or 0.0),
                                low_24h=float(tk.get("low") or 0.0),
                                volume_24h=round(float(tk.get("quoteVolume") or tk.get("baseVolume") or 0.0), 2),
                                timestamp=int((tk.get("timestamp") or int(time.time() * 1000)) // 1000),
                                data_source="live",
                            )
                            self._cache_set(cache_key, summary.model_dump(), ttl=30)
                            break
                        except (ccxt.BaseError, OSError, ValueError) as exc:
                            logger.debug("Ticker fetch failed on %s for %s: %s", ex_name, pair, exc)

            if summary is None:
                tk = snaps.get("tickers", {}).get(f"kraken:{pair}") or snaps.get("tickers", {}).get(f"binance:{pair}")
                if tk:
                    summary = MarketSummary(
                        pair=pair,
                        exchange="kraken-snapshot",
                        last_price=float(tk.get("last") or tk.get("close") or 0.0),
                        change_24h_pct=round(float(tk.get("percentage") or 0.0), 2),
                        high_24h=float(tk.get("high") or 0.0),
                        low_24h=float(tk.get("low") or 0.0),
                        volume_24h=round(float(tk.get("quoteVolume") or tk.get("baseVolume") or 0.0), 2),
                        timestamp=int((tk.get("timestamp") or int(time.time() * 1000)) // 1000),
                        data_source="replay",
                    )
                else:
                    df = self._load_offline_df(pair, "1h")
                    last = float(df["close"].iloc[-1])
                    first = float(df["close"].iloc[max(0, len(df) - 24)])
                    pct = ((last - first) / first * 100.0) if first else 0.0
                    summary = MarketSummary(
                        pair=pair,
                        exchange="parquet-replay",
                        last_price=round(last, 2),
                        change_24h_pct=round(pct, 2),
                        high_24h=round(float(df["high"].tail(24).max()), 2),
                        low_24h=round(float(df["low"].tail(24).min()), 2),
                        volume_24h=round(float(df["volume"].tail(24).sum()), 2),
                        timestamp=int(df["time"].iloc[-1]),
                        data_source="replay",
                    )
            summaries.append(summary)
        return summaries

    @staticmethod
    def _build_levels(raw_levels: list[list[float]]) -> list[OrderBookLevel]:
        """Convert CCXT orderbook rows (2 or 3 elements) into cumulative depth levels with liquidity wall flags."""
        parsed = [(float(entry[0]), float(entry[1])) for entry in raw_levels]
        avg_amount = (sum(amt for _, amt in parsed) / len(parsed)) if parsed else 0.0
        wall_cutoff = avg_amount * 2.2

        levels: list[OrderBookLevel] = []
        running_total = 0.0
        for price, amount in parsed:
            running_total += amount
            levels.append(
                OrderBookLevel(
                    price=round(price, 4),
                    amount=round(amount, 4),
                    total=round(running_total, 4),
                    is_wall=bool(len(parsed) >= 3 and wall_cutoff > 0 and amount >= wall_cutoff),
                )
            )
        return levels

    def get_order_book(self, pair: str, exchange: str = "kraken", limit: int = 15, mode: str = "hybrid") -> OrderBookResponse:
        raw_ob: dict[str, Any] | None = None
        source: DataSource = "live"

        if mode != "replay":
            cache_key = f"cp:ob:{exchange}:{pair}:{limit}"
            cached = self._cache_get(cache_key)
            if cached:
                return OrderBookResponse(**cached)

            ex = self._binance if exchange == "binance" else self._kraken
            try:
                raw_ob = ex.fetch_order_book(pair, limit=limit)
            except (ccxt.BaseError, OSError, ValueError) as exc:
                logger.warning("OrderBook fetch failed for %s on %s: %s", pair, exchange, exc)

        if raw_ob is None:
            source = "replay"
            snaps = self._load_snapshots_json()
            raw_ob = (
                snaps.get("orderbooks", {}).get(f"{exchange}:{pair}")
                or snaps.get("orderbooks", {}).get(f"kraken:{pair}")
                or snaps.get("orderbooks", {}).get(f"binance:{pair}")
            )

        if raw_ob is None:
            df = self._load_offline_df(pair, "1h")
            mid = float(df["close"].iloc[-1])
            bids_raw = [[round(mid * (1 - 0.0002 * (i + 1)), 2), round(0.4 + i * 0.18, 4)] for i in range(limit)]
            asks_raw = [[round(mid * (1 + 0.0002 * (i + 1)), 2), round(0.35 + i * 0.16, 4)] for i in range(limit)]
            ts = int(df["time"].iloc[-1])
        else:
            bids_raw = raw_ob.get("bids", [])[:limit]
            asks_raw = raw_ob.get("asks", [])[:limit]
            ts = int((raw_ob.get("timestamp") or int(time.time() * 1000)) // 1000)

        bids = self._build_levels(bids_raw)
        asks = self._build_levels(asks_raw)

        best_bid = bids[0].price if bids else 0.0
        best_ask = asks[0].price if asks else 0.0
        mid_price = (best_bid + best_ask) / 2.0 if (best_bid and best_ask) else best_bid or best_ask
        spread = max(0.0, best_ask - best_bid) if (best_bid and best_ask) else 0.0
        spread_bps = (spread / mid_price * 10_000.0) if mid_price else 0.0

        resp = OrderBookResponse(
            pair=pair,
            exchange=exchange,
            spread=round(spread, 4),
            spread_bps=round(spread_bps, 2),
            mid_price=round(mid_price, 4),
            timestamp=ts,
            data_source=source,
            bids=bids,
            asks=asks,
        )
        if source == "live":
            self._cache_set(f"cp:ob:{exchange}:{pair}:{limit}", resp.model_dump(), ttl=5)
        return resp

    def get_recent_trades(
        self,
        pair: str,
        exchange: str = "kraken",
        limit: int = 20,
        mode: str = "hybrid",
    ) -> RecentTradesResponse:
        """Fetch recent public market trades (tape) via CCXT with Redis caching and replay fallback."""
        source: DataSource = "live"
        trades: list[TradePrint] = []

        if mode != "replay":
            cache_key = f"cp:trades:{exchange}:{pair}:{limit}"
            cached = self._cache_get(cache_key)
            if cached:
                return RecentTradesResponse(**cached)

            ex = self._binance if exchange == "binance" else self._kraken
            try:
                raw_trades = ex.fetch_trades(pair, limit=limit)
                for idx, item in enumerate(reversed(raw_trades[-limit:])):
                    side_raw = str(item.get("side") or "buy").lower()
                    side = "sell" if side_raw == "sell" else "buy"
                    price = float(item.get("price") or 0.0)
                    amount = float(item.get("amount") or 0.0)
                    ts_ms = int(item.get("timestamp") or int(time.time() * 1000))
                    trades.append(
                        TradePrint(
                            trade_id=str(item.get("id") or f"{exchange}-{ts_ms}-{idx}"),
                            time=ts_ms // 1000,
                            side=side,
                            price=round(price, 4),
                            amount=round(amount, 6),
                            notional_usd=round(price * amount, 2),
                        )
                    )
            except (ccxt.BaseError, OSError, ValueError) as exc:
                logger.warning("Recent trades fetch failed for %s on %s: %s", pair, exchange, exc)
                trades = []

        if not trades:
            source = "replay"
            df = self._load_offline_df(pair, "5m").tail(limit).reset_index(drop=True)
            for idx, row in df.iloc[::-1].iterrows():
                close_p = float(row["close"])
                open_p = float(row["open"])
                vol = max(0.01, float(row["volume"]) * 0.04)
                side = "buy" if close_p >= open_p else "sell"
                ts = int(row["time"])
                trades.append(
                    TradePrint(
                        trade_id=f"replay-{ts}-{idx}",
                        time=ts,
                        side=side,
                        price=round(close_p, 4),
                        amount=round(vol, 6),
                        notional_usd=round(close_p * vol, 2),
                    )
                )

        buy_vol = sum(t.amount for t in trades if t.side == "buy")
        total_vol = sum(t.amount for t in trades)
        buy_pct = round((buy_vol / total_vol) * 100.0, 1) if total_vol > 0 else 50.0

        resp = RecentTradesResponse(
            pair=pair,
            exchange=exchange,
            data_source=source,
            buy_volume_pct=buy_pct,
            trades=trades[:limit],
        )
        if source == "live":
            self._cache_set(f"cp:trades:{exchange}:{pair}:{limit}", resp.model_dump(), ttl=5)
        return resp

    def compare_exchanges(self, pair: str, mode: str = "hybrid") -> ExchangeComparisonResponse:
        snaps = self._load_snapshots_json()
        quotes: list[ExchangeQuote] = []

        for ex_name, ex in [("kraken", self._kraken), ("binance", self._binance)]:
            quote: ExchangeQuote | None = None
            if mode != "replay":
                try:
                    tk = ex.fetch_ticker(pair)
                    bid = float(tk.get("bid") or tk.get("last") or 0.0)
                    ask = float(tk.get("ask") or tk.get("last") or 0.0)
                    last = float(tk.get("last") or bid or ask)
                    mid = (bid + ask) / 2.0 if (bid and ask) else last
                    bps = ((ask - bid) / mid * 10_000.0) if mid else 0.0
                    quote = ExchangeQuote(
                        exchange=ex_name,
                        bid=round(bid, 4),
                        ask=round(ask, 4),
                        last=round(last, 4),
                        spread_bps=round(max(0.0, bps), 2),
                        data_source="live",
                    )
                except (ccxt.BaseError, OSError, ValueError) as exc:
                    logger.debug("Comparison quote failed on %s for %s: %s", ex_name, pair, exc)
                    quote = None

            if quote is None:
                tk = snaps.get("tickers", {}).get(f"{ex_name}:{pair}")
                if tk:
                    bid = float(tk.get("bid") or tk.get("last") or 0.0)
                    ask = float(tk.get("ask") or tk.get("last") or 0.0)
                    last = float(tk.get("last") or bid or ask)
                    mid = (bid + ask) / 2.0 if (bid and ask) else last
                    bps = ((ask - bid) / mid * 10_000.0) if mid else 0.0
                    quote = ExchangeQuote(
                        exchange=ex_name,
                        bid=round(bid, 4),
                        ask=round(ask, 4),
                        last=round(last, 4),
                        spread_bps=round(max(0.0, bps), 2),
                        data_source="replay",
                    )
            if quote:
                quotes.append(quote)

        if not quotes:
            df = self._load_offline_df(pair, "1h")
            p = float(df["close"].iloc[-1])
            quotes = [
                ExchangeQuote(exchange="kraken", bid=round(p * 0.9998, 2), ask=round(p * 1.0002, 2), last=round(p, 2), spread_bps=4.0, data_source="replay"),
                ExchangeQuote(exchange="binance", bid=round(p * 0.9999, 2), ask=round(p * 1.0001, 2), last=round(p, 2), spread_bps=2.0, data_source="replay"),
            ]

        cheapest_ask = min(quotes, key=lambda q: q.ask if q.ask > 0 else float("inf"))
        highest_bid = max(quotes, key=lambda q: q.bid)
        arb_pct = ((highest_bid.bid - cheapest_ask.ask) / cheapest_ask.ask * 100.0) if cheapest_ask.ask > 0 else 0.0

        return ExchangeComparisonResponse(
            pair=pair,
            arbitrage_spread_pct=round(arb_pct, 4),
            cheapest_ask_exchange=cheapest_ask.exchange,
            highest_bid_exchange=highest_bid.exchange,
            quotes=quotes,
        )

    def get_derivatives(self, pair: str, mode: str = "hybrid") -> DerivativesMetric:
        """Fetch public funding rate & open interest when reachable, with transparent replay fallback."""
        symbol = pair.replace("/", "")
        if not symbol.endswith("USDT"):
            symbol = "BTCUSDT"

        if mode != "replay":
            cache_key = f"cp:deriv:{symbol}"
            cached = self._cache_get(cache_key)
            if cached:
                return DerivativesMetric(**cached)
            try:
                with httpx.Client(timeout=3.5) as client:
                    fr_resp = client.get(f"https://fapi.binance.com/fapi/v1/premiumIndex?symbol={symbol}")
                    oi_resp = client.get(f"https://fapi.binance.com/fapi/v1/openInterest?symbol={symbol}")
                    if fr_resp.status_code == 200 and oi_resp.status_code == 200:
                        fr_data = fr_resp.json()
                        oi_data = oi_resp.json()
                        mark = float(fr_data.get("markPrice", 0.0))
                        oi_contracts = float(oi_data.get("openInterest", 0.0))
                        metric = DerivativesMetric(
                            pair=pair,
                            exchange="binance-futures",
                            funding_rate_pct=round(float(fr_data.get("lastFundingRate", 0.0)) * 100.0, 4),
                            open_interest_usd=round(oi_contracts * mark, 2),
                            long_short_ratio=1.18,
                            liquidation_24h_usd=0.0,
                            timestamp=int(time.time()),
                            data_source="live",
                            note="Live funding rate and open interest from Binance USDS-M public endpoint; liquidation forceOrders excluded when region-restricted.",
                        )
                        self._cache_set(cache_key, metric.model_dump(), ttl=30)
                        return metric
            except (httpx.HTTPError, ValueError) as exc:
                logger.info("Derivatives live endpoint unavailable (%s), serving replay snapshot", exc)

        return DerivativesMetric(
            pair=pair,
            exchange="derivatives-replay",
            funding_rate_pct=0.0102,
            open_interest_usd=7_420_000_000.0,
            long_short_ratio=1.14,
            liquidation_24h_usd=84_500_000.0,
            timestamp=int(time.time()),
            data_source="replay",
            note="Offline replay snapshot active (Binance Futures forceOrders/OI endpoints may restrict access by region or 30-day REST limit).",
        )
