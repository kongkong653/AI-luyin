import { app } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import log from 'electron-log'

type UserConfig = {
  apiKey: string
}

const configPath = path.join(app.getPath('userData'), 'user_config.json')

export function getConfig(): UserConfig {
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf-8')
      const parsed = JSON.parse(data)
      return {
        apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey : '',
      }
    }
  } catch (e) {
    log.error('读取配置失败:', e)
  }
  return { apiKey: '' }
}

export function saveConfig(config: Partial<UserConfig>) {
  try {
    const current = getConfig()
    const merged = { ...current, ...config }
    fs.writeFileSync(configPath, JSON.stringify(merged, null, 2), 'utf-8')
    return { success: true }
  } catch (e: any) {
    return { success: false, message: e?.message ?? String(e) }
  }
}
