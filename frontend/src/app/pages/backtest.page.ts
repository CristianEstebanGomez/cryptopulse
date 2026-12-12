import { HttpErrorResponse } from '@angular/common/http';
import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import * as echarts from 'echarts';
import { CryptoApiService } from '../core/crypto-api.service';
import {
  BacktestRequest,
  BacktestResponse,
  BacktestRunSummary,
  SweepCandidate,
  SweepResponse,
} from '../core/models';
import { EchartPanelComponent } from '../shared/echart-panel.component';

@Component({
  selector: 'app-backtest-page',
  standalone: true,
  imports: [DecimalPipe, NgClass, ReactiveFormsModule, EchartPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
      <!-- Strategy Config Panel -->
      <form
        [formGroup]="form"
        (ngSubmit)="execute()"
        class="xl:col-span-4 rounded-xl border border-slate-800 bg-[#0e1520] p-4 space-y-4"
      >
        <div>
          <h1 class="text-base font-semibold text-white">Strategy Backtest Workbench</h1>
          <p class="text-xs text-slate-400 mt-1">
            Vectorized execution via <span class="font-mono-num text-slate-300">backtesting.py</span> FractionalBacktest + TA
          </p>
        </div>

        <!-- Strategy Presets -->
        <div class="flex flex-wrap gap-1.5 text-[11px]">
          <button
            type="button"
            (click)="applyPreset('sma_cross', 10, 30)"
            class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            SMA 10/30
          </button>
          <button
            type="button"
            (click)="applyPreset('sma_cross', 20, 50)"
            class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            SMA 20/50
          </button>
          <button
            type="button"
            (click)="applyPreset('rsi_mean_reversion', 14, 30)"
            class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            RSI Reversal
          </button>
          <button
            type="button"
            (click)="applyPreset('bollinger_breakout', 20, 40)"
            class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            Bollinger Breakout
          </button>
          <button
            type="button"
            [disabled]="sweeping() || running()"
            (click)="runSweep()"
            class="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-semibold disabled:opacity-50"
          >
            {{ sweeping() ? 'Sweeping 8 Configs...' : 'AI Parameter Sweep (8)' }}
          </button>
        </div>

        <div class="space-y-3 text-xs">
          <div>
            <label for="bt-pair" class="block text-slate-400 mb-1">Pair</label>
            <select
              id="bt-pair"
              formControlName="pair"
              class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100"
            >
              <option value="BTC/USDT">BTC/USDT</option>
              <option value="ETH/USDT">ETH/USDT</option>
              <option value="SOL/USDT">SOL/USDT</option>
              <option value="BTC/EUR">BTC/EUR</option>
            </select>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="bt-tf" class="block text-slate-400 mb-1">Timeframe</label>
              <select
                id="bt-tf"
                formControlName="timeframe"
                class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100"
              >
                <option value="1h">1h</option>
                <option value="5m">5m</option>
              </select>
            </div>
            <div>
              <label for="bt-strat" class="block text-slate-400 mb-1">Strategy</label>
              <select
                id="bt-strat"
                formControlName="strategy"
                class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100"
              >
                <option value="sma_cross">SMA Crossover</option>
                <option value="rsi_mean_reversion">RSI Mean Reversion</option>
                <option value="bollinger_breakout">Bollinger Breakout</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="bt-cash" class="block text-slate-400 mb-1">Initial Cash ($)</label>
              <input
                id="bt-cash"
                type="number"
                formControlName="initialCash"
                class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100 font-mono-num"
              />
            </div>
            <div>
              <label for="bt-comm" class="block text-slate-400 mb-1">Commission (bps)</label>
              <input
                id="bt-comm"
                type="number"
                formControlName="commissionBps"
                class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100 font-mono-num"
              />
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="bt-fast" class="block text-slate-400 mb-1">Fast Window</label>
              <input
                id="bt-fast"
                type="number"
                formControlName="fastWindow"
                class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100 font-mono-num"
              />
            </div>
            <div>
              <label for="bt-slow" class="block text-slate-400 mb-1">Slow Window</label>
              <input
                id="bt-slow"
                type="number"
                formControlName="slowWindow"
                class="w-full rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100 font-mono-num"
              />
            </div>
          </div>

          @if (windowError()) {
            <p class="text-[11px] text-rose-400">{{ windowError() }}</p>
          }

          @if (errorMessage(); as err) {
            <div class="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
              {{ err }}
            </div>
          }

          <button
            type="submit"
            [disabled]="running() || form.invalid || !!windowError()"
            class="w-full py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold transition-colors"
          >
            {{ running() ? 'Running backtest…' : 'Run Backtest' }}
          </button>
          <p class="text-xs text-slate-400">Run on recorded candles. Reviewer access is required to save runs.</p>
          <button type="button" class="min-h-10 rounded border border-slate-700 px-3 text-xs text-slate-200"
            [disabled]="running() || form.invalid || !!windowError()" (click)="execute(true)">Run and save</button>
          @if (reviewAccessRequired()) {
            <a href="/_preview/login" class="block text-xs underline text-sky-300">Sign in as reviewer to save</a>
          }
        </div>

        @if (history().length > 0) {
          <div class="pt-3 border-t border-slate-800">
            <h2 class="text-xs font-semibold uppercase text-slate-400 mb-2">Recent Persisted Runs</h2>
            <div class="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              @for (h of history(); track h.id) {
                <div class="flex items-center justify-between text-xs p-2 rounded bg-[#080d16] border border-slate-800/80">
                  <div>
                    <div class="font-medium text-slate-200">{{ h.pair }} · {{ h.strategy }}</div>
                    <div class="text-[11px] text-slate-400 font-mono-num">{{ h.tradeCount }} trades</div>
                  </div>
                  <span
                    class="font-mono-num font-semibold"
                    [ngClass]="h.totalReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'"
                  >
                    {{ h.totalReturnPct >= 0 ? '+' : '' }}{{ h.totalReturnPct | number: '1.2-2' }}%
                  </span>
                </div>
              }
            </div>
          </div>
        }
      </form>

      <!-- Results Column -->
      <div class="xl:col-span-8 space-y-4">
        @if (running() && !result()) {
          <div class="space-y-4 animate-pulse">
            <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              @for (k of [1, 2, 3, 4, 5, 6]; track k) {
                <div class="h-16 rounded-xl bg-[#0e1520] border border-slate-800"></div>
              }
            </div>
            <div class="h-[320px] rounded-xl bg-[#0e1520] border border-slate-800"></div>
          </div>
        } @else if (result(); as r) {
          <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3">
              <div class="text-[11px] text-slate-400">Final Equity</div>
              <div class="text-base font-semibold font-mono-num text-white mt-1">
                \${{ r.final_equity | number: '1.2-2' }}
              </div>
            </div>
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3">
              <div class="text-[11px] text-slate-400">Strategy Return</div>
              <div
                class="text-base font-semibold font-mono-num mt-1"
                [ngClass]="r.total_return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'"
              >
                {{ r.total_return_pct | number: '1.2-2' }}%
              </div>
            </div>
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3">
              <div class="text-[11px] text-slate-400">Buy &amp; Hold</div>
              <div class="text-base font-semibold font-mono-num text-slate-200 mt-1">
                {{ r.buy_hold_return_pct | number: '1.2-2' }}%
              </div>
            </div>
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3">
              <div class="text-[11px] text-slate-400">Sharpe Ratio</div>
              <div class="text-base font-semibold font-mono-num text-sky-300 mt-1">
                {{ r.sharpe_ratio | number: '1.2-2' }}
              </div>
            </div>
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3">
              <div class="text-[11px] text-slate-400">Max Drawdown</div>
              <div class="text-base font-semibold font-mono-num text-rose-400 mt-1">
                {{ r.max_drawdown_pct | number: '1.2-2' }}%
              </div>
            </div>
            <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-3">
              <div class="text-[11px] text-slate-400">Win Rate</div>
              <div class="text-base font-semibold font-mono-num text-amber-300 mt-1">
                {{ r.win_rate_pct | number: '1.1-1' }}% ({{ r.trade_count }})
              </div>
            </div>
          </div>

          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="flex items-center justify-between mb-2">
              <h2 class="text-sm font-semibold text-white">Equity Curve &amp; Drawdown</h2>
              <span class="text-xs font-mono-num text-slate-400">
                {{ r.candle_count }} bars · {{ r.data_source }}
              </span>
            </div>
            <app-echart-panel [option]="equityOption()" [height]="290" />
          </div>

          @if (sweepResult(); as sw) {
            <div class="rounded-xl border border-sky-500/30 bg-[#0e1520] p-4 overflow-x-auto space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="text-sm font-semibold text-white">Deterministic Parameter Sweep</h2>
                  <p class="text-[11px] text-slate-400">
                    Ranked {{ sw.evaluated_configs }} configs for {{ sw.pair }} ({{ sw.timeframe }}, {{ sw.data_source }}) by Sharpe &amp; return
                  </p>
                </div>
              </div>
              <table class="w-full text-xs font-mono-num text-left">
                <thead class="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th class="py-1.5">Strategy</th>
                    <th class="py-1.5">Params</th>
                    <th class="py-1.5 text-right">Sharpe</th>
                    <th class="py-1.5 text-right">Return</th>
                    <th class="py-1.5 text-right">Max DD</th>
                    <th class="py-1.5 text-right">Trades</th>
                    <th class="py-1.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of sw.candidates; track $index) {
                    <tr class="border-b border-slate-800/60 text-slate-200">
                      <td class="py-1.5 font-semibold">
                        {{ c.strategy }}
                        @if (c.overfit_warning) {
                          <span class="ml-1 text-[10px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300">
                            low-sample
                          </span>
                        }
                      </td>
                      <td class="py-1.5 text-slate-400">{{ c.fast_window }}/{{ c.slow_window }}</td>
                      <td class="py-1.5 text-right text-sky-300">{{ c.sharpe_ratio | number: '1.2-2' }}</td>
                      <td
                        class="py-1.5 text-right"
                        [ngClass]="c.total_return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'"
                      >
                        {{ c.total_return_pct >= 0 ? '+' : '' }}{{ c.total_return_pct | number: '1.2-2' }}%
                      </td>
                      <td class="py-1.5 text-right text-rose-400">{{ c.max_drawdown_pct | number: '1.2-2' }}%</td>
                      <td class="py-1.5 text-right">{{ c.trade_count }}</td>
                      <td class="py-1.5 text-right">
                        <button
                          type="button"
                          (click)="applySweepCandidate(c)"
                          class="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300"
                        >
                          Apply
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4 overflow-x-auto">
            <h2 class="text-sm font-semibold text-white mb-3">Executed Trades ({{ r.trades.length }})</h2>
            @if (r.trades.length === 0) {
              <p class="text-xs text-slate-400 py-4">
                No completed trades triggered for these parameters. Try adjusting Fast/Slow windows or switching timeframe.
              </p>
            } @else {
              <table class="w-full text-xs font-mono-num text-left">
                <thead class="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th class="py-2">Size</th>
                    <th class="py-2">Entry</th>
                    <th class="py-2">Exit</th>
                    <th class="py-2 text-right">PnL ($)</th>
                    <th class="py-2 text-right">Return %</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of r.trades; track t.entry_time) {
                    <tr class="border-b border-slate-800/60 text-slate-200">
                      <td class="py-2">{{ t.size | number: '1.4-4' }}</td>
                      <td class="py-2">{{ t.entry_price | number: '1.2-2' }}</td>
                      <td class="py-2">{{ t.exit_price | number: '1.2-2' }}</td>
                      <td class="py-2 text-right" [ngClass]="t.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'">
                        {{ t.pnl | number: '1.2-2' }}
                      </td>
                      <td class="py-2 text-right" [ngClass]="t.return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'">
                        {{ t.return_pct | number: '1.2-2' }}%
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        }
      </div>
    </div>
  `,
})
export class BacktestPageComponent implements OnInit {
  private readonly api = inject(CryptoApiService);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);

  readonly form = this.fb.nonNullable.group({
    pair: ['BTC/USDT', Validators.required],
    timeframe: ['1h', Validators.required],
    strategy: ['sma_cross' as BacktestRequest['strategy'], Validators.required],
    initialCash: [10000, [Validators.required, Validators.min(100), Validators.max(10_000_000)]],
    commissionBps: [10, [Validators.required, Validators.min(0), Validators.max(200)]],
    fastWindow: [10, [Validators.required, Validators.min(2), Validators.max(100)]],
    slowWindow: [30, [Validators.required, Validators.min(5), Validators.max(250)]],
    rsiOversold: [30],
    rsiOverbought: [70],
  });

  readonly running = signal<boolean>(false);
  readonly sweeping = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly result = signal<BacktestResponse | null>(null);
  readonly sweepResult = signal<SweepResponse | null>(null);
  readonly history = signal<BacktestRunSummary[]>([]);

  windowError(): string | null {
    const fast = Number(this.form.controls.fastWindow.value);
    const slow = Number(this.form.controls.slowWindow.value);
    if (fast >= slow) {
      return 'Fast Window must be smaller than Slow Window.';
    }
    return null;
  }

  readonly equityOption = computed<echarts.EChartsOption>(() => {
    const r = this.result();
    if (!r) return {};
    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 55, right: 55, top: 20, bottom: 26 },
      xAxis: {
        type: 'category',
        data: r.equity_curve.map((e) => new Date(e.time * 1000).toISOString().slice(5, 16).replace('T', ' ')),
        axisLabel: { color: '#64748b', fontSize: 10 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'Equity ($)',
          splitLine: { lineStyle: { color: '#1e293b' } },
          axisLabel: { color: '#94a3b8', fontSize: 10 },
        },
        {
          type: 'value',
          name: 'DD (%)',
          inverse: true,
          splitLine: { show: false },
          axisLabel: { color: '#f43f5e', fontSize: 10 },
        },
      ],
      series: [
        {
          name: 'Equity',
          type: 'line',
          showSymbol: false,
          smooth: true,
          data: r.equity_curve.map((e) => e.equity),
          lineStyle: { color: '#10b981', width: 2 },
        },
        {
          name: 'Drawdown %',
          type: 'line',
          yAxisIndex: 1,
          showSymbol: false,
          data: r.equity_curve.map((e) => e.drawdown_pct),
          lineStyle: { color: '#f43f5e', width: 1 },
          areaStyle: { color: 'rgba(244, 63, 94, 0.14)' },
        },
      ],
    };
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const pair = qp.get('pair');
    const timeframe = qp.get('timeframe');
    const strategy = qp.get('strategy') as BacktestRequest['strategy'] | null;
    const fastWindow = Number(qp.get('fastWindow'));
    const slowWindow = Number(qp.get('slowWindow'));
    const rsiOversold = Number(qp.get('rsiOversold'));
    const rsiOverbought = Number(qp.get('rsiOverbought'));

    if (pair || timeframe || strategy) {
      this.form.patchValue({
        ...(pair ? { pair } : {}),
        ...(timeframe ? { timeframe } : {}),
        ...(strategy ? { strategy } : {}),
        ...(!Number.isNaN(fastWindow) && fastWindow > 0 ? { fastWindow } : {}),
        ...(!Number.isNaN(slowWindow) && slowWindow > 0 ? { slowWindow } : {}),
        ...(!Number.isNaN(rsiOversold) && rsiOversold > 0 ? { rsiOversold } : {}),
        ...(!Number.isNaN(rsiOverbought) && rsiOverbought > 0 ? { rsiOverbought } : {}),
      });
    }
    void this.execute();
  }

  applyPreset(strategy: BacktestRequest['strategy'], fastWindow: number, slowWindow: number): void {
    this.form.patchValue({ strategy, fastWindow, slowWindow });
    void this.execute();
  }

  applySweepCandidate(c: SweepCandidate): void {
    this.form.patchValue({
      strategy: c.strategy,
      fastWindow: c.fast_window,
      slowWindow: c.slow_window,
      rsiOversold: c.rsi_oversold,
      rsiOverbought: c.rsi_overbought,
    });
    void this.execute();
  }

  async runSweep(): Promise<void> {
    this.sweeping.set(true);
    this.errorMessage.set(null);
    try {
      const val = this.form.getRawValue();
      const sw = await this.api.runBacktestSweep({
        pair: val.pair,
        timeframe: val.timeframe,
        initialCash: val.initialCash,
        commissionBps: val.commissionBps,
        strategyFilter: 'all',
      });
      this.sweepResult.set(sw);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Parameter sweep failed');
    } finally {
      this.sweeping.set(false);
    }
  }

  readonly reviewAccessRequired = signal(false);

  async execute(save = false): Promise<void> {
    if (this.form.invalid || this.windowError()) {
      return;
    }
    this.running.set(true);
    this.errorMessage.set(null);
    try {
      const val = this.form.getRawValue();
      this.reviewAccessRequired.set(false);
      const request = { ...val, mode: this.api.mode() };
      const res = save ? await this.api.runBacktest(request) : await this.api.previewBacktest(request);
      this.result.set(res);
      if (save) this.history.set(await this.api.fetchBacktestHistory());
    } catch (err) {
      if (save && err instanceof HttpErrorResponse && err.status === 401 &&
          err.error?.error === 'review_access_required') {
        this.reviewAccessRequired.set(true);
      } else {
        this.errorMessage.set(err instanceof Error ? err.message : 'Backtest execution failed');
      }
    } finally {
      this.running.set(false);
    }
  }
}
