import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const PAGES = ['Overview', 'Trends', 'Agents', 'Models', 'Sessions', 'Projects', 'Blocks']
const SECRET = '=<b>x</b>'
const open = async (page: Page, name: string) => {
  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
}
const ready = async (page: Page) => {
  await page.goto('/')
  await expect(page.getByText(/^Updated at/)).toBeVisible()
}

let problems: string[] = []
test.beforeEach(({ page }) => {
  problems = []
  page.on('console', m => { if (m.type() === 'error') problems.push(m.text()) })
  page.on('pageerror', e => problems.push(e.message))
})
test.afterEach(async ({ request }) => {
  await request.put('/api/settings', { data: { privacy: false, monthlyBudget: null, theme: 'system', timezone: null } })
  expect(problems).toEqual([])
})

test('every page shows content without overflowing', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await ready(page)
  for (const name of PAGES) {
    await open(page, name)
    await expect(page.locator('main canvas, main table, main svg').first()).toBeVisible()
    await expect(page.getByRole('contentinfo')).toHaveText('Developed by: Arif Ahmed Nowfel, 2026')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true)
  }
})

test('overview leads with tokens and cost', async ({ page }) => {
  await ready(page)
  const usage = page.getByRole('region', { name: 'Your usage' })
  await expect(usage.getByText('tokens used')).toBeVisible()
  await expect(usage.getByText('estimated API cost')).toBeVisible()
  await expect(usage.locator('.figure').nth(1)).toHaveText(/\$|No price/)
})

test('date and agent filters change the totals, and Back undoes them', async ({ page }) => {
  await ready(page)
  const tokens = page.locator('.figure').first()
  const month = await tokens.textContent()
  await page.getByText('All time', { exact: true }).click()
  await expect(tokens).not.toHaveText(month!)
  const all = await tokens.textContent()
  await page.getByLabel('Agent', { exact: true }).selectOption('codex')
  await expect(tokens).not.toHaveText(all!)
  await page.goBack()
  await expect(tokens).toHaveText(all!)
  await page.goBack()
  await expect(tokens).toHaveText(month!)
})

test('opening an agent shows only that agent', async ({ page }) => {
  await ready(page)
  await page.getByRole('list', { name: /Share of/ }).getByRole('link', { name: 'Codex' }).click()
  await expect(page).toHaveURL(/#\/agents\/codex/)
  await expect(page.locator('main')).toContainText('Codex')
})

test('names with HTML are shown literally, and privacy mode hides them everywhere', async ({ page }) => {
  await ready(page)
  await open(page, 'Projects')
  await expect(page.locator('main')).toContainText(SECRET)
  await page.getByRole('button', { name: 'Hide names' }).click()
  await expect(page.getByRole('button', { name: 'Names hidden' })).toBeVisible()
  for (const name of PAGES) {
    await open(page, name)
    expect(await page.content()).not.toContain('&lt;b&gt;x')
  }
  await open(page, 'Projects')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /CSV/ }).first().click()
  const csv = readFileSync(await (await download).path(), 'utf8')
  expect(csv).toContain('Project 1')
  expect(csv).not.toContain('<b>')
})

test('a budget shows progress and is remembered', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByLabel(/Monthly budget/).fill('1')
  await page.getByRole('dialog').getByRole('button', { name: /^Save/ }).click()
  await expect(page.getByText('Over your $1.00 budget')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Over your $1.00 budget')).toBeVisible()
})

test('Escape closes settings, and dark theme applies', async ({ page, request }) => {
  await request.put('/api/settings', { data: { theme: 'dark' } })
  await ready(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
})

test('refreshes by itself every 5 minutes, but not while hidden', async ({ page }) => {
  await page.clock.install()
  let count = 0
  page.on('request', r => { if (r.url().endsWith('/api/refresh')) count++ })
  await ready(page)
  expect(count).toBe(1)
  await page.clock.runFor(301_000)
  await expect.poll(() => count).toBe(2)
  await expect(page.getByText(/^Updated at/)).toBeVisible()
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }))
  await page.clock.runFor(900_000)
  expect(count).toBe(2)
})

test('keeps the last data when a refresh fails', async ({ page }) => {
  await ready(page)
  const tokens = await page.locator('.figure').first().textContent()
  await page.route('**/api/refresh', route => route.abort())
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByRole('alert').first()).toBeVisible()
  await expect(page.locator('.figure').first()).toHaveText(tokens!)
  problems = problems.filter(p => !p.includes('ERR_FAILED'))
})

test('explains no data, errors and missing Claude data', async ({ page }) => {
  await page.goto('http://127.0.0.1:4451/')
  await expect(page.getByText('No agent usage found on this computer')).toBeVisible()
  await page.goto('http://127.0.0.1:4452/')
  await expect(page.getByText('Your usage could not be read')).toBeVisible()
  await page.goto('http://127.0.0.1:4453/#/blocks')
  await expect(page.locator('main')).toContainText('Claude')
  await expect(page.locator('main canvas')).toHaveCount(0)
})

test('extreme dates do not freeze the page', async ({ page }) => {
  await ready(page)
  await page.getByText('Custom', { exact: true }).click()
  await page.getByLabel('From', { exact: true }).click()
  await page.keyboard.type('01010002')
  await page.keyboard.press('Enter')
  await expect(page.locator('.figure').first()).toBeVisible({ timeout: 5000 })
  for (const range of ['0002-01-01..2026-12-20', '1900-01-01..9999-12-31', '1970-01-01..1970-02-01']) {
    await page.goto(`/#/trends?range=${range}`)
    await page.reload()
    await expect(page.getByText(/^Updated at/)).toBeVisible()
    expect(await page.evaluate(() => 1 + 1)).toBe(2)
  }
})

test('a failed usage report is not shown as zero usage', async ({ page }) => {
  for (const name of ['overview', 'trends', 'agents', 'models', 'sessions']) {
    await page.goto(`http://127.0.0.1:4454/#/${name}`)
    await expect(page.getByText('Your usage could not be read')).toBeVisible()
    await expect(page.locator('main')).not.toContainText(/\$0\.00|Nothing used yet/)
  }
})

test('opening a session by keyboard moves focus to its page', async ({ page }) => {
  await ready(page)
  await open(page, 'Sessions')
  await page.locator('main table a').first().focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/sessions\/\w+/)
  await expect(page.locator('main h1')).toBeFocused()
})

test('a date box shows the date actually in use', async ({ page }) => {
  await ready(page)
  await page.getByText('All time', { exact: true }).click()
  await page.getByText('Custom', { exact: true }).click()
  const from = page.getByLabel('From', { exact: true })
  const first = await from.inputValue()
  await from.fill('2020-01-01')
  await expect(from).toHaveValue(first)
  const later = new Date(Date.parse(first) + 5 * 86_400_000).toISOString().slice(0, 10)
  await from.fill(later)
  await expect(from).toHaveValue(later)
})

test('a day opened from an agent or project lists only its sessions', async ({ page }) => {
  await page.goto('/#/agents/codex')
  await expect(page.getByText(/^Updated at/)).toBeVisible()
  const chart = page.getByRole('region', { name: 'Day by day' }).getByRole('img')
  await chart.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/sessions\?.*agent=codex/)
  await open(page, 'Projects')
  await page.getByRole('table', { name: 'Projects' }).getByRole('link').first().click()
  await chart.focus()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/sessions\?.*project=\w+/)
  expect(page.url()).not.toContain('sample')
  await page.getByRole('link', { name: /^Project: .*remove this filter/ }).click()
  await expect(page).not.toHaveURL(/project=/)
})

test('going back from a session keeps the search and the sort', async ({ page }) => {
  await ready(page)
  await open(page, 'Sessions')
  await page.getByLabel('Search sessions').fill('codex')
  await page.getByRole('button', { name: 'Tokens', exact: true }).last().click()
  await expect(page.getByRole('columnheader', { name: /^Tokens/ })).toHaveAttribute('aria-sort', 'descending')
  await page.locator('main table a').first().click()
  await expect(page).toHaveURL(/#\/sessions\/\w+/)
  await page.goBack()
  await expect(page.getByLabel('Search sessions')).toHaveValue('codex')
  await expect(page.getByRole('columnheader', { name: /^Tokens/ })).toHaveAttribute('aria-sort', 'descending')
})

test('sessions without a date are explained, and listed under all time', async ({ page }) => {
  await page.goto('http://127.0.0.1:4455/#/sessions?agent=gemini')
  await expect(page.getByText(/no date, because the agent does not record one/)).toBeVisible()
  await expect(page.locator('main table')).toHaveCount(0)
  await page.getByRole('link', { name: 'Show all time' }).first().click()
  await expect(page.locator('main table').last()).toContainText('Unknown')
  await page.locator('main table a').first().click()
  await expect(page.locator('main')).toContainText('does not record when a session was used')
})

test('tells when the computer moved to another timezone, but not after a choice in Settings', async ({ page, request }) => {
  await ready(page)
  const notice = page.getByText("This computer's timezone changed")
  await expect(notice).toHaveCount(0)
  const choose = async (value: string) => {
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByLabel(/^Timezone/).selectOption(value)
    await page.getByRole('dialog').getByRole('button', { name: /^(Save|Review|Continue)/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.getByRole('button', { name: 'Refresh' })).toBeVisible()
    await expect(page.getByText(/^Updated at/)).toBeVisible()
  }
  await choose('Pacific/Chatham')
  await choose('')
  await page.waitForTimeout(1500)
  await expect(notice).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('promptometer-timezone', 'Pacific/Chatham'))
  await page.reload()
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: 'Keep Pacific/Chatham' }).click()
  await expect(notice).toBeHidden()
  expect((await (await request.get('/api/settings')).json()).timezone).toBe('Pacific/Chatham')
})
