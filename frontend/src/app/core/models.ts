export type DataSource = 'live' | 'replay';
export type MarketMode = 'hybrid' | 'live' | 'replay';

export interface MarketSummary {
  pair: string;
  exchange: string;
  last_price: number;
  change_24h_pct: number;
  high_24h: number;
  low_24h: number;
  volume_24h: number;
  timestamp: number;
  data_source: DataSource;
}

export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  sma20: number | null;
  ema50: number | null;
  rsi14: number | null;
  macd: number | null;
  macd_signal: number | null;
  bb_upper: number | null;
  bb_lower: number | null;
}

export interface CandleResponse {
  pair: string;
  timeframe: string;
  exchange: string;
  data_source: DataSource;
  candles: CandlePoint[];
}

export interface OrderBookLevel {
  price: number;
  amount: number;
  total: number;
  is_wall?: boolean;
}

export interface OrderBookResponse {
  pair: string;
  exchange: string;
  spread: number;
  spread_bps: number;
  mid_price: number;
  timestamp: number;
  data_source: DataSource;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface ExchangeQuote {
  exchange: string;
  bid: number;
  ask: number;
  last: number;
  spread_bps: number;
  data_source: DataSource;
}

export interface ExchangeComparisonResponse {
  pair: string;
  arbitrage_spread_pct: number;
  cheapest_ask_exchange: string;
  highest_bid_exchange: string;
  quotes: ExchangeQuote[];
}

export interface DerivativesMetric {
  pair: string;
  exchange: string;
  funding_rate_pct: number;
  open_interest_usd: number;
  long_short_ratio: number;
  liquidation_24h_usd: number;
  timestamp: number;
  data_source: DataSource;
  note: string;
}

export interface BacktestRequest {
  pair: string;
  timeframe: string;
  strategy: 'sma_cross' | 'rsi_mean_reversion' | 'bollinger_breakout';
  initialCash: number;
  commissionBps: number;
  fastWindow: number;
  slowWindow: number;
  rsiOversold: number;
  rsiOverbought: number;
  mode: MarketMode;
}

export interface EquityPoint {
  time: number;
  equity: number;
  drawdown_pct: number;
}

export interface TradeRecord {
  entry_time: number;
  exit_time: number;
  size: number;
  entry_price: number;
  exit_price: number;
  pnl: number;
  return_pct: number;
}

export interface BacktestResponse {
  pair: string;
  timeframe: string;
  strategy: string;
  data_source: DataSource;
  candle_count: number;
  initial_cash: number;
  final_equity: number;
  total_return_pct: number;
  buy_hold_return_pct: number;
  sharpe_ratio: number;
  sortino_ratio: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  trade_count: number;
  equity_curve: EquityPoint[];
  trades: TradeRecord[];
}

export interface BacktestRunSummary {
  id: number;
  pair: string;
  timeframe: string;
  strategy: string;
  initialCash: number;
  finalEquity: number;
  totalReturnPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  winRatePct: number;
  tradeCount: number;
  dataSource: string;
  createdAt: string;
}

export interface AnomalyEvent {
  pair: string;
  timeframe: string;
  timestamp: number;
  close_price: number;
  volume: number;
  return_pct: number;
  z_score_volume: number;
  anomaly_score: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  reason: string;
}

export interface AnomalyResponse {
  pair: string;
  timeframe: string;
  data_source: DataSource;
  anomalies: AnomalyEvent[];
}

export interface PositionView {
  id: number;
  symbol: string;
  quantity: number;
  avgEntryPrice: number;
  notes?: string | null;
  liveMarket?: {
    pair: string;
    lastPrice: number;
    change24hPct: number;
    dataSource: string;
  } | null;
}

export interface PortfolioView {
  id: number;
  ownerUsername: string;
  displayName: string;
  baseCurrency: string;
  totalValueUsd: number;
  totalCostUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  positions: PositionView[];
}

export interface PriceAlertView {
  id: number;
  pair: string;
  conditionType: string;
  thresholdPrice: number;
  active: boolean;
  triggered: boolean;
  lastPrice?: number | null;
  triggeredAt?: string | null;
}

export interface AlertWebhookView {
  id: number;
  channelType: 'DISCORD' | 'SLACK' | 'GENERIC_WEBHOOK';
  label: string;
  maskedUrl: string;
  enabled: boolean;
  createdAt: string;
}

export interface AlertDeliveryView {
  id: number;
  alertId?: number | null;
  webhookId?: number | null;
  pair: string;
  conditionType: string;
  triggerPrice: number;
  aiSummary: string;
  status: 'SENT' | 'SIMULATED' | 'FAILED';
  httpStatus?: number | null;
  responseExcerpt?: string | null;
  createdAt: string;
}

export interface AlertEvaluationSummary {
  checkedAlerts: number;
  triggeredAlerts: number;
  deliveriesRecorded: number;
  deliveries: AlertDeliveryView[];
}

export interface SweepCandidate {
  strategy: 'sma_cross' | 'rsi_mean_reversion' | 'bollinger_breakout';
  fast_window: number;
  slow_window: number;
  rsi_oversold: number;
  rsi_overbought: number;
  total_return_pct: number;
  buy_hold_return_pct: number;
  sharpe_ratio: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  trade_count: number;
  final_equity: number;
  overfit_warning?: string | null;
}

export interface SweepResponse {
  pair: string;
  timeframe: string;
  data_source: DataSource;
  evaluated_configs: number;
  candidates: SweepCandidate[];
}

export interface RecommendedBacktest {
  pair: string;
  timeframe: string;
  strategy: 'sma_cross' | 'rsi_mean_reversion' | 'bollinger_breakout';
  fast_window: number;
  slow_window: number;
  rsi_oversold: number;
  rsi_overbought: number;
  initial_cash: number;
  commission_bps: number;
  rationale: string;
}

export interface CopilotAnalyzeRequest {
  pair: string;
  timeframe: string;
  mode: MarketMode;
  question: string;
  includeSweep: boolean;
  model?: string | null;
}

export interface CopilotAnalyzeResponse {
  pair: string;
  timeframe: string;
  data_source: DataSource;
  provider_mode: 'openrouter-server' | 'openrouter-byok' | 'deterministic-quant';
  model: string;
  cached: boolean;
  demo_quota_remaining?: number | null;
  headline: string;
  bias: 'bullish' | 'bearish' | 'neutral' | 'high-volatility';
  confidence_pct: number;
  summary: string;
  key_signals: string[];
  risks: string[];
  tools_used: string[];
  fallback_reason?: string | null;
  recommended_backtest?: RecommendedBacktest | null;
  sweep_leaderboard: SweepCandidate[];
}

export interface CopilotStatusResponse {
  openrouter_server_configured: boolean;
  default_model: string;
  free_only_guard_enabled: boolean;
  demo_daily_limit: number;
  demo_remaining_today: number;
  free_model_presets: string[];
  privacy_notice: string;
}

export interface TradePrint {
  trade_id: string;
  time: number;
  side: 'buy' | 'sell';
  price: number;
  amount: number;
  notional_usd: number;
}

export interface RecentTradesResponse {
  pair: string;
  exchange: string;
  data_source: DataSource;
  buy_volume_pct: number;
  trades: TradePrint[];
}

export interface NewsArticle {
  source: string;
  title: string;
  url: string;
  published_at: number;
  summary: string;
  assets: string[];
  sentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

export interface NewsFeedResponse {
  asset: string;
  data_source: DataSource;
  fetched_at: number;
  bullish_count: number;
  bearish_count: number;
  neutral_count: number;
  articles: NewsArticle[];
}

export type ScannerSignalBadge =
  | 'STRONG_BUY_WATCH'
  | 'ACCUMULATE_BIAS'
  | 'NEUTRAL_RANGE'
  | 'CAUTION_OVERBOUGHT'
  | 'BEARISH_PRESSURE';

export interface MarketScannerEntry {
  pair: string;
  last_price: number;
  change_24h_pct: number;
  trend_regime: 'BULLISH' | 'BEARISH' | 'CONSOLIDATION';
  rsi14: number | null;
  macd_hist: number | null;
  book_imbalance_pct: number;
  arb_spread_pct: number;
  anomaly_count: number;
  high_anomaly_count: number;
  confluence_score: number;
  signal_badge: ScannerSignalBadge;
  rationale: string;
  data_source: DataSource;
}

export interface MarketScannerResponse {
  timeframe: string;
  generated_at: number;
  data_source: DataSource;
  disclaimer: string;
  markets: MarketScannerEntry[];
}
