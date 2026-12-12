import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineSeries,
  LineStyle,
  SeriesMarker,
  Time,
  UTCTimestamp,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import { AnomalyEvent, CandlePoint } from '../core/models';

@Component({
  selector: 'app-candlestick-chart',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-2">
      <!-- Accessible OHLC + Overlay Readout & Zoom Controls -->
      <div class="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#080d16] border border-slate-800/80 text-xs font-mono-num">
        @if (activeOhlc(); as bar) {
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
            <span>O <strong class="text-slate-100">{{ bar.open | number: '1.2-2' }}</strong></span>
            <span>H <strong class="text-emerald-300">{{ bar.high | number: '1.2-2' }}</strong></span>
            <span>L <strong class="text-rose-300">{{ bar.low | number: '1.2-2' }}</strong></span>
            <span>C <strong class="text-white">{{ bar.close | number: '1.2-2' }}</strong></span>
            <span class="text-slate-400">Vol {{ bar.volume | number: '1.2-2' }}</span>
            @if (bar.sma20 !== null && showSma()) {
              <span class="text-sky-300">SMA20 {{ bar.sma20 | number: '1.2-2' }}</span>
            }
            @if (bar.ema50 !== null && showEma()) {
              <span class="text-amber-300">EMA50 {{ bar.ema50 | number: '1.2-2' }}</span>
            }
          </div>
        } @else {
          <span class="text-slate-400">Hover chart to inspect OHLCV values</span>
        }

        <div class="flex items-center gap-1" role="group" aria-label="Chart zoom controls">
          <button
            type="button"
            (click)="zoom(0.75)"
            aria-label="Zoom in chart"
            class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            +
          </button>
          <button
            type="button"
            (click)="zoom(1.33)"
            aria-label="Zoom out chart"
            class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            -
          </button>
          <button
            type="button"
            (click)="fit()"
            class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            Fit
          </button>
        </div>
        <button type="button" class="min-h-8 px-2 rounded bg-slate-800 text-slate-100"
          [attr.aria-pressed]="markedPrice() !== null" [disabled]="!candles().length" (click)="togglePriceLevel()">
          @if (markedPrice(); as price) { Remove level {{ price | number: '1.2-2' }} }
          @else { Mark last close }
        </button>
      </div>

      <div
        #container
        class="w-full h-[380px] sm:h-[430px] rounded-lg overflow-hidden bg-[#080d16] border border-slate-800/80"
      ></div>
    </div>
  `,
})
export class CandlestickChartComponent {
  readonly candles = input.required<CandlePoint[]>();
  readonly anomalies = input<AnomalyEvent[]>([]);
  readonly showSma = input<boolean>(true);
  readonly showEma = input<boolean>(true);
  readonly showBollinger = input<boolean>(false);

  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly destroyRef = inject(DestroyRef);

  private readonly hoveredBar = signal<CandlePoint | null>(null);
  readonly activeOhlc = computed(() => this.hoveredBar() ?? this.candles().at(-1) ?? null);

  readonly markedPrice = signal<number | null>(null);
  private priceLine: IPriceLine | null = null;
  private chart: IChartApi | null = null;
  private candleSeries: ISeriesApi<'Candlestick'> | null = null;
  private volumeSeries: ISeriesApi<'Histogram'> | null = null;
  private smaSeries: ISeriesApi<'Line'> | null = null;
  private emaSeries: ISeriesApi<'Line'> | null = null;
  private bbUpperSeries: ISeriesApi<'Line'> | null = null;
  private bbLowerSeries: ISeriesApi<'Line'> | null = null;
  private markersPlugin: ISeriesMarkersPluginApi<Time> | null = null;

  constructor() {
    afterNextRender(() => {
      const el = this.container().nativeElement;
      const chart = createChart(el, {
        width: el.clientWidth || 720,
        height: el.clientHeight || 420,
        layout: {
          background: { type: ColorType.Solid, color: '#080d16' },
          textColor: '#94a3b8',
          fontFamily: "'JetBrains Mono', monospace",
        },
        grid: {
          vertLines: { color: 'rgba(30, 41, 59, 0.5)' },
          horzLines: { color: 'rgba(30, 41, 59, 0.5)' },
        },
        rightPriceScale: {
          borderColor: '#1e293b',
        },
        timeScale: {
          borderColor: '#1e293b',
          timeVisible: true,
          secondsVisible: false,
        },
        crosshair: {
          vertLine: { color: '#475569', labelBackgroundColor: '#1e293b' },
          horzLine: { color: '#475569', labelBackgroundColor: '#1e293b' },
        },
      });

      this.candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#10b981',
        downColor: '#f43f5e',
        borderVisible: false,
        wickUpColor: '#10b981',
        wickDownColor: '#f43f5e',
      });

      this.markersPlugin = createSeriesMarkers(this.candleSeries, []);

      this.smaSeries = chart.addSeries(LineSeries, {
        color: '#38bdf8',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });

      this.emaSeries = chart.addSeries(LineSeries, {
        color: '#f59e0b',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });

      this.bbUpperSeries = chart.addSeries(LineSeries, {
        color: 'rgba(148, 163, 184, 0.55)',
        lineWidth: 1,
        lineStyle: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });

      this.bbLowerSeries = chart.addSeries(LineSeries, {
        color: 'rgba(148, 163, 184, 0.55)',
        lineWidth: 1,
        lineStyle: 2,
        priceLineVisible: false,
        lastValueVisible: false,
      });

      this.volumeSeries = chart.addSeries(
        HistogramSeries,
        {
          priceFormat: { type: 'volume' },
        },
        1,
      );

      const volumePane = chart.panes()[1];
      if (volumePane) {
        volumePane.setHeight(90);
      }

      chart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          this.hoveredBar.set(null);
          return;
        }
        const t = Number(param.time);
        const match = this.candles().find((c) => c.time === t) ?? null;
        this.hoveredBar.set(match);
      });

      this.chart = chart;

      const observer = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width;
        const height = entries[0]?.contentRect.height;
        if (width && width > 0) {
          chart.applyOptions({
            width: Math.floor(width),
            height: height && height > 0 ? Math.floor(height) : 420,
          });
        }
      });
      observer.observe(el);

      this.destroyRef.onDestroy(() => {
        observer.disconnect();
        chart.remove();
        this.chart = null;
      });

      this.renderData();
    });

    effect(() => {
      this.candles();
      this.anomalies();
      this.showSma();
      this.showEma();
      this.showBollinger();
      this.renderData();
    });
  }

  togglePriceLevel(): void {
    const series = this.candleSeries;
    const candle = this.candles().at(-1);
    if (!series || !candle) return;
    if (this.priceLine) {
      series.removePriceLine(this.priceLine);
      this.priceLine = null;
      this.markedPrice.set(null);
      return;
    }
    this.priceLine = series.createPriceLine({
      price: candle.close,
      color: '#f5bc72',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'Reference',
    });
    this.markedPrice.set(candle.close);
  }

  zoom(factor: number): void {
    if (!this.chart) return;
    const range = this.chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const center = (range.from + range.to) / 2;
    const half = ((range.to - range.from) * factor) / 2;
    this.chart.timeScale().setVisibleLogicalRange({
      from: center - Math.max(8, half),
      to: center + Math.max(8, half),
    });
  }

  fit(): void {
    this.chart?.timeScale().fitContent();
  }

  private renderData(): void {
    if (!this.chart || !this.candleSeries || !this.volumeSeries) {
      return;
    }

    const rows = [...this.candles()]
      .filter(
        (c) =>
          Number.isFinite(c.time) &&
          Number.isFinite(c.open) &&
          Number.isFinite(c.high) &&
          Number.isFinite(c.low) &&
          Number.isFinite(c.close),
      )
      .sort((a, b) => a.time - b.time)
      .filter((c, idx, arr) => idx === 0 || c.time > arr[idx - 1].time);
    if (!rows.length) {
      return;
    }

    this.candleSeries.setData(
      rows.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    this.volumeSeries.setData(
      rows.map((c) => ({
        time: c.time as UTCTimestamp,
        value: Number.isFinite(c.volume) ? c.volume : 0,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)',
      })),
    );

    this.smaSeries?.setData(
      this.showSma()
        ? rows
            .filter((c) => c.sma20 !== null && Number.isFinite(c.sma20))
            .map((c) => ({ time: c.time as UTCTimestamp, value: c.sma20 as number }))
        : [],
    );

    this.emaSeries?.setData(
      this.showEma()
        ? rows
            .filter((c) => c.ema50 !== null && Number.isFinite(c.ema50))
            .map((c) => ({ time: c.time as UTCTimestamp, value: c.ema50 as number }))
        : [],
    );

    const bbActive = this.showBollinger();
    this.bbUpperSeries?.setData(
      bbActive
        ? rows
            .filter((c) => c.bb_upper !== null && Number.isFinite(c.bb_upper))
            .map((c) => ({ time: c.time as UTCTimestamp, value: c.bb_upper as number }))
        : [],
    );
    this.bbLowerSeries?.setData(
      bbActive
        ? rows
            .filter((c) => c.bb_lower !== null && Number.isFinite(c.bb_lower))
            .map((c) => ({ time: c.time as UTCTimestamp, value: c.bb_lower as number }))
        : [],
    );

    if (this.markersPlugin) {
      const validTimes = new Set(rows.map((r) => r.time));
      const seenMarkerTimes = new Set<number>();
      const markers: SeriesMarker<Time>[] = [...this.anomalies()]
        .filter((a) => validTimes.has(a.timestamp))
        .sort((a, b) => a.timestamp - b.timestamp)
        .filter((a) => {
          if (seenMarkerTimes.has(a.timestamp)) return false;
          seenMarkerTimes.add(a.timestamp);
          return true;
        })
        .map((a) => ({
          time: a.timestamp as UTCTimestamp,
          position: a.return_pct >= 0 ? 'belowBar' : 'aboveBar',
          color: a.severity === 'HIGH' ? '#f43f5e' : '#f59e0b',
          shape: a.return_pct >= 0 ? 'arrowUp' : 'arrowDown',
          text: `${a.severity} z=${a.z_score_volume.toFixed(1)}`,
        }));
      this.markersPlugin.setMarkers(markers);
    }

    this.chart.timeScale().fitContent();
  }
}
