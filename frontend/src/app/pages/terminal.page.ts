import { HttpErrorResponse } from '@angular/common/http';
import { DatePipe, DecimalPipe, NgClass } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as echarts from 'echarts';
import { CryptoApiService } from '../core/crypto-api.service';
import {
  AnomalyEvent,
  CandlePoint,
  DerivativesMetric,
  ExchangeComparisonResponse,
  MarketScannerResponse,
  MarketSummary,
  NewsFeedResponse,
  OrderBookResponse,
  RecentTradesResponse,
  ScannerSignalBadge,
} from '../core/models';
import { CandlestickChartComponent } from '../shared/candlestick-chart.component';
import { EchartPanelComponent } from '../shared/echart-panel.component';
import { QuantCopilotComponent } from '../shared/quant-copilot.component';

@Component({
  selector: 'app-terminal-page',
  standalone: true,
  imports: [DatePipe, DecimalPipe, NgClass, FormsModule, CandlestickChartComponent, EchartPanelComponent, QuantCopilotComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './terminal.page.css',
  template: `
    <div class="space-y-4">
      <header class="market-desk">
        <div>
          <h1>Market desk</h1>
          <p>Inspect a crypto chart, replay a historical move or test a strategy.</p>
        </div>
        <div class="desk-instrument">
          <span>{{ selectedPair() }}</span>
          <small>{{ exchangeLabel() }} · {{ timeframe() }}</small>
        </div>
      </header>
      @if (reviewAccessRequired()) {
        <p role="status" class="rounded-lg border border-current p-3 text-sm">
          This interface is public. Live data and interactive features require reviewer access.
          <a class="font-semibold underline" href="/_preview/login">Sign in as reviewer</a>
        </p>
      } @else if (errorMessage(); as err) {
        <div
          role="alert"
          class="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200"
        >
          <span>{{ err }}</span>
          <button
            type="button"
            (click)="loadAll()"
            class="px-3 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-medium"
          >
            Retry
          </button>
        </div>
      }

      <!-- Market Strip -->
      <div class="market-strip" role="group" aria-label="Markets">
        @if (marketsLoading() && displayMarkets().length === 0) {
          @for (s of [1, 2, 3, 4]; track s) {
            <div class="market-tile animate-pulse space-y-2.5">
              <div class="h-4 w-24 rounded bg-slate-800"></div>
              <div class="h-6 w-32 rounded bg-slate-800"></div>
              <div class="h-3 w-40 rounded bg-slate-800/80"></div>
            </div>
          }
        } @else {
          @for (m of displayMarkets(); track m.pair) {
            <button
              type="button"
              (click)="selectPair(m.pair)"
              class="market-tile"
              [attr.aria-pressed]="selectedPair() === m.pair"
            >
              <div class="flex items-center justify-between">
                <span class="text-sm font-semibold text-slate-100">{{ m.pair }}</span>
                <span
                  class="text-[11px] uppercase px-1.5 py-0.5 rounded font-mono-num"
                  [ngClass]="
                    m.data_source === 'live'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  "
                >
                  {{ m.data_source === 'live' ? 'Live' : 'Historical' }}
                </span>
              </div>
              <div class="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                <span class="text-xl font-semibold font-mono-num text-white">
                  {{ m.last_price | number: '1.2-2' }}
                </span>
                <span
                  class="text-xs font-mono-num font-medium"
                  [ngClass]="m.change_24h_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'"
                >
                  {{ m.change_24h_pct >= 0 ? '+' : '' }}{{ m.change_24h_pct | number: '1.2-2' }}%
                </span>
              </div>
              <div class="mt-1 text-[11px] text-slate-400 font-mono-num">
                24h H {{ m.high_24h | number: '1.2-2' }} · L {{ m.low_24h | number: '1.2-2' }}
              </div>
            </button>
          }
        }
      </div>

      <!-- Main Grid -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <!-- Left Chart Column -->
        <div class="xl:col-span-8 min-w-0 space-y-4">
          <div role="region" aria-label="Market price chart" class="desk-chart border border-slate-700 bg-[#0e1520] p-4">
            <div class="desk-chart-header">
              <div class="flex flex-wrap items-center gap-3">
                <select class="desk-control font-mono-num" aria-label="Chart market"
                  [ngModel]="selectedPair()" (ngModelChange)="selectPair($event)">
                  @for (pair of chartPairs; track pair) { <option [value]="pair">{{ pair }}</option> }
                </select>
                <span class="text-xs text-slate-300 font-mono-num">
                  {{ exchangeLabel() }}
                </span>
                <div class="flex items-center gap-1 ml-1" role="group" aria-label="Timeframe selector">
                  @for (tf of ['5m', '1h']; track tf) {
                    <button
                      type="button"
                      (click)="selectTimeframe(tf)"
                      [attr.aria-pressed]="timeframe() === tf"
                      class="desk-control font-mono-num"
                    >
                      {{ tf }}
                    </button>
                  }
                </div>
              </div>

              @if (api.mode() === 'replay') {
              <div class="desk-replay" role="group" aria-label="Replay controls">
                  <button
                    type="button"
                    (click)="toggleAutoReplay()"
                    [disabled]="loading() || !visibleCandles().length"
                    class="desk-control font-mono-num"
                    [attr.aria-pressed]="autoReplaying()"
                  >
                    {{ autoReplaying() ? 'Pause Replay' : 'Play Replay' }}
                  </button>
                  <button
                    type="button"
                    (click)="stepReplay()"
                    [disabled]="loading() || !visibleCandles().length"
                    class="desk-control font-mono-num"
                  >
                    +1 Bar ({{ replayIndex() }})
                  </button>
              </div>
              } @else {
                <button type="button" class="desk-control" (click)="api.mode.set('replay')">Open historical replay</button>
              }
              <details class="desk-indicators">
                <summary>Indicators</summary>
                <div class="desk-overlays" role="group" aria-label="Chart overlays">
                  <label class="inline-flex items-center gap-1.5 text-sky-300">
                    <input type="checkbox" [ngModel]="showSma()" (ngModelChange)="showSma.set($event)" />
                    SMA 20
                  </label>
                  <label class="inline-flex items-center gap-1.5 text-amber-300">
                    <input type="checkbox" [ngModel]="showEma()" (ngModelChange)="showEma.set($event)" />
                    EMA 50
                  </label>
                  <label class="inline-flex items-center gap-1.5 text-slate-300">
                    <input type="checkbox" [ngModel]="showBollinger()" (ngModelChange)="showBollinger.set($event)" />
                    Bollinger
                  </label>
                </div>
              </details>
            </div>

            @if (visibleCandles().at(-1); as latest) {
              <div class="desk-chart-context">
                <span>Last candle · {{ latest.time * 1000 | date:'MMM d, yyyy HH:mm':'UTC' }} UTC</span>
                <button type="button" class="desk-control" [disabled]="copilot.analyzing()"
                  (click)="explainChart(copilot, copilotRegion)">Explain this chart</button>
              </div>
            }
            @if (loading() && visibleCandles().length === 0) {
              <div class="space-y-2 animate-pulse" aria-busy="true" aria-label="Loading candlestick chart">
                <div class="h-8 rounded-lg bg-slate-800/70"></div>
                <div class="h-[380px] sm:h-[430px] rounded-lg bg-slate-900 border border-slate-800/80 flex items-center justify-center">
                  <div class="grid grid-cols-12 gap-2 w-4/5 h-32 items-end">
                    @for (b of [40, 65, 52, 78, 90, 60, 48, 72, 85, 62, 70, 88]; track $index) {
                      <div class="rounded-t bg-slate-800/70" [style.height.%]="b"></div>
                    }
                  </div>
                </div>
              </div>
            } @else {
              <app-candlestick-chart
                [candles]="visibleCandles()"
                [anomalies]="anomalies()"
                [showSma]="showSma()"
                [showEma]="showEma()"
                [showBollinger]="showBollinger()"
              />
            }
          </div>

          <!-- Technical Sub-chart (RSI & MACD toggle) -->
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-sm font-semibold text-slate-100">Momentum Oscillator</h2>
                <div class="flex items-center gap-1 text-[11px] font-mono-num">
                  <button
                    type="button"
                    (click)="oscillatorView.set('rsi')"
                    [attr.aria-pressed]="oscillatorView() === 'rsi'"
                    class="desk-control"
                    [ngClass]="oscillatorView() === 'rsi' ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-800 text-slate-400'"
                  >
                    RSI (14)
                  </button>
                  <button
                    type="button"
                    (click)="oscillatorView.set('macd')"
                    [attr.aria-pressed]="oscillatorView() === 'macd'"
                    class="desk-control"
                    [ngClass]="oscillatorView() === 'macd' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'"
                  >
                    MACD
                  </button>
                </div>
              </div>
              <span class="text-xs text-slate-400 font-mono-num">
                RSI(14): <strong class="text-slate-100">{{ latestRsi() }}</strong> ·
                MACD: <strong class="text-slate-100">{{ latestMacd() }}</strong>
              </span>
            </div>
            @defer (on viewport) {
              <app-echart-panel data-testid="oscillator" [option]="oscillatorOption()" [height]="200" />
            } @placeholder {
              <div data-testid="oscillator" style="height: 200px" aria-busy="true"></div>
            } @error {
              <p role="status">Chart unavailable. Reload to try again.</p>
            }
          </div>

          <section #copilotRegion tabindex="-1" class="desk-copilot">
            <app-quant-copilot #copilot [pair]="selectedPair()" [timeframe]="timeframe()" />
          </section>
        </div>

        <!-- Right Market Microstructure Column -->
        <div class="xl:col-span-4 min-w-0 space-y-4">
          <!-- Order Book with Visual Depth Bars, Exchange Toggle & Wall Markers -->
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-sm font-semibold text-white">Order Book Depth</h2>
                <div class="flex items-center gap-1 text-[11px] font-mono-num" role="group" aria-label="Order book exchange">
                  @for (ex of bookExchanges; track ex) {
                    <button
                      type="button"
                      (click)="selectBookExchange(ex)"
                      [attr.aria-pressed]="bookExchange() === ex"
                      class="px-2 py-0.5 rounded capitalize transition-colors"
                      [ngClass]="
                        bookExchange() === ex
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200'
                      "
                    >
                      {{ ex }}
                    </button>
                  }
                </div>
                <button
                  type="button"
                  (click)="showDepthChart.set(!showDepthChart())"
                  class="text-[11px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono-num"
                >
                  {{ showDepthChart() ? 'Ladder' : 'Depth Curve' }}
                </button>
              </div>
              @if (orderBook(); as ob) {
                <span class="text-xs font-mono-num text-slate-400">
                  Spread {{ ob.spread_bps | number: '1.2-2' }} bps
                </span>
              }
            </div>

            @if (!orderBook()) {
              <div class="space-y-1.5 animate-pulse">
                @for (r of [1, 2, 3, 4, 5, 6]; track r) {
                  <div class="h-5 rounded bg-slate-800/70"></div>
                }
              </div>
            } @else if (showDepthChart()) {
              @defer (on viewport) {
                <app-echart-panel data-testid="depth" [option]="depthChartOption()" [height]="255" />
              } @placeholder {
                <div data-testid="depth" style="height: 255px" aria-busy="true"></div>
              } @error {
                <p role="status">Chart unavailable. Reload to try again.</p>
              }
            } @else if (orderBook(); as ob) {
              <div class="grid grid-cols-3 text-[11px] text-slate-400 pb-1 border-b border-slate-800 font-mono-num">
                <span>Price</span>
                <span class="text-right">Size</span>
                <span class="text-right">Cumul</span>
              </div>
              <div class="space-y-0.5 my-2">
                @for (ask of topAsks(); track ask.price) {
                  <div
                    class="relative overflow-hidden rounded px-1.5 py-0.5 grid grid-cols-3 text-xs font-mono-num text-rose-300"
                    [ngClass]="ask.is_wall ? 'ring-1 ring-amber-500/40 bg-rose-500/10' : ''"
                  >
                    <div
                      class="absolute inset-y-0 right-0 bg-rose-500/15 pointer-events-none"
                      [style.width.%]="depthPct(ask.total, maxAskTotal())"
                    ></div>
                    <span class="relative z-10 flex items-center gap-1">
                      {{ ask.price | number: '1.2-2' }}
                      @if (ask.is_wall) {
                        <span class="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 font-semibold">WALL</span>
                      }
                    </span>
                    <span class="relative z-10 text-right">{{ ask.amount | number: '1.4-4' }}</span>
                    <span class="relative z-10 text-right text-slate-300">{{ ask.total | number: '1.2-2' }}</span>
                  </div>
                }
              </div>
              <div class="py-1.5 text-center text-xs font-mono-num border-y border-slate-800 text-slate-100 bg-slate-900/80 rounded">
                Mid {{ ob.mid_price | number: '1.2-2' }} · {{ ob.exchange }} ({{ ob.data_source }})
              </div>
              <div class="space-y-0.5 mt-2">
                @for (bid of topBids(); track bid.price) {
                  <div
                    class="relative overflow-hidden rounded px-1.5 py-0.5 grid grid-cols-3 text-xs font-mono-num text-emerald-300"
                    [ngClass]="bid.is_wall ? 'ring-1 ring-amber-500/40 bg-emerald-500/10' : ''"
                  >
                    <div
                      class="absolute inset-y-0 right-0 bg-emerald-500/15 pointer-events-none"
                      [style.width.%]="depthPct(bid.total, maxBidTotal())"
                    ></div>
                    <span class="relative z-10 flex items-center gap-1">
                      {{ bid.price | number: '1.2-2' }}
                      @if (bid.is_wall) {
                        <span class="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 font-semibold">WALL</span>
                      }
                    </span>
                    <span class="relative z-10 text-right">{{ bid.amount | number: '1.4-4' }}</span>
                    <span class="relative z-10 text-right text-slate-300">{{ bid.total | number: '1.2-2' }}</span>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Recent Executed Orders (Tape) -->
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex items-center justify-between gap-2 mb-2">
              <h2 class="text-sm font-semibold text-white">Recent Executed Orders</h2>
              @if (recentTrades(); as rt) {
                <span class="text-[11px] font-mono-num text-slate-400">
                  {{ rt.data_source === 'live' ? rt.exchange : 'Estimated from historical candles' }} · Buy {{ rt.buy_volume_pct | number: '1.0-0' }}%
                </span>
              }
            </div>
            @if (!recentTrades()) {
              <div class="space-y-1.5 animate-pulse">
                <div class="h-3 rounded bg-slate-800/70"></div>
                <div class="h-5 rounded bg-slate-800/70"></div>
                <div class="h-5 rounded bg-slate-800/70"></div>
              </div>
            } @else if (recentTrades(); as rt) {
              <div class="h-1.5 w-full rounded-full bg-rose-500/40 overflow-hidden mb-2.5">
                <div class="h-full bg-emerald-400 transition-all" [style.width.%]="rt.buy_volume_pct"></div>
              </div>
              <div class="grid grid-cols-4 text-[10px] text-slate-400 pb-1 border-b border-slate-800 font-mono-num">
                <span>Side</span>
                <span class="text-right">Price</span>
                <span class="text-right">Size</span>
                <span class="text-right">Notional</span>
              </div>
              <div class="space-y-1 mt-1.5 max-h-[168px] overflow-y-auto pr-0.5">
                @for (t of rt.trades.slice(0, 8); track t.trade_id) {
                  <div class="grid grid-cols-4 text-[11px] font-mono-num items-center py-0.5">
                    <span
                      class="uppercase font-semibold"
                      [ngClass]="t.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'"
                    >
                      {{ t.side }}
                    </span>
                    <span class="text-right text-slate-200">{{ t.price | number: '1.2-2' }}</span>
                    <span class="text-right text-slate-300">{{ t.amount | number: '1.4-4' }}</span>
                    <span class="text-right text-slate-400">\${{ t.notional_usd | number: '1.0-0' }}</span>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Exchange Comparison -->
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex items-center justify-between mb-2">
              <h2 class="text-sm font-semibold text-white">Cross-Exchange Spread</h2>
              @if (comparison(); as cmp) {
                <span class="text-xs font-mono-num text-emerald-400">
                  @if (cmp.quotes.length > 1 && cmp.quotes.every(isLiveQuote)) {
                    Spread {{ cmp.arbitrage_spread_pct | number: '1.3-3' }}%
                  } @else { Reference only }
                </span>
              }
            </div>
            @if (!comparison()) {
              <div class="space-y-2 animate-pulse">
                <div class="h-12 rounded bg-slate-800/70"></div>
                <div class="h-12 rounded bg-slate-800/70"></div>
              </div>
            } @else if (comparison(); as cmp) {
              <div class="space-y-2">
                @for (q of cmp.quotes; track q.exchange) {
                  <div class="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#080d16] border border-slate-800/90">
                    <div>
                      <div class="font-semibold uppercase text-slate-100">{{ q.exchange }}</div>
                      <div class="text-[11px] text-slate-400 font-mono-num">
                        Spread {{ q.spread_bps | number: '1.2-2' }} bps · {{ q.data_source }}
                      </div>
                    </div>
                    <div class="text-right font-mono-num">
                      <div class="text-emerald-300">B {{ q.bid | number: '1.2-2' }}</div>
                      <div class="text-rose-300">A {{ q.ask | number: '1.2-2' }}</div>
                    </div>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Derivatives -->
          @if (derivatives(); as d) {
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-sm font-semibold text-white">Derivatives Telemetry</h2>
                <span class="text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono-num">
                  {{ d.data_source === 'live' ? 'Live' : 'Unavailable' }}
                </span>
              </div>
              @if (d.data_source === 'live') {
              <div class="grid grid-cols-2 gap-2 text-xs">
                <div class="p-2.5 rounded-lg bg-[#080d16] border border-slate-800/80">
                  <div class="text-slate-400">Funding Rate</div>
                  <div class="font-mono-num text-sm font-semibold text-emerald-300 mt-0.5">
                    {{ d.funding_rate_pct | number: '1.4-4' }}%
                  </div>
                </div>
                <div class="p-2.5 rounded-lg bg-[#080d16] border border-slate-800/80">
                  <div class="text-slate-400">Open Interest</div>
                  <div class="font-mono-num text-sm font-semibold text-slate-100 mt-0.5">
                    \${{ d.open_interest_usd / 1000000000 | number: '1.2-2' }}B
                  </div>
                </div>
              </div>
              <p class="mt-2 text-[11px] text-slate-400 leading-relaxed">{{ d.note }}</p>
              } @else {
                <p class="text-xs text-slate-400">Derivatives data unavailable for this source.</p>
              }
            </div>
          }

          <!-- Anomalies -->
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex items-center justify-between mb-2">
              <h2 class="text-sm font-semibold text-white">IsolationForest Anomalies</h2>
              <span class="text-[11px] font-mono-num text-slate-400">{{ anomalies().length }} events</span>
            </div>
            @if (anomalies().length === 0) {
              <p class="text-xs text-slate-400">No abnormal volume or volatility outliers in this window.</p>
            } @else {
              <div class="space-y-2 max-h-48 overflow-y-auto pr-1">
                @for (a of anomalies().slice(0, 4); track a.timestamp) {
                  <div class="p-2.5 rounded-lg bg-[#080d16] border border-slate-800 text-xs">
                    <div class="flex items-center justify-between">
                      <span
                        class="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                        [ngClass]="
                          a.severity === 'HIGH'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        "
                      >
                        {{ a.severity }}
                      </span>
                      <span class="font-mono-num text-slate-300">{{ a.close_price | number: '1.2-2' }}</span>
                    </div>
                    <div class="mt-1 text-slate-300">{{ a.reason }}</div>
                  </div>
                }
              </div>
            }
          </div>
        </div>
      </div>

      <!-- Multi-Market Confluence Scanner & Live Crypto News Feed -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <!-- Multi-Market Decision Scanner -->
        <div class="xl:col-span-7 rounded-xl border border-slate-800 bg-[#0e1520] p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 class="text-sm font-semibold text-white">Multi-Market Decision Scanner</h2>
                <p class="text-[11px] text-slate-400">
                  Cross-pair confluence over trend, RSI(14), MACD, book imbalance, arb spread &amp; anomalies
                </p>
              </div>
              @if (scanner(); as scan) {
                <span class="text-[11px] font-mono-num px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {{ scan.timeframe }} ({{ scan.data_source }})
                </span>
              }
            </div>

            @if (!scanner()) {
              <div class="space-y-2 animate-pulse">
                @for (r of [1, 2, 3, 4]; track r) {
                  <div class="h-11 rounded bg-slate-800/70"></div>
                }
              </div>
            } @else if (scanner(); as scan) {
              <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr class="text-[11px] text-slate-400 border-b border-slate-800 font-mono-num">
                      <th class="py-2 pr-3 font-medium">Pair &amp; Notes</th>
                      <th class="py-2 px-2 text-right font-medium">Price / 24h</th>
                      <th class="py-2 px-2 text-right font-medium">RSI / Book</th>
                      <th class="py-2 px-2 font-medium">Confluence</th>
                      <th class="py-2 pl-2 text-right font-medium">Signal</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800/70">
                    @for (row of scan.markets; track row.pair) {
                      <tr
                        (click)="selectPair(row.pair)"
                        class="cursor-pointer transition-colors hover:bg-slate-800/40"
                        [ngClass]="selectedPair() === row.pair ? 'bg-emerald-500/10' : ''"
                      >
                        <td class="py-2.5 pr-3">
                          <div class="font-semibold text-white">{{ row.pair }}</div>
                          <div class="text-[11px] text-slate-400 mt-0.5">{{ row.rationale }}</div>
                        </td>
                        <td class="py-2.5 px-2 text-right font-mono-num whitespace-nowrap">
                          <div class="text-slate-100">{{ row.last_price | number: '1.2-2' }}</div>
                          <div [ngClass]="row.change_24h_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'">
                            {{ row.change_24h_pct >= 0 ? '+' : '' }}{{ row.change_24h_pct | number: '1.2-2' }}%
                          </div>
                        </td>
                        <td class="py-2.5 px-2 text-right font-mono-num whitespace-nowrap">
                          <div class="text-slate-200">
                            RSI {{ row.rsi14 !== null ? (row.rsi14 | number: '1.1-1') : '—' }}
                          </div>
                          <div
                            class="text-[11px]"
                            [ngClass]="row.book_imbalance_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'"
                          >
                            Book {{ row.book_imbalance_pct >= 0 ? '+' : '' }}{{ row.book_imbalance_pct | number: '1.0-0' }}%
                          </div>
                        </td>
                        <td class="py-2.5 px-2 min-w-[110px]">
                          <div class="flex items-center justify-between text-[11px] font-mono-num mb-1">
                            <span class="text-slate-300">{{ row.trend_regime }}</span>
                            <span class="text-white font-semibold">{{ row.confluence_score }}/100</span>
                          </div>
                          <div class="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              class="h-full rounded-full"
                              [ngClass]="row.confluence_score >= 60 ? 'bg-emerald-400' : row.confluence_score <= 40 ? 'bg-rose-400' : 'bg-sky-400'"
                              [style.width.%]="row.confluence_score"
                            ></div>
                          </div>
                        </td>
                        <td class="py-2.5 pl-2 text-right whitespace-nowrap">
                          <span
                            class="inline-block px-2 py-0.5 rounded text-[10px] font-mono-num font-semibold"
                            [ngClass]="badgeClass(row.signal_badge)"
                          >
                            {{ formatBadgeLabel(row.signal_badge) }}
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>

          @if (scanner(); as scan) {
            <p class="text-[10px] text-slate-500 leading-relaxed border-t border-slate-800/70 pt-2">
              {{ scan.disclaimer }}
            </p>
          }
        </div>

        <!-- Real-Time Crypto News & Catalyst Feed -->
        <div class="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0e1520] p-4 flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold text-white">Crypto News &amp; Sentiment</h2>
              @if (newsFeed(); as nf) {
                <div class="flex flex-wrap items-center gap-2 mt-1 text-[11px] font-mono-num">
                  <span class="text-emerald-400">{{ nf.bullish_count }} Bullish</span>
                  <span class="text-rose-400">{{ nf.bearish_count }} Bearish</span>
                  <span class="text-slate-400">{{ nf.neutral_count }} Neutral ({{ nf.data_source }})</span>
                </div>
              }
            </div>

            <div class="flex items-center gap-1 text-[11px] font-mono-num">
              <button
                type="button"
                (click)="setNewsFilter('ALL')"
                class="px-2 py-1 rounded transition-colors"
                [ngClass]="
                  newsFilter() === 'ALL'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                "
              >
                All Crypto
              </button>
              <button
                type="button"
                (click)="setNewsFilter('SELECTED')"
                class="px-2 py-1 rounded transition-colors"
                [ngClass]="
                  newsFilter() === 'SELECTED'
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                "
              >
                {{ selectedBaseAsset() }} Only
              </button>
            </div>
          </div>

          @if (!newsFeed()) {
            <div class="space-y-2 animate-pulse">
              @for (r of [1, 2, 3, 4]; track r) {
                <div class="h-16 rounded bg-slate-800/70"></div>
              }
            </div>
          } @else if (newsFeed(); as nf) {
            <div class="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              @for (art of nf.articles; track art.url + art.title) {
                <a
                  [href]="art.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="block rounded-lg border border-slate-800/90 bg-[#080d16] hover:border-slate-700 p-2.5 transition-colors"
                >
                  <div class="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono-num">
                    <div class="flex items-center gap-1.5">
                      <span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">{{ art.source }}</span>
                      @for (asset of art.assets.slice(0, 3); track asset) {
                        <span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">{{ asset }}</span>
                      }
                    </div>
                    <div class="flex items-center gap-1.5">
                      <span
                        class="px-1.5 py-0.5 rounded font-semibold"
                        [ngClass]="
                          art.sentiment === 'BULLISH'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : art.sentiment === 'BEARISH'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-slate-800 text-slate-300'
                        "
                      >
                        {{ art.sentiment }}
                      </span>
                      <span class="text-slate-500">{{ formatEpochTime(art.published_at) }}</span>
                    </div>
                  </div>
                  <div class="mt-1.5 text-xs font-medium text-slate-100 leading-snug">{{ art.title }}</div>
                  @if (art.summary) {
                    <p class="mt-1 text-[11px] text-slate-400 line-clamp-2">{{ art.summary }}</p>
                  }
                </a>
              }
            </div>
          }
        </div>
      </div>
    </div>
  `,
})
export class TerminalPageComponent implements OnInit {
  readonly api = inject(CryptoApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly selectedPair = signal<string>('BTC/USDT');
  readonly timeframe = signal<string>('1h');
  readonly showSma = signal<boolean>(true);
  readonly showEma = signal<boolean>(true);
  readonly showBollinger = signal<boolean>(false);
  readonly oscillatorView = signal<'rsi' | 'macd'>('rsi');
  readonly showDepthChart = signal<boolean>(false);
  readonly bookExchanges: ReadonlyArray<'kraken' | 'binance'> = ['kraken', 'binance'];
  readonly bookExchange = signal<'kraken' | 'binance'>('kraken');
  readonly newsFilter = signal<'ALL' | 'SELECTED'>('ALL');
  readonly loading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly replayIndex = signal<number>(180);
  readonly autoReplaying = signal<boolean>(false);

  readonly markets = signal<MarketSummary[]>([]);
  readonly candles = signal<CandlePoint[]>([]);
  readonly exchangeLabel = signal<string>('kraken');
  readonly orderBook = signal<OrderBookResponse | null>(null);
  readonly recentTrades = signal<RecentTradesResponse | null>(null);
  readonly comparison = signal<ExchangeComparisonResponse | null>(null);
  readonly derivatives = signal<DerivativesMetric | null>(null);
  readonly anomalies = signal<AnomalyEvent[]>([]);
  readonly scanner = signal<MarketScannerResponse | null>(null);
  readonly newsFeed = signal<NewsFeedResponse | null>(null);
  readonly selectedBaseAsset = computed(() => this.selectedPair().split('/')[0] ?? 'BTC');

  private loadVersion = 0;
  private replayStepPending = false;
  private replayTimer: ReturnType<typeof setInterval> | null = null;
  private initialized = false;
  private fullReplayBuffer: CandlePoint[] = [];

  readonly chartPairs = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BTC/EUR'];
  readonly marketsLoading = signal(true);
  private marketLoadMode: string | null = null;
  readonly displayMarkets = computed(() => {
    if (this.api.mode() === 'replay') return this.markets();
    const live = this.api.liveTicks();
    return live.length > 0 ? live : this.markets();
  });

  readonly visibleCandles = computed(() => this.candles());
  readonly topAsks = computed(() => [...(this.orderBook()?.asks.slice(0, 6) ?? [])].reverse());
  readonly topBids = computed(() => this.orderBook()?.bids.slice(0, 6) ?? []);
  readonly maxAskTotal = computed(() => this.topAsks()[0]?.total ?? 1);
  readonly maxBidTotal = computed(() => this.topBids().at(-1)?.total ?? 1);

  readonly latestRsi = computed(() => {
    const last = this.candles().at(-1)?.rsi14;
    return last !== null && last !== undefined ? last.toFixed(2) : '—';
  });

  readonly latestMacd = computed(() => {
    const last = this.candles().at(-1)?.macd;
    return last !== null && last !== undefined ? last.toFixed(2) : '—';
  });

  readonly oscillatorOption = computed<echarts.EChartsOption>(() => {
    const rows = this.candles();
    const xData = rows.map((r) => new Date(r.time * 1000).toISOString().slice(11, 16));

    if (this.oscillatorView() === 'macd') {
      return {
        backgroundColor: 'transparent',
        tooltip: { trigger: 'axis' },
        grid: { left: 48, right: 20, top: 18, bottom: 24 },
        xAxis: { type: 'category', data: xData, axisLabel: { color: '#64748b', fontSize: 10 } },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: '#1e293b' } },
          axisLabel: { color: '#64748b', fontSize: 10 },
        },
        series: [
          {
            name: 'MACD',
            type: 'line',
            showSymbol: false,
            data: rows.map((r) => r.macd),
            lineStyle: { color: '#10b981', width: 2 },
          },
          {
            name: 'Signal',
            type: 'line',
            showSymbol: false,
            data: rows.map((r) => r.macd_signal),
            lineStyle: { color: '#f59e0b', width: 1.5 },
          },
        ],
      };
    }

    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 42, right: 20, top: 18, bottom: 24 },
      xAxis: { type: 'category', data: xData, axisLabel: { color: '#64748b', fontSize: 10 } },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        splitLine: { lineStyle: { color: '#1e293b' } },
        axisLabel: { color: '#64748b', fontSize: 10 },
      },
      series: [
        {
          name: 'RSI 14',
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: rows.map((r) => r.rsi14),
          lineStyle: { color: '#38bdf8', width: 2 },
        },
      ],
    };
  });

  readonly depthChartOption = computed<echarts.EChartsOption>(() => {
    const ob = this.orderBook();
    if (!ob) return {};
    const bidsSorted = [...ob.bids].sort((a, b) => a.price - b.price);
    const asksSorted = [...ob.asks].sort((a, b) => a.price - b.price);
    const prices = [...bidsSorted.map((b) => b.price.toFixed(2)), ...asksSorted.map((a) => a.price.toFixed(2))];
    const bidData = [...bidsSorted.map((b) => b.total), ...asksSorted.map(() => null)];
    const askData = [...bidsSorted.map(() => null), ...asksSorted.map((a) => a.total)];

    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 42, right: 16, top: 16, bottom: 24 },
      xAxis: { type: 'category', data: prices, axisLabel: { color: '#64748b', fontSize: 10 } },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#1e293b' } },
        axisLabel: { color: '#64748b', fontSize: 10 },
      },
      series: [
        {
          name: 'Bids',
          type: 'line',
          step: 'end',
          showSymbol: false,
          data: bidData,
          lineStyle: { color: '#10b981', width: 2 },
          areaStyle: { color: 'rgba(16, 185, 129, 0.22)' },
        },
        {
          name: 'Asks',
          type: 'line',
          step: 'start',
          showSymbol: false,
          data: askData,
          lineStyle: { color: '#f43f5e', width: 2 },
          areaStyle: { color: 'rgba(244, 63, 94, 0.22)' },
        },
      ],
    };
  });

  constructor() {
    effect(() => {
      this.api.mode();
      if (this.initialized) {
        untracked(() => {
          void this.loadAll();
        });
      }
    });

    this.destroyRef.onDestroy(() => {
      this.loadVersion++;
      this.stopAutoReplay();
    });
  }

  ngOnInit(): void {
    this.initialized = true;
    this.api.connectLiveStream();
    void this.loadAll();
  }

  readonly isLiveQuote = (quote: ExchangeComparisonResponse['quotes'][number]): boolean => quote.data_source === 'live';

  depthPct(total: number, maxTotal: number): number {
    if (!maxTotal || maxTotal <= 0) return 0;
    return Math.min(100, Math.max(4, (total / maxTotal) * 100));
  }

  selectPair(pair: string): void {
    this.selectedPair.set(pair);
    void this.loadAll();
  }

  selectTimeframe(tf: string): void {
    this.timeframe.set(tf);
    void this.loadAll();
  }

  selectBookExchange(exchange: 'kraken' | 'binance'): void {
    this.bookExchange.set(exchange);
    const pair = this.selectedPair();
    void Promise.allSettled([
      this.api.fetchOrderBook(pair, exchange, 12).then((ob) => this.orderBook.set(ob)),
      this.api.fetchRecentTrades(pair, exchange, 20).then((rt) => this.recentTrades.set(rt)),
    ]);
  }

  setNewsFilter(filter: 'ALL' | 'SELECTED'): void {
    this.newsFilter.set(filter);
    const asset = filter === 'SELECTED' ? this.selectedBaseAsset() : 'ALL';
    void this.api.fetchNews(asset, 10).then((nf) => this.newsFeed.set(nf));
  }

  badgeClass(badge: ScannerSignalBadge): string {
    switch (badge) {
      case 'STRONG_BUY_WATCH':
        return 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40';
      case 'ACCUMULATE_BIAS':
        return 'bg-sky-500/20 text-sky-300 border border-sky-500/30';
      case 'CAUTION_OVERBOUGHT':
        return 'bg-amber-500/20 text-amber-300 border border-amber-500/40';
      case 'BEARISH_PRESSURE':
        return 'bg-rose-500/20 text-rose-300 border border-rose-500/40';
      default:
        return 'bg-slate-800 text-slate-300';
    }
  }

  formatBadgeLabel(badge: ScannerSignalBadge): string {
    return badge.replaceAll('_', ' ');
  }

  formatEpochTime(epochSec: number): string {
    return `${new Date(epochSec * 1000).toISOString().slice(11, 16)} UTC`;
  }

  toggleAutoReplay(): void {
    if (this.autoReplaying()) {
      this.stopAutoReplay();
      return;
    }
    this.autoReplaying.set(true);
    this.replayTimer = setInterval(() => {
      void this.stepReplay();
    }, 1200);
  }

  private stopAutoReplay(): void {
    if (this.replayTimer) {
      clearInterval(this.replayTimer);
      this.replayTimer = null;
    }
    this.autoReplaying.set(false);
  }

  async stepReplay(): Promise<void> {
    if (this.api.mode() !== 'replay' || this.loading() || this.replayStepPending) return;
    this.replayStepPending = true;
    const version = this.loadVersion;
    try {
      const sessionId = `${this.selectedPair().replace('/', '_')}_${this.timeframe()}`;
      const step = await this.api.fetchReplayStep(sessionId, this.replayIndex());
      if (version !== this.loadVersion) return;
      const prefix = this.fullReplayBuffer.filter(candle => candle.time < step.candle.time);
      this.candles.set([...prefix.slice(-199), step.candle]);
      const nextIdx = step.index + 1;
      this.replayIndex.set(nextIdx >= step.total_bars ? 80 : nextIdx);
    } catch {
      if (version === this.loadVersion) this.stopAutoReplay();
    } finally {
      this.replayStepPending = false;
    }
  }

  readonly reviewAccessRequired = signal(false);

  explainChart(copilot: QuantCopilotComponent, region: HTMLElement): void {
    const candles = this.visibleCandles().slice(-20);
    const first = candles[0];
    const last = candles.at(-1);
    if (!first || !last) return;
    const period = [first, last].map(bar => new Date(bar.time * 1000).toISOString()).join(' to ');
    const high = Math.max(...candles.map(bar => bar.high));
    const low = Math.min(...candles.map(bar => bar.low));
    const question = `Explain these ${candles.length} chart candles for ${this.selectedPair()} ${this.timeframe()} ${this.exchangeLabel()}, ${period}. Open ${first.open}, close ${last.close}, high ${high}, low ${low}. Describe direction and range using these figures. Skip unrelated market data and trade recommendations.`;
    region.focus({ preventScroll: true });
    region.scrollIntoView({ block: 'start' });
    copilot.askPreset(question, false);
  }

  async loadAll(): Promise<void> {
    const version = ++this.loadVersion;
    const current = () => version === this.loadVersion;
    this.stopAutoReplay();
    this.replayIndex.set(180);
    this.loading.set(true);
    this.errorMessage.set(null);
    this.reviewAccessRequired.set(false);
    this.candles.set([]);
    this.fullReplayBuffer = [];
    const pair = this.selectedPair();
    const tf = this.timeframe();

    if (this.marketLoadMode !== this.api.mode()) {
      this.markets.set([]);
      this.marketLoadMode = this.api.mode();
    }
    this.marketsLoading.set(true);
    // Quotes are supplementary. Rendering candles never waits for the market strip.
    void this.api.fetchMarkets().then(markets => {
      if (current()) this.markets.set(markets);
    }).catch(() => undefined).finally(() => {
      if (current()) this.marketsLoading.set(false);
    });

    try {
      const cdl = await this.api.fetchCandles(pair, tf, this.api.mode() === 'replay' ? 300 : 200);
      if (!current()) return;
      this.fullReplayBuffer = cdl.candles;
      this.candles.set(this.api.mode() === 'replay' ? cdl.candles.slice(0, this.replayIndex()) : cdl.candles);
      this.exchangeLabel.set(`${cdl.exchange} (${cdl.data_source})`);
    } catch (err) {
      if (!current()) return;
      if (err instanceof HttpErrorResponse && err.status === 401 &&
          err.error?.error === 'review_access_required') {
        this.reviewAccessRequired.set(true);
        return;
      }
      this.errorMessage.set('Could not load chart data. Try again shortly.');
    } finally {
      if (current()) this.loading.set(false);
    }

    const exchange = this.bookExchange();
    const newsAsset = this.newsFilter() === 'SELECTED' ? this.selectedBaseAsset() : 'ALL';
    void Promise.allSettled([
      this.api.fetchOrderBook(pair, exchange, 12).then(ob => { if (current() && exchange === this.bookExchange()) this.orderBook.set(ob); }),
      this.api.fetchRecentTrades(pair, exchange, 20).then(rt => { if (current() && exchange === this.bookExchange()) this.recentTrades.set(rt); }),
      this.api.fetchExchangeComparison(pair).then(cmp => { if (current()) this.comparison.set(cmp); }),
      this.api.fetchDerivatives(pair).then(deriv => { if (current()) this.derivatives.set(deriv); }),
      this.api.fetchAnomalies(pair, tf).then(anom => { if (current()) this.anomalies.set(anom.anomalies); }),
      this.api.fetchScanner(tf).then(scan => { if (current()) this.scanner.set(scan); }),
      this.api.fetchNews(newsAsset, 10).then(nf => { if (current()) this.newsFeed.set(nf); }),
    ]);
  }
}
