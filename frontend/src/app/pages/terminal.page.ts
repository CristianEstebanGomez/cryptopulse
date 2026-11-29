import { DecimalPipe, NgClass } from '@angular/common';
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
  MarketSummary,
  OrderBookResponse,
} from '../core/models';
import { CandlestickChartComponent } from '../shared/candlestick-chart.component';
import { EchartPanelComponent } from '../shared/echart-panel.component';
import { QuantCopilotComponent } from '../shared/quant-copilot.component';

@Component({
  selector: 'app-terminal-page',
  standalone: true,
  imports: [DecimalPipe, NgClass, FormsModule, CandlestickChartComponent, EchartPanelComponent, QuantCopilotComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      @if (errorMessage(); as err) {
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
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        @if (loading() && displayMarkets().length === 0) {
          @for (s of [1, 2, 3, 4]; track s) {
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3.5 animate-pulse space-y-2.5">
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
              class="text-left rounded-xl border p-3.5 transition-colors duration-150"
              [ngClass]="
                selectedPair() === m.pair
                  ? 'bg-[#131c2b] border-emerald-500/60 shadow-[0_2px_14px_rgba(16,185,129,0.08)]'
                  : 'bg-[#0e1520] border-slate-800 hover:border-slate-700'
              "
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
                  {{ m.data_source }}
                </span>
              </div>
              <div class="mt-2 flex items-baseline justify-between">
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
        <div class="xl:col-span-8 space-y-4">
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="text-base font-semibold text-white">{{ selectedPair() }}</h1>
                <span class="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono-num">
                  {{ exchangeLabel() }}
                </span>
                <div class="flex items-center gap-1 ml-1" role="group" aria-label="Timeframe selector">
                  @for (tf of ['5m', '1h']; track tf) {
                    <button
                      type="button"
                      (click)="selectTimeframe(tf)"
                      class="px-2.5 py-1 text-xs rounded font-mono-num transition-colors"
                      [ngClass]="
                        timeframe() === tf
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-slate-800/70 text-slate-400 hover:text-slate-200'
                      "
                    >
                      {{ tf }}
                    </button>
                  }
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2.5 text-xs">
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
                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    (click)="toggleAutoReplay()"
                    class="px-2.5 py-1 rounded font-mono-num transition-colors"
                    [ngClass]="
                      autoReplaying()
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    "
                  >
                    {{ autoReplaying() ? 'Pause Replay' : 'Play Replay' }}
                  </button>
                  <button
                    type="button"
                    (click)="stepReplay()"
                    class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono-num transition-colors"
                  >
                    +1 Bar ({{ replayIndex() }})
                  </button>
                </div>
              </div>
            </div>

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
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-semibold text-slate-100">Momentum Oscillator</h2>
                <div class="flex items-center gap-1 text-[11px] font-mono-num">
                  <button
                    type="button"
                    (click)="oscillatorView.set('rsi')"
                    class="px-2 py-0.5 rounded"
                    [ngClass]="oscillatorView() === 'rsi' ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-800 text-slate-400'"
                  >
                    RSI (14)
                  </button>
                  <button
                    type="button"
                    (click)="oscillatorView.set('macd')"
                    class="px-2 py-0.5 rounded"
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
            <app-echart-panel [option]="oscillatorOption()" [height]="200" />
          </div>

          <app-quant-copilot [pair]="selectedPair()" [timeframe]="timeframe()" />
        </div>

        <!-- Right Market Microstructure Column -->
        <div class="xl:col-span-4 space-y-4">
          <!-- Order Book with Visual Depth Bars & Curve Toggle -->
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex items-center justify-between mb-3">
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-semibold text-white">Order Book Depth</h2>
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
              <app-echart-panel [option]="depthChartOption()" [height]="255" />
            } @else if (orderBook(); as ob) {
              <div class="grid grid-cols-3 text-[11px] text-slate-400 pb-1 border-b border-slate-800 font-mono-num">
                <span>Price</span>
                <span class="text-right">Size</span>
                <span class="text-right">Cumul</span>
              </div>
              <div class="space-y-0.5 my-2">
                @for (ask of topAsks(); track ask.price) {
                  <div class="relative overflow-hidden rounded px-1.5 py-0.5 grid grid-cols-3 text-xs font-mono-num text-rose-300">
                    <div
                      class="absolute inset-y-0 right-0 bg-rose-500/15 pointer-events-none"
                      [style.width.%]="depthPct(ask.total, maxAskTotal())"
                    ></div>
                    <span class="relative z-10">{{ ask.price | number: '1.2-2' }}</span>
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
                  <div class="relative overflow-hidden rounded px-1.5 py-0.5 grid grid-cols-3 text-xs font-mono-num text-emerald-300">
                    <div
                      class="absolute inset-y-0 right-0 bg-emerald-500/15 pointer-events-none"
                      [style.width.%]="depthPct(bid.total, maxBidTotal())"
                    ></div>
                    <span class="relative z-10">{{ bid.price | number: '1.2-2' }}</span>
                    <span class="relative z-10 text-right">{{ bid.amount | number: '1.4-4' }}</span>
                    <span class="relative z-10 text-right text-slate-300">{{ bid.total | number: '1.2-2' }}</span>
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
                  Arb {{ cmp.arbitrage_spread_pct | number: '1.3-3' }}%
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
                  {{ d.data_source }}
                </span>
              </div>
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
    </div>
  `,
})
export class TerminalPageComponent implements OnInit {
  private readonly api = inject(CryptoApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly selectedPair = signal<string>('BTC/USDT');
  readonly timeframe = signal<string>('1h');
  readonly showSma = signal<boolean>(true);
  readonly showEma = signal<boolean>(true);
  readonly showBollinger = signal<boolean>(false);
  readonly oscillatorView = signal<'rsi' | 'macd'>('rsi');
  readonly showDepthChart = signal<boolean>(false);
  readonly loading = signal<boolean>(true);
  readonly errorMessage = signal<string | null>(null);
  readonly replayIndex = signal<number>(180);
  readonly autoReplaying = signal<boolean>(false);

  readonly markets = signal<MarketSummary[]>([]);
  readonly candles = signal<CandlePoint[]>([]);
  readonly exchangeLabel = signal<string>('kraken');
  readonly orderBook = signal<OrderBookResponse | null>(null);
  readonly comparison = signal<ExchangeComparisonResponse | null>(null);
  readonly derivatives = signal<DerivativesMetric | null>(null);
  readonly anomalies = signal<AnomalyEvent[]>([]);

  private replayTimer: ReturnType<typeof setInterval> | null = null;
  private initialized = false;
  private fullReplayBuffer: CandlePoint[] = [];

  readonly displayMarkets = computed(() => {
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
      this.stopAutoReplay();
    });
  }

  ngOnInit(): void {
    this.initialized = true;
    this.api.connectLiveStream();
    void this.loadAll();
  }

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
    try {
      const sessionId = `${this.selectedPair().replace('/', '_')}_${this.timeframe()}`;
      const step = await this.api.fetchReplayStep(sessionId, this.replayIndex());
      const current = this.candles();
      const lastTime = current.at(-1)?.time ?? 0;

      // Keep timestamps strictly ascending if switching from live candles into historical replay
      if (step.candle.time <= lastTime) {
        if (this.fullReplayBuffer.length === 0) {
          const hist = await this.api.fetchCandles(this.selectedPair(), this.timeframe(), 200);
          this.fullReplayBuffer = hist.candles;
        }
        const sliceEnd = Math.min(this.fullReplayBuffer.length, Math.max(80, this.replayIndex()));
        const sliced = this.fullReplayBuffer.slice(0, sliceEnd);
        if (sliced.length > 0 && step.candle.time > sliced[sliced.length - 1].time) {
          this.candles.set([...sliced, step.candle]);
        } else {
          this.candles.set(sliced.length > 0 ? sliced : [step.candle]);
        }
      } else {
        this.candles.set([...current.slice(-199), step.candle]);
      }

      const nextIdx = step.index + 1;
      this.replayIndex.set(nextIdx >= step.total_bars ? 80 : nextIdx);
    } catch {
      this.stopAutoReplay();
    }
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.fullReplayBuffer = [];
    const pair = this.selectedPair();
    const tf = this.timeframe();

    try {
      const [mkts, cdl] = await Promise.all([
        this.api.fetchMarkets(),
        this.api.fetchCandles(pair, tf, 200),
      ]);
      this.markets.set(mkts);
      this.candles.set(cdl.candles);
      this.fullReplayBuffer = cdl.candles;
      this.exchangeLabel.set(`${cdl.exchange} (${cdl.data_source})`);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Unable to reach CryptoPulse market API');
    } finally {
      this.loading.set(false);
    }

    void Promise.allSettled([
      this.api.fetchOrderBook(pair, 'kraken', 12).then((ob) => this.orderBook.set(ob)),
      this.api.fetchExchangeComparison(pair).then((cmp) => this.comparison.set(cmp)),
      this.api.fetchDerivatives(pair).then((deriv) => this.derivatives.set(deriv)),
      this.api.fetchAnomalies(pair, tf).then((anom) => this.anomalies.set(anom.anomalies)),
    ]);
  }
}
