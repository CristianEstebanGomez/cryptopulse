import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import type { EChartsOption } from 'echarts';
import { init, use, type ECharts } from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

@Component({
  selector: 'app-echart-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #host [style.height.px]="height()" class="w-full"></div>
  `,
})
export class EchartPanelComponent {
  readonly option = input.required<EChartsOption>();
  readonly height = input<number>(240);

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly destroyRef = inject(DestroyRef);
  private instance: ECharts | null = null;

  constructor() {
    afterNextRender(() => {
      const el = this.host().nativeElement;
      const chart = init(el, undefined, { renderer: 'canvas' });
      this.instance = chart;
      chart.setOption(this.option(), true);

      const observer = new ResizeObserver(() => {
        chart.resize();
      });
      observer.observe(el);

      this.destroyRef.onDestroy(() => {
        observer.disconnect();
        chart.dispose();
        this.instance = null;
      });
    });

    effect(() => {
      const opt = this.option();
      if (this.instance) {
        this.instance.setOption(opt, true);
      }
    });
  }
}
