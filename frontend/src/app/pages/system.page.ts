import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-system-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div class="rounded-xl border border-slate-800 bg-[#0f1621] p-5 space-y-3">
        <h2 class="text-base font-semibold text-white">Interactive API &amp; Observability Endpoints</h2>
        <p class="text-xs text-slate-400">
          Direct developer interfaces exposed by Java 21 Spring Boot, Python FastAPI, and Grafana OTel LGTM.
        </p>
        <div class="space-y-2 text-xs">
          <a
            href="/swagger-ui.html"
            target="_blank"
            rel="noopener"
            class="flex items-center justify-between p-3 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-emerald-500/40"
          >
            <span class="font-medium text-slate-200">Spring Boot OpenAPI / Swagger UI</span>
            <span class="font-mono-num text-emerald-400">/swagger-ui.html</span>
          </a>
          <a
            href="/graphiql"
            target="_blank"
            rel="noopener"
            class="flex items-center justify-between p-3 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-sky-500/40"
          >
            <span class="font-medium text-slate-200">GraphiQL Explorer (Spring GraphQL + BatchMapping)</span>
            <span class="font-mono-num text-sky-400">/graphiql</span>
          </a>
          <a
            href="http://localhost:8001/docs"
            target="_blank"
            rel="noopener"
            class="flex items-center justify-between p-3 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-amber-500/40"
          >
            <span class="font-medium text-slate-200">FastAPI Quantitative &amp; Backtest Engine Docs</span>
            <span class="font-mono-num text-amber-300">:8001/docs</span>
          </a>
          <a
            href="http://localhost:3000"
            target="_blank"
            rel="noopener"
            class="flex items-center justify-between p-3 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-slate-600"
          >
            <span class="font-medium text-slate-200">Grafana OTel LGTM (obs profile)</span>
            <span class="font-mono-num text-slate-300">:3000</span>
          </a>
        </div>
      </div>

      <div class="rounded-xl border border-slate-800 bg-[#0f1621] p-5 space-y-3">
        <h2 class="text-base font-semibold text-white">Architecture &amp; License Compliance</h2>
        <ul class="space-y-2 text-xs text-slate-300 leading-relaxed">
          <li>
            <strong class="text-white">Hybrid Live + Replay Engine:</strong> Uses Kraken &amp; Binance Spot via MIT
            <span class="font-mono-num text-slate-200">ccxt</span> with automatic fallback to captured Parquet market
            snapshots when exchanges rate-limit or restrict regions (HTTP 451).
          </li>
          <li>
            <strong class="text-white">Backtesting Engine:</strong> Powered by MIT
            <span class="font-mono-num text-slate-200">backtesting.py</span> (<span class="font-mono-num">FractionalBacktest</span>)
            and <span class="font-mono-num text-slate-200">ta</span> indicators with deterministic 8-config parameter sweeps and
            persistent run history in PostgreSQL/TimescaleDB.
          </li>
          <li>
            <strong class="text-white">AI Quant Copilot (<span class="font-mono-num">/api/v1/agent/analyze</span>):</strong>
            OpenRouter <span class="font-mono-num">:free</span> + BYOK tool-calling agent grounded over real Python telemetry,
            backed by Redis caching, daily demo quotas, and zero-key deterministic quant fallback.
          </li>
          <li>
            <strong class="text-white">Alert Watchdog &amp; Webhooks (<span class="font-mono-num">/api/v1/alerts/evaluate-now</span>):</strong>
            Scheduled Spring Boot watchdog evaluating <span class="font-mono-num">ABOVE/BELOW</span> triggers with SSRF-guarded
            Discord, Slack, and generic webhook dispatch.
          </li>
          <li>
            <strong class="text-white">Permissive Licensing:</strong> Excludes AGPL/GPL feed &amp; bot frameworks
            (<span class="font-mono-num">cryptofeed</span>, <span class="font-mono-num">freqtrade</span>) in favor of
            MIT and Apache-2.0 components.
          </li>
        </ul>
      </div>
    </div>
  `,
})
export class SystemPageComponent {}
