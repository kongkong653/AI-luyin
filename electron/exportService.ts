import log from 'electron-log'

export interface ExportTaskPayload {
  tasks: string[]
  platform: 'webhook' | 'notion' | 'feishu' | 'internal-oa'
  config?: any // api key / webhook url etc
}

export async function exportTasks(
  payload: ExportTaskPayload,
): Promise<{ success: boolean; message: string }> {
  const { tasks, platform, config } = payload
  if (!tasks || tasks.length === 0) {
    return { success: false, message: '没有提取到待办事项' }
  }

  try {
    switch (platform) {
      case 'webhook': {
        const url = config?.url
        if (!url || typeof url !== 'string') {
          return { success: false, message: 'Webhook url 未配置' }
        }

        // Common webhook export flow (e.g. Zapier / Make).
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: 'AI_Audio_Note', tasks }),
        })
        return {
          success: response.ok,
          message: response.ok ? '导出成功' : 'Webhook 调用失败',
        }
      }

      case 'internal-oa': {
        // TODO: Future integration with company's internal OA system.
        // Keeping a stub here so the front-end can already test the UX.
        log.info('[Export Service] Pushing to Internal OA...', tasks)
        return { success: true, message: '已推送到内部 OA (模拟)' }
      }

      case 'notion':
      case 'feishu':
        return { success: false, message: '暂不支持该平台（预留适配器）' }

      default:
        return { success: false, message: '暂不支持该平台' }
    }
  } catch (error: any) {
    log.error('[Export Service] Error:', error)
    return { success: false, message: error?.message ?? String(error) }
  }
}

