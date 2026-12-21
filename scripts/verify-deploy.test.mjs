// @vitest-environment node
/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../', import.meta.url))

// 导出的 curl 函数只返回固定测试数据，测试不得访问真实登录、业务接口或生产凭据。
const mockCurl = `
curl() {
  python3 -c '
import json, os, sys
args = sys.argv[1:]
url = next(arg for arg in args if arg.startswith(os.environ["BASE_URL"]))
if url.endswith("/api/health/ready"):
    print(os.environ.get("MOCK_READY", "200"), end="")
elif url.endswith("/api/auth/login"):
    index = next(i for i, arg in enumerate(args) if arg in ("-d", "--data", "--data-binary"))
    source = args[index + 1]
    payload = sys.stdin.read() if source == "@-" else source
    try:
        data = json.loads(payload)
        valid = data == {"username": os.environ["VERIFY_USER"], "password": os.environ["VERIFY_PASS"]}
    except ValueError:
        valid = False
    code = int(os.environ.get("MOCK_LOGIN_CODE", "200")) if valid else 400
    token = "mock-session" if valid and os.environ.get("MOCK_LOGIN_TOKEN", "yes") == "yes" else ""
    print(json.dumps({"code": code, "data": {"token": token}}))
elif any(path in url for path in ("/api/stores?", "/api/gifts?", "/api/ad/pricing/signboard?")):
    print(json.dumps({"code": int(os.environ.get("MOCK_API_CODE", "200")), "data": []}))
    print("200", end="")
else:
    sys.exit("测试拒绝未知请求")
' "$@"
}
export -f curl
bash scripts/verify-deploy.sh
`

function verify(overrides = {}) {
  const result = spawnSync('bash', ['-c', mockCurl], {
    cwd: root,
    env: {
      ...process.env,
      BASE_URL: 'https://deployment.invalid',
      VERIFY_USER: 'verify-fixture',
      VERIFY_PASS: 'fixture-only-password',
      READY_WAIT_MAX: '2',
      READY_INTERVAL: '0',
      ...overrides,
    },
    encoding: 'utf8',
    timeout: 10000,
  })
  if (result.error) throw result.error
  return { status: result.status, output: result.stdout + result.stderr }
}

describe('生产部署验收脚本', () => {
  it('使用当前登录契约 username/password，并通过全部只读接口验收', () => {
    const result = verify()
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain('鉴权接口验收全部通过')
    expect(result.output).toContain('部署验收完成')
    expect(result.output).not.toContain('mock-session')
    expect(result.output).not.toContain('fixture-only-password')
  })

  it('登录口令包含引号、反斜杠和换行时仍生成合法 JSON，且不回显口令', () => {
    const password = 'fixture"quote\\slash\nnext-line'
    const result = verify({ VERIFY_PASS: password })
    expect(result.status, result.output).toBe(0)
    expect(result.output).not.toContain(password)
    expect(result.output).not.toContain('mock-session')
  })

  it('就绪探针重试上限内仍未通过时硬失败（唯一阻断门禁）', () => {
    const result = verify({ MOCK_READY: '503' })
    expect(result.status).not.toBe(0)
    expect(result.output).toContain('未通过 (最后 HTTP 503)')
    expect(result.output).not.toContain('登录成功')
    expect(result.output).not.toContain('部署验收完成')
  })

  it('登录没有 token 时仅告警，不阻断部署（就绪已过即视为发布成功）', () => {
    const result = verify({ MOCK_LOGIN_TOKEN: 'no' })
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain('登录未取到 token')
    expect(result.output).toContain('部署验收完成')
    expect(result.output).not.toContain('鉴权接口验收全部通过')
  })

  it('登录业务码失败时即使附带 token 也只告警，不阻断部署', () => {
    const result = verify({ MOCK_LOGIN_CODE: '403' })
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain('登录未取到 token')
    expect(result.output).not.toContain('登录成功')
  })

  it('业务接口失败业务码仅告警，不阻断部署', () => {
    const result = verify({ MOCK_API_CODE: '403' })
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain('响应业务码/结构校验失败')
    expect(result.output).toContain('部分鉴权接口验收未通过')
    expect(result.output).not.toContain('鉴权接口验收全部通过')
  })

  it('未提供验收凭据时跳过登录与接口检查，不阻断部署（就绪仍为硬门禁）', () => {
    const result = verify({ VERIFY_PASS: '' })
    expect(result.status, result.output).toBe(0)
    expect(result.output).toContain('未提供 VERIFY_USER/VERIFY_PASS')
    expect(result.output).toContain('部署验收完成')
    expect(result.output).not.toContain('登录成功')
  })
})
