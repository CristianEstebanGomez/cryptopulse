import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { CryptoApiService } from '../core/crypto-api.service';
import {
  CopilotAnalyzeResponse,
  CopilotStatusResponse,
  RecommendedBacktest,
} from '../core/models';

const PROMPT_PRESETS: ReadonlyArray<{ label: string; question: string }> = [
  {
    label: 'Regime & Strategy',
    question: 'Analyze trend alignment, RSI/MACD momentum, and recommend the best backtest configuration.',
  },
  {
    label: 'Order Book & Spread',
    question: 'Assess top-of-book bid/ask depth imbalance and Kraken vs Binance arbitrage spread.',
  },
  {
    label: 'Anomaly Risk',
    question: 'Evaluate recent IsolationForest anomalies, funding rate risk, and short-term volatility.',
  },
  {
    label: 'Compare Markets',
    question:
      'Compare BTC/USDT, ETH/USDT, SOL/USDT, and BTC/EUR across trend, order flow, and news catalysts to rank top setups.',
  },
];

@Component({
  selector: 'app-quant-copilot',
  standalone: true,
  imports: [DecimalPipe, NgClass, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-semibold text-white">AI Quant Copilot</h2>
            <span class="text-[11px] font-mono-num px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
              OpenRouter :free + BYOK
            </span>
          </div>
          <p class="text-[11px] text-slate-400 mt-0.5">
            Tool-calling synthesis over Python quant indicators, live RSS news, multi-market scanner &amp; sweep
          </p>
        </div>

        <button
          type="button"
          (click)="showSettings.set(!showSettings())"
          class="px-2.5 py-1 text-xs rounded-lg border font-mono-num transition-colors"
          [ngClass]="
            api.openRouterByokKey().trim()
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300'
          "
        >
          {{ api.openRouterByokKey().trim() ? 'BYOK Key Active' : 'Router & BYOK Settings' }}
        </button>
      </div>

      @if (showSettings()) {
        <div class="rounded-lg border border-slate-800 bg-[#080d16] p-3 space-y-2.5 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-slate-300 font-medium">
              OpenRouter Model Pool
              @if (status(); as st) {
                <span class="text-[11px] text-slate-400 font-mono-num ml-1">
                  · Demo quota: {{ st.demo_remaining_today }}/{{ st.demo_daily_limit }} today
                </span>
              }
            </span>
            <span class="text-[11px] font-mono-num text-emerald-300">
              {{ status()?.openrouter_server_configured ? 'Server :free Key Ready' : 'Zero-Key Quant Mode + BYOK Ready' }}
            </span>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div>
              <label for="copilot-model" class="block text-[11px] text-slate-400 mb-1">Model Preset</label>
              <select
                id="copilot-model"
                [value]="api.selectedCopilotModel()"
                (change)="onModelChange($event)"
                class="w-full rounded bg-[#0e1520] border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono-num"
              >
                @for (m of modelOptions(); track m) {
                  <option [value]="m">{{ m }}</option>
                }
              </select>
            </div>
            <div>
              <label for="copilot-byok" class="block text-[11px] text-slate-400 mb-1">
                Optional OpenRouter BYOK Key (in-memory only)
              </label>
              <div class="flex gap-1.5">
                <input
                  id="copilot-byok"
                  type="password"
                  [value]="api.openRouterByokKey()"
                  (input)="onByokInput($event)"
                  placeholder="sk-or-v1-... (never persisted)"
                  class="flex-1 rounded bg-[#0e1520] border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono-num"
                />
                @if (api.openRouterByokKey()) {
                  <button
                    type="button"
                    (click)="api.openRouterByokKey.set('')"
                    class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    Clear
                  </button>
                }
              </div>
            </div>
          </div>

          @if (status(); as st) {
            <p class="text-[11px] text-slate-400 leading-relaxed">{{ st.privacy_notice }}</p>
          }
        </div>
      }

      <!-- Quick Prompt Chips -->
      <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
        @for (p of presets; track p.label) {
          <button
            type="button"
            (click)="askPreset(p.question)"
            [disabled]="analyzing()"
            class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 transition-colors"
          >
            {{ p.label }}
          </button>
        }
      </div>

      <!-- Prompt Form -->
      <form [formGroup]="form" (ngSubmit)="analyze()" class="flex flex-col sm:flex-row gap-2 text-xs">
        <input
          type="text"
          aria-label="Copilot prompt"
          formControlName="question"
          placeholder="Ask about price regime, liquidity imbalance, anomalies, or best backtest parameters..."
          class="flex-1 rounded-lg bg-[#080d16] border border-slate-700 px-3 py-2 text-slate-100"
        />
        <label class="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#080d16] border border-slate-800 text-slate-300 shrink-0">
          <input type="checkbox" formControlName="includeSweep" />
          <span>8-Config Sweep</span>
        </label>
        <button
          type="submit"
          [disabled]="analyzing() || form.invalid"
          class="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold shrink-0 transition-colors"
        >
          {{ analyzing() ? 'Analyzing...' : 'Analyze Setup' }}
        </button>
      </form>

      @if (errorMessage(); as err) {
        <div class="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
          {{ err }}
        </div>
      }

      @if (analyzing() && !result()) {
        <div class="rounded-lg border border-slate-800 bg-[#080d16] p-3 animate-pulse space-y-2">
          <div class="h-4 w-2/3 rounded bg-slate-800"></div>
          <div class="h-3 w-full rounded bg-slate-800/80"></div>
          <div class="h-3 w-5/6 rounded bg-slate-800/80"></div>
        </div>
      } @else if (result(); as res) {
        <div class="rounded-lg border border-slate-800 bg-[#080d16] p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-num">
              <span
                class="px-2 py-0.5 rounded font-semibold uppercase"
                [ngClass]="providerBadgeClass(res.provider_mode)"
              >
                {{ res.provider_mode }}
              </span>
              <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-300">{{ res.model }}</span>
              @if (res.cached) {
                <span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">CACHED</span>
              }
              <span class="px-2 py-0.5 rounded font-semibold uppercase" [ngClass]="biasBadgeClass(res.bias)">
                {{ res.bias }} · {{ res.confidence_pct }}%
              </span>
            </div>
            <span class="text-[11px] text-slate-400 font-mono-num">
              {{ res.pair }} · {{ res.timeframe }} ({{ res.data_source }})
            </span>
          </div>

          @if (res.fallback_reason) {
            <div class="text-[11px] px-2.5 py-1.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-200">
              {{ res.fallback_reason }}
            </div>
          }

          <div>
            <h3 class="text-sm font-semibold text-white">{{ res.headline }}</h3>
            <p class="mt-1 text-xs text-slate-300 leading-relaxed">{{ res.summary }}</p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div class="rounded-lg border border-slate-800/90 bg-[#0b111b] p-2.5">
              <div class="text-[11px] font-semibold uppercase text-emerald-300 mb-1.5">Key Signals</div>
              <ul class="space-y-1 text-slate-300 list-disc pl-4">
                @for (s of res.key_signals; track s) {
                  <li>{{ s }}</li>
                }
              </ul>
            </div>
            <div class="rounded-lg border border-slate-800/90 bg-[#0b111b] p-2.5">
              <div class="text-[11px] font-semibold uppercase text-amber-300 mb-1.5">Risks &amp; Discipline</div>
              <ul class="space-y-1 text-slate-300 list-disc pl-4">
                @for (r of res.risks; track r) {
                  <li>{{ r }}</li>
                }
              </ul>
            </div>
          </div>

          @if (res.recommended_backtest; as rec) {
            <div class="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 flex flex-wrap items-center justify-between gap-3">
              <div class="text-xs">
                <div class="font-semibold text-emerald-300 font-mono-num">
                  Suggested Backtest: {{ rec.strategy }} ({{ rec.fast_window }}/{{ rec.slow_window }})
                </div>
                <div class="text-[11px] text-slate-300 mt-0.5">{{ rec.rationale }}</div>
              </div>
              <button
                type="button"
                (click)="applyInBacktestLab(rec)"
                class="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold shrink-0 transition-colors"
              >
                Load in Backtest Lab
              </button>
            </div>
          }

          @if (res.sweep_leaderboard.length > 0) {
            <div class="text-[11px] font-mono-num text-slate-400 flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/80">
              <span>Top Sweep:</span>
              @for (c of res.sweep_leaderboard.slice(0, 3); track $index) {
                <span class="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                  {{ c.strategy }} ({{ c.fast_window }}/{{ c.slow_window }}):
                  <strong [ngClass]="c.total_return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'">
                    {{ c.total_return_pct >= 0 ? '+' : '' }}{{ c.total_return_pct | number: '1.2-2' }}%
                  </strong>
                  · Sharpe {{ c.sharpe_ratio | number: '1.2-2' }}
                </span>
              }
            </div>
          }

          <div class="text-[10px] font-mono-num text-slate-500">
            Tools invoked: {{ res.tools_used.join(', ') }} · Analytical tool only, not financial advice.
          </div>
        </div>
      }
    </div>
  `,
})
export class QuantCopilotComponent implements OnInit {
  readonly pair = input.required<string>();
  readonly timeframe = input.required<string>();

  readonly api = inject(CryptoApiService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  readonly presets = PROMPT_PRESETS;
  readonly showSettings = signal<boolean>(false);
  readonly analyzing = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly status = signal<CopilotStatusResponse | null>(null);
  readonly result = signal<CopilotAnalyzeResponse | null>(null);

  readonly form = this.fb.nonNullable.group({
    question: [PROMPT_PRESETS[0].question, [Validators.required, Validators.minLength(3), Validators.maxLength(600)]],
    includeSweep: [true],
  });

  ngOnInit(): void {
    void this.loadStatus();
  }

  modelOptions(): string[] {
    return this.status()?.free_model_presets ?? [
      'openrouter/free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'deepseek/deepseek-r1-0528:free',
      'google/gemma-3-27b-it:free',
    ];
  }

  onModelChange(evt: Event): void {
    const val = (evt.target as HTMLSelectElement).value;
    this.api.selectedCopilotModel.set(val);
  }

  onByokInput(evt: Event): void {
    const val = (evt.target as HTMLInputElement).value;
    this.api.openRouterByokKey.set(val);
  }

  askPreset(question: string, includeSweep?: boolean): void {
    this.form.patchValue({ question });
    void this.analyze(includeSweep);
  }

  async loadStatus(): Promise<void> {
    try {
      this.status.set(await this.api.fetchCopilotStatus());
    } catch {
      // Optional status metadata; analysis handles offline gracefully
    }
  }

  async analyze(includeSweep = this.form.controls.includeSweep.value): Promise<void> {
    if (this.form.invalid) return;
    this.analyzing.set(true);
    this.errorMessage.set(null);
    const val = this.form.getRawValue();
    try {
      const res = await this.api.analyzeWithCopilot({
        pair: this.pair(),
        timeframe: this.timeframe(),
        mode: this.api.mode(),
        question: val.question,
        includeSweep,
        model: this.api.selectedCopilotModel(),
      });
      this.result.set(res);
      await this.loadStatus();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Unable to run Quant Copilot');
    } finally {
      this.analyzing.set(false);
    }
  }

  applyInBacktestLab(rec: RecommendedBacktest): void {
    void this.router.navigate(['/backtest'], {
      queryParams: {
        pair: rec.pair,
        timeframe: rec.timeframe,
        strategy: rec.strategy,
        fastWindow: rec.fast_window,
        slowWindow: rec.slow_window,
        rsiOversold: rec.rsi_oversold,
        rsiOverbought: rec.rsi_overbought,
      },
    });
  }

  providerBadgeClass(mode: CopilotAnalyzeResponse['provider_mode']): string {
    if (mode === 'openrouter-byok') return 'bg-emerald-500/20 text-emerald-300';
    if (mode === 'openrouter-server') return 'bg-sky-500/20 text-sky-300';
    return 'bg-slate-800 text-slate-200';
  }

  biasBadgeClass(bias: CopilotAnalyzeResponse['bias']): string {
    if (bias === 'bullish') return 'bg-emerald-500/20 text-emerald-300';
    if (bias === 'bearish') return 'bg-rose-500/20 text-rose-300';
    if (bias === 'high-volatility') return 'bg-amber-500/20 text-amber-300';
    return 'bg-sky-500/15 text-sky-300';
  }
}
