import { chromium } from 'playwright'
const BASE = process.env.BASE || 'http://127.0.0.1:4173'
const LP = '/workspace/verify/chromelibs-arm64/usr/lib/aarch64-linux-gnu:/workspace/verify/chromelibs-arm64/lib/aarch64-linux-gnu'
process.env.LD_LIBRARY_PATH = LP
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'], env: { ...process.env, LD_LIBRARY_PATH: LP } })

// 1) 桌面候车视图
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]')
  await page.screenshot({ path: '/workspace/verify/shot-board-desktop.png', fullPage: true })
  // dev/preview 冒烟：点击领取 T41
  await page.click('[data-testid="claim-T41"]')
  await page.waitForFunction(() => window.handover.getVoucher('JCPZ-T41-01') != null, null, { timeout: 8000 })
  console.log('smoke claim T41 OK; pageerrors:', errors)
  await ctx.close()
}

// 2) 手机视口
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T41"]')
  await page.screenshot({ path: '/workspace/verify/shot-board-mobile.png', fullPage: false })
  await ctx.close()
}

// 3) 检伤凭条桌
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/handover?tab=desk`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="pickup-desk"]')
  await page.waitForTimeout(400)
  await page.screenshot({ path: '/workspace/verify/shot-desk.png', fullPage: true })
  await ctx.close()
}

// 4) T42 改派取舍弹窗
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/handover`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]')
  await page.evaluate(() => window.handover.reset())
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="order-card-T42"]')
  await page.evaluate(() => window.handover.reassign('T42', '医院B', { reason: '医院A床位已满，迟到改派' }))
  await page.waitForSelector('[data-testid="order-card-T42"]')
  await page.click('[data-testid="detail-T42"]')
  await page.waitForSelector('[data-testid="record-modal"] [data-testid="decision-conclusion"]')
  await page.waitForTimeout(300)
  await page.screenshot({ path: '/workspace/verify/shot-t42-decision.png' })
  await ctx.close()
}

// 5) 检伤分类页内嵌
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/triage`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="triage-pickup-embed"]')
  await page.waitForTimeout(400)
  await page.screenshot({ path: '/workspace/verify/shot-triage.png', fullPage: true })
  await ctx.close()
}

await browser.close()
console.log('screenshots done')
