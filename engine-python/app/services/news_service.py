from __future__ import annotations

import email.utils
import html
import json
import logging
import re
import threading
import time
import xml.etree.ElementTree as ET
from typing import Any

import httpx

from app.config import Settings
from app.models import DataSource, NewsArticle, NewsFeedResponse
from app.services.market_data import MarketDataService

logger = logging.getLogger(__name__)

RSS_SOURCES: tuple[tuple[str, str], ...] = (
    ("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"),
    ("Cointelegraph", "https://cointelegraph.com/rss"),
    ("Decrypt", "https://decrypt.co/feed"),
)

_BULLISH_WORDS: tuple[str, ...] = (
    "surge",
    "rally",
    "inflow",
    "etf approval",
    "breakout",
    "adoption",
    "accumulate",
    "bull",
    "milestone",
    "partnership",
    "launch",
    "upgrade",
    "gains",
    "record high",
)

_BEARISH_WORDS: tuple[str, ...] = (
    "hack",
    "exploit",
    "outflow",
    "lawsuit",
    "sec charges",
    "ban",
    "crash",
    "plunge",
    "liquidation",
    "bankruptcy",
    "selloff",
    "sell-off",
    "breach",
    "fraud",
)

_ASSET_ALIASES: dict[str, tuple[str, ...]] = {
    "BTC": ("btc", "bitcoin", "satoshi"),
    "ETH": ("eth", "ethereum", "vitalik", "ether"),
    "SOL": ("sol", "solana"),
    "EUR": ("eur", "euro", "mica", "ecb"),
    "MACRO": ("fed", "fomc", "cpi", "etf", "sec", "treasury", "rate cut", "tariff"),
}


class NewsService:
    """Real-time crypto news aggregator powered by public RSS feeds with Redis cache and offline snapshots."""

    def __init__(
        self,
        settings: Settings,
        market_service: MarketDataService,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self.market_service = market_service
        self._transport = transport
        self._lock = threading.Lock()
        self._mem_cache: tuple[float, list[NewsArticle], DataSource] | None = None

    def get_news(
        self,
        asset: str = "ALL",
        limit: int = 12,
        mode: str = "hybrid",
    ) -> NewsFeedResponse:
        normalized_asset = (asset or "ALL").strip().upper()
        articles, source = self._load_articles(mode=mode)

        if normalized_asset not in {"", "ALL"}:
            filtered = [a for a in articles if normalized_asset in a.assets]
            selected = filtered[:limit] if filtered else articles[:limit]
        else:
            selected = articles[:limit]

        bullish = sum(1 for a in selected if a.sentiment == "BULLISH")
        bearish = sum(1 for a in selected if a.sentiment == "BEARISH")
        neutral = sum(1 for a in selected if a.sentiment == "NEUTRAL")

        return NewsFeedResponse(
            asset=normalized_asset or "ALL",
            data_source=source,
            fetched_at=int(time.time()),
            bullish_count=bullish,
            bearish_count=bearish,
            neutral_count=neutral,
            articles=selected,
        )

    def _load_articles(self, mode: str) -> tuple[list[NewsArticle], DataSource]:
        if mode != "replay":
            cached = self.market_service._cache_get("cp:news:rss:v1")
            if isinstance(cached, list) and cached:
                return [NewsArticle(**row) for row in cached], "live"

            with self._lock:
                if self._mem_cache and (time.time() - self._mem_cache[0]) < 180.0:
                    return list(self._mem_cache[1]), self._mem_cache[2]

            live_articles = self._fetch_live_rss()
            if live_articles:
                self.market_service._cache_set(
                    "cp:news:rss:v1",
                    [a.model_dump() for a in live_articles],
                    ttl=180,
                )
                with self._lock:
                    self._mem_cache = (time.time(), live_articles, "live")
                return live_articles, "live"

        return self._load_offline_news(), "replay"

    def _fetch_live_rss(self) -> list[NewsArticle]:
        client_kwargs: dict[str, Any] = {
            "timeout": httpx.Timeout(4.5, connect=2.5),
            "follow_redirects": True,
            "headers": {"User-Agent": "CryptoPulse/1.0 (+https://github.com/CristianEstebanGomez/cryptopulse)"},
        }
        if self._transport is not None:
            client_kwargs["transport"] = self._transport

        collected: list[NewsArticle] = []
        seen_titles: set[str] = set()
        with httpx.Client(**client_kwargs) as client:
            for source_name, url in RSS_SOURCES:
                try:
                    resp = client.get(url)
                    if resp.status_code != 200:
                        continue
                    for item in _parse_rss_xml(source_name, resp.text):
                        key = item.title.lower()
                        if key not in seen_titles:
                            seen_titles.add(key)
                            collected.append(item)
                except (httpx.HTTPError, ET.ParseError, ValueError) as exc:
                    logger.debug("RSS fetch failed for %s: %s", source_name, exc)

        collected.sort(key=lambda a: a.published_at, reverse=True)
        return collected[:40]

    def _load_offline_news(self) -> list[NewsArticle]:
        path = self.settings.data_dir / "news_snapshots.json"
        if not path.exists():
            return []
        try:
            raw_items = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []

        articles: list[NewsArticle] = []
        for entry in raw_items:
            title = str(entry.get("title") or "").strip()
            summary = str(entry.get("summary") or "").strip()
            combined = f"{title} {summary}".lower()
            articles.append(
                NewsArticle(
                    source=str(entry.get("source") or "Archive"),
                    title=title,
                    url=str(entry.get("url") or "#"),
                    published_at=int(entry.get("published_at") or 0),
                    summary=summary,
                    assets=_detect_assets(combined),
                    sentiment=_score_sentiment(combined),
                )
            )
        articles.sort(key=lambda a: a.published_at, reverse=True)
        return articles


def _parse_rss_xml(source_name: str, xml_text: str) -> list[NewsArticle]:
    root = ET.fromstring(xml_text)
    articles: list[NewsArticle] = []
    for el in root.findall(".//item")[:10]:
        title = _clean_text(el.findtext("title") or "")
        link = (el.findtext("link") or "#").strip()
        if not title or not link.startswith(("https://", "http://")):
            continue
        summary = _clean_text(el.findtext("description") or "")[:240]
        pub_raw = el.findtext("pubDate")
        published_at = _parse_pub_date(pub_raw)
        combined = f"{title} {summary}".lower()
        articles.append(
            NewsArticle(
                source=source_name,
                title=title,
                url=link,
                published_at=published_at,
                summary=summary,
                assets=_detect_assets(combined),
                sentiment=_score_sentiment(combined),
            )
        )
    return articles


def _clean_text(raw: str) -> str:
    text = html.unescape(raw)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _parse_pub_date(raw: str | None) -> int:
    if not raw:
        return int(time.time())
    try:
        return int(email.utils.parsedate_to_datetime(raw.strip()).timestamp())
    except (TypeError, ValueError, OverflowError):
        return int(time.time())


def _detect_assets(text_lower: str) -> list[str]:
    found: list[str] = []
    for tag, aliases in _ASSET_ALIASES.items():
        if any(re.search(rf"\b{re.escape(alias)}\b", text_lower) for alias in aliases):
            found.append(tag)
    return found or ["CRYPTO"]


def _score_sentiment(text_lower: str) -> str:
    bull = sum(1 for kw in _BULLISH_WORDS if kw in text_lower)
    bear = sum(1 for kw in _BEARISH_WORDS if kw in text_lower)
    if bull > bear:
        return "BULLISH"
    if bear > bull:
        return "BEARISH"
    return "NEUTRAL"
