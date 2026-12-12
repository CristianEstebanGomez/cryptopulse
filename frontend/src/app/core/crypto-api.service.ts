import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Apollo, gql } from 'apollo-angular';
import { firstValueFrom } from 'rxjs';
import {
  AlertDeliveryView,
  AlertEvaluationSummary,
  AlertWebhookView,
  AnomalyResponse,
  BacktestRequest,
  BacktestResponse,
  BacktestRunSummary,
  CandleResponse,
  CopilotAnalyzeRequest,
  CopilotAnalyzeResponse,
  CopilotStatusResponse,
  DerivativesMetric,
  ExchangeComparisonResponse,
  MarketMode,
  MarketScannerResponse,
  MarketSummary,
  NewsFeedResponse,
  OrderBookResponse,
  PortfolioView,
  PositionView,
  PriceAlertView,
  RecentTradesResponse,
  SweepResponse,
} from './models';

const TERMINAL_GRAPHQL_QUERY = gql`
  query TerminalBundle($mode: String!) {
    markets(mode: $mode) {
      pair
      exchange
      lastPrice
      change24hPct
      high24h
      low24h
      volume24h
      timestamp
      dataSource
    }
    portfolio {
      id
      ownerUsername
      displayName
      baseCurrency
      totalValueUsd
      totalCostUsd
      unrealizedPnlUsd
      unrealizedPnlPct
      positions {
        id
        symbol
        quantity
        avgEntryPrice
        notes
        liveMarket {
          pair
          lastPrice
          change24hPct
          dataSource
        }
      }
    }
  }
`;

@Injectable({ providedIn: 'root' })
export class CryptoApiService {
  private readonly http = inject(HttpClient);
  private readonly apollo = inject(Apollo);

  readonly mode = signal<MarketMode>('hybrid');
  readonly demoToken = signal<string | null>(
    typeof localStorage !== 'undefined' ? localStorage.getItem('cp_demo_jwt') : null,
  );
  readonly demoUsername = signal<string>('demo-trader');
  readonly wsConnected = signal<boolean>(false);
  readonly liveTicks = signal<MarketSummary[]>([]);
  readonly openRouterByokKey = signal<string>('');
  readonly selectedCopilotModel = signal<string>('openrouter/free');

  private ws: WebSocket | null = null;

  async ensureDemoLogin(): Promise<string> {
    const existing = this.demoToken();
    if (existing) {
      return existing;
    }
    const res = await firstValueFrom(
      this.http.post<{ accessToken: string; username: string }>('/api/v1/auth/demo-login', {}),
    );
    this.demoToken.set(res.accessToken);
    this.demoUsername.set(res.username);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('cp_demo_jwt', res.accessToken);
    }
    return res.accessToken;
  }

  logoutDemo(): void {
    this.demoToken.set(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('cp_demo_jwt');
    }
  }

  private async authHeaders(): Promise<HttpHeaders> {
    const token = await this.ensureDemoLogin();
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  connectLiveStream(): void {
    if (typeof window === 'undefined' || this.ws) {
      return;
    }
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${protocol}://${window.location.host}/ws/market`;
    try {
      const socket = new WebSocket(url);
      socket.onopen = () => this.wsConnected.set(true);
      socket.onclose = () => {
        this.wsConnected.set(false);
        this.ws = null;
      };
      socket.onerror = () => this.wsConnected.set(false);
      socket.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as MarketSummary[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            this.liveTicks.set(parsed);
          }
        } catch {
          // ignore malformed frames
        }
      };
      this.ws = socket;
    } catch {
      this.wsConnected.set(false);
    }
  }

  async fetchMarkets(): Promise<MarketSummary[]> {
    return firstValueFrom(
      this.http.get<MarketSummary[]>('/api/v1/markets', { params: { mode: this.mode() } }),
    );
  }

  async fetchCandles(pair: string, timeframe: string, limit = 200): Promise<CandleResponse> {
    return firstValueFrom(
      this.http.get<CandleResponse>('/api/v1/markets/candles', {
        params: { pair, timeframe, limit: String(limit), mode: this.mode() },
      }),
    );
  }

  async fetchOrderBook(pair: string, exchange = 'kraken', limit = 12): Promise<OrderBookResponse> {
    return firstValueFrom(
      this.http.get<OrderBookResponse>('/api/v1/orderbook', {
        params: { pair, exchange, limit: String(limit), mode: this.mode() },
      }),
    );
  }

  async fetchRecentTrades(pair: string, exchange = 'kraken', limit = 20): Promise<RecentTradesResponse> {
    return firstValueFrom(
      this.http.get<RecentTradesResponse>('/api/v1/trades', {
        params: { pair, exchange, limit: String(limit), mode: this.mode() },
      }),
    );
  }

  async fetchNews(asset = 'ALL', limit = 10): Promise<NewsFeedResponse> {
    return firstValueFrom(
      this.http.get<NewsFeedResponse>('/api/v1/news', {
        params: { asset, limit: String(limit), mode: this.mode() },
      }),
    );
  }

  async fetchScanner(timeframe = '1h'): Promise<MarketScannerResponse> {
    return firstValueFrom(
      this.http.get<MarketScannerResponse>('/api/v1/scanner', {
        params: { timeframe, mode: this.mode() },
      }),
    );
  }

  async fetchExchangeComparison(pair: string): Promise<ExchangeComparisonResponse> {
    return firstValueFrom(
      this.http.get<ExchangeComparisonResponse>('/api/v1/compare', {
        params: { pair, mode: this.mode() },
      }),
    );
  }

  async fetchDerivatives(pair: string): Promise<DerivativesMetric> {
    return firstValueFrom(
      this.http.get<DerivativesMetric>('/api/v1/derivatives', {
        params: { pair, mode: this.mode() },
      }),
    );
  }

  async fetchAnomalies(pair: string, timeframe = '1h'): Promise<AnomalyResponse> {
    return firstValueFrom(
      this.http.get<AnomalyResponse>('/api/v1/anomalies', {
        params: { pair, timeframe, limit: '250', mode: this.mode() },
      }),
    );
  }

  async fetchReplayStep(sessionId: string, index: number): Promise<{ index: number; total_bars: number; candle: CandleResponse['candles'][number] }> {
    return firstValueFrom(
      this.http.get<{ index: number; total_bars: number; candle: CandleResponse['candles'][number] }>(
        '/api/v1/replay/step',
        { params: { sessionId, index: String(index) } },
      ),
    );
  }

  async runBacktest(req: BacktestRequest): Promise<BacktestResponse> {
    return firstValueFrom(this.http.post<BacktestResponse>('/api/v1/backtests', req));
  }

  async previewBacktest(req: BacktestRequest): Promise<BacktestResponse> {
    return firstValueFrom(this.http.post<BacktestResponse>('/api/v1/backtests/sweep?view=single', req));
  }

  async fetchBacktestHistory(): Promise<BacktestRunSummary[]> {
    return firstValueFrom(this.http.get<BacktestRunSummary[]>('/api/v1/backtests'));
  }

  async fetchPortfolioViaGraphQl(): Promise<PortfolioView> {
    const res = await firstValueFrom(
      this.apollo.query<{ portfolio: PortfolioView }>({
        query: TERMINAL_GRAPHQL_QUERY,
        variables: { mode: this.mode() },
        fetchPolicy: 'network-only',
      }),
    );
    if (!res.data?.portfolio) {
      throw new Error('Portfolio payload unavailable');
    }
    return res.data.portfolio;
  }

  async addPosition(symbol: string, quantity: number, avgEntryPrice: number, notes: string): Promise<PositionView> {
    const headers = await this.authHeaders();
    return firstValueFrom(
      this.http.post<PositionView>(
        '/api/v1/portfolio/positions',
        { symbol, quantity, avgEntryPrice, notes },
        { headers },
      ),
    );
  }

  async deletePosition(id: number): Promise<void> {
    const headers = await this.authHeaders();
    await firstValueFrom(this.http.delete<void>(`/api/v1/portfolio/positions/${id}`, { headers }));
  }

  async fetchAlerts(): Promise<PriceAlertView[]> {
    return firstValueFrom(this.http.get<PriceAlertView[]>('/api/v1/alerts'));
  }

  async createAlert(pair: string, conditionType: string, thresholdPrice: number): Promise<PriceAlertView> {
    const headers = await this.authHeaders();
    return firstValueFrom(
      this.http.post<PriceAlertView>(
        '/api/v1/alerts',
        { pair, conditionType, thresholdPrice },
        { headers },
      ),
    );
  }

  async toggleAlert(id: number): Promise<PriceAlertView> {
    const headers = await this.authHeaders();
    return firstValueFrom(this.http.patch<PriceAlertView>(`/api/v1/alerts/${id}/toggle`, {}, { headers }));
  }

  async deleteAlert(id: number): Promise<void> {
    const headers = await this.authHeaders();
    await firstValueFrom(this.http.delete<void>(`/api/v1/alerts/${id}`, { headers }));
  }

  async fetchWebhooks(): Promise<AlertWebhookView[]> {
    return firstValueFrom(this.http.get<AlertWebhookView[]>('/api/v1/alerts/webhooks'));
  }

  async createWebhook(channelType: string, label: string, webhookUrl: string): Promise<AlertWebhookView> {
    const headers = await this.authHeaders();
    return firstValueFrom(
      this.http.post<AlertWebhookView>(
        '/api/v1/alerts/webhooks',
        { channelType, label, webhookUrl },
        { headers },
      ),
    );
  }

  async deleteWebhook(id: number): Promise<void> {
    const headers = await this.authHeaders();
    await firstValueFrom(this.http.delete<void>(`/api/v1/alerts/webhooks/${id}`, { headers }));
  }

  async testWebhook(id: number): Promise<AlertDeliveryView> {
    const headers = await this.authHeaders();
    return firstValueFrom(
      this.http.post<AlertDeliveryView>(`/api/v1/alerts/webhooks/${id}/test`, {}, { headers }),
    );
  }

  async fetchAlertDeliveries(): Promise<AlertDeliveryView[]> {
    return firstValueFrom(this.http.get<AlertDeliveryView[]>('/api/v1/alerts/deliveries'));
  }

  async evaluateAlertsNow(): Promise<AlertEvaluationSummary> {
    const headers = await this.authHeaders();
    return firstValueFrom(
      this.http.post<AlertEvaluationSummary>('/api/v1/alerts/evaluate-now', {}, { headers }),
    );
  }

  async fetchCopilotStatus(): Promise<CopilotStatusResponse> {
    return firstValueFrom(this.http.get<CopilotStatusResponse>('/api/v1/agent/status'));
  }

  async analyzeWithCopilot(req: CopilotAnalyzeRequest): Promise<CopilotAnalyzeResponse> {
    const byok = this.openRouterByokKey().trim();
    const headers = byok ? new HttpHeaders({ 'X-OpenRouter-Key': byok }) : undefined;
    return firstValueFrom(
      this.http.post<CopilotAnalyzeResponse>('/api/v1/agent/analyze', req, headers ? { headers } : {}),
    );
  }

  async runBacktestSweep(req: {
    pair: string;
    timeframe: string;
    mode?: MarketMode;
    initialCash?: number;
    commissionBps?: number;
    strategyFilter?: string;
  }): Promise<SweepResponse> {
    return firstValueFrom(
      this.http.post<SweepResponse>('/api/v1/backtests/sweep', {
        ...req,
        mode: req.mode ?? this.mode(),
      }),
    );
  }
}
