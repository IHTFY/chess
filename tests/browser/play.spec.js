import { expect, test } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */

const PHONE = { width: 360, height: 640 };

/**
 * Opens the page with a game already under way.
 *
 * @param {Page} page
 * @param {string} [moves] Such as "e2e4 e7e5".
 * @param {boolean} [playsBlack]
 */
async function open(page, moves = '', playsBlack = false) {
  const saved = JSON.stringify({ moves: moves.split(' ').filter(Boolean), playsBlack });
  await page.addInitScript((game) => {
    if (sessionStorage.getItem('opened')) return;
    sessionStorage.setItem('opened', 'yes');
    localStorage.setItem('chess-game', game);
  }, saved);
  await page.goto('/');
}

/** @param {Page} page @param {string} name Such as "e4" or "e4, white pawn". */
const square = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}`) });

/** @param {Page} page */
const status = (page) => page.locator('#status');

/** The moves as one line, without the numbers. @param {Page} page */
const moves = (page) =>
  page.locator('#moves li').evaluateAll((rows) =>
    rows.flatMap((row) => [...row.children].slice(1).map((cell) => cell.textContent)).join(' '),
  );

test('a tap moves a piece and the engine replies', async ({ page }) => {
  await open(page);
  await square(page, 'e2').click();
  await expect(square(page, 'e4')).toHaveClass(/target/);
  await expect(square(page, 'e5')).not.toHaveClass(/target/);
  await square(page, 'e4').click();
  await expect(status(page)).toHaveText('Thinking');
  await expect(status(page)).toHaveText('Your move');
  expect(await moves(page)).toMatch(/^e4 \S+$/);
});

test('a drag moves a piece, and a drop on a wrong square puts it back', async ({ page }) => {
  await open(page);
  await square(page, 'g1').dragTo(square(page, 'g4'));
  await expect(square(page, 'g1, white knight')).toBeVisible();
  expect(await moves(page)).toBe('');
  await square(page, 'g1').dragTo(square(page, 'f3'));
  await expect(square(page, 'f3, white knight')).toBeVisible();
  await expect(status(page)).toHaveText('Your move');
});

test('the keyboard alone can play a move', async ({ page }) => {
  await open(page);
  // The first tab stop on the board is its top left corner, a8.
  await square(page, 'a8').focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(square(page, 'a2')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(square(page, 'a4, white pawn')).toBeVisible();
});

test('castling moves the rook too', async ({ page }) => {
  await open(page, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6');
  await square(page, 'e1').click();
  await square(page, 'g1').click();
  await expect(square(page, 'f1, white rook')).toBeVisible();
  await expect(square(page, 'h1, empty')).toBeVisible();
  expect(await moves(page)).toContain('O-O');
});

test('en passant removes the pawn that was passed', async ({ page }) => {
  await open(page, 'e2e4 a7a6 e4e5 d7d5');
  await square(page, 'e5').click();
  await square(page, 'd6').click();
  expect(await moves(page)).toContain('exd6');
  await expect(square(page, 'd5, empty')).toBeVisible();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE });

  test('promotion waits for a choice, and a tap outside cancels it', async ({ page }) => {
    await open(page, 'a2a4 b7b5 a4b5 a7a6 b5a6 g8f6 a6a7 d7d6');
    const picker = page.getByRole('group', { name: 'Promote to' });
    await square(page, 'a7').tap();
    await square(page, 'b8').tap();
    await expect(picker).toBeVisible();
    expect(await moves(page)).not.toContain('axb8');

    // In the corner, clear of the picker.
    await page.touchscreen.tap(340, 400);
    await expect(picker).toBeHidden();
    await expect(square(page, 'a7, white pawn')).toBeVisible();

    // Tapping outside the board also cancels the picker.
    await square(page, 'a7').tap();
    await square(page, 'b8').tap();
    await expect(picker).toBeVisible();
    await status(page).tap();
    await expect(picker).toBeHidden();
    await expect(square(page, 'a7, white pawn')).toBeVisible();

    await square(page, 'a7').tap();
    await square(page, 'b8').tap();
    await picker.getByRole('button', { name: 'knight' }).tap();
    expect(await moves(page)).toContain('axb8=N');
  });

  test('the page fits without scrolling, and nothing moves while the engine thinks', async ({ page }) => {
    await open(page, 'e2e4 e7e5 g1f3 b8c6');
    const boxes = () =>
      page.locator('#board, #status, .controls, #moves').evaluateAll((elements) =>
        elements.map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [x, y, width, height];
        }),
      );
    const before = await boxes();
    for (const [x, y, width, height] of before) {
      expect(x + width).toBeLessThanOrEqual(PHONE.width);
      expect(y + height).toBeLessThanOrEqual(PHONE.height);
    }
    await square(page, 'f1').tap();
    await square(page, 'c4').tap();
    await expect(status(page)).toHaveText('Thinking');
    expect(await boxes()).toEqual(before);
    await expect(status(page)).toHaveText('Your move');
    expect(await boxes()).toEqual(before);
  });

  test('touch drag drops on the square under the finger and ignores a short wiggle on the same square', async ({
    page,
  }) => {
    await open(page);
    const cdp = await page.context().newCDPSession(page);
    /** @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 */
    const touchDrag = async (x1, y1, x2, y2) => {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: x1, y: y1 }],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x2, y: y2 }],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      });
    };

    const e2 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
      await square(page, 'e2').boundingBox()
    );
    const e3 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
      await square(page, 'e3').boundingBox()
    );

    // Slide sideways within the upper half of e2: must stay on e2, not drop onto e3.
    await touchDrag(e2.x + e2.width * 0.3, e2.y + e2.height * 0.3, e2.x + e2.width * 0.7, e2.y + e2.height * 0.3);
    await expect(square(page, 'e2, white pawn')).toBeVisible();
    expect(await moves(page)).toBe('');

    // Drag to the upper third of e3: must land on e3, not e4.
    await touchDrag(e2.x + e2.width / 2, e2.y + e2.height / 2, e3.x + e3.width / 2, e3.y + e3.height * 0.3);
    await expect(square(page, 'e3, white pawn')).toBeVisible();
    await expect(square(page, 'e4, empty')).toBeVisible();
    expect(await moves(page)).toMatch(/^e3/);
  });
});

test('Undo takes back the engine’s move and the player’s', async ({ page }) => {
  await open(page, 'e2e4 e7e5 g1f3 b8c6');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await moves(page)).toBe('e4 e5');
  await expect(status(page)).toHaveText('Your move');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('Undo while the engine thinks drops its move', async ({ page }) => {
  await open(page);
  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(status(page)).toHaveText('Your move');
  // Longer than the engine's shortest reply.
  await page.waitForTimeout(600);
  expect(await moves(page)).toBe('');
});

test('Undo brings back a game that New game replaced', async ({ page }) => {
  await open(page, 'e2e4 e7e5');
  await page.getByRole('button', { name: 'New game' }).click();
  expect(await moves(page)).toBe('');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await moves(page)).toBe('e4 e5');
});

test('Switch sides after New game leaves the old game behind', async ({ page }) => {
  await open(page, 'e2e4 e7e5');
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('button', { name: 'Switch sides' }).click();
  await expect(status(page)).toHaveText('Your move');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('Switch sides on a finished game starts a new game instead of flipping the result', async ({ page }) => {
  // Fool's mate: White is checkmated.
  await open(page, 'f2f3 e7e5 g2g4 d8h4');
  await expect(status(page)).toHaveText('Checkmate. The engine wins.');
  await page.getByRole('button', { name: 'Switch sides' }).click();
  await expect(status(page)).not.toHaveText(/You win/);
  await expect(status(page)).toHaveText('Your move');
  expect(await moves(page)).toMatch(/^\S+$/);
});

test('a second New game as Black keeps the original game available for Undo', async ({ page }) => {
  await open(page, 'e2e4 e7e5 g1f3', true);
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(status(page)).toHaveText('Your move');
  expect(await moves(page)).toMatch(/^\S+$/);
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(status(page)).toHaveText('Your move');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await moves(page)).toBe('e4 e5 Nf3');
});

test('the page says so when the engine cannot load', async ({ page }) => {
  await page.route('**/engine/worker.js', (route) => route.fulfill({ status: 500 }));
  const failed = page.waitForResponse('**/engine/worker.js');
  await open(page);
  await failed;
  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await expect(status(page)).toHaveText('The engine stopped working. Reload the page to continue.');
  await page.unroute('**/engine/worker.js');
  await page.getByRole('button', { name: 'Undo' }).click();
  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await expect(status(page)).toHaveText('Your move');
});

test('Switch sides turns the board around and the engine plays White', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Switch sides' }).click();
  await expect(page.locator('#board > button').first()).toHaveAttribute('aria-label', /^h1/);
  await expect(status(page)).toHaveText('Your move');
  expect(await moves(page)).toMatch(/^\S+$/);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});

test('a game survives a reload', async ({ page }) => {
  await open(page);
  await square(page, 'd2').click();
  await square(page, 'd4').click();
  await expect(status(page)).toHaveText('Your move');
  const played = await moves(page);
  await page.reload();
  expect(await moves(page)).toBe(played);
});

test('the end of a game is stated in words', async ({ page }) => {
  await open(page, 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6');
  await square(page, 'h5').click();
  await square(page, 'f7').click();
  await expect(status(page)).toHaveText('Checkmate. You win.');
  await expect(page.locator('#announcer')).toHaveText('Checkmate. You win.');
  await expect(square(page, 'e8')).toHaveClass(/check/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#announcer')).toHaveText('');
});

test('keyboard promotion returns focus to the board', async ({ page }) => {
  await open(page, 'a2a4 b7b5 a4b5 a7a6 b5a6 g8f6 a6a7 d7d6');
  await square(page, 'a7').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Promote to' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(square(page, 'b8')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(square(page, 'b7')).toBeFocused();
});

test('a repeated position ends the game', async ({ page }) => {
  await open(page, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
  await expect(status(page)).toHaveText('Draw. Same position three times.');
});

test('a long result fits on a small phone', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page);
  await status(page).evaluate((element) => {
    element.textContent = 'Draw. 50 moves without a capture or pawn move.';
  });
  const isCutOff = await status(page).evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(isCutOff).toBe(false);
});

test('landscape, split-screen, and tablet viewports fit every element without shifting on check', async ({
  page,
}) => {
  for (const [viewport, minBoard] of /** @type {[{ width: number, height: number }, number][]} */ ([
    [{ width: 640, height: 360 }, 290],
    [{ width: 568, height: 320 }, 250],
    [{ width: 500, height: 400 }, 230],
    [{ width: 800, height: 1280 }, 430],
    [{ width: 1024, height: 768 }, 600],
  ])) {
    await page.setViewportSize(viewport);
    await open(page, 'e2e4 e7e5');
    const boardBox = await page.locator('#board').boundingBox();
    expect(boardBox).not.toBeNull();
    expect(/** @type {{ width: number }} */ (boardBox).width).toBeGreaterThanOrEqual(minBoard);
    const boxes = await page
      .locator('#board, header, header a, #status, .controls, #moves')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    for (const { x, y, width, height } of boxes) {
      expect(x).toBeGreaterThanOrEqual(-0.5);
      expect(y).toBeGreaterThanOrEqual(-0.5);
      expect(x + width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(y + height).toBeLessThanOrEqual(viewport.height + 0.5);
    }

    // Switching status to check must not push the buttons down.
    const controlsBefore = await page.locator('.controls').boundingBox();
    await status(page).evaluate((element) => {
      element.textContent = 'Your move, you are in check';
    });
    const controlsAfter = await page.locator('.controls').boundingBox();
    expect(controlsAfter?.y).toBe(controlsBefore?.y);
  }
});

test('drag highlights the hovered legal square and survives pointercancel cleanly', async ({ page }) => {
  await open(page);
  const g1 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
    await square(page, 'g1').boundingBox()
  );
  const f3 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
    await square(page, 'f3').boundingBox()
  );
  const h3 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
    await square(page, 'h3').boundingBox()
  );

  await page.mouse.move(g1.x + g1.width / 2, g1.y + g1.height / 2);
  await page.mouse.down();
  await page.mouse.move(f3.x + f3.width / 2, f3.y + f3.height / 2, { steps: 4 });
  await expect(square(page, 'f3')).toHaveClass(/drop/);
  await expect(square(page, 'h3')).not.toHaveClass(/drop/);
  await page.mouse.move(h3.x + h3.width / 2, h3.y + h3.height / 2, { steps: 4 });
  await expect(square(page, 'h3')).toHaveClass(/drop/);
  await expect(square(page, 'f3')).not.toHaveClass(/drop/);

  // Simulate pointercancel mid-drag; the piece returns and a follow-up tap still works.
  await page.locator('#board').dispatchEvent('pointercancel');
  await page.mouse.up();
  await expect(square(page, 'h3')).not.toHaveClass(/drop/);
  await expect(square(page, 'g1, white knight')).toBeVisible();

  await square(page, 'e2').click();
  await square(page, 'e4').click();
  await expect(square(page, 'e4, white pawn')).toBeVisible();
});

test('resizing the viewport mid-drag cancels the drag without misdropping', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await open(page);
  const b1 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
    await square(page, 'b1').boundingBox()
  );
  const c3 = /** @type {{ x: number, y: number, width: number, height: number }} */ (
    await square(page, 'c3').boundingBox()
  );

  await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2);
  await page.mouse.down();
  await page.mouse.move(c3.x + c3.width / 2, c3.y + c3.height / 2, { steps: 4 });
  await expect(square(page, 'c3')).toHaveClass(/drop/);

  await page.setViewportSize({ width: 800, height: 360 });
  await page.mouse.up();
  await expect(square(page, 'c3')).not.toHaveClass(/drop/);
  await expect(square(page, 'b1, white knight')).toBeVisible();
  expect(await moves(page)).toBe('');
});

test('incremental move list preserves earlier rows and updates cleanly on undo', async ({ page }) => {
  await open(page, 'e2e4 e7e5');
  const firstRowHandle = await page.locator('#moves li').first().elementHandle();
  await square(page, 'g1').click();
  await square(page, 'f3').click();
  await expect(status(page)).toHaveText('Your move');
  const sameNode = await page
    .locator('#moves li')
    .first()
    .evaluate((el, prev) => el === prev, firstRowHandle);
  expect(sameNode).toBe(true);
  expect(await moves(page)).toMatch(/^e4 e5 Nf3 \S+$/);

  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await moves(page)).toBe('e4 e5');
});
