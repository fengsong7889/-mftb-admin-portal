#!/usr/bin/env node
/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
/**
 * 生成需求文档库的建档种子：把前端 data.ts 里的内置示例（分類/產品線/版本快照/批注）
 * 导出成后端 classpath JSON，由 `doc:prd-seed-v1.0` 迁移在空库时幂等入库。
 *
 * 为什么走「前端真源 + 构建期导出」而不是在 Java 里重写一份：文档版式与示例正文一直住在
 * prdReader/data.ts，两处各存一份必然在第一次内容修改后漂移。产物是入库文件（受版本控制），
 * 因此任何人都能在不启动 Node 的情况下核对种子内容。
 *
 * 用法：node scripts/gen-prd-book-seed.mjs   （或 npm run prd:gen-seed）
 */
import { build } from 'esbuild'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const SOURCE = path.join(ROOT, 'src/pages/DocCenter/prdReader/data.ts')
const OUTPUT = path.join(ROOT, 'backend/modules/legacy/src/main/resources/doc-prd-book-seed.json')

if (!existsSync(SOURCE)) {
  console.error(`找不到前端种子真源: ${SOURCE}`)
  process.exit(1)
}

const work = await mkdtemp(path.join(tmpdir(), 'prd-seed-'))
const bundle = path.join(work, 'data.mjs')
try {
  await build({
    entryPoints: [SOURCE],
    outfile: bundle,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'warning',
  })
  const mod = await import(pathToFileURL(bundle).href)
  if (typeof mod.prdBookFixtures !== 'function') {
    console.error('data.ts 未导出 prdBookFixtures()，请先补齐前端真源')
    process.exit(1)
  }
  const fixtures = mod.prdBookFixtures()

  const accent = value => (['brand', 'info', 'purple', 'success'].includes(value) ? value : 'brand')
  const payload = {
    generatedFrom: path.relative(ROOT, SOURCE).split(path.sep).join('/'),
    note: '本文件由 scripts/gen-prd-book-seed.mjs 生成，请勿手改：内容改动应回到前端 data.ts 后重新生成。',
    categories: fixtures.categories.map(c => ({ code: c.key, name: c.name })),
    products: fixtures.products.map(p => ({
      code: p.key, name: p.name, enName: p.enName, desc: p.desc,
      accent: accent(p.accent), customColor: p.customColor ?? null,
      category: p.category ?? 'other', builtin: p.builtin !== false,
    })),
    versions: fixtures.versions.map(v => ({
      productCode: v.productKey, version: v.version, title: v.title, summary: v.summary,
      changeKind: v.changeKind, status: v.status, authorName: v.author,
      createdAt: v.createdAt, publishedAt: v.publishedAt ?? null, sections: v.sections,
    })),
    annotations: fixtures.annotations.map(a => ({
      versionKey: a.versionId, segments: a.segments, quote: a.quote,
      comment: a.comment, authorName: a.author, createdAt: a.createdAt,
    })),
  }

  const json = `${JSON.stringify(payload, null, 2)}\n`
  const previous = existsSync(OUTPUT) ? await readFile(OUTPUT, 'utf8') : null
  await writeFile(OUTPUT, json, 'utf8')
  const changed = previous !== null && previous !== json
  console.log(
    `已生成 ${path.relative(ROOT, OUTPUT)}\n`
    + `  分類 ${payload.categories.length} · 產品線 ${payload.products.length} · 版本 ${payload.versions.length} · 批注 ${payload.annotations.length}`
    + `  · ${(Buffer.byteLength(json) / 1024).toFixed(1)} KB${changed ? '（内容已变更）' : ''}`,
  )
} finally {
  await rm(work, { recursive: true, force: true })
}
