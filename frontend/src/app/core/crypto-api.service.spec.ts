import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InMemoryCache } from '@apollo/client';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { CryptoApiService } from './crypto-api.service';

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('CryptoApiService', () => {
  let service: CryptoApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApollo(() => ({
          link: inject(HttpLink).create({ uri: '/graphql' }),
          cache: new InMemoryCache(),
        })),
      ],
    });
    service = TestBed.inject(CryptoApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('issues and caches Demo JWT and attaches Authorization header on writes', async () => {
    const posPromise = service.addPosition('BTC/USDT', 0.25, 65000, 'Unit test');

    const loginReq = httpMock.expectOne('/api/v1/auth/demo-login');
    expect(loginReq.request.method).toBe('POST');
    loginReq.flush({ accessToken: 'test-jwt-123', username: 'demo-trader' });

    await flushMicrotasks();

    const posReq = httpMock.expectOne('/api/v1/portfolio/positions');
    expect(posReq.request.method).toBe('POST');
    expect(posReq.request.headers.get('Authorization')).toBe('Bearer test-jwt-123');
    posReq.flush({ id: 9, symbol: 'BTC/USDT', quantity: 0.25, avgEntryPrice: 65000 });

    const created = await posPromise;
    expect(created.id).toBe(9);
    expect(service.demoToken()).toBe('test-jwt-123');

    service.logoutDemo();
    expect(service.demoToken()).toBeNull();
  });

  it('fetches markets using active mode signal', async () => {
    service.mode.set('replay');
    const marketsPromise = service.fetchMarkets();

    const req = httpMock.expectOne('/api/v1/markets?mode=replay');
    expect(req.request.method).toBe('GET');
    req.flush([]);

    const result = await marketsPromise;
    expect(result).toEqual([]);
  });

  it('attaches X-OpenRouter-Key only when BYOK key is set', async () => {
    service.openRouterByokKey.set('sk-or-byok-spec-test');
    const analyzePromise = service.analyzeWithCopilot({
      pair: 'BTC/USDT',
      timeframe: '1h',
      mode: 'replay',
      question: 'Test BYOK header forwarding',
      includeSweep: true,
      model: 'openrouter/free',
    });

    const req = httpMock.expectOne('/api/v1/agent/analyze');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-OpenRouter-Key')).toBe('sk-or-byok-spec-test');
    req.flush({
      pair: 'BTC/USDT',
      timeframe: '1h',
      data_source: 'replay',
      provider_mode: 'openrouter-byok',
      model: 'openrouter/free',
      cached: false,
      headline: 'Test',
      bias: 'neutral',
      confidence_pct: 60,
      summary: 'Summary',
      key_signals: ['Signal 1'],
      risks: ['Risk 1'],
      tools_used: ['get_market_snapshot'],
      sweep_leaderboard: [],
    });

    const res = await analyzePromise;
    expect(res.provider_mode).toBe('openrouter-byok');
  });

  it('fetches recent trades, news feed, and multi-market scanner using active mode', async () => {
    service.mode.set('replay');

    const tradesPromise = service.fetchRecentTrades('BTC/USDT', 'binance', 15);
    const tradesReq = httpMock.expectOne('/api/v1/trades?pair=BTC/USDT&exchange=binance&limit=15&mode=replay');
    expect(tradesReq.request.method).toBe('GET');
    tradesReq.flush({ pair: 'BTC/USDT', exchange: 'binance', data_source: 'replay', buy_volume_pct: 55, trades: [] });

    const newsPromise = service.fetchNews('BTC', 8);
    const newsReq = httpMock.expectOne('/api/v1/news?asset=BTC&limit=8&mode=replay');
    expect(newsReq.request.method).toBe('GET');
    newsReq.flush({
      asset: 'BTC',
      data_source: 'replay',
      fetched_at: 1700000000,
      bullish_count: 1,
      bearish_count: 0,
      neutral_count: 0,
      articles: [],
    });

    const scanPromise = service.fetchScanner('1h');
    const scanReq = httpMock.expectOne('/api/v1/scanner?timeframe=1h&mode=replay');
    expect(scanReq.request.method).toBe('GET');
    scanReq.flush({ timeframe: '1h', generated_at: 1700000000, data_source: 'replay', disclaimer: 'Analytics', markets: [] });

    const [tRes, nRes, sRes] = await Promise.all([tradesPromise, newsPromise, scanPromise]);
    expect(tRes.exchange).toBe('binance');
    expect(nRes.bullish_count).toBe(1);
    expect(sRes.timeframe).toBe('1h');
  });
});
