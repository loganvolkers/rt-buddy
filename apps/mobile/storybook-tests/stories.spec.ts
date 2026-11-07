import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const index = JSON.parse(readFileSync(join(__dirname, '../storybook-static/index.json'), 'utf8')) as {
  entries: Record<string, { id: string; type: string; title: string; name: string }>;
};
const stories = Object.values(index.entries).filter((e) => e.type === 'story');

test('there are stories to test', () => {
  expect(stories.length).toBeGreaterThan(5);
});

for (const story of stories) {
  test(`${story.title} / ${story.name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/iframe.html?id=${story.id}&viewMode=story`);
    await page.waitForSelector('#storybook-root > *', { state: 'attached', timeout: 30_000 });
    // Let async screen loading finish (vault, case, secrets).
    await expect(page.getByText(/Opening your vault|Opening case|Loading/)).toHaveCount(0, { timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    expect(await page.locator('body.sb-show-errordisplay').count(), 'story threw while rendering').toBe(0);
    expect(errors).toEqual([]);

    await page.addScriptTag({ content: axeSource });
    const violations = await page.evaluate(async () => {
      const r = await (globalThis as any).axe.run(document.querySelector('#storybook-root'), { resultTypes: ['violations'] });
      return r.violations.map((v: any) => `${v.id} [${v.impact}] ${v.help}: ${v.nodes.slice(0, 3).map((n: any) => n.target.join(' ')).join(' | ')}`);
    });
    expect(violations).toEqual([]);

    await expect(page).toHaveScreenshot(`${story.id}.png`);
  });
}
