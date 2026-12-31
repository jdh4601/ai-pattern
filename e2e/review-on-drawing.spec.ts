import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { garment } from '../src/core/sample';
import { templateText } from '../src/core/testing-templates';
import { answerOpenDialog, clickMenu, startApp } from './support/app';
import { ask, drawing, openPattern } from './support/drawing';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function saveShot(page: Page, name: string) {
  const dir = process.env.UI_SHOTS_DIR;
  if (!dir) return;
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, name) });
}

test('start screen, full fit, zoom controls, on-drawing review, narrow layout, and piece dialog', async () => {
  const desktop = await startApp();
  const { app, page, folder } = desktop;
  try {
    // 1. Start screen (Item 4)
    const start = page.getByRole('region', { name: '시작 화면' });
    await expect(start).toBeVisible();
    await expect(start).toContainText('패턴을 열고, 고칠 부분을 묻고, 해결안을 골라 저장');
    await expect(start.getByRole('button', { name: /DXF 열기/ })).toContainText('⌘O');
    await expect(start.getByRole('button', { name: /원형으로 시작/ }).locator('svg')).toBeVisible();
    await saveShot(page, '01-start-screen.png');

    // 2. Open a public template with auxiliary pieces (Item 2: all pieces fit + zoom controls)
    const gmx = join(folder, 'gmx.dxf');
    await writeFile(gmx, templateText('GMX1016S18_AAMA.DXF'), 'latin1');
    await answerOpenDialog(app, gmx);
    await start.getByRole('button', { name: /DXF 열기/ }).click();
    await expect(start).toHaveCount(0);

    const zoomGroup = page.getByRole('group', { name: '화면 배율' });
    await expect(zoomGroup).toBeVisible();
    const canvas = drawing(page);
    const canvasBox = (await canvas.boundingBox())!;
    // All piece outlines fit inside canvas
    const piecesBox = await canvas.locator('[data-part="pattern-layer"] [data-part="outline"]').evaluateAll((els) => {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      }
      return { left, top, right, bottom };
    });
    expect(piecesBox.left).toBeGreaterThanOrEqual(canvasBox.x - 1);
    expect(piecesBox.right).toBeLessThanOrEqual(canvasBox.x + canvasBox.width + 1);
    expect(piecesBox.top).toBeGreaterThanOrEqual(canvasBox.y - 1);
    expect(piecesBox.bottom).toBeLessThanOrEqual(canvasBox.y + canvasBox.height + 1);
    await saveShot(page, '02-opened-full-fit.png');

    const percentBefore = await page.getByTestId('zoom-percent').textContent();
    await zoomGroup.getByRole('button', { name: '확대' }).click();
    const percentAfterIn = await page.getByTestId('zoom-percent').textContent();
    expect(percentAfterIn).not.toBe(percentBefore);
    await zoomGroup.getByRole('button', { name: '전체 보기' }).click();
    await expect(page.getByTestId('zoom-percent')).toHaveText(percentBefore!);

    // 3. PieceDialog with drawings and fixed confirm footer (Item 3)
    const nofold = join(folder, 'nofold.dxf');
    await writeFile(nofold, garment(false), 'latin1');
    await answerOpenDialog(app, nofold);
    await clickMenu(app, 'DXF 가져오기');
    const pieceDialog = page.getByRole('dialog', { name: '조각 지정' });
    await expect(pieceDialog).toBeVisible();
    expect(await pieceDialog.locator('svg').count()).toBeGreaterThan(0);
    await expect(pieceDialog.getByRole('button', { name: '확인' })).toBeVisible();
    await saveShot(page, '03-piece-dialog.png');
    await pieceDialog.getByRole('button', { name: '지정하지 않고 질문하기' }).click();
    await expect(pieceDialog).toHaveCount(0);

    // 4. Open demo pattern and enter solutions (Item 1)
    await openPattern(desktop, 'demo');
    await ask(page, '카라가 처져요');
    await page.getByRole('button', { name: /달림선/ }).click();

    const decisionBox = page.getByRole('region', { name: '해결안 결정' });
    const reviewBar = page.getByRole('region', { name: '해결안 탐색' });
    await expect(decisionBox).toBeVisible();
    await expect(reviewBar).toBeVisible();
    await expect(reviewBar).toContainText(/바뀌는 조각 \d+개/);
    await expect(reviewBar).toContainText('1 / 3');
    await expect(canvas.locator('[data-part="preview-before-edge"]').first()).toBeVisible();
    await expect(canvas.locator('[data-part="preview-after-edge"]').first()).toBeVisible();
    await saveShot(page, '04-review-on-drawing.png');

    // Original shape toggle hides orange overlay while keeping decision box
    const toggleOriginal = reviewBar.getByRole('button', { name: '원래 모양 보기' });
    await expect(toggleOriginal).toHaveAttribute('aria-pressed', 'false');
    await toggleOriginal.click();
    await expect(toggleOriginal).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.locator('[data-part="preview-overlay"]')).toHaveCount(0);
    await expect(decisionBox).toBeVisible();
    await saveShot(page, '05-review-original-toggle.png');
    await toggleOriginal.click();
    await expect(canvas.locator('[data-part="preview-overlay"]')).toBeVisible();

    // 5. Narrow window + version history panel open: zero overlap between bottom review bar and zoom controls
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1120, 760);
    });
    await clickMenu(app, '수정 이력 보기/숨기기');
    await expect(page.getByRole('region', { name: '수정 이력' })).toBeVisible();
    await page.waitForTimeout(150);
    const reviewRect = (await reviewBar.boundingBox())!;
    const zoomRect = (await zoomGroup.boundingBox())!;
    const decisionRect = (await decisionBox.boundingBox())!;
    expect(overlaps(reviewRect, zoomRect)).toBe(false);
    expect(overlaps(decisionRect, reviewRect)).toBe(false);
    expect(overlaps(decisionRect, zoomRect)).toBe(false);
    await saveShot(page, '06-review-narrow-history.png');
    await clickMenu(app, '수정 이력 보기/숨기기');

    // 6. Compare view hides decision box & review bar
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(1416, 850);
    });
    await page.getByRole('button', { name: '모두 비교' }).click();
    await expect(page.getByRole('dialog', { name: '해결안 비교' })).toBeVisible();
    await expect(decisionBox).toHaveCount(0);
    await expect(reviewBar).toHaveCount(0);
    await saveShot(page, '07-compare-view.png');
    await page.keyboard.press('Escape');
    await expect(decisionBox).toBeVisible();

    // 7. Collapse panel: decision box & review bar stay visible and [적용] applies directly
    await page.getByRole('button', { name: '창 접기' }).click();
    await expect(decisionBox).toBeVisible();
    await expect(reviewBar).toBeVisible();
    await saveShot(page, '08-review-panel-collapsed.png');
    await decisionBox.getByRole('button', { name: '적용' }).click();
    await expect(decisionBox).toHaveCount(0);
    await expect(canvas.locator('[data-part="preview-overlay"]')).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test('real templates (SS17 & GMX) place the decision box cleanly at 1440x900 and 1280x800', async () => {
  const desktop = await startApp();
  const { app, page, folder } = desktop;
  const scenarios = [
    { file: 'SS17_M_POLO_REG_ASTM.DXF', slug: 'ss17-shoulder', prompt: '[UI2:SS17-SHOULDER] 어깨 경사', symptom: /어깨 경사/ },
    { file: 'SS17_M_POLO_REG_ASTM.DXF', slug: 'ss17-sleeve', prompt: '[UI2:SS17-SLEEVE] 소매 기장', symptom: /소매 기장/ },
    { file: 'SS17_M_POLO_REG_ASTM.DXF', slug: 'ss17-armhole', prompt: '[UI2:SS17-ARMHOLE] 암홀 깊이', symptom: /암홀 깊이/ },
    { file: 'GMX1016S18_AAMA.DXF', slug: 'gmx-width', prompt: '[UI2:GMX-WIDTH] 몸판 품', symptom: /몸판 품/ },
    { file: 'GMX1016S18_AAMA.DXF', slug: 'gmx-compound', prompt: '[UI2:GMX-COMPOUND] 묶음 수정', symptom: /함께 줄이기/ },
  ] as const;

  const sizes = [
    { w: 1440, h: 900, label: '1440x900' },
    { w: 1280, h: 800, label: '1280x800' },
  ] as const;

  try {
    let openedFile = '';
    for (const s of scenarios) {
      if (openedFile !== s.file) {
        const filePath = join(folder, s.file);
        await writeFile(filePath, templateText(s.file), 'latin1');
        await answerOpenDialog(app, filePath);
        await clickMenu(app, 'DXF 가져오기');
        await expect(page.getByRole('group', { name: '화면 배율' })).toBeVisible();
        openedFile = s.file;
      } else {
        await page.getByRole('button', { name: '새 대화' }).click();
      }
      await ask(page, s.prompt);
      await page.getByRole('button', { name: s.symptom }).click();
      const decisionBox = page.getByRole('region', { name: '해결안 결정' });
      const reviewBar = page.getByRole('region', { name: '해결안 탐색' });
      const zoomGroup = page.getByRole('group', { name: '화면 배율' });
      await expect(decisionBox).toBeVisible();
      await expect(reviewBar).toBeVisible();

      for (const sz of sizes) {
        await app.evaluate(({ BrowserWindow }, { w, h }) => {
          BrowserWindow.getAllWindows()[0]?.setContentSize(w, h);
        }, { w: sz.w, h: sz.h });
        await page.waitForTimeout(120);
        await zoomGroup.getByRole('button', { name: '전체 보기' }).click();
        await page.waitForTimeout(120);
        const dBox = (await decisionBox.boundingBox())!;
        const rBox = (await reviewBar.boundingBox())!;
        const zBox = (await zoomGroup.boundingBox())!;
        expect(overlaps(dBox, rBox)).toBe(false);
        expect(overlaps(dBox, zBox)).toBe(false);
        expect(overlaps(rBox, zBox)).toBe(false);
        await saveShot(page, `real-${s.slug}-${sz.label}.png`);
      }

      await decisionBox.getByRole('button', { name: '취소' }).click();
      await expect(decisionBox).toHaveCount(0);
    }
  } finally {
    await app.close();
  }
});

test('applies a solution with Enter from the decision box and undoes with Cmd+Z', async () => {
  const desktop = await startApp();
  const { app, page } = desktop;
  try {
    await openPattern(desktop, 'demo');
    await ask(page, '카라가 처져요');
    await page.getByRole('button', { name: /달림선/ }).click();

    const applyBtn = page.getByRole('region', { name: '해결안 결정' }).getByRole('button', { name: '적용' });
    await expect(applyBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();
    await expect(applyBtn).toHaveCount(0);
    // Pressing Enter again after the box disappears does nothing
    await page.keyboard.press('Enter');
    await expect(page.getByText('패턴 적용 완료')).toBeVisible();

    await clickMenu(app, '실행 취소');
    await expect(applyBtn).toBeVisible();
    await expect(applyBtn).toBeFocused();
  } finally {
    await app.close();
  }
});
