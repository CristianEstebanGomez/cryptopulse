import { NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CryptoApiService } from './core/crypto-api.service';
import { MarketMode } from './core/models';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NgClass],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly api = inject(CryptoApiService);
  readonly modes: MarketMode[] = ['hybrid', 'replay'];

  setMode(mode: MarketMode): void {
    this.api.mode.set(mode);
  }
}
