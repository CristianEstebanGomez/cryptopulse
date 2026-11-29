from typing import Annotated, Literal

from pydantic import BaseModel, Field

DataSource = Literal["live", "replay"]
PairSymbol = Annotated[str, Field(pattern=r"^[A-Z0-9]{2,10}/[A-Z0-9]{2,10}$")]


class MarketSummary(BaseModel):
    pair: str
    exchange: str
    last_price: float
    change_24h_pct: float
    high_24h: float
    low_24h: float
    volume_24h: float
    timestamp: int
    data_source: DataSource


class CandlePoint(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float
    sma20: float | None = None
    ema50: float | None = None
    rsi14: float | None = None
    macd: float | None = None
    macd_signal: float | None = None
    bb_upper: float | None = None
    bb_lower: float | None = None


class CandleResponse(BaseModel):
    pair: str
    timeframe: str
    exchange: str
    data_source: DataSource
    candles: list[CandlePoint]


class OrderBookLevel(BaseModel):
    price: float
    amount: float
    total: float
    is_wall: bool = False


class OrderBookResponse(BaseModel):
    pair: str
    exchange: str
    spread: float
    spread_bps: float
    mid_price: float
    timestamp: int
    data_source: DataSource
    bids: list[OrderBookLevel]
    asks: list[OrderBookLevel]


class ExchangeQuote(BaseModel):
    exchange: str
    bid: float
    ask: float
    last: float
    spread_bps: float
    data_source: DataSource


class ExchangeComparisonResponse(BaseModel):
    pair: str
    arbitrage_spread_pct: float
    cheapest_ask_exchange: str
    highest_bid_exchange: str
    quotes: list[ExchangeQuote]


class DerivativesMetric(BaseModel):
    pair: str
    exchange: str
    funding_rate_pct: float
    open_interest_usd: float
    long_short_ratio: float
    liquidation_24h_usd: float
    timestamp: int
    data_source: DataSource
    note: str


class BacktestRequest(BaseModel):
    pair: PairSymbol = Field(default="BTC/USDT")
    timeframe: str = Field(default="1h", pattern="^(5m|1h)$")
    strategy: Literal["sma_cross", "rsi_mean_reversion", "bollinger_breakout"] = "sma_cross"
    initial_cash: float = Field(default=10000.0, gt=100.0, le=10_000_000.0)
    commission_bps: float = Field(default=10.0, ge=0.0, le=200.0)
    fast_window: int = Field(default=10, ge=2, le=100)
    slow_window: int = Field(default=30, ge=5, le=250)
    rsi_oversold: int = Field(default=30, ge=5, le=49)
    rsi_overbought: int = Field(default=70, ge=51, le=95)
    mode: Literal["live", "replay", "hybrid"] = "hybrid"


class EquityPoint(BaseModel):
    time: int
    equity: float
    drawdown_pct: float


class TradeRecord(BaseModel):
    entry_time: int
    exit_time: int
    size: float
    entry_price: float
    exit_price: float
    pnl: float
    return_pct: float


class BacktestResponse(BaseModel):
    pair: str
    timeframe: str
    strategy: str
    data_source: DataSource
    candle_count: int
    initial_cash: float
    final_equity: float
    total_return_pct: float
    buy_hold_return_pct: float
    sharpe_ratio: float
    sortino_ratio: float
    max_drawdown_pct: float
    win_rate_pct: float
    trade_count: int
    equity_curve: list[EquityPoint]
    trades: list[TradeRecord]


class AnomalyEvent(BaseModel):
    pair: str
    timeframe: str
    timestamp: int
    close_price: float
    volume: float
    return_pct: float
    z_score_volume: float
    anomaly_score: float
    severity: Literal["LOW", "MEDIUM", "HIGH"]
    reason: str


class AnomalyResponse(BaseModel):
    pair: str
    timeframe: str
    data_source: DataSource
    anomalies: list[AnomalyEvent]


class ReplaySessionInfo(BaseModel):
    session_id: str
    pair: str
    timeframe: str
    bars: int
    start_time: int
    end_time: int


class ReplayStepResponse(BaseModel):
    session_id: str
    index: int
    total_bars: int
    candle: CandlePoint
    data_source: DataSource = "replay"


StrategyName = Literal["sma_cross", "rsi_mean_reversion", "bollinger_breakout"]


class SweepRequest(BaseModel):
    pair: PairSymbol = Field(default="BTC/USDT")
    timeframe: str = Field(default="1h", pattern="^(5m|1h)$")
    mode: Literal["live", "replay", "hybrid"] = "hybrid"
    initial_cash: float = Field(default=10000.0, gt=100.0, le=10_000_000.0)
    commission_bps: float = Field(default=10.0, ge=0.0, le=200.0)
    strategy_filter: Literal["all", "sma_cross", "rsi_mean_reversion", "bollinger_breakout"] = "all"


class SweepCandidate(BaseModel):
    strategy: StrategyName
    fast_window: int
    slow_window: int
    rsi_oversold: int
    rsi_overbought: int
    total_return_pct: float
    buy_hold_return_pct: float
    sharpe_ratio: float
    max_drawdown_pct: float
    win_rate_pct: float
    trade_count: int
    final_equity: float
    overfit_warning: str | None = None


class SweepResponse(BaseModel):
    pair: str
    timeframe: str
    data_source: DataSource
    evaluated_configs: int
    candidates: list[SweepCandidate]


class RecommendedBacktest(BaseModel):
    pair: str
    timeframe: str
    strategy: StrategyName
    fast_window: int
    slow_window: int
    rsi_oversold: int
    rsi_overbought: int
    initial_cash: float
    commission_bps: float
    rationale: str


class CopilotAnalyzeRequest(BaseModel):
    pair: PairSymbol = Field(default="BTC/USDT")
    timeframe: str = Field(default="1h", pattern="^(5m|1h)$")
    mode: Literal["live", "replay", "hybrid"] = "hybrid"
    question: str = Field(
        default="Analyze market regime, anomalies, order book depth, and suggest a backtest setup.",
        min_length=3,
        max_length=600,
    )
    include_sweep: bool = True
    model: str | None = Field(default=None, max_length=120)


class CopilotAnalyzeResponse(BaseModel):
    pair: str
    timeframe: str
    data_source: DataSource
    provider_mode: Literal["openrouter-server", "openrouter-byok", "deterministic-quant"]
    model: str
    cached: bool = False
    demo_quota_remaining: int | None = None
    headline: str
    bias: Literal["bullish", "bearish", "neutral", "high-volatility"]
    confidence_pct: int = Field(ge=0, le=100)
    summary: str
    key_signals: list[str]
    risks: list[str]
    tools_used: list[str]
    fallback_reason: str | None = None
    recommended_backtest: RecommendedBacktest | None = None
    sweep_leaderboard: list[SweepCandidate] = Field(default_factory=list)


class CopilotStatusResponse(BaseModel):
    openrouter_server_configured: bool
    default_model: str
    free_only_guard_enabled: bool
    demo_daily_limit: int
    demo_remaining_today: int
    free_model_presets: list[str]
    privacy_notice: str


class TradePrint(BaseModel):
    trade_id: str
    time: int
    side: Literal["buy", "sell"]
    price: float
    amount: float
    notional_usd: float


class RecentTradesResponse(BaseModel):
    pair: str
    exchange: str
    data_source: DataSource
    buy_volume_pct: float
    trades: list[TradePrint]


class NewsArticle(BaseModel):
    source: str
    title: str
    url: str
    published_at: int
    summary: str
    assets: list[str]
    sentiment: Literal["BULLISH", "BEARISH", "NEUTRAL"]


class NewsFeedResponse(BaseModel):
    asset: str
    data_source: DataSource
    fetched_at: int
    bullish_count: int
    bearish_count: int
    neutral_count: int
    articles: list[NewsArticle]


class MarketScannerEntry(BaseModel):
    pair: str
    last_price: float
    change_24h_pct: float
    trend_regime: Literal["BULLISH", "BEARISH", "CONSOLIDATION"]
    rsi14: float | None = None
    macd_hist: float | None = None
    book_imbalance_pct: float
    arb_spread_pct: float
    anomaly_count: int
    high_anomaly_count: int
    confluence_score: int = Field(ge=0, le=100)
    signal_badge: Literal[
        "STRONG_BUY_WATCH",
        "ACCUMULATE_BIAS",
        "NEUTRAL_RANGE",
        "CAUTION_OVERBOUGHT",
        "BEARISH_PRESSURE",
    ]
    rationale: str
    data_source: DataSource


class MarketScannerResponse(BaseModel):
    timeframe: str
    generated_at: int
    data_source: DataSource
    disclaimer: str
    markets: list[MarketScannerEntry]
