import fs from 'node:fs'
import log from 'electron-log'
// @ts-ignore openai 类型由打包器解析，运行时可用
import OpenAI from 'openai'
import { getConfig } from './configService'

const BASE_URL = 'https://api.siliconflow.cn/v1'

function getOpenAIClient(): OpenAI {
  const apiKey = getConfig().apiKey?.trim()
  if (!apiKey) {
    throw new Error('API Key 未配置，请先在设置中填写！')
  }
  return new OpenAI({
    apiKey,
    baseURL: BASE_URL,
  })
}

export type LanguagePref = '纯中文' | '纯英文' | '中英双语'

function normalizeLanguagePref(languagePref: string | undefined): LanguagePref {
  if (languagePref === '纯英文' || languagePref === '中英双语' || languagePref === '纯中文') return languagePref
  return '纯中文'
}

// Language instruction map injected into the prompt.
const LANGUAGE_INSTRUCTION_MAP: Record<LanguagePref, string> = {
  纯中文: '请识别原文语言，并强制仅使用中文输出（若原文为英文，请先翻译为中文再整理/总结）。',
  纯英文: 'Please detect the original language and output in English only (if the source is Chinese, translate to English before整理/总结).',
  中英双语: '请输出中英双语版本：对每个要点先给中文，再给英文；信息必须一致。如果源语言为某一种，请补全另一种语言。',
}

export async function transcribeAudio(filePath: string): Promise<string> {
  try {
    const openai = getOpenAIClient()
    // 使用硅基流动的 SenseVoiceSmall 语音识别模型
    const response = await openai.audio.transcriptions.create({
      file: fs.createReadStream(filePath),
      model: 'FunAudioLLM/SenseVoiceSmall',
    })
    return (response as any).text
  } catch (error) {
    log.error('[AI Service] Transcribe Error:', error)
    throw error
  }
}

/** 长转录单次请求易被 max_tokens / 上下文截断，按块整理后再拼接。 */
const FORMAT_CHUNK_CHAR_TARGET = 7500

function splitTranscriptIntoChunks(raw: string): string[] {
  const rawTrim = raw.trim()
  if (!rawTrim) return []
  if (rawTrim.length <= FORMAT_CHUNK_CHAR_TARGET) return [rawTrim]

  const chunks: string[] = []
  let start = 0
  while (start < rawTrim.length) {
    let end = Math.min(start + FORMAT_CHUNK_CHAR_TARGET, rawTrim.length)
    if (end < rawTrim.length) {
      const slice = rawTrim.slice(start, end)
      const br = Math.max(slice.lastIndexOf('\n\n'), slice.lastIndexOf('\n'), slice.lastIndexOf('。'))
      if (br > FORMAT_CHUNK_CHAR_TARGET * 0.35) {
        end = start + br + 1
      }
    }
    const piece = rawTrim.slice(start, end).trim()
    if (piece) chunks.push(piece)
    start = end
  }
  return chunks
}

function buildFormatSpeakersSystemPrompt(pref: LanguagePref): string {
  let systemPrompt = ''
  if (pref === '纯英文') {
    systemPrompt =
      'You are a professional spoken transcript整理 expert. Please label different speakers for the following raw speech-to-text (no speaker tags) based on context, tone, and Q/A relationships. Use speaker labels in the format: **[Speaker A]**: content. ' +
      'Fix typos and errors. Output only the organized conversation, with no extra commentary.'
  } else if (pref === '中英双语') {
    systemPrompt =
      'You are a professional spoken transcript整理 expert. Please label different speakers for the following raw speech-to-text (no speaker tags) based on context, tone, and Q/A relationships. Use speaker labels in the format: **[Speaker A]**: content. For each speaker utterance, output Chinese first and then English (both versions must be semantically consistent). ' +
      'Fix typos and errors. Output only the bilingual organized conversation, with no extra commentary.'
  } else {
    systemPrompt =
      '你是一个专业的语音文本整理专家。请将以下没有说话人标记的语音识别纯文本，根据上下文逻辑、语气和问答关系，推理并标注出不同的说话人（格式如：**[说话人 A]**：内容）。请直接输出整理好的对话文本，修正部分错别字，不要输出任何额外的废话。'
  }
  systemPrompt += `\n\n[Language Requirement]\n${LANGUAGE_INSTRUCTION_MAP[pref]}`
  return systemPrompt
}

async function formatTranscriptChunk(
  openai: OpenAI,
  systemPrompt: string,
  userChunk: string,
  chunkIndex: number,
  chunkTotal: number,
): Promise<string> {
  const chunkHint =
    chunkTotal > 1
      ? `\n\n（说明：全文较长，这是第 ${chunkIndex + 1}/${chunkTotal} 段连续转录文本，请只整理本段内容，不要省略。）`
      : ''
  const response = await openai.chat.completions.create({
    model: 'Qwen/Qwen2.5-7B-Instruct',
    max_tokens: 16384,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userChunk + chunkHint },
    ],
  })
  return response.choices[0]?.message?.content?.trim() || userChunk
}

export async function formatTranscriptWithSpeakers(
  rawTranscript: string,
  languagePref: string = '纯中文',
): Promise<string> {
  try {
    const openai = getOpenAIClient()
    const pref = normalizeLanguagePref(languagePref)
    const systemPrompt = buildFormatSpeakersSystemPrompt(pref)
    const chunks = splitTranscriptIntoChunks(rawTranscript)

    if (chunks.length === 0) return rawTranscript
    if (chunks.length > 1) {
      log.info('[formatTranscriptWithSpeakers] 长文本分块整理', {
        chunkCount: chunks.length,
        totalChars: rawTranscript.length,
      })
    }

    const parts: string[] = []
    for (let i = 0; i < chunks.length; i++) {
      const out = await formatTranscriptChunk(openai, systemPrompt, chunks[i], i, chunks.length)
      parts.push(out)
    }
    return parts.join('\n\n')
  } catch (error) {
    log.error('[AI Service] Format Speakers Error:', error)
    return rawTranscript
  }
}

/** 入参 transcript 应为已带说话人标注的对话文本（由主进程先调用 formatTranscriptWithSpeakers）。 */
export async function generateSummary(
  transcript: string,
  scenarioLabel: string = '通用会议',
  focusKeywords: string = '',
  languagePref: string = '纯中文',
): Promise<string> {
  try {
    const openai = getOpenAIClient()
    const pref = normalizeLanguagePref(languagePref)
    let systemPrompt = `你是一个专业的文字处理专家。当前记录的场景分类是：【${scenarioLabel}】。\n请根据提供的录音转录文本，输出一份排版精美、结构清晰的 Markdown 纪要。必须包含：1. 📌 核心主题，2. 💡 关键内容/讨论点，3. 🎯 结论与后续行动。`

    // 动态注入用户重点关注词
    if (focusKeywords.trim()) {
      systemPrompt += `\n\n⚠️ 用户特别强调了本次记录的侧重点或关键词：【${focusKeywords}】。请你在提取和总结时，务必重点关注并突出这些内容！`
    }

    // Force language instruction injection at the end of systemPrompt.
    systemPrompt += `\n\n[Language Requirement]\n${LANGUAGE_INSTRUCTION_MAP[pref]}`

    // Force a machine-parseable Markdown todo section.
    systemPrompt += `\n\n⚠️ 【严格格式要求】：如果会议中产生了行动项或待办任务，请务必在纪要末尾单独创建一个名为 "🎯 待办事项" 的标题，并在其下方严格使用标准的 Markdown 任务列表格式罗列（格式必须为："- [ ] 任务内容"）。不要使用数字列表或其他符号。`

    // 使用 Qwen 2.5 7B 开源大模型进行总结
    const response = await openai.chat.completions.create({
      model: 'Qwen/Qwen2.5-7B-Instruct',
      messages: [
        {
          role: 'system',
          content: systemPrompt,
        },
        {
          role: 'user',
          content: transcript,
        },
      ],
    })
    return response.choices[0]?.message?.content || '生成总结失败'
  } catch (error) {
    log.error('[AI Service] Summary Error:', error)
    throw error
  }
}

export async function generateSummaryStream(
  transcript: string,
  scenarioLabel: string = '通用会议',
  focusKeywords: string = '',
  languagePref: string = '纯中文',
  onChunk?: (text: string) => void,
): Promise<string> {
  const openai = getOpenAIClient()
  const pref = normalizeLanguagePref(languagePref)
  let systemPrompt = `你是一个专业的文字处理专家。当前记录的场景分类是：【${scenarioLabel}】。\n请根据提供的录音转录文本，输出一份排版精美、结构清晰的 Markdown 纪要。必须包含：1. 📌 核心主题，2. 💡 关键内容/讨论点，3. 🎯 结论与后续行动。`

  if (focusKeywords.trim()) {
    systemPrompt += `\n\n⚠️ 用户特别强调了本次记录的侧重点或关键词：【${focusKeywords}】。请你在提取和总结时，务必重点关注并突出这些内容！`
  }

  systemPrompt += `\n\n[Language Requirement]\n${LANGUAGE_INSTRUCTION_MAP[pref]}`
  systemPrompt += `\n\n⚠️ 【严格格式要求】：如果会议中产生了行动项或待办任务，请务必在纪要末尾单独创建一个名为 "🎯 待办事项" 的标题，并在其下方严格使用标准的 Markdown 任务列表格式罗列（格式必须为："- [ ] 任务内容"）。不要使用数字列表或其他符号。`

  const stream = await openai.chat.completions.create({
    model: 'Qwen/Qwen2.5-7B-Instruct',
    stream: true,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: transcript },
    ],
  })

  let full = ''
  // The OpenAI SDK returns an async iterable when stream: true.
  for await (const part of stream as any) {
    const delta = part?.choices?.[0]?.delta?.content
    if (typeof delta === 'string' && delta) {
      full += delta
      onChunk?.(delta)
    }
  }
  return full || '生成总结失败'
}

export async function generateTitle(transcript: string, languagePref: string = '纯中文'): Promise<string> {
  try {
    const openai = getOpenAIClient()
    const pref = normalizeLanguagePref(languagePref)
    const languageHint =
      pref === '纯英文'
        ? '请使用英文输出标题（只用英文词/短语，不要包含日期、标点符号、特殊字符或换行）。'
        : pref === '中英双语'
          ? '请使用中英双语输出标题：先中文后英文；不要包含日期、标点符号、特殊字符或换行。'
          : '请使用中文输出标题（不要包含日期、标点符号、特殊字符或换行）。'

    const response = await openai.chat.completions.create({
      model: 'Qwen/Qwen2.5-7B-Instruct',
      messages: [
        {
          role: 'system',
          content:
            '你是一个高度概括的助手。请阅读以下录音转录文本，为其提取一个极其精简的文件名标题（控制在 5 到 15 个字以内，不需要包含日期，不要包含任何标点符号、特殊字符或换行符）。直接输出标题文本即可。\n' +
            languageHint,
        },
        {
          role: 'user',
          content: transcript,
        },
      ],
    })
    return response.choices[0]?.message?.content || '会议记录'
  } catch (error) {
    log.error('[AI Service] Title Error:', error)
    throw error
  }
}

// 1. Chat with current meeting transcript (local RAG-like QA).
export async function chatWithMeeting(transcript: string, question: string): Promise<string> {
  try {
    const openai = getOpenAIClient()
    const response = await openai.chat.completions.create({
      model: 'Qwen/Qwen2.5-7B-Instruct',
      messages: [
        {
          role: 'system',
          content:
            '你是一个贴心的会议助理。请严格基于用户提供的【会议转录全文】来回答问题。如果全文中没有提及，请直接说明“会议中未提及此内容”，不要捏造。',
        },
        {
          role: 'user',
          content: `【会议转录全文】：\n${transcript}\n\n【我的问题】：${question}`,
        },
      ],
    })
    return response.choices[0]?.message?.content || '抱歉，我无法回答这个问题。'
  } catch (error) {
    log.error('[AI Service] Chat Error:', error)
    return '对话服务暂时不可用。'
  }
}

// 2. Convert markdown summary into Mermaid mindmap code.
export async function generateMindMap(summary: string): Promise<string> {
  try {
    const openai = getOpenAIClient()
    const response = await openai.chat.completions.create({
      model: 'Qwen/Qwen2.5-7B-Instruct',
      messages: [
        {
          role: 'system',
          content:
            '你是一个思维导图转换专家。请将用户提供的 Markdown 会议纪要，转换为合法的 Mermaid.js 思维导图代码（mindmap v2.0）。\n要求：\n1. 只能输出 Mermaid 代码，不要任何 Markdown 格式包裹（不要输出 ```mermaid 标签）。\n2. 根节点为会议核心主题。\n3. 层级尽量精简，文字控制在 10 个字以内。\n4. 使用缩进表示层级。',
        },
        { role: 'user', content: summary },
      ],
    })
    return response.choices[0]?.message?.content?.trim() || ''
  } catch (error) {
    log.error('[AI Service] MindMap Error:', error)
    return ''
  }
}

