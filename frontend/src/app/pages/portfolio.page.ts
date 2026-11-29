import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CryptoApiService } from '../core/crypto-api.service';
import {
  AlertDeliveryView,
  AlertWebhookView,
  PortfolioView,
  PriceAlertView,
} from '../core/models';

@Component({
  selector: 'app-portfolio-page',
  standalone: true,
  imports: [DecimalPipe, NgClass, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <!-- Zero-Friction JWT Session Banner -->
      <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-base font-semibold text-white">Portfolio &amp; Price Alerts</h1>
          <p class="text-xs text-slate-400">
            Reads use <span class="font-mono-num text-sky-300">Apollo GraphQL (&#64;BatchMapping)</span> · Writes are protected by
            <span class="font-mono-num text-emerald-300">Spring Security JWT</span>
          </p>
        </div>
        <div class="flex items-center gap-2">
          @if (api.demoToken()) {
            <span class="text-xs px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-300 font-mono-num">
              Demo JWT Active ({{ api.demoUsername() }})
            </span>
            <button
              type="button"
              (click)="api.logoutDemo()"
              class="px-3 py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
            >
              Clear JWT
            </button>
          } @else {
            <button
              type="button"
              (click)="api.ensureDemoLogin()"
              class="px-3 py-1.5 text-xs rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
            >
              1-Click Demo JWT Login
            </button>
          }
        </div>
      </div>

      @if (errorMessage(); as err) {
        <div class="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 flex justify-between items-center">
          <span>{{ err }}</span>
          <button type="button" (click)="refresh()" class="underline">Retry</button>
        </div>
      }

      @if (loading() && !portfolio()) {
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 animate-pulse">
          @for (k of [1, 2, 3]; track k) {
            <div class="h-20 rounded-xl bg-[#0e1520] border border-slate-800"></div>
          }
        </div>
      } @else if (portfolio(); as pf) {
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="text-xs text-slate-400">Total Value</div>
            <div class="text-2xl font-semibold font-mono-num text-white mt-1">
              \${{ pf.totalValueUsd | number: '1.2-2' }}
            </div>
          </div>
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="text-xs text-slate-400">Cost Basis</div>
            <div class="text-2xl font-semibold font-mono-num text-slate-200 mt-1">
              \${{ pf.totalCostUsd | number: '1.2-2' }}
            </div>
          </div>
          <div class="rounded-xl border border-slate-800 bg-[#0e1520] p-4">
            <div class="text-xs text-slate-400">Unrealized P&amp;L</div>
            <div
              class="text-2xl font-semibold font-mono-num mt-1"
              [ngClass]="pf.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'"
            >
              {{ pf.unrealizedPnlUsd >= 0 ? '+' : '' }}\${{ pf.unrealizedPnlUsd | number: '1.2-2' }}
              ({{ pf.unrealizedPnlPct | number: '1.2-2' }}%)
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <!-- Positions Table + Reactive Form -->
          <div class="xl:col-span-7 rounded-xl border border-slate-800 bg-[#0e1520] p-4 space-y-4 overflow-x-auto">
            <h2 class="text-sm font-semibold text-white">Open Positions</h2>
            @if (pf.positions.length === 0) {
              <p class="text-xs text-slate-400 py-3">No positions yet. Add a demo position below.</p>
            } @else {
              <table class="w-full text-xs font-mono-num text-left">
                <thead class="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th class="py-2">Symbol</th>
                    <th class="py-2 text-right">Qty</th>
                    <th class="py-2 text-right">Entry</th>
                    <th class="py-2 text-right">Live</th>
                    <th class="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  @for (pos of pf.positions; track pos.id) {
                    <tr class="border-b border-slate-800/60">
                      <td class="py-2 font-semibold text-slate-100">{{ pos.symbol }}</td>
                      <td class="py-2 text-right">{{ pos.quantity | number: '1.4-4' }}</td>
                      <td class="py-2 text-right">\${{ pos.avgEntryPrice | number: '1.2-2' }}</td>
                      <td class="py-2 text-right text-emerald-300">
                        \${{ (pos.liveMarket?.lastPrice ?? pos.avgEntryPrice) | number: '1.2-2' }}
                      </td>
                      <td class="py-2 text-right">
                        <button
                          type="button"
                          [disabled]="saving()"
                          (click)="removePosition(pos.id)"
                          class="text-rose-400 hover:text-rose-300 disabled:opacity-40"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }

            <form
              [formGroup]="positionForm"
              (ngSubmit)="submitPosition()"
              class="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800 text-xs"
            >
              <select
                aria-label="Position symbol"
                formControlName="symbol"
                class="rounded bg-[#080d16] border border-slate-700 px-2 py-2"
              >
                <option value="BTC/USDT">BTC/USDT</option>
                <option value="ETH/USDT">ETH/USDT</option>
                <option value="SOL/USDT">SOL/USDT</option>
              </select>
              <input
                type="number"
                aria-label="Position quantity"
                formControlName="quantity"
                placeholder="Qty"
                class="rounded bg-[#080d16] border border-slate-700 px-2 py-2 font-mono-num"
              />
              <input
                type="number"
                aria-label="Position entry price"
                formControlName="avgEntryPrice"
                placeholder="Entry Price"
                class="rounded bg-[#080d16] border border-slate-700 px-2 py-2 font-mono-num"
              />
              <button
                type="submit"
                [disabled]="saving() || positionForm.invalid"
                class="rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2"
              >
                Add Position
              </button>
            </form>
          </div>

          <!-- Custom Alerts & Watchdog -->
          <div class="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0e1520] p-4 space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold text-white">Price Alerts &amp; Watchdog</h2>
              <button
                type="button"
                [disabled]="saving()"
                (click)="evaluateWatchdog()"
                class="px-2.5 py-1 text-[11px] rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-semibold disabled:opacity-50"
              >
                Evaluate Now
              </button>
            </div>

            @if (watchdogNotice(); as notice) {
              <div class="text-[11px] px-2.5 py-1.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 font-mono-num">
                {{ notice }}
              </div>
            }

            @if (alerts().length === 0) {
              <p class="text-xs text-slate-400 py-3">No alerts configured yet.</p>
            } @else {
              <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
                @for (a of alerts(); track a.id) {
                  <div class="flex items-center justify-between gap-2 text-xs p-2.5 rounded-lg bg-[#080d16] border border-slate-800">
                    <div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="font-semibold text-slate-100">{{ a.pair }}</span>
                        <span class="text-slate-300 font-mono-num">
                          {{ a.conditionType }} \${{ a.thresholdPrice | number: '1.2-2' }}
                        </span>
                        @if (a.triggered) {
                          <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-300">
                            TRIGGERED
                          </span>
                        }
                      </div>
                      @if (a.lastPrice != null) {
                        <div class="text-[11px] text-slate-400 font-mono-num mt-0.5">
                          Last checked: \${{ a.lastPrice | number: '1.2-2' }}
                        </div>
                      }
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        [disabled]="saving()"
                        (click)="toggleAlert(a.id)"
                        class="px-2 py-0.5 rounded font-mono-num"
                        [ngClass]="
                          a.active ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                        "
                      >
                        {{ a.active ? 'ACTIVE' : 'PAUSED' }}
                      </button>
                      <button
                        type="button"
                        [disabled]="saving()"
                        (click)="removeAlert(a.id)"
                        aria-label="Delete alert"
                        class="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                }
              </div>
            }

            <form
              [formGroup]="alertForm"
              (ngSubmit)="submitAlert()"
              class="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800 text-xs"
            >
              <select
                aria-label="Alert pair"
                formControlName="pair"
                class="rounded bg-[#080d16] border border-slate-700 px-2 py-2"
              >
                <option value="BTC/USDT">BTC/USDT</option>
                <option value="ETH/USDT">ETH/USDT</option>
                <option value="SOL/USDT">SOL/USDT</option>
              </select>
              <select
                aria-label="Alert condition"
                formControlName="conditionType"
                class="rounded bg-[#080d16] border border-slate-700 px-2 py-2 font-mono-num"
              >
                <option value="ABOVE">ABOVE</option>
                <option value="BELOW">BELOW</option>
              </select>
              <input
                type="number"
                aria-label="Alert threshold price"
                formControlName="thresholdPrice"
                class="rounded bg-[#080d16] border border-slate-700 px-2 py-2 font-mono-num"
              />
              <button
                type="submit"
                [disabled]="saving() || alertForm.invalid"
                class="rounded bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold py-2"
              >
                Create Alert
              </button>
            </form>
          </div>
        </div>

        <!-- Alert Webhooks & Watchdog Delivery Feed -->
        <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div class="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0e1520] p-4 space-y-3">
            <div>
              <h2 class="text-sm font-semibold text-white">Webhook Dispatch Channels</h2>
              <p class="text-[11px] text-slate-400 mt-0.5">
                Deliver Watchdog triggers to Discord, Slack, or HTTPS JSON webhooks (SSRF-guarded)
              </p>
            </div>

            @if (webhooks().length === 0) {
              <p class="text-xs text-slate-400 py-2">
                No external webhooks added yet. Alerts still log into the Watchdog feed automatically.
              </p>
            } @else {
              <div class="space-y-2 max-h-52 overflow-y-auto pr-1">
                @for (w of webhooks(); track w.id) {
                  <div class="flex items-center justify-between gap-2 text-xs p-2.5 rounded-lg bg-[#080d16] border border-slate-800">
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5">
                        <span class="px-1.5 py-0.5 rounded text-[10px] font-mono-num bg-sky-500/20 text-sky-300">
                          {{ w.channelType }}
                        </span>
                        <span class="font-semibold text-slate-100 truncate">{{ w.label }}</span>
                      </div>
                      <div class="text-[11px] font-mono-num text-slate-400 truncate mt-0.5">
                        {{ w.maskedUrl }}
                      </div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        [disabled]="saving()"
                        (click)="triggerTestWebhook(w.id)"
                        class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        [disabled]="saving()"
                        (click)="removeWebhook(w.id)"
                        class="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                }
              </div>
            }

            <form
              [formGroup]="webhookForm"
              (ngSubmit)="submitWebhook()"
              class="space-y-2 pt-2 border-t border-slate-800 text-xs"
            >
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Webhook channel type"
                  formControlName="channelType"
                  class="rounded bg-[#080d16] border border-slate-700 px-2 py-2"
                >
                  <option value="DISCORD">DISCORD</option>
                  <option value="SLACK">SLACK</option>
                  <option value="GENERIC_WEBHOOK">GENERIC_WEBHOOK</option>
                </select>
                <input
                  type="text"
                  aria-label="Webhook label"
                  formControlName="label"
                  placeholder="Channel label (e.g. Desk Discord)"
                  class="rounded bg-[#080d16] border border-slate-700 px-2 py-2"
                />
              </div>
              <div class="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  aria-label="Webhook URL"
                  formControlName="webhookUrl"
                  placeholder="https://discord.com/api/webhooks/..."
                  class="flex-1 rounded bg-[#080d16] border border-slate-700 px-2 py-2 font-mono-num"
                />
                <button
                  type="submit"
                  [disabled]="saving() || webhookForm.invalid"
                  class="px-4 py-2 rounded bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold"
                >
                  Add Webhook
                </button>
              </div>
            </form>
          </div>

          <div class="xl:col-span-7 rounded-xl border border-slate-800 bg-[#0e1520] p-4 space-y-3">
            <div class="flex items-center justify-between">
              <h2 class="text-sm font-semibold text-white">Watchdog Delivery History</h2>
              <span class="text-[11px] font-mono-num text-slate-400">{{ deliveries().length }} events</span>
            </div>

            @if (deliveries().length === 0) {
              <p class="text-xs text-slate-400 py-3">
                No Watchdog triggers recorded yet. Create an alert and click "Evaluate Now" to run a check.
              </p>
            } @else {
              <div class="space-y-2 max-h-72 overflow-y-auto pr-1">
                @for (d of deliveries(); track d.id) {
                  <div class="p-3 rounded-lg bg-[#080d16] border border-slate-800 text-xs space-y-1">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2 font-mono-num">
                        <span
                          class="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                          [ngClass]="
                            d.status === 'SENT'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : d.status === 'SIMULATED'
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-rose-500/20 text-rose-300'
                          "
                        >
                          {{ d.status }}
                        </span>
                        <span class="font-semibold text-slate-100">{{ d.pair }} · {{ d.conditionType }}</span>
                        @if (d.httpStatus) {
                          <span class="text-slate-400">HTTP {{ d.httpStatus }}</span>
                        }
                      </div>
                      <span class="text-[11px] font-mono-num text-slate-400">
                        \${{ d.triggerPrice | number: '1.2-2' }}
                      </span>
                    </div>
                    <p class="text-slate-300 leading-relaxed">{{ d.aiSummary }}</p>
                    @if (d.responseExcerpt) {
                      <div class="text-[11px] font-mono-num text-slate-500 truncate">{{ d.responseExcerpt }}</div>
                    }
                  </div>
                }
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class PortfolioPageComponent implements OnInit {
  readonly api = inject(CryptoApiService);
  private readonly fb = inject(FormBuilder);

  readonly portfolio = signal<PortfolioView | null>(null);
  readonly alerts = signal<PriceAlertView[]>([]);
  readonly webhooks = signal<AlertWebhookView[]>([]);
  readonly deliveries = signal<AlertDeliveryView[]>([]);
  readonly watchdogNotice = signal<string | null>(null);
  readonly loading = signal<boolean>(true);
  readonly saving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly positionForm = this.fb.nonNullable.group({
    symbol: ['SOL/USDT', Validators.required],
    quantity: [5, [Validators.required, Validators.min(0.0001)]],
    avgEntryPrice: [200, [Validators.required, Validators.min(0.0001)]],
  });

  readonly alertForm = this.fb.nonNullable.group({
    pair: ['BTC/USDT', Validators.required],
    conditionType: ['ABOVE' as 'ABOVE' | 'BELOW', Validators.required],
    thresholdPrice: [100000, [Validators.required, Validators.min(0.01)]],
  });

  readonly webhookForm = this.fb.nonNullable.group({
    channelType: ['DISCORD' as 'DISCORD' | 'SLACK' | 'GENERIC_WEBHOOK', Validators.required],
    label: ['Trading Desk', [Validators.required, Validators.minLength(2)]],
    webhookUrl: ['', [Validators.required, Validators.pattern(/^https?:\/\/.+/i)]],
  });

  ngOnInit(): void {
    void this.refresh();
  }

  async refresh(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const [pf, al, wh, dl] = await Promise.all([
        this.api.fetchPortfolioViaGraphQl(),
        this.api.fetchAlerts(),
        this.api.fetchWebhooks(),
        this.api.fetchAlertDeliveries(),
      ]);
      this.portfolio.set(pf);
      this.alerts.set(al);
      this.webhooks.set(wh);
      this.deliveries.set(dl);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to load portfolio data');
    } finally {
      this.loading.set(false);
    }
  }

  async submitPosition(): Promise<void> {
    if (this.positionForm.invalid) return;
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      const val = this.positionForm.getRawValue();
      await this.api.addPosition(val.symbol, val.quantity, val.avgEntryPrice, 'UI position');
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to add position');
    } finally {
      this.saving.set(false);
    }
  }

  async removePosition(id: number): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.deletePosition(id);
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to delete position');
    } finally {
      this.saving.set(false);
    }
  }

  async submitAlert(): Promise<void> {
    if (this.alertForm.invalid) return;
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      const val = this.alertForm.getRawValue();
      await this.api.createAlert(val.pair, val.conditionType, val.thresholdPrice);
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to create alert');
    } finally {
      this.saving.set(false);
    }
  }

  async toggleAlert(id: number): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.toggleAlert(id);
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to toggle alert');
    } finally {
      this.saving.set(false);
    }
  }

  async removeAlert(id: number): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.deleteAlert(id);
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to delete alert');
    } finally {
      this.saving.set(false);
    }
  }

  async evaluateWatchdog(): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      const report = await this.api.evaluateAlertsNow();
      this.watchdogNotice.set(
        `Checked ${report.checkedAlerts} active alert(s) · Triggered ${report.triggeredAlerts} · Recorded ${report.deliveriesRecorded} delivery event(s).`,
      );
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to evaluate alerts');
    } finally {
      this.saving.set(false);
    }
  }

  async submitWebhook(): Promise<void> {
    if (this.webhookForm.invalid) return;
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      const val = this.webhookForm.getRawValue();
      await this.api.createWebhook(val.channelType, val.label, val.webhookUrl);
      this.webhookForm.patchValue({ webhookUrl: '' });
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to add webhook');
    } finally {
      this.saving.set(false);
    }
  }

  async triggerTestWebhook(id: number): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      const res = await this.api.testWebhook(id);
      this.watchdogNotice.set(`Webhook test finished with status ${res.status}.`);
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to test webhook');
    } finally {
      this.saving.set(false);
    }
  }

  async removeWebhook(id: number): Promise<void> {
    this.saving.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.deleteWebhook(id);
      await this.refresh();
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Failed to remove webhook');
    } finally {
      this.saving.set(false);
    }
  }
}
