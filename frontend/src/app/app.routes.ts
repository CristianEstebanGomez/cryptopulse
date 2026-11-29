import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'terminal' },
  {
    path: 'terminal',
    loadComponent: () => import('./pages/terminal.page').then((m) => m.TerminalPageComponent),
  },
  {
    path: 'backtest',
    loadComponent: () => import('./pages/backtest.page').then((m) => m.BacktestPageComponent),
  },
  {
    path: 'portfolio',
    loadComponent: () => import('./pages/portfolio.page').then((m) => m.PortfolioPageComponent),
  },
  {
    path: 'system',
    loadComponent: () => import('./pages/system.page').then((m) => m.SystemPageComponent),
  },
  { path: '**', redirectTo: 'terminal' },
];
