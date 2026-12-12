import { expect, test } from '@playwright/test';

test.describe('CryptoPulse Full E2E & Responsive Verification', () => {
  test('desktop terminal: charts, anomaly markers, depth curve, mode switch, and replay', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    const initialData: string[] = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/v1/markets' || path === '/api/v1/markets/candles') initialData.push(path);
    });
    await page.goto('/terminal');

    await expect(page.getByText('CryptoPulse')).toBeVisible();
    await expect(page.locator('app-candlestick-chart canvas').first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Mid \d+/)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Derivatives Telemetry')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'IsolationForest Anomalies' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Recent Executed Orders' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Multi-Market Decision Scanner' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Crypto News & Sentiment' })).toBeVisible({ timeout: 15000 });

    expect([...initialData].sort()).toEqual(['/api/v1/markets', '/api/v1/markets/candles']);

    // Switch Order Book exchange to Binance and back to Kraken
    const binanceOrderBookResp = page.waitForResponse(
      (res) => res.url().includes('/api/v1/orderbook') && res.url().includes('exchange=binance') && res.status() === 200,
    );
    await page.getByRole('button', { name: /^binance$/i }).click();
    await binanceOrderBookResp;
    await page.getByRole('button', { name: /^kraken$/i }).click();

    // Toggle Order Book Depth Curve
    await page.getByRole('button', { name: 'Depth Curve' }).click();
    await page.getByTestId('depth').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('depth').locator('canvas')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: 'Ladder' })).toBeVisible();
    await page.getByRole('button', { name: 'Ladder' }).click();

    // Switch oscillator to MACD and back to RSI
    await page.getByRole('button', { name: 'MACD' }).click();
    await page.getByTestId('oscillator').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('oscillator').locator('canvas')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: 'RSI (14)' }).click();

    // Switch pair & replay mode
    await page.getByRole('button', { name: 'Replay', exact: true }).click();
    await expect(page.getByText(/\(replay\)/).first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('app-candlestick-chart canvas').first()).toBeVisible({ timeout: 15000 });
    const step = page.getByRole('button', { name: /\+1 Bar/ });
    await expect(step).toHaveText(/180/);
    await step.click();
    await expect(step).toHaveText(/181/);
    await page.getByRole('button', { name: 'Mark last close' }).click();
    await expect(page.getByRole('button', { name: /Remove level/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /Remove level/ }).click();
    const chartAnalysis = page.waitForRequest(req =>
      req.url().endsWith('/api/v1/agent/analyze') && req.method() === 'POST');
    await page.getByRole('button', { name: 'Explain this chart' }).click();
    expect((await chartAnalysis).postDataJSON()).toMatchObject({
      includeSweep: false,
      question: expect.stringMatching(/chart candles.*Open .*close .*high .*low /),
    });
    await expect(page.getByRole('button', { name: 'Explain this chart' })).toBeEnabled({ timeout: 20000 });
    await expect(page.getByText('Cross-Exchange Spread')).toBeVisible();

    // Verify AI Quant Copilot grounded analysis + Compare Markets chip + CTA
    await expect(page.getByRole('button', { name: 'Compare Markets' })).toBeVisible();
    const copilotPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/agent/analyze') &&
        res.request().method() === 'POST' &&
        res.status() === 200,
    );
    await page.getByRole('button', { name: 'Regime & Strategy' }).click();
    await copilotPromise;
    await expect(page.getByRole('button', { name: 'Load in Backtest Lab' })).toBeVisible({ timeout: 15000 });

    await page.screenshot({ path: test.info().outputPath('terminal.png'), fullPage: true });
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('backtest presets and portfolio CRUD + JWT flows', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/backtest');
    await expect(page.getByText('Strategy Backtest Workbench')).toBeVisible();

    const runBtn = page.getByRole('button', { name: 'Run Backtest' });
    await expect(runBtn).toBeEnabled({ timeout: 15000 });

    const sweepPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/backtests/sweep') &&
        res.request().method() === 'POST' &&
        res.status() === 200,
    );
    await page.getByRole('button', { name: 'AI Parameter Sweep (8)' }).click();
    await sweepPromise;
    await expect(page.getByText('Deterministic Parameter Sweep')).toBeVisible({ timeout: 15000 });

    const backtestResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/v1/backtests/sweep?view=single') &&
        res.request().method() === 'POST' &&
        res.status() === 200,
    );
    await page.getByRole('button', { name: 'RSI Reversal' }).click();
    await backtestResponsePromise;
    await expect(page.getByText('Equity Curve & Drawdown')).toBeVisible({ timeout: 15000 });
    await expect(runBtn).toBeVisible({ timeout: 15000 });
    await expect(runBtn).toBeEnabled({ timeout: 15000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath('backtest.png'), fullPage: true });

    await page.goto('/portfolio');
    await expect(page.getByText('Portfolio & Price Alerts')).toBeVisible();
    await expect(page.getByText('Open Positions')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: '1-Click Demo JWT Login' }).click();
    await expect(page.getByText('Demo JWT Active')).toBeVisible({ timeout: 10000 });

    await page.getByLabel('Alert condition').selectOption('BELOW');
    await page.getByLabel('Alert threshold price').fill('120000');
    await page.getByRole('button', { name: 'Create Alert' }).click();
    await expect(page.getByText('120,000.00').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Webhook Dispatch Channels')).toBeVisible();
    await expect(page.getByText('Watchdog Delivery History')).toBeVisible();
    await page.getByRole('button', { name: 'Evaluate Now' }).click();
    await expect(page.getByText(/Triggered \d+/)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('SIMULATED').first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: test.info().outputPath('portfolio.png'), fullPage: true });
    await page.getByRole('button', { name: 'Delete alert' }).first().click();

    expect(pageErrors).toEqual([]);
  });

  test('mobile responsive 390px layout has zero horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ['/terminal', '/backtest', '/portfolio', '/system']) {
      await page.goto(route);
      await page.waitForTimeout(800);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Horizontal overflow detected on ${route}`).toBe(false);
    }
    await page.goto('/terminal');
    await page.getByRole('button', { name: 'Replay', exact: true }).click();
    await expect(page.locator('app-candlestick-chart canvas').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Mid [\d,.]+/).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('BINANCE').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/\/100/).first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath('mobile.png'), fullPage: true });
  });
});
