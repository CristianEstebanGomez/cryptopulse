import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InMemoryCache } from '@apollo/client';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { QuantCopilotComponent } from './quant-copilot.component';

describe('QuantCopilotComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [QuantCopilotComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApollo(() => ({
          link: inject(HttpLink).create({ uri: '/graphql' }),
          cache: new InMemoryCache(),
        })),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads copilot status and triggers analysis from quick preset', async () => {
    const fixture = TestBed.createComponent(QuantCopilotComponent);
    fixture.componentRef.setInput('pair', 'BTC/USDT');
    fixture.componentRef.setInput('timeframe', '1h');
    fixture.detectChanges();

    const statusReq = httpMock.expectOne('/api/v1/agent/status');
    statusReq.flush({
      openrouter_server_configured: false,
      default_model: 'openrouter/free',
      free_only_guard_enabled: true,
      demo_daily_limit: 15,
      demo_remaining_today: 15,
      free_model_presets: ['openrouter/free'],
      privacy_notice: 'Public market telemetry only',
    });

    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    comp.askPreset('Check anomaly risk');

    const analyzeReq = httpMock.expectOne('/api/v1/agent/analyze');
    expect(analyzeReq.request.method).toBe('POST');
    analyzeReq.flush({
      pair: 'BTC/USDT',
      timeframe: '1h',
      data_source: 'replay',
      provider_mode: 'deterministic-quant',
      model: 'quant-heuristics-v1',
      cached: false,
      headline: 'BTC/USDT Neutral Quant Regime',
      bias: 'neutral',
      confidence_pct: 66,
      summary: 'Grounded summary.',
      key_signals: ['RSI neutral'],
      risks: ['Monitor spike'],
      tools_used: ['get_market_snapshot'],
      recommended_backtest: {
        pair: 'BTC/USDT',
        timeframe: '1h',
        strategy: 'rsi_mean_reversion',
        fast_window: 14,
        slow_window: 30,
        rsi_oversold: 30,
        rsi_overbought: 70,
        initial_cash: 10000,
        commission_bps: 10,
        rationale: 'Best Sharpe',
      },
      sweep_leaderboard: [],
    });

    await new Promise((resolve) => setTimeout(resolve, 0));
    const statusRefresh = httpMock.expectOne('/api/v1/agent/status');
    statusRefresh.flush({
      openrouter_server_configured: false,
      default_model: 'openrouter/free',
      free_only_guard_enabled: true,
      demo_daily_limit: 15,
      demo_remaining_today: 15,
      free_model_presets: ['openrouter/free'],
      privacy_notice: 'Public market telemetry only',
    });

    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('BTC/USDT Neutral Quant Regime');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Load in Backtest Lab');
  });
});
