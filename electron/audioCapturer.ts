// Placeholder for system audio/mic capture logic (Main process).
// Implemented in the next step after the base environment boots.
export type AudioSource = 'system' | 'microphone' | 'mixed'

export async function startCapturing(_source: AudioSource): Promise<void> {
  // TODO: start capture stream, buffer to WAV in a temp file
}

export async function stopCapturing(): Promise<string> {
  // TODO: stop capture stream and return temp WAV file path
  throw new Error('startCapturing/stopCapturing not implemented yet')
}

